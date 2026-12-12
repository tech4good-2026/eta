/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ChevronRight,
  Link2,
  Locate,
  MapPin,
  Phone,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Wifi,
  WifiOff,
} from "lucide-react";
import type { ApiNavigationCompletion, ApiNavigationSession } from "./api/types";
import { api } from "./api/client";
import {
  mapModeToApi,
  mapPlaceToApi,
  mapProfileFromApi,
  mapProfileToApi,
  mapRouteSearchFromApi,
} from "./api/mappers";
import { searchKakaoPlaces } from "./services/kakaoPlaces";
import { DEVICE_OPTIONS, Place, RouteInfo, RouteSegment, UserProfile } from "./types";
import { KakaoMap } from "./components/KakaoMap";
import { AuthScreen } from "./components/AuthScreen";
import { ProfileScreen } from "./components/ProfileScreen";
import { NavigationScreen } from "./components/NavigationScreen";
import { ArrivalScreen } from "./components/ArrivalScreen";
import { clearDemoSession, getDemoSession } from "./utils/demoSession";
import {
  createCurrentLocationPlace,
  getCurrentCoordinates,
} from "./utils/currentLocation";
import { getSpeedMultiplier } from "./utils/routing";
import { loadWalkReports, saveWalkReport } from "./utils/walkReports";

function parseMinutes(timeStr: string): number {
  const m = timeStr.match(/(\d+)/);
  return m ? Math.max(2, Number(m[1])) : 4;
}

function segmentBarStyle(seg: RouteSegment, isNarrow = false): { bg: string; text: string; shortLabel: string } {
  if (seg.mode === "walk") {
    return { bg: "#ECEFF3", text: "#4B5563", shortLabel: seg.time || "도보" };
  }
  if (seg.mode === "subway") {
    const isLine2 = seg.title.includes("2호선");
    const isLine3 = seg.title.includes("3호선");
    const isLine4 = seg.title.includes("4호선");
    const isLine5 = seg.title.includes("5호선");
    const bg = isLine2 ? "#00A84D" : isLine3 ? "#EF7C1C" : isLine4 ? "#00A4E3" : isLine5 ? "#996CAC" : "#0052A4";
    const lineMatch = seg.title.match(/(\d+호선|신분당선|공항철도|경의중앙선)/);
    const base = lineMatch ? lineMatch[1] : "지하철";
    const shortLabel = isNarrow ? base : `${base} ${seg.time}`;
    return { bg, text: "#FFFFFF", shortLabel };
  }
  if (seg.mode === "bus") {
    const busMatch = seg.title.match(/(\d+[A-Za-z-]*번?)/);
    const shortLabel = busMatch ? `버스 ${busMatch[1]}` : `버스 ${seg.time}`;
    return { bg: "#386DE8", text: "#FFFFFF", shortLabel };
  }
  return { bg: "#111827", text: "#FFFFFF", shortLabel: `택시 ${seg.time}` };
}

