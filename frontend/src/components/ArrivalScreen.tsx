import React from "react";
import type { ApiNavigationCompletion } from "../api/types";
import type { RouteInfo } from "../types";

interface ArrivalScreenProps {
  route: RouteInfo;
  previousSpeed: number;
  completion: ApiNavigationCompletion;
  savedReportCount?: number;
  onHome: () => void;
  onLogout: () => void;
}

export function ArrivalScreen({
  route,
  previousSpeed,
  completion,
  savedReportCount,
  onHome,
  onLogout,
}: ArrivalScreenProps) {
  const speed = completion.walkingSpeed.walkingSpeedMps;
  const samples = completion.walkingSpeed.walkingSpeedSampleCount;
  const baseSpeed = completion.walkingSpeed.baseSpeedMps;
  const maxSpeed = completion.walkingSpeed.maxSpeedMps;
  const speedBarPct = Math.max(12, Math.min(96, Math.round(((speed - 0.4) / 1.1) * 100)));

  return (
    <div
      className="flex-1 min-h-0 flex flex-col justify-between bg-white overflow-y-auto custom-scrollbar"
      id="view-arrival-screen"
    >
      <div>
        {/* Typographic Arrival Hero (TMAP / Toss pattern — zero giant checkmark circle) */}
        <div className="px-5 pt-7 pb-6">
          <div className="inline-flex items-center gap-1.5 text-[13px] font-bold text-[#059669]">
            <span className="ms ms-fill text-[#059669]" style={{ fontSize: 18 }}>
              check_circle
            </span>
            <span>안내 완료</span>
          </div>
          <h1 className="mt-2 text-[23px] font-extrabold text-[#111827] tracking-[-0.03em] leading-[1.3]">
            목적지에 안전하게 도착했어요
          </h1>
          <p className="mt-1.5 text-[13.5px] text-[#6B7280] leading-[1.5]">
            계단 없는 배리어프리 동선으로 이동을 마쳤습니다.
          </p>

          {/* 3-Column Hairline Stats Strip */}
          <div className="mt-6 pt-4 border-t border-[#F1F3F5] grid grid-cols-3">
            <div className="text-center border-r border-[#EEF2F6]">
              <span className="block text-[12px] text-[#8B95A1] font-medium">실제 소요</span>
              <b className="block mt-1 text-[18px] font-extrabold text-[#1D4ED8] tracking-[-0.02em]">
                {route.personal}분
              </b>
            </div>
            <div className="text-center border-r border-[#EEF2F6]">
              <span className="block text-[12px] text-[#8B95A1] font-medium">환승 횟수</span>
              <b className="block mt-1 text-[18px] font-extrabold text-[#111827] tracking-[-0.02em]">
                {route.transfers}회
              </b>
            </div>
            <div className="text-center">
              <span className="block text-[12px] text-[#8B95A1] font-medium">이용 요금</span>
              <b className="block mt-1 text-[18px] font-extrabold text-[#111827] tracking-[-0.02em]">
                {route.fare > 0 ? `${route.fare.toLocaleString()}원` : "0원"}
              </b>
            </div>
          </div>
        </div>

        <div className="h-2 bg-[#F2F4F6]" />

        {/* Speed Calibration Section */}
        <div className="px-5 py-6">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[16px] font-bold text-[#111827] tracking-[-0.02em]">
              {completion.walkingSpeedUpdated ? "이동 속도가 자동 보정되었어요" : "기존 이동 속도를 유지했어요"}
            </h2>
            <span className="text-[11px] font-bold text-[#047857] bg-[#ECFDF5] px-2 py-1 rounded-[6px] shrink-0">
              {completion.walkingSpeedUpdated ? "프로필 반영됨" : "표본 대기"}
            </span>
          </div>
          <p className="mt-1.5 text-[13px] text-[#6B7280] leading-[1.5]">
            {completion.walkingSpeedUpdated
              ? `이번 이동의 유효 보행 구간 ${samples}개를 반영해 다음 경로의 예상 시간을 더 정확하게 맞춰요.`
              : "이번 이동에는 유효한 보행 속도 표본이 부족해 기존 기준 속도를 유지했어요."}
          </p>

          <div className="mt-4 bg-[#F8FAFC] border border-[#EEF2F6] rounded-[14px] p-4">
            <div className="flex items-center justify-between">
              <div>
                <span className="block text-[11.5px] text-[#8B95A1] font-medium">기존 속도</span>
                <span className="block mt-0.5 text-[19px] font-bold text-[#6B7280]">{previousSpeed} m/s</span>
              </div>
              <span className="ms text-[#9CA3AF]" style={{ fontSize: 22 }}>
                arrow_forward
              </span>
              <div className="text-right">
                <span className="block text-[11.5px] text-[#1D4ED8] font-semibold">보정된 속도</span>
                <span className="block mt-0.5 text-[21px] font-extrabold text-[#1D4ED8]">{speed} m/s</span>
              </div>
            </div>

            <div className="mt-3.5">
              <div className="h-[6px] rounded-full bg-[#E5E7EB] overflow-hidden">
                <div className="h-full rounded-full bg-[#1D4ED8]" style={{ width: `${speedBarPct}%` }} />
              </div>
              <div className="mt-2 flex items-center justify-between text-[11.5px] text-[#6B7280]">
                <span>유효 보행 표본 {samples}회</span>
                <span className="text-[#1D4ED8] font-semibold">학습형 속도 적용 중</span>
              </div>
            </div>
          </div>

          {baseSpeed != null && maxSpeed != null && (
            <div className="mt-3 grid grid-cols-2 gap-2 text-[12.5px]">
              <div className="bg-[#F8FAFC] border border-[#EEF2F6] rounded-[11px] px-3.5 py-2.5 flex items-center justify-between">
                <span className="text-[#6B7280]">센서 기본속도</span>
                <b className="text-[#111827]">{baseSpeed} m/s</b>
              </div>
              <div className="bg-[#F8FAFC] border border-[#EEF2F6] rounded-[11px] px-3.5 py-2.5 flex items-center justify-between">
                <span className="text-[#6B7280]">센서 최고속도</span>
                <b className="text-[#1D4ED8]">{maxSpeed} m/s</b>
              </div>
            </div>
          )}

          {savedReportCount != null && savedReportCount > 0 && (
            <div className="mt-3 text-[12.5px] font-semibold text-[#047857] flex items-center gap-1.5">
              <span className="ms ms-fill text-[#059669]" style={{ fontSize: 16 }}>
                check_circle
              </span>
              <span>걸음 데이터가 이 기기에 저장되었습니다 (누적 {savedReportCount}회)</span>
            </div>
          )}

          <div className="mt-3.5 flex items-center gap-1.5 text-[12px] text-[#6B7280]">
            <span className="ms text-[#059669]" style={{ fontSize: 16 }}>
              verified_user
            </span>
            <span>원본 GPS 경로는 저장하지 않고 평균 속도만 갱신해요</span>
          </div>
        </div>
      </div>

      {/* Bottom CTA Area */}
      <div className="px-5 pt-3 pb-5 bg-white border-t border-[#F1F3F5] space-y-2 shrink-0">
        <button
          type="button"
          onClick={onHome}
          className="w-full h-[50px] bg-[#1D4ED8] hover:bg-[#1E40AF] text-white rounded-[13px] font-semibold text-[15.5px] active:scale-[0.99] transition-all cursor-pointer"
        >
          지도로 돌아가기
        </button>
        <button
          type="button"
          onClick={onLogout}
          className="w-full h-[40px] text-[#4B5563] hover:text-[#111827] font-semibold text-[13.5px] cursor-pointer"
        >
          로그아웃 후 종료
        </button>
      </div>
    </div>
  );
}
