import React, { useEffect, useRef, useState } from "react";
import { isKakaoSdkReady, KAKAO_SDK_TIMEOUT_MS, shouldStopWaitingForKakao } from "../services/kakaoSdk";

interface MapMarker {
  lat: number;
  lng: number;
  title?: string;
  type?: "you" | "origin" | "dest" | "elevator";
}

type RouteMode = "walk" | "bus" | "subway" | "taxi";

interface RouteSegmentPath {
  mode: RouteMode;
  points: { lat: number; lng: number }[];
}

// Naver Map / KakaoMap transit palette with crisp white outer casing
const LINE_META: Record<RouteMode, { color: string; style: string; weight: number }> = {
  walk: { color: "#6B7280", style: "shortdash", weight: 4 },
  bus: { color: "#386DE8", style: "solid", weight: 5 },
  subway: { color: "#0052A4", style: "solid", weight: 5 },
  taxi: { color: "#111827", style: "solid", weight: 5 },
};

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

interface KakaoMapProps {
  center: { lat: number; lng: number };
  level?: number;
  markers?: MapMarker[];
  routePath?: { lat: number; lng: number }[];
  routeSegments?: RouteSegmentPath[];
  height?: string;
}

declare global {
  interface Window {
    kakao: any;
  }
}

export function KakaoMap({
  center,
  level = 4,
  markers = [],
  routePath = [],
  routeSegments = [],
  height = "100%",
}: KakaoMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const overlayListRef = useRef<any[]>([]);
  const polylinesRef = useRef<any[]>([]);
  const [isMapApiReady, setIsMapApiReady] = useState(false);
  const [mapLoadFailed, setMapLoadFailed] = useState(false);

  useEffect(() => {
    let active = true;
    const startedAt = Date.now();
    const failTimer = window.setTimeout(() => {
      if (active && shouldStopWaitingForKakao(startedAt, Date.now())) setMapLoadFailed(true);
    }, KAKAO_SDK_TIMEOUT_MS);
    const markReady = () => {
      if (!active) return;
      window.clearTimeout(failTimer);
      setMapLoadFailed(false);
      setIsMapApiReady(true);
    };
    const checkKakao = () => {
      if (!active) return;
      if (window.kakao?.maps) {
        if (isKakaoSdkReady(window.kakao)) {
          markReady();
        } else if (typeof window.kakao.maps.load === "function") {
          window.kakao.maps.load(markReady);
        }
      } else {
        window.setTimeout(checkKakao, 50);
      }
    };
    checkKakao();
    return () => {
      active = false;
      window.clearTimeout(failTimer);
    };
  }, []);

  useEffect(() => {
    if (!isMapApiReady || !containerRef.current) return;

    const { maps } = window.kakao;
    if (!maps || !maps.Map) return;

    if (!mapRef.current) {
      const options = {
        center: new maps.LatLng(center.lat, center.lng),
        level,
      };
      const map = new maps.Map(containerRef.current, options);
      mapRef.current = map;
      map.setZoomable(true);
    } else {
      const latlng = new maps.LatLng(center.lat, center.lng);
      mapRef.current.setCenter(latlng);
      mapRef.current.setLevel(level);
    }

    const map = mapRef.current;

    overlayListRef.current.forEach((overlay) => overlay.setMap(null));
    overlayListRef.current = [];

    polylinesRef.current.forEach((line) => line.setMap(null));
    polylinesRef.current = [];

    const bounds = new maps.LatLngBounds();
    let hasPins = false;

    markers.forEach((marker) => {
      const position = new maps.LatLng(marker.lat, marker.lng);
      bounds.extend(position);
      hasPins = true;

      const safeTitle = escapeHtml(marker.title || "");
      let contentHtml = "";
      let yAnchor = 1.0;

      if (marker.type === "you") {
        // Native iOS CoreLocation-style 16px cobalt GPS dot + translucent accuracy halo
        yAnchor = 0.5;
        contentHtml = `
          <div style="position:relative;width:44px;height:44px;display:flex;align-items:center;justify-content:center;pointer-events:none;user-select:none;">
            <span style="position:absolute;inset:0;border-radius:9999px;background:rgba(29,78,216,0.18);"></span>
            <span style="position:relative;width:16px;height:16px;border-radius:9999px;background:#1D4ED8;border:3px solid #FFFFFF;box-shadow:0 2px 6px rgba(29,78,216,0.45);"></span>
          </div>`;
      } else if (marker.type === "origin") {
        contentHtml = `
          <div style="display:flex;flex-direction:column;align-items:center;pointer-events:none;user-select:none;">
            <div style="background:#FFFFFF;color:#111827;font-size:11.5px;font-weight:700;padding:4px 9px;border-radius:14px;box-shadow:0 3px 10px rgba(15,23,42,0.16),0 0 0 1px rgba(15,23,42,0.06);white-space:nowrap;display:flex;align-items:center;gap:5px;margin-bottom:5px;">
              <span style="width:7px;height:7px;border-radius:9999px;background:#059669;display:inline-block;"></span>
              <span>${safeTitle || "출발"}</span>
            </div>
            <span style="width:14px;height:14px;border-radius:9999px;background:#059669;border:3px solid #FFFFFF;box-shadow:0 2px 6px rgba(5,150,105,0.4);"></span>
          </div>`;
      } else if (marker.type === "dest") {
        contentHtml = `
          <div style="display:flex;flex-direction:column;align-items:center;pointer-events:none;user-select:none;">
            <div style="background:#1D4ED8;color:#FFFFFF;font-size:11.5px;font-weight:700;padding:4px 10px;border-radius:14px;box-shadow:0 3px 12px rgba(29,78,216,0.34),0 0 0 2px #FFFFFF;white-space:nowrap;margin-bottom:5px;">
              ${safeTitle || "도착"}
            </div>
            <span style="width:14px;height:14px;border-radius:9999px;background:#1D4ED8;border:3px solid #FFFFFF;box-shadow:0 2px 6px rgba(29,78,216,0.45);"></span>
          </div>`;
      } else if (marker.type === "elevator") {
        contentHtml = `
          <div style="display:flex;flex-direction:column;align-items:center;pointer-events:none;user-select:none;">
            <div style="background:#0F766E;color:#FFFFFF;font-size:11px;font-weight:700;padding:4px 9px;border-radius:14px;box-shadow:0 3px 10px rgba(15,118,110,0.32),0 0 0 2px #FFFFFF;white-space:nowrap;display:flex;align-items:center;gap:4px;margin-bottom:4px;">
              <span style="font-size:10px;font-weight:800;background:rgba(255,255,255,0.2);padding:1px 4px;border-radius:4px;">EV</span>
              <span>${safeTitle || "승강기"}</span>
            </div>
            <span style="width:10px;height:10px;border-radius:9999px;background:#FFFFFF;border:2.5px solid #0F766E;"></span>
          </div>`;
      }

      const customOverlay = new maps.CustomOverlay({
        position,
        content: contentHtml,
        xAnchor: 0.5,
        yAnchor,
      });

      customOverlay.setMap(map);
      overlayListRef.current.push(customOverlay);
    });

    const drawLine = (
      points: { lat: number; lng: number }[],
      color: string,
      style: string,
      weight = 5,
    ) => {
      if (!points || points.length < 2) return;
      const linePath = points.map((pt) => {
        const pos = new maps.LatLng(pt.lat, pt.lng);
        bounds.extend(pos);
        hasPins = true;
        return pos;
      });
      // Outer crisp white casing (Naver Map / KakaoMap legibility over dense roads)
      const casing = new maps.Polyline({
        path: linePath,
        strokeWeight: weight + 3.5,
        strokeColor: "#FFFFFF",
        strokeOpacity: 0.95,
        strokeStyle: "solid",
      });
      casing.setMap(map);
      polylinesRef.current.push(casing);

      const polyline = new maps.Polyline({
        path: linePath,
        strokeWeight: weight,
        strokeColor: color,
        strokeOpacity: 0.95,
        strokeStyle: style,
      });
      polyline.setMap(map);
      polylinesRef.current.push(polyline);
    };

    if (routeSegments && routeSegments.length > 0) {
      routeSegments.forEach((segment) => {
        const meta = LINE_META[segment.mode];
        drawLine(segment.points, meta.color, meta.style, meta.weight);
      });
    } else if (routePath && routePath.length > 0) {
      drawLine(routePath, "#1D4ED8", "solid", 5);
    }

    if (hasPins && markers.length > 1) {
      map.setBounds(bounds);
    }
  }, [isMapApiReady, center, level, markers, routePath, routeSegments]);

  return (
    <div className="relative w-full overflow-hidden bg-[#F3F4F6]" style={{ height }}>
      {!isMapApiReady && (
        <div className="absolute inset-0 bg-[#F4F6F8] flex flex-col items-center justify-center gap-2 z-10 px-6 text-center">
          {mapLoadFailed ? (
            <>
              <div className="w-9 h-9 rounded-full bg-amber-50 text-amber-700 border border-amber-200 flex items-center justify-center">
                <span className="ms" style={{ fontSize: 20 }}>map</span>
              </div>
              <p className="text-[13px] text-[#374151] font-semibold">카카오 지도를 불러오지 못했습니다</p>
              <p className="text-[12px] text-[#8B95A1]">JavaScript 키와 허용 도메인을 확인해 주세요</p>
            </>
          ) : (
            <>
              <div className="w-7 h-7 border-[2.5px] border-[#1D4ED8] border-t-transparent rounded-full animate-spin" />
              <p className="text-[12.5px] text-[#6B7280] font-medium">지도를 불러오는 중입니다</p>
            </>
          )}
        </div>
      )}
      <div ref={containerRef} className="w-full h-full" id="kakao-map-container" />
    </div>
  );
}
