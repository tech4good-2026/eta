import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Bus,
  Car,
  Check,
  ChevronRight,
  Footprints,
  Layers,
  MapPin,
  TrainFront,
  type LucideIcon,
} from "lucide-react";

import { api, ApiClientError } from "../api/client";
import { mapPlaceToApi, mapRouteFromApi } from "../api/mappers";
import type {
  ApiLocationSample,
  ApiNavigationSession,
  ApiNavigationUpdate,
  ApiRerouteReason,
} from "../api/types";
import type { Place, RouteInfo, RouteSegment } from "../types";
import { createDemoOffRouteCoordinate } from "../utils/navigationDemo";
import { KakaoMap } from "./KakaoMap";

const MODE_META: Record<
  RouteSegment["mode"],
  { label: string; Icon: LucideIcon; chip: string; line: string }
> = {
  walk: { label: "도보", Icon: Footprints, chip: "bg-[#F3F4F6] text-[#374151]", line: "#6B7280" },
  bus: { label: "버스", Icon: Bus, chip: "bg-[#EFF6FF] text-[#1D4ED8]", line: "#386DE8" },
  subway: { label: "지하철", Icon: TrainFront, chip: "bg-[#ECFDF5] text-[#047857]", line: "#0052A4" },
  taxi: { label: "택시", Icon: Car, chip: "bg-[#F3F4F6] text-[#111827]", line: "#111827" },
};

interface NavigationScreenProps {
  session: ApiNavigationSession;
  origin: Place;
  destination: Place;
  speedFactor: number;
  onRouteChange: (session: ApiNavigationSession, route: RouteInfo) => void;
  onFinish: (sessionId: string) => Promise<void>;
  showToast: (msg: string) => void;
}

const delay = (milliseconds: number) => new Promise((resolve) => window.setTimeout(resolve, milliseconds));