function formatArrivalTime(minutes: number): string {
  const d = new Date(Date.now() + minutes * 60_000);
  const h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, "0");
  const period = h < 12 ? "오전" : "오후";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${period} ${h12}:${m} 도착`;
}

export default function App() {
  // Navigation Screens: login | main | profile-setup | profile-edit | search | place | route-search | route-detail | navigation | arrival
  const [screen, setScreen] = useState<string>("login");

  // Auth state
  const [userEmail, setUserEmail] = useState<string>("");
  const [profile, setProfile] = useState<UserProfile>({
    chars: [],
    devices: [],
    avoidStairs: false,
    elevatorRequired: false,
    lowFloorBusRequired: false,
    avoidSteepSlopes: false,
    walkingSpeedMps: 1.0,
    walkingSpeedSource: "CALCULATED",
    walkingSpeedSampleCount: 0,
  });

  // UI status modifiers
  const [isOffline, setIsOffline] = useState<boolean>(false);
  const [hasNetworkError, setHasNetworkError] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [geolocationStatus, setGeolocationStatus] = useState<
    "PROMPT" | "REQUESTING" | "GRANTED" | "DENIED"
  >("PROMPT");
  const [currentCoords, setCurrentCoords] = useState<{ lat: number; lng: number }>({
    lat: 37.5547,
    lng: 126.9707,
  });

  // Search/Routing state
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [searchTarget, setSearchTarget] = useState<Place | null>(null);
  const [origin, setOrigin] = useState<Place | null>(null);
  const [destination, setDestination] = useState<Place | null>(null);
  const [mode, setMode] = useState<"transit" | "taxi" | "walk">("transit");
  const [dataMode, setDataMode] = useState<"DEMO" | "LIVE" | null>(null);
  const [routes, setRoutes] = useState<RouteInfo[]>([]);
  const [selectedRoute, setSelectedRoute] = useState<RouteInfo | null>(null);
  const [routeSearchStatus, setRouteSearchStatus] = useState<"SUCCESS" | "NO_ACCESSIBLE_ROUTE">("SUCCESS");
  const [placeResults, setPlaceResults] = useState<Place[]>([]);
  const [recentPlaces, setRecentPlaces] = useState<Place[]>([]);
  const [isPlaceSearching, setIsPlaceSearching] = useState(false);
  const [placeSearchError, setPlaceSearchError] = useState(false);
  const [navigationSession, setNavigationSession] = useState<ApiNavigationSession | null>(null);
  const [navigationCompletion, setNavigationCompletion] = useState<ApiNavigationCompletion | null>(null);
  const [navigationStartSpeed, setNavigationStartSpeed] = useState(1);
  const [walkReportCount, setWalkReportCount] = useState(() => loadWalkReports().length);
  const routeCacheRef = useRef(
    new Map<string, { status: "SUCCESS" | "NO_ACCESSIBLE_ROUTE"; routes: RouteInfo[] }>(),
  );
  const locationRequestInFlightRef = useRef(false);
  const pendingRouteDestinationRef = useRef<Place | null>(null);

  // Toast status
  const [toastMessage, setToastMessage] = useState<string>("");
  const [toastVisible, setToastVisible] = useState<boolean>(false);

  // Restore only the demo token, then fetch the mutable server profile.
  useEffect(() => {
    const session = getDemoSession();
    if (!session) return;
    void api
      .getProfile()
      .then((serverProfile) => {
        setUserEmail(session.email);
        setProfile(mapProfileFromApi(serverProfile));
        setScreen("main");
      })
      .catch(() => {
        clearDemoSession();
        setHasNetworkError(true);
      });
  }, []);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setToastVisible(true);
  };

  useEffect(() => {
    if (toastVisible) {
      const timer = setTimeout(() => setToastVisible(false), 2400);
      return () => clearTimeout(timer);
    }
  }, [toastVisible]);

  // Request browser location permission and optionally continue route search (F-MAP-02).
  const requestCurrentOrigin = async (routeDestination?: Place) => {
    if (routeDestination) {
      pendingRouteDestinationRef.current = routeDestination;
      setDestination(routeDestination);
      setScreen("main");
      showToast("현재 위치를 확인한 뒤 경로를 탐색합니다.");
    }

    if (locationRequestInFlightRef.current) return;

    locationRequestInFlightRef.current = true;
    setGeolocationStatus("REQUESTING");

    try {
      const nextCoords = await getCurrentCoordinates(navigator.geolocation);
      const currentOrigin = createCurrentLocationPlace(nextCoords);

      setGeolocationStatus("GRANTED");
      setCurrentCoords(nextCoords);
      setOrigin(currentOrigin);

      const destinationToRoute = pendingRouteDestinationRef.current;
      pendingRouteDestinationRef.current = null;

      if (destinationToRoute) {
        await handleQueryRoutes(mode, currentOrigin, destinationToRoute);
      } else {
        showToast("현재 위치를 출발지로 설정했습니다.");
      }
    } catch {
      pendingRouteDestinationRef.current = null;
      setGeolocationStatus("DENIED");
      setSearchQuery("");
      setScreen("search");
      showToast("현재 위치를 확인할 수 없습니다. 출발지를 직접 검색해 주세요.");
    } finally {
      locationRequestInFlightRef.current = false;
    }
  };

  const handleRequestLocation = () => {
    void requestCurrentOrigin();
  };

  const canUseGeolocationSilently = async (): Promise<boolean> => {
    if (geolocationStatus === "DENIED") return false;
    try {
      const permission = await navigator.permissions?.query?.({
        name: "geolocation" as PermissionName,
      });
      if (permission) return permission.state === "granted";
    } catch {
      // Fallback to previous status when Permissions API is unavailable
    }
    return geolocationStatus === "GRANTED";
  };

  const handleAuthSuccess = async (email: string) => {
    const serverProfile = await api.getProfile();
    setUserEmail(email);
    setProfile(mapProfileFromApi(serverProfile));
    setScreen("main");
  };

  const handleProfileComplete = async (updatedProfile: UserProfile) => {
    const saved = await api.updateProfile(mapProfileToApi(updatedProfile));
    setProfile(mapProfileFromApi(saved));
    routeCacheRef.current.clear();
    setScreen("main");
  };

  // Kakao Places keyword search: minimum 2 chars with a 300ms debounce.
  useEffect(() => {
    const query = searchQuery.trim();
    if (screen !== "search" || query.length < 2) {
      setPlaceResults([]);
      setIsPlaceSearching(false);
      setPlaceSearchError(false);
      return;
    }

    let active = true;
    const timer = window.setTimeout(() => {
      setIsPlaceSearching(true);
      setPlaceSearchError(false);
      void searchKakaoPlaces(query)
        .then((results) => {
          if (!active) return;
          setPlaceResults(results);
          setRecentPlaces(results.slice(0, 6));
        })
        .catch(() => {
          if (!active) return;
          setPlaceResults([]);
          setPlaceSearchError(true);
        })
        .finally(() => {
          if (active) setIsPlaceSearching(false);
        });
    }, 300);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [screen, searchQuery]);

  const openPlace = (p: Place) => {
    setSearchTarget(p);
    setRecentPlaces((current) => [p, ...current.filter((place) => place.id !== p.id)].slice(0, 6));
    setScreen("place");
  };

  const handleSetPlace = (type: "origin" | "destination") => {
    if (!searchTarget) return;

    if (type === "destination" && !origin) {
      setDestination(searchTarget);
      void (async () => {
        if (await canUseGeolocationSilently()) {
          void requestCurrentOrigin(searchTarget);
        } else {
          setSearchQuery("");
          setScreen("search");
          showToast("위치 권한이 꺼져 있어요. 출발지를 직접 선택하거나 현위치 버튼을 눌러주세요.");
        }
      })();
      return;
    }

    if (type === "origin") {
      setOrigin(searchTarget);
    } else {
      setDestination(searchTarget);
    }

    const nextOrigin = type === "origin" ? searchTarget : origin;
    const nextDest = type === "destination" ? searchTarget : destination;

    if (nextOrigin && nextDest) {
      void handleQueryRoutes(mode, nextOrigin, nextDest);
    } else {
      showToast(`${type === "origin" ? "출발지" : "목적지"} 설정이 완료되었습니다.`);
      setScreen("main");
    }
  };

  const swapOD = () => {
    const temp = origin;
    setOrigin(destination);
    setDestination(temp);
    if (destination && origin) {
      void handleQueryRoutes(mode, destination, origin);
    }
  };

  const handleQueryRoutes = async (
    nextMode: "transit" | "taxi" | "walk",
    src = origin,
    dest = destination,
  ) => {
    if (!src || !dest) return;
    setMode(nextMode);

    if (isOffline) {
      showToast("오프라인 상태입니다. 경로 재탐색이 제한됩니다.");
      return;
    }

    setIsLoading(true);
    setHasNetworkError(false);

    try {
      const cacheKey = `${src.id}:${dest.id}:${nextMode}`;
      const cached = routeCacheRef.current.get(cacheKey);
      if (cached) {
        setRoutes(cached.routes);
        setRouteSearchStatus(cached.status);
        setSelectedRoute(null);
        setScreen("route-search");
        return;
      }

      const response = await api.searchRoutes({
        origin: mapPlaceToApi(src),
        destination: mapPlaceToApi(dest),
        mode: mapModeToApi(nextMode),
        departureAt: new Date().toISOString(),
      });
      setDataMode(response.dataMode ?? null);
      const result = mapRouteSearchFromApi(response);
      routeCacheRef.current.set(cacheKey, { status: result.status, routes: result.routes });
      setRoutes(result.routes);
      setRouteSearchStatus(result.status);
      setSelectedRoute(null);
      setScreen("route-search");
    } catch {
      setHasNetworkError(true);
    } finally {
      setIsLoading(false);
    }
  };

  const handleToggleOffline = () => {
    const nextOffline = !isOffline;
    setIsOffline(nextOffline);
    showToast(nextOffline ? "오프라인 모드로 전환되었습니다." : "온라인 연결이 복구되었습니다.");
  };

  const handleStartNavigation = async () => {
    if (!selectedRoute) return;
    setIsLoading(true);
    try {
      const session = await api.startNavigation(selectedRoute.id);
      setNavigationSession(session);
      setNavigationCompletion(null);
      setNavigationStartSpeed(profile.walkingSpeedMps);
      setScreen("navigation");
    } catch {
      setHasNetworkError(true);
    } finally {
      setIsLoading(false);
    }
  };

  const handleCompleteNavigation = async (sessionId: string) => {
    const completion = await api.completeNavigation(sessionId);
    setNavigationCompletion(completion);
    const reports = saveWalkReport(completion);
    setWalkReportCount(reports.length);
    setProfile((current) => ({
      ...current,
      walkingSpeedMps: completion.walkingSpeed.walkingSpeedMps,
      walkingSpeedSource: completion.walkingSpeed.walkingSpeedSource === "LEARNED" ? "LEARNED" : "CALCULATED",
      walkingSpeedSampleCount: completion.walkingSpeed.walkingSpeedSampleCount,
    }));
    setScreen("arrival");
  };

  const primaryDeviceLabel =
    DEVICE_OPTIONS.find((d) => profile.devices.includes(d.code))?.label || "맞춤 이동 프로필";

  return (
    <div className="flex justify-center items-start sm:items-center min-h-[100dvh] bg-[#0F172A] font-sans p-0 sm:p-4 overflow-y-auto">
      {/* Sleek Mobile Device Container */}
      <div className="w-full max-w-[420px] h-[100dvh] sm:h-[852px] sm:max-h-[calc(100dvh-32px)] bg-white shadow-[0_32px_72px_rgba(0,0,0,0.45)] relative flex flex-col overflow-hidden sm:rounded-[38px] sm:border-[6px] sm:border-[#1E2430]">
        {dataMode && (
          <p
            className="shrink-0 bg-[#FFFBF0] text-[#92400E] text-[12px] font-medium px-4 py-1.5 border-b border-[#FEF3C7]"
            role="note"
          >
            {dataMode === "DEMO"
              ? "데모 데이터 모드 | 실제 실시간 교통 안내가 아닙니다."
              : "실 API 연동 중 | 실시간 정보가 없는 시설은 현장 확인 필요로 표시됩니다."}
          </p>
        )}

        {isOffline && (
          <div className="bg-[#DC2626] text-white text-[12.5px] font-semibold px-4 py-2 flex items-center justify-between z-50 shrink-0">
            <span className="flex items-center gap-1.5">
              <WifiOff className="w-3.5 h-3.5" />
              오프라인 상태입니다. 경로 검색이 제한됩니다.
            </span>
            <button
              type="button"
              onClick={handleToggleOffline}
              className="bg-white/20 hover:bg-white/30 px-2.5 py-0.5 rounded text-[11.5px] font-bold cursor-pointer"
            >
              연결
            </button>
          </div>
        )}

        {hasNetworkError && (
          <div className="bg-[#D97706] text-white text-[12.5px] font-semibold px-4 py-2 flex items-center justify-between z-50 shrink-0">
            <span className="flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5" />
              경로 정보를 불러오지 못했습니다.
            </span>
            <button
              type="button"
              onClick={() => {
                setHasNetworkError(false);
                if (origin && destination) void handleQueryRoutes(mode, origin, destination);
              }}
              className="bg-white text-[#B45309] font-bold px-2.5 py-0.5 rounded text-[11.5px] cursor-pointer"
            >
              재시도
            </button>
          </div>
        )}

        {/* SCREEN: AUTH */}
        {screen === "login" && <AuthScreen onAuthSuccess={handleAuthSuccess} showToast={showToast} />}

        {/* SCREEN: INITIAL PROFILE SETUP */}
        {screen === "profile-setup" && (
          <ProfileScreen
            email={userEmail}
            initialProfile={profile}
            onComplete={handleProfileComplete}
            showToast={showToast}
          />
        )}

        {/* SCREEN: MAIN MAP VIEW (Naver Map / KakaoMap full-bleed map + floating search + bottom sheet) */}
        {screen === "main" && (
          <div className="flex-1 min-h-0 flex flex-col relative" id="view-main-screen">
            {/* Full-bleed Map Canvas */}
            <div className="flex-1 relative min-h-0">
              <KakaoMap
                center={origin || currentCoords}
                level={4}
                markers={
                  origin
                    ? [{ lat: origin.lat, lng: origin.lng, title: origin.name, type: "origin" }]
                    : [{ lat: currentCoords.lat, lng: currentCoords.lng, type: "you" }]
                }
              />

              {/* Float Search Entry Panel */}
              <div className="absolute top-3.5 left-3.5 right-3.5 z-10 space-y-2">
                <button
                  type="button"
                  onClick={() => {
                    if (isOffline) {
                      showToast("오프라인 상태입니다. 새로운 탐색이 불가능합니다.");
                      return;
                    }
                    setScreen("search");
                  }}
                  className="w-full h-[46px] text-left bg-white px-3.5 rounded-[13px] shadow-[0_3px_14px_rgba(15,23,42,0.12),0_0_0_1px_rgba(15,23,42,0.05)] flex items-center justify-between cursor-pointer hover:bg-[#F8FAFC] transition-colors"
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Search className="w-[18px] h-[18px] text-[#1D4ED8] shrink-0" />
                    <span className="text-[14.5px] font-medium text-[#6B7280] truncate">
                      {destination ? destination.name : "장소, 버스, 지하철 검색"}
                    </span>
                  </span>
                  <span className="ms text-[#6B7280] shrink-0" style={{ fontSize: 19 }}>
                    tune
                  </span>
                </button>

                {/* Barrier-free Horizontal Filter Chips */}
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                  <button
                    type="button"
                    onClick={() => setScreen("profile-edit")}
                    className={`h-[31px] px-3 rounded-full text-[12px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer transition-colors ${
                      profile.elevatorRequired
                        ? "bg-[#1D4ED8] text-white shadow-[0_3px_10px_rgba(29,78,216,0.28)]"
                        : "bg-white text-[#374151] shadow-[0_2px_8px_rgba(15,23,42,0.10)]"
                    }`}
                  >
                    <span className="ms" style={{ fontSize: 15 }}>
                      elevator
                    </span>
                    <span>승강기 필수</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setScreen("profile-edit")}
                    className={`h-[31px] px-3 rounded-full text-[12px] font-semibold inline-flex items-center shrink-0 cursor-pointer ${
                      profile.avoidStairs
                        ? "bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE] shadow-sm"
                        : "bg-white text-[#374151] shadow-[0_2px_8px_rgba(15,23,42,0.10)]"
                    }`}
                  >
                    계단 회피
                  </button>
                  <button
                    type="button"
                    onClick={() => setScreen("profile-edit")}
                    className={`h-[31px] px-3 rounded-full text-[12px] font-semibold inline-flex items-center shrink-0 cursor-pointer ${
                      profile.lowFloorBusRequired
                        ? "bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE] shadow-sm"
                        : "bg-white text-[#374151] shadow-[0_2px_8px_rgba(15,23,42,0.10)]"
                    }`}
                  >
                    저상버스
                  </button>
                  <button
                    type="button"
                    onClick={() => setScreen("profile-edit")}
                    className={`h-[31px] px-3 rounded-full text-[12px] font-semibold inline-flex items-center shrink-0 cursor-pointer ${
                      profile.avoidSteepSlopes
                        ? "bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE] shadow-sm"
                        : "bg-white text-[#374151] shadow-[0_2px_8px_rgba(15,23,42,0.10)]"
                    }`}
                  >
                    경사로
                  </button>
                </div>

                {origin && (
                  <div className="bg-white/95 backdrop-blur px-3 py-2 rounded-[11px] shadow-[0_2px_10px_rgba(15,23,42,0.10)] flex justify-between items-center text-[13px] font-semibold text-[#111827]">
                    <span className="flex items-center gap-1.5 truncate">
                      <MapPin className="w-3.5 h-3.5 text-[#059669] shrink-0" />
                      출발: {origin.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setOrigin(null);
                        showToast("출발지 설정을 해제했습니다.");
                      }}
                      className="text-[#6B7280] hover:text-[#DC2626] pl-2 text-[12px] cursor-pointer"
                    >
                      해제
                    </button>
                  </div>
                )}
              </div>

              {/* Floating Map Controls & Geolocation Prompt */}
              <div className="absolute bottom-3.5 left-3.5 right-3.5 z-10 flex flex-col gap-2">
                {geolocationStatus === "PROMPT" && (
                  <div className="bg-white/96 backdrop-blur p-3.5 rounded-[16px] shadow-[0_6px_20px_rgba(15,23,42,0.14)] border border-[#EEF2F6]">
                    <h4 className="text-[13.5px] font-bold text-[#111827] flex items-center gap-1.5">
                      <Locate className="w-4 h-4 text-[#1D4ED8]" />
                      현재 위치를 출발지로 사용할까요?
                    </h4>
                    <p className="text-[12px] text-[#6B7280] leading-[1.45] mt-1">
                      권한을 허용하지 않아도 출발지와 목적지를 직접 검색해 배리어프리 경로를 확인할 수 있습니다.
                    </p>
                    <div className="flex gap-2 mt-2.5">
                      <button
                        type="button"
                        onClick={handleRequestLocation}
                        className="flex-1 bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-semibold text-[12.5px] py-2 rounded-[10px] cursor-pointer"
                      >
                        현위치 사용
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setGeolocationStatus("DENIED");
                          showToast("직접 검색 모드로 전환했습니다.");
                        }}
                        className="flex-1 bg-[#F3F4F6] hover:bg-[#E5E7EB] text-[#374151] font-semibold text-[12.5px] py-2 rounded-[10px] cursor-pointer"
                      >
                        직접 검색
                      </button>
                    </div>
                  </div>
                )}

                <div className="self-end flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={handleToggleOffline}
                    className={`w-10 h-10 rounded-full shadow-[0_2px_10px_rgba(15,23,42,0.14)] flex items-center justify-center cursor-pointer transition-colors ${
                      isOffline ? "bg-[#FEF2F2] text-[#DC2626]" : "bg-white text-[#4B5563] hover:text-[#111827]"
                    }`}
                    title="네트워크 상태 전환"
                  >
                    {isOffline ? <WifiOff className="w-4 h-4" /> : <Wifi className="w-4 h-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (geolocationStatus === "GRANTED") {
                        setCurrentCoords({ lat: 37.5547, lng: 126.9707 });
                      } else {
                        handleRequestLocation();
                      }
                    }}
                    className="w-10 h-10 rounded-full bg-white shadow-[0_2px_10px_rgba(15,23,42,0.14)] flex items-center justify-center text-[#1D4ED8] hover:bg-[#F8FAFC] cursor-pointer"
                    title="현위치로 이동"
                  >
                    <Locate className="w-[18px] h-[18px]" />
                  </button>
                </div>
              </div>
            </div>

            {/* Clean Naver Map Style Bottom Sheet */}
            <div className="bg-white rounded-t-[20px] shadow-[0_-4px_20px_rgba(15,23,42,0.10)] px-5 pt-2.5 pb-4 shrink-0 z-20">
              <div className="w-9 h-1 rounded-full bg-[#D1D5DB] mx-auto mb-3" />

              {/* Compact Mobility Profile Strip */}
              <div className="flex items-center justify-between pb-3 border-b border-[#F1F3F5]">
                <div className="flex items-center gap-2 text-[13.5px] font-semibold text-[#111827] min-w-0">
                  <span className="w-2 h-2 rounded-full bg-[#10B981] shrink-0" />
                  <span className="truncate">{primaryDeviceLabel}</span>
                  <span className="v-sep" style={{ margin: "0 2px" }} />
                  <span className="text-[#1D4ED8] font-bold shrink-0">{profile.walkingSpeedMps.toFixed(2)} m/s</span>
                </div>
                <button
                  type="button"
                  onClick={() => setScreen("profile-edit")}
                  className="inline-flex items-center gap-0.5 text-[12.5px] font-medium text-[#6B7280] hover:text-[#111827] shrink-0 cursor-pointer"
                >
                  <Settings className="w-3.5 h-3.5 mr-0.5" />
                  <span>조건 변경</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <h3 className="mt-3 mb-1.5 text-[12.5px] font-semibold text-[#6B7280]">최근 검색 장소</h3>
              <div className="max-h-[132px] overflow-y-auto custom-scrollbar divide-y divide-[#F1F3F5]">
                {recentPlaces.length === 0 ? (
                  <p className="py-4 text-center text-[13px] text-[#9CA3AF]">
                    상단 검색창에서 목적지를 찾으면 최근 장소가 표시됩니다.
                  </p>
                ) : (
                  recentPlaces.map((p) => (
                    <button
                      type="button"
                      key={p.id}
                      onClick={() => openPlace(p)}
                      className="w-full py-2.5 text-left flex items-center justify-between gap-2 hover:bg-[#F8FAFC] cursor-pointer transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="text-[14.5px] font-bold text-[#111827] truncate">{p.name}</div>
                        <div className="text-[12px] text-[#6B7280] truncate mt-0.5">{p.addr}</div>
                      </div>
                      <span className="text-[11px] font-semibold text-[#047857] bg-[#ECFDF5] px-2 py-1 rounded-[6px] shrink-0">
                        {p.category || "장소"}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* SCREEN: SEARCH VIEW (F-PLACE-01) */}
        {screen === "search" && (
          <div className="flex-1 min-h-0 flex flex-col bg-white" id="view-search-screen">
            <div className="px-4 py-3 border-b border-[#F1F3F5] shrink-0 flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setScreen("main")}
                className="w-8 h-8 -ml-1 rounded-full flex items-center justify-center text-[#111827] hover:bg-[#F3F4F6] cursor-pointer"
                aria-label="뒤로"
              >
                <ArrowLeft className="w-[18px] h-[18px]" />
              </button>
              <div className="flex-1 relative">
                <input
                  type="text"
                  autoFocus
                  placeholder="장소명 또는 지하철역 검색 (2자 이상)"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full h-[42px] text-[14.5px] pl-9 pr-3.5 bg-[#F3F4F6] rounded-[11px] focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#1D4ED8]/20 text-[#111827] font-medium"
                />
                <Search className="w-4 h-4 text-[#6B7280] absolute left-3 top-3" />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-2 custom-scrollbar">
              {searchQuery.trim().length < 2 ? (
                <div className="text-center py-14 text-[#8B95A1] space-y-1">
                  <p className="text-[14.5px] font-semibold text-[#4B5563]">이동할 장소를 검색해 주세요</p>
                  <p className="text-[12.5px]">2자 이상 입력하면 카카오 장소 결과를 바로 보여드려요.</p>
                </div>
              ) : isPlaceSearching ? (
                <div className="text-center py-14 text-[#6B7280] space-y-2">
                  <RefreshCw className="w-5 h-5 animate-spin mx-auto text-[#1D4ED8]" />
                  <p className="text-[13px] font-medium">장소를 검색하고 있습니다</p>
                </div>
              ) : placeSearchError ? (
                <div className="text-center py-14 text-[#B45309] space-y-1">
                  <p className="text-[14.5px] font-semibold">장소 검색 정보를 불러오지 못했습니다</p>
                  <p className="text-[12.5px] text-[#6B7280]">네트워크와 카카오 지도 키 설정을 확인해 주세요.</p>
                </div>
              ) : placeResults.length === 0 ? (
                <div className="text-center py-14 text-[#6B7280] space-y-1">
                  <p className="text-[14.5px] font-semibold text-[#374151]">검색 결과가 없습니다</p>
                  <p className="text-[12.5px]">다른 역 이름이나 도로명 주소를 입력해 보세요.</p>
                </div>
              ) : (
                <div className="divide-y divide-[#F1F3F5]">
                  {placeResults.map((p) => (
                    <button
                      type="button"
                      key={p.id}
                      onClick={() => openPlace(p)}
                      className="w-full text-left py-3.5 hover:bg-[#F8FAFC] transition-colors cursor-pointer flex justify-between items-center gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-[15px] font-bold text-[#111827] truncate">{p.name}</span>
                          <span className="bg-[#F3F4F6] text-[#4B5563] font-semibold text-[11px] px-1.5 py-0.5 rounded-[5px] shrink-0">
                            {p.category}
                          </span>
                        </div>
                        <p className="text-[12.5px] text-[#6B7280] truncate mt-0.5">{p.addr}</p>
                        {p.phone && p.phone !== "없음" && (
                          <span className="text-[11.5px] text-[#9CA3AF] mt-0.5 block">{p.phone}</span>
                        )}
                      </div>
                      <ChevronRight className="w-4 h-4 text-[#9CA3AF] shrink-0" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* SCREEN: PLACE DETAIL (F-PLACE-02) */}
        {screen === "place" && searchTarget && (
          <div className="flex-1 min-h-0 flex flex-col bg-white" id="view-place-screen">
            <div className="h-[52px] px-4 border-b border-[#F1F3F5] shrink-0 flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setScreen(searchQuery.trim().length >= 2 ? "search" : "main")}
                className="w-8 h-8 -ml-1 rounded-full flex items-center justify-center text-[#111827] hover:bg-[#F3F4F6] cursor-pointer"
              >
                <ArrowLeft className="w-[18px] h-[18px]" />
              </button>
              <h2 className="text-[15px] font-bold text-[#111827] truncate">{searchTarget.name}</h2>
            </div>

            <div className="flex-1 relative">
              <KakaoMap
                center={searchTarget}
                level={3}
                markers={[{ lat: searchTarget.lat, lng: searchTarget.lng, title: searchTarget.name, type: "dest" }]}
              />

              <div className="absolute bottom-4 left-4 right-4 bg-white p-4.5 rounded-[18px] shadow-[0_8px_28px_rgba(15,23,42,0.16)] space-y-3 z-10">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-[17px] font-bold text-[#111827] tracking-[-0.02em]">{searchTarget.name}</h3>
                    <span className="bg-[#EFF6FF] text-[#1D4ED8] font-semibold text-[11px] px-2 py-0.5 rounded-[6px]">
                      {searchTarget.category}
                    </span>
                  </div>
                  <p className="text-[12.5px] text-[#6B7280] mt-1">{searchTarget.addr}</p>
                </div>

                <div className="pt-2.5 border-t border-[#F1F3F5] flex justify-between items-center text-[12.5px] text-[#6B7280]">
                  {searchTarget.phone && searchTarget.phone !== "없음" ? (
                    <span className="flex items-center gap-1.5">
                      <Phone className="w-3.5 h-3.5 text-[#1D4ED8] shrink-0" />
                      {searchTarget.phone}
                    </span>
                  ) : (
                    <span>전화번호 정보 없음</span>
                  )}
                  {searchTarget.placeUrl && (
                    <a
                      href={searchTarget.placeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[#1D4ED8] font-semibold hover:underline flex items-center gap-1"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      상세 정보
                    </a>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleSetPlace("origin")}
                    className="h-[46px] bg-[#F3F4F6] hover:bg-[#E5E7EB] text-[#111827] font-semibold text-[14px] rounded-[12px] cursor-pointer"
                  >
                    출발지
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSetPlace("destination")}
                    className="h-[46px] bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-semibold text-[14px] rounded-[12px] cursor-pointer"
                  >
                    도착지
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* SCREEN: ROUTE COMPARE SEARCH (Authentic Naver Map 2-Row OD Header + Proportional Timeline Bar) */}
        {screen === "route-search" && origin && destination && (
          <div className="flex-1 min-h-0 flex flex-col bg-[#F2F4F6]" id="view-route-search-screen">
            {/* Naver Map 2-Row Stacked Origin/Destination Header */}
            <div className="bg-white px-3.5 pt-3 pb-2.5 shrink-0 flex items-center gap-2">
              <button
                type="button"
                onClick={swapOD}
                className="w-8 h-8 rounded-full hover:bg-[#F3F4F6] text-[#4B5563] flex items-center justify-center shrink-0 cursor-pointer"
                aria-label="출발지와 도착지 바꾸기"
              >
                <span className="ms" style={{ fontSize: 20 }}>
                  swap_vert
                </span>
              </button>

              <div className="flex-1 bg-[#F3F4F6] rounded-[10px] overflow-hidden min-w-0">
                <div className="h-[35px] px-3 flex items-center gap-2 text-[13.5px] font-semibold text-[#111827]">
                  <span className="w-2 h-2 rounded-full border-2 border-[#059669] bg-white shrink-0" />
                  <span className="truncate">{origin.name}</span>
                </div>
                <div className="h-[35px] px-3 border-t border-[#E5E7EB] flex items-center gap-2 text-[13.5px] font-semibold text-[#111827]">
                  <span className="w-2 h-2 rounded-full bg-[#1D4ED8] shrink-0" />
                  <span className="truncate">{destination.name}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setScreen("main")}
                className="w-8 h-8 rounded-full hover:bg-[#F3F4F6] text-[#4B5563] flex items-center justify-center shrink-0 cursor-pointer"
                aria-label="닫기"
              >
                <span className="ms" style={{ fontSize: 20 }}>
                  close
                </span>
              </button>
            </div>

            {/* Clean Underline Mode Tabs */}
            <div className="bg-white flex border-b border-[#E5E8EB] px-4 shrink-0">
              {(["transit", "taxi", "walk"] as const).map((m) => (
                <button
                  type="button"
                  key={m}
                  onClick={() => void handleQueryRoutes(m)}
                  className={`flex-1 py-2.5 text-[14px] font-semibold relative cursor-pointer transition-colors ${
                    mode === m ? "text-[#111827] font-bold" : "text-[#8B95A1] hover:text-[#374151]"
                  }`}
                >
                  {m === "transit" ? "대중교통" : m === "taxi" ? "택시 연계" : "안전 도보"}
                  {mode === m && (
                    <span className="absolute left-3 right-3 -bottom-px h-[2.5px] bg-[#111827] rounded-full" />
                  )}
                </button>
              ))}
            </div>

            {/* Filter Summary Strip */}
            <div className="bg-white px-4.5 py-2.5 flex items-center justify-between text-[12px] shrink-0 border-b border-[#F1F3F5]">
              <span className="font-semibold text-[#374151]">최적 배리어프리순</span>
              {profile.elevatorRequired && (
                <span className="inline-flex items-center gap-1 text-[#1D4ED8] font-semibold">
                  <span className="ms" style={{ fontSize: 15 }}>
                    elevator
                  </span>
                  승강기 필수 적용
                </span>
              )}
            </div>

            {/* Route Sections List separated by 8px #F2F4F6 bands */}
            <div className="flex-1 overflow-y-auto custom-scrollbar space-y-2 pt-2">
              {isLoading ? (
                <div className="space-y-2">
                  {[0, 1].map((idx) => (
                    <div key={idx} className="bg-white px-4.5 py-5 space-y-3 animate-pulse">
                      <div className="h-3.5 bg-[#E5E7EB] rounded w-24" />
                      <div className="h-7 bg-[#E5E7EB] rounded w-36" />
                      <div className="h-4.5 bg-[#ECEFF3] rounded-full w-full" />
                    </div>
                  ))}
                  <div className="px-4.5 pt-2">
                    <button
                      type="button"
                      onClick={() => setIsLoading(false)}
                      className="w-full py-2.5 bg-white text-[#4B5563] rounded-[11px] text-[13px] font-semibold cursor-pointer"
                    >
                      탐색 취소
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {mode === "transit" && routeSearchStatus === "NO_ACCESSIBLE_ROUTE" && (
                    <div className="bg-[#FFFBF0] px-4.5 py-4 space-y-2.5">
                      <div className="flex items-start gap-2.5">
                        <span className="ms ms-fill text-[#D97706] shrink-0 mt-0.5" style={{ fontSize: 19 }}>
                          warning
                        </span>
                        <div>
                          <h4 className="text-[14px] font-bold text-[#92400E]">조건을 충족하는 대중교통 경로가 없어요</h4>
                          <p className="text-[12.5px] leading-[1.45] text-[#78350F] mt-1">
                            현재 설정한 계단 회피 및 승강기 필수 조건으로 이동 가능한 대중교통 경로가 확인되지 않았습니다.
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleQueryRoutes("taxi")}
                        className="w-full py-2.5 bg-[#D97706] hover:bg-[#B45309] text-white font-semibold rounded-[10px] text-[13px] cursor-pointer"
                      >
                        장애인 콜택시 및 택시 경로 보기
                      </button>
                    </div>
                  )}

                  {routes.map((route, rIdx) => {
                    const isAccessible = route.accessibilityStatus === "ACCESSIBLE";
                    const isCaution = route.accessibilityStatus === "CAUTION";
                    const isUnavailable = route.accessibilityStatus === "UNAVAILABLE";
                    const deltaMin = route.personal - route.general;
                    const hasUnknown = route.segments.some((s) => s.facilityStatus === "UNKNOWN");
                    const segWeights = route.segments.map((s) => parseMinutes(s.time));
                    const totalWeight = segWeights.reduce((a, b) => a + b, 0) || 1;

                    return (
                      <button
                        type="button"
                        key={route.id}
                        onClick={() => {
                          setSelectedRoute(route);
                          setScreen("route-detail");
                        }}
                        className={`w-full text-left px-4.5 py-4.5 bg-white hover:bg-[#FAFCFF] transition-colors cursor-pointer block ${
                          isUnavailable ? "opacity-60" : ""
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`text-[12.5px] font-bold truncate ${
                              rIdx === 0 && isAccessible ? "text-[#1D4ED8]" : "text-[#4B5563]"
                            }`}
                          >
                            {rIdx === 0 && isAccessible ? "최적 배리어프리" : route.label}
                          </span>
                          <span
                            className={`text-[11px] font-semibold px-2 py-0.5 rounded-[6px] shrink-0 ${
                              isAccessible && !hasUnknown
                                ? "bg-[#ECFDF5] text-[#047857]"
                                : isCaution || hasUnknown
                                  ? "bg-[#FEF3C7] text-[#B45309]"
                                  : "bg-[#FEF2F2] text-[#B91C1C]"
                            }`}
                          >
                            {hasUnknown
                              ? "승강기 미확인 (UNKNOWN)"
                              : isAccessible
                                ? "승강기 전체 정상"
                                : isCaution
                                  ? "현장 확인 필요"
                                  : "이동 불가"}
                          </span>
                        </div>

                        {/* Time Comparison Hero */}
                        <div className="mt-2 flex items-baseline justify-between gap-2">
                          <div className="flex items-baseline gap-2">
                            <span className="text-[28px] font-extrabold text-[#111827] tracking-[-0.03em] leading-none">
                              {route.personal}분
                            </span>
                            <span className="text-[12.5px] text-[#6B7280] font-medium">
                              {formatArrivalTime(route.personal)}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="text-[12.5px] text-[#9CA3AF] line-through font-medium">
                              일반 {route.general}분
                            </span>
                            {deltaMin > 0 && (
                              <span className="text-[11px] font-bold text-[#1D4ED8] bg-[#EFF6FF] px-1.5 py-0.5 rounded-[5px]">
                                +{deltaMin}분 보정
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="mt-1.5 text-[12.5px] text-[#6B7280] font-medium">
                          환승 {route.transfers}회
                          <span className="v-sep" />
                          도보 {route.walk}m
                          <span className="v-sep" />
                          {route.fare > 0 ? `${route.fare.toLocaleString()}원` : "무료"}
                        </div>

                        {/* Proportional Naver Map Unified Segmented Timeline Bar */}
                        {route.segments.length > 0 && (
                          <div className="mt-3.5 h-[18px] w-full rounded-full bg-[#ECEFF3] flex items-center overflow-hidden">
                            {route.segments.map((seg, sIdx) => {
                              const pct = Math.max(12, Math.round((segWeights[sIdx] / totalWeight) * 100));
                              const st = segmentBarStyle(seg, pct < 20);
                              return (
                                <div
                                  key={seg.legId || sIdx}
                                  style={{ width: `${pct}%`, backgroundColor: st.bg, color: st.text }}
                                  className={`h-full flex items-center justify-center text-[10px] font-bold px-1 truncate ${
                                    seg.mode !== "walk" ? "rounded-full" : ""
                                  }`}
                                >
                                  {st.shortLabel}
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {/* Compact Warnings / Notices (deduplicated) */}
                        {route.notices.length > 0 && (
                          <div className="mt-3 space-y-1.5">
                            {route.notices
                              .filter((n) => n.warn)
                              .slice(0, 1)
                              .map((n, idx) => (
                                <div
                                  key={`w${idx}`}
                                  className="px-2.5 py-2 rounded-[9px] bg-[#FFFBEB] text-[#92400E] text-[12px] font-semibold flex items-center gap-1.5"
                                >
                                  <span className="ms ms-fill text-[#D97706] shrink-0" style={{ fontSize: 16 }}>
                                    warning
                                  </span>
                                  <span className="truncate">{n.text}</span>
                                </div>
                              ))}
                          </div>
                        )}
                      </button>
                    );
                  })}

                  {/* Clean Light-Mode Taxi Fallback Row */}
                  {mode === "transit" && (
                    <button
                      type="button"
                      onClick={() => void handleQueryRoutes("taxi")}
                      className="w-full px-4.5 py-4 bg-white hover:bg-[#FAFCFF] flex items-center justify-between cursor-pointer text-left"
                    >
                      <div className="flex items-center gap-3">
                        <span className="w-9 h-9 rounded-[10px] bg-[#EFF6FF] text-[#1D4ED8] flex items-center justify-center shrink-0">
                          <span className="ms" style={{ fontSize: 20 }}>
                            local_taxi
                          </span>
                        </span>
                        <div>
                          <div className="text-[13.5px] font-bold text-[#111827]">이동이 부담스러우신가요?</div>
                          <div className="text-[12px] text-[#6B7280] mt-0.5">장애인 콜택시 및 일반 택시 경로 보기</div>
                        </div>
                      </div>
                      <ChevronRight className="w-4.5 h-4.5 text-[#9CA3AF]" />
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        )}

        {/* SCREEN: ROUTE LEG DETAILS (F-ROUTE-05) */}
        {screen === "route-detail" && selectedRoute && origin && destination && (
          <div className="flex-1 min-h-0 flex flex-col bg-white" id="view-route-detail-screen">
            <div className="h-[52px] px-4 border-b border-[#F1F3F5] shrink-0 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setScreen("route-search")}
                  className="w-8 h-8 -ml-1 rounded-full flex items-center justify-center text-[#111827] hover:bg-[#F3F4F6] cursor-pointer"
                >
                  <ArrowLeft className="w-[18px] h-[18px]" />
                </button>
                <h2 className="text-[15px] font-bold text-[#111827]">상세 경로</h2>
              </div>
              <span
                className={`text-[11.5px] font-semibold px-2 py-0.5 rounded-[6px] ${
                  selectedRoute.accessibilityStatus === "ACCESSIBLE"
                    ? "bg-[#ECFDF5] text-[#047857]"
                    : selectedRoute.accessibilityStatus === "CAUTION"
                      ? "bg-[#FEF3C7] text-[#B45309]"
                      : "bg-[#FEF2F2] text-[#B91C1C]"
                }`}
              >
                {selectedRoute.accessibilityStatus === "ACCESSIBLE" ? "승강기 검증됨" : "현장 확인 필요"}
              </span>
            </div>

            <div className="h-[190px] shrink-0">
              <KakaoMap
                center={origin}
                level={4}
                markers={[
                  { lat: origin.lat, lng: origin.lng, title: origin.name, type: "origin" },
                  { lat: destination.lat, lng: destination.lng, title: destination.name, type: "dest" },
                  ...selectedRoute.facilityMarkers.map((facility) => ({
                    lat: facility.lat,
                    lng: facility.lng,
                    title: `${facility.station} 승강기 ${facility.count}대`,
                    type: "elevator" as const,
                  })),
                ]}
                routePath={selectedRoute.mapPoints}
                routeSegments={selectedRoute.mapSegments}
              />
            </div>

            <div className="px-5 py-3.5 border-b border-[#F1F3F5] flex items-baseline justify-between shrink-0">
              <div className="flex items-baseline gap-2">
                <span className="text-[24px] font-extrabold text-[#111827]">{selectedRoute.personal}분</span>
                <span className="text-[12.5px] text-[#9CA3AF] line-through">일반 {selectedRoute.general}분</span>
              </div>
              <span className="text-[12.5px] text-[#6B7280] font-medium">
                환승 {selectedRoute.transfers}회<span className="v-sep" />도보 {selectedRoute.walk}m
              </span>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 bg-white custom-scrollbar">
              <div className="space-y-4 relative before:absolute before:left-[11px] before:top-2 before:bottom-2 before:w-[2px] before:bg-[#EEF2F6]">
                {selectedRoute.segments.map((seg, idx) => {
                  const st = segmentBarStyle(seg);
                  const iconName =
                    seg.mode === "walk"
                      ? "directions_walk"
                      : seg.mode === "bus"
                        ? "directions_bus"
                        : seg.mode === "subway"
                          ? "directions_subway"
                          : "local_taxi";
                  return (
                    <div key={seg.legId || idx} className="flex gap-3.5 relative">
                      <span
                        style={{ backgroundColor: seg.mode === "walk" ? "#FFFFFF" : st.bg, color: seg.mode === "walk" ? "#4B5563" : "#FFFFFF" }}
                        className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 z-10 ${
                          seg.mode === "walk" ? "border-[1.5px] border-[#CBD5E1]" : ""
                        }`}
                      >
                        <span className="ms" style={{ fontSize: 14 }}>
                          {iconName}
                        </span>
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="flex justify-between items-start gap-2">
                          <h4 className="text-[14.5px] font-bold text-[#111827] leading-snug">{seg.title}</h4>
                          <span className="text-[12px] font-semibold text-[#6B7280] shrink-0">{seg.time}</span>
                        </div>
                        <p className="text-[13px] text-[#6B7280] leading-[1.45] mt-0.5">{seg.desc}</p>
                        <div className="flex flex-wrap gap-1.5 pt-1.5">
                          {seg.tags?.map((t, tIdx) => (
                            <span
                              key={tIdx}
                              className="bg-[#F3F4F6] text-[#4B5563] text-[11px] font-semibold px-2 py-0.5 rounded-[5px]"
                            >
                              {t}
                            </span>
                          ))}
                          {seg.facilityStatus === "UNKNOWN" && (
                            <span className="bg-[#FEF3C7] text-[#B45309] font-semibold text-[11px] px-2 py-0.5 rounded-[5px] inline-flex items-center gap-1">
                              <span className="ms ms-fill" style={{ fontSize: 13 }}>
                                warning
                              </span>
                              승강기 미확인 (UNKNOWN)
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="px-5 py-3.5 bg-white border-t border-[#F1F3F5] shrink-0">
              <button
                type="button"
                onClick={() => void handleStartNavigation()}
                disabled={isLoading}
                className="w-full h-[52px] bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-semibold text-[15.5px] rounded-[13px] flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.99] transition-all"
              >
                <span className="ms" style={{ fontSize: 19 }}>
                  navigation
                </span>
                이 경로로 안내 시작
              </button>
            </div>
          </div>
        )}

        {/* SCREEN: ACTIVE STEP-BY-STEP NAVIGATION */}
        {screen === "navigation" && navigationSession && origin && destination && (
          <NavigationScreen
            session={navigationSession}
            origin={origin}
            destination={destination}
            speedFactor={getSpeedMultiplier(profile)}
            onRouteChange={(session, route) => {
              setNavigationSession(session);
              setSelectedRoute(route);
            }}
            onFinish={handleCompleteNavigation}
            showToast={showToast}
          />
        )}

        {/* SCREEN: ARRIVAL & SPEED UPDATES */}
        {screen === "arrival" && selectedRoute && navigationCompletion && (
          <ArrivalScreen
            route={selectedRoute}
            previousSpeed={navigationStartSpeed}
            completion={navigationCompletion}
            savedReportCount={walkReportCount}
            onHome={() => setScreen("main")}
            onLogout={() => {
              clearDemoSession();
              setScreen("login");
              setUserEmail("");
            }}
          />
        )}

        {/* SCREEN: PROFILE SETTINGS EDITOR */}
        {screen === "profile-edit" && (
          <ProfileScreen
            email={userEmail}
            initialProfile={profile}
            isEditMode={true}
            onComplete={(updated) => {
              setProfile(updated);
              setScreen("main");
            }}
            onCancel={() => setScreen("main")}
            onDeleteAccount={() => {
              clearDemoSession();
              setScreen("login");
              setUserEmail("");
            }}
            showToast={showToast}
          />
        )}

        {/* Floating Toast */}
        {toastVisible && (
          <div className="absolute top-4 left-4 right-4 bg-[#111827]/95 backdrop-blur text-white py-3 px-4 rounded-[12px] text-[13px] font-semibold z-50 shadow-xl flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#60A5FA] shrink-0" />
            <span className="leading-snug">{toastMessage}</span>
          </div>
        )}
      </div>
    </div>
  );
}