export function NavigationScreen({
  session: initialSession,
  origin,
  destination,
  onRouteChange,
  onFinish,
  showToast,
}: NavigationScreenProps) {
  const [session, setSession] = useState<ApiNavigationSession>(initialSession);
  const [route, setRoute] = useState<RouteInfo>(() => mapRouteFromApi(initialSession.route));
  const [navIndex, setNavIndex] = useState(0);
  const [gpsIndicator, setGpsIndicator] = useState("위치 수신 대기 중");
  const [gpsPulse, setGpsPulse] = useState(false);
  const [currentStation, setCurrentStation] = useState<Place | null>(null);
  const [rerouteSuggestion, setRerouteSuggestion] = useState<ApiNavigationUpdate["rerouteSuggestion"]>(
    initialSession.rerouteSuggestion,
  );
  const [busy, setBusy] = useState(false);
  const simulatingRef = useRef(false);
  const latestSampleRef = useRef<ApiLocationSample>({
    coordinate: { latitude: origin.lat, longitude: origin.lng },
    recordedAt: initialSession.updatedAt,
    accuracyM: 10,
  });

  const applyUpdate = (update: ApiNavigationUpdate) => {
    setSession((current) => ({
      ...current,
      status: update.status,
      routeRevision: update.routeRevision,
      updatedAt: update.updatedAt,
      nextInstruction: update.nextInstruction,
      rerouteSuggestion: update.rerouteSuggestion,
    }));
    setRerouteSuggestion(update.rerouteSuggestion);
  };

  const showApiError = (error: unknown) => {
    const message =
      error instanceof ApiClientError ? `${error.message} (${error.code})` : "안내 요청을 처리하지 못했습니다.";
    showToast(message);
  };

  const sendPosition = async (sample: ApiLocationSample) => {
    latestSampleRef.current = sample;
    const update = await api.sendPosition(session.sessionId, sample);
    applyUpdate(update);
    setGpsPulse(true);
    setGpsIndicator(`실시간 위치 확인 (오차 ${sample.accuracyM.toFixed(1)}m) | 좌표 비저장`);
    window.setTimeout(() => setGpsPulse(false), 800);
    return update;
  };

  useEffect(() => {
    if (!navigator.geolocation) {
      setGpsIndicator("브라우저 위치 기능을 사용할 수 없습니다.");
      return;
    }

    const transmit = () => {
      if (simulatingRef.current) return;
      navigator.geolocation.getCurrentPosition(
        (position) => {
          void sendPosition({
            coordinate: { latitude: position.coords.latitude, longitude: position.coords.longitude },
            recordedAt: new Date(position.timestamp || Date.now()).toISOString(),
            accuracyM: position.coords.accuracy,
          }).catch(showApiError);
        },
        () => setGpsIndicator("위치 권한이 없어 수동 보정 기능을 사용합니다."),
        { enableHighAccuracy: true, maximumAge: 4000, timeout: 4000 },
      );
    };

    const intervalId = window.setInterval(transmit, 5000);
    return () => window.clearInterval(intervalId);
  }, [session.sessionId]);

  const applyReroutedSession = (nextSession: ApiNavigationSession) => {
    const nextRoute = mapRouteFromApi(nextSession.route);
    setSession(nextSession);
    setRoute(nextRoute);
    setNavIndex(0);
    setRerouteSuggestion(null);
    onRouteChange(nextSession, nextRoute);
    showToast("새 경로로 안내를 이어갑니다.");
  };

  const reroute = async (reason: ApiRerouteReason, station?: Place) => {
    setBusy(true);
    try {
      const nextSession = await api.rerouteNavigation(session.sessionId, {
        reason,
        ...(station
          ? { currentStation: mapPlaceToApi(station) }
          : { currentLocation: latestSampleRef.current }),
      });
      applyReroutedSession(nextSession);
    } catch (error) {
      showApiError(error);
    } finally {
      setBusy(false);
    }
  };

  const handleNextStep = async () => {
    if (navIndex + 1 >= route.segments.length) {
      setBusy(true);
      try {
        await onFinish(session.sessionId);
      } catch (error) {
        showApiError(error);
        setBusy(false);
      }
      return;
    }
    setNavIndex((index) => index + 1);
  };

  const handleMissedTransit = async () => {
    const station = currentStation || route.stationOptions[0];
    await reroute("MISSED_TRANSIT", station);
  };

  const handleStationSnap = async (station: Place) => {
    setCurrentStation(station);
    setGpsIndicator(`현재 위치를 ${station.name}으로 맞췄습니다`);
    await reroute("USER_REQUEST", station);
  };

  const triggerMockDeviation = async () => {
    if (busy) return;
    setBusy(true);
    simulatingRef.current = true;
    try {
      const previousTime = new Date(latestSampleRef.current.recordedAt).getTime();
      const firstTime = Math.max(Date.now(), previousTime + 5000);
      const coordinate = createDemoOffRouteCoordinate(route.mapPoints, origin);
      const first = await sendPosition({ coordinate, recordedAt: new Date(firstTime).toISOString(), accuracyM: 5 });
      setGpsIndicator("경로 이탈 감지 | 새 경로 확인 중");
      if (first.status !== "REROUTE_SUGGESTED") {
        await delay(5000);
        const second = await sendPosition({
          coordinate,
          recordedAt: new Date(firstTime + 5000).toISOString(),
          accuracyM: 5,
        });
        if (second.status === "REROUTE_SUGGESTED") {
          showToast("경로 이탈이 감지되어 재탐색을 제안했습니다.");
        }
      }
    } catch (error) {
      showApiError(error);
    } finally {
      simulatingRef.current = false;
      setBusy(false);
    }
  };

  const navSteps = route.segments;
  const currentStep = navSteps[navIndex];

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-white" id="view-navigation-screen">
      {/* Compact Live Header */}
      <div className="bg-[#111827] text-white px-5 py-3 flex justify-between items-center shrink-0">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-[#10B981]" />
          <span className="text-[13px] font-bold text-[#34D399]">실시간 안내 중</span>
        </div>
        <div className="text-[13px] font-semibold text-[#9CA3AF]">
          예상 소요 <b className="text-white text-[15px] ml-1">{route.personal}분</b>
        </div>
      </div>

      {/* Live Map Stage */}
      <div className="h-[210px] relative shrink-0">
        <KakaoMap
          center={origin}
          level={4}
          markers={[
            {
              lat: latestSampleRef.current.coordinate.latitude,
              lng: latestSampleRef.current.coordinate.longitude,
              type: "you",
            },
            { lat: destination.lat, lng: destination.lng, title: destination.name, type: "dest" },
            ...route.facilityMarkers.map((facility) => ({
              lat: facility.lat,
              lng: facility.lng,
              title: `${facility.station} 승강기 ${facility.count}대`,
              type: "elevator" as const,
            })),
          ]}
          routePath={route.mapPoints}
          routeSegments={route.mapSegments}
        />

        <button
          type="button"
          onClick={() => void triggerMockDeviation()}
          disabled={busy}
          className="absolute top-3 right-3 bg-white/95 backdrop-blur px-3 py-1.5 rounded-full shadow-[0_2px_10px_rgba(15,23,42,0.14)] text-[#374151] text-[12px] font-semibold hover:bg-white disabled:opacity-50 z-10 flex items-center gap-1 cursor-pointer"
        >
          <Layers className="w-3.5 h-3.5 text-[#1D4ED8]" />
          이탈 체험
        </button>

        <div className="absolute bottom-3 left-3.5 right-3.5 bg-[#111827]/85 backdrop-blur px-3 py-1.5 rounded-[10px] text-[11.5px] font-medium text-[#E5E7EB] z-10 flex items-center justify-between">
          <span className="flex items-center gap-1.5 truncate">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                gpsPulse ? "bg-[#F59E0B] scale-125" : "bg-[#10B981]"
              } transition-all`}
            />
            <span className="truncate">{gpsIndicator}</span>
          </span>
          <span className="text-[#93C5FD] font-semibold ml-2 shrink-0">GPS 5s</span>
        </div>
      </div>

      {/* Turn-by-turn Current Instruction */}
      <div className="bg-[#1D4ED8] text-white px-5 py-4 shrink-0">
        <div className="flex justify-between items-start gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[11.5px] font-semibold text-white/80">
              <span>
                구간 {navIndex + 1} / {navSteps.length}
              </span>
              {currentStep && (
                <span className="inline-flex items-center gap-1 bg-white/15 px-1.5 py-0.5 rounded-[5px] text-white">
                  {React.createElement(MODE_META[currentStep.mode].Icon, { className: "w-3 h-3" })}
                  {MODE_META[currentStep.mode].label}
                </span>
              )}
            </div>
            <h3 className="text-[17px] font-bold tracking-[-0.02em] mt-1 leading-snug">
              {currentStep?.title || "목적지에 거의 도착했습니다."}
            </h3>
          </div>
          {currentStep?.time && (
            <span className="text-[19px] font-extrabold text-white shrink-0">{currentStep.time}</span>
          )}
        </div>
        {currentStep?.desc && <p className="text-[13.5px] text-white/90 mt-1 leading-[1.45]">{currentStep.desc}</p>}
      </div>

      {rerouteSuggestion && (
        <div className="bg-[#FFFBF0] border-b border-[#FEF3C7] px-4.5 py-3 shrink-0 flex items-start gap-2.5">
          <AlertTriangle className="w-4.5 h-4.5 text-[#D97706] shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <h4 className="text-[13px] font-bold text-[#92400E]">경로 이탈이 감지되었어요</h4>
            <p className="text-[12.5px] text-[#78350F] mt-0.5">{rerouteSuggestion.message}</p>
            <div className="flex gap-2 mt-2">
              <button
                type="button"
                onClick={() => void reroute(rerouteSuggestion.reason)}
                disabled={busy}
                className="bg-[#D97706] hover:bg-[#B45309] text-white text-[12px] font-semibold py-1.5 px-3 rounded-[8px] cursor-pointer disabled:opacity-50"
              >
                새 경로 재탐색
              </button>
              <button
                type="button"
                onClick={() => setRerouteSuggestion(null)}
                className="text-[#92400E] text-[12px] font-semibold py-1.5 px-2.5 hover:bg-[#FEF3C7] rounded-[8px] cursor-pointer"
              >
                유지
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Underground Station Snap Bar */}
      {route.stationOptions.length > 0 && (
        <div className="bg-[#F8FAFC] border-b border-[#F1F3F5] px-4.5 py-2.5 shrink-0 flex items-center justify-between gap-2">
          <span className="text-[12px] font-semibold text-[#4B5563] flex items-center gap-1 shrink-0">
            <MapPin className="w-3.5 h-3.5 text-[#1D4ED8]" />
            지하 위치 보정
          </span>
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
            {route.stationOptions.map((station) => (
              <button
                type="button"
                key={station.id}
                onClick={() => void handleStationSnap(station)}
                disabled={busy}
                className={`text-[11.5px] font-semibold px-2.5 py-1 rounded-full border shrink-0 cursor-pointer disabled:opacity-50 ${
                  currentStation?.id === station.id
                    ? "bg-[#1D4ED8] text-white border-[#1D4ED8]"
                    : "bg-white text-[#374151] border-[#E5E8EB] hover:border-[#1D4ED8]"
                }`}
              >
                {station.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Step List */}
      <div className="flex-1 overflow-y-auto px-4.5 py-2 divide-y divide-[#F1F3F5] custom-scrollbar">
        {navSteps.map((step, idx) => {
          const isCompleted = idx < navIndex;
          const isActive = idx === navIndex;
          const meta = MODE_META[step.mode];
          const StepIcon = meta.Icon;
          return (
            <div
              key={step.legId || idx}
              className={`flex items-center gap-3 py-3 ${isCompleted ? "opacity-45" : ""}`}
            >
              <span
                className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                  isCompleted ? "bg-[#1D4ED8] text-white" : isActive ? "bg-[#EFF6FF] text-[#1D4ED8]" : meta.chip
                }`}
              >
                {isCompleted ? <Check className="w-3.5 h-3.5" /> : <StepIcon className="w-3.5 h-3.5" />}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className={`font-semibold px-1.5 py-0.5 rounded-[5px] text-[10.5px] shrink-0 ${meta.chip}`}>
                    {meta.label}
                  </span>
                  <h4 className={`text-[13.5px] truncate ${isActive ? "font-bold text-[#1D4ED8]" : "font-semibold text-[#111827]"}`}>
                    {step.title}
                  </h4>
                </div>
                <p className="text-[12px] text-[#6B7280] truncate mt-0.5">{step.desc}</p>
              </div>
              {step.facilityStatus === "UNKNOWN" && (
                <span className="bg-[#FEF3C7] text-[#B45309] font-semibold px-1.5 py-0.5 rounded-[5px] text-[10.5px] shrink-0">
                  UNKNOWN
                </span>
              )}
            </div>
          );
        })}
      </div>

      {/* Bottom Action Bar */}
      <div className="px-4.5 py-3 bg-white border-t border-[#F1F3F5] shrink-0 flex gap-2">
        {(currentStep?.mode === "bus" || currentStep?.mode === "subway") && (
          <button
            type="button"
            onClick={() => void handleMissedTransit()}
            disabled={busy}
            className="h-[48px] px-3.5 bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#DC2626] font-semibold rounded-[12px] text-[13px] shrink-0 cursor-pointer disabled:opacity-50"
          >
            놓쳤어요
          </button>
        )}
        <button
          type="button"
          onClick={() => void handleNextStep()}
          disabled={busy}
          className="flex-1 h-[48px] bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-semibold rounded-[12px] text-[15px] flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
        >
          <span>{navIndex + 1 === navSteps.length ? "도착 완료" : "다음 구간"}</span>
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
