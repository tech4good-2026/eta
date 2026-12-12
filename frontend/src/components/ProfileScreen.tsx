import React, { useEffect, useState } from "react";
import { UserProfile, CHAR_OPTIONS, DEVICE_OPTIONS } from "../types";

interface ProfileScreenProps {
  email: string;
  initialProfile: UserProfile;
  isEditMode?: boolean;
  onComplete: (updatedProfile: UserProfile) => Promise<void> | void;
  onCancel?: () => void;
  onDeleteAccount?: () => void;
  showToast: (msg: string) => void;
}

const DEVICE_META: Record<string, { icon: string; desc: string }> = {
  MANUAL_WHEELCHAIR: { icon: "accessible", desc: "경사와 턱낮춤 우선 반영" },
  POWER_WHEELCHAIR: { icon: "accessible_forward", desc: "승강기와 저상버스 필수" },
  STROLLER: { icon: "stroller", desc: "계단 없는 넓은 보도" },
  WALKER: { icon: "assist_walker", desc: "평탄한 노면 우선 안내" },
  CANE: { icon: "elderly", desc: "여유 있는 환승 시간" },
  CRUTCHES: { icon: "elderly", desc: "계단과 급경사 우회" },
  NONE: { icon: "directions_walk", desc: "이동 속도만 맞춤 반영" },
};

const CHAR_DESC: Record<string, string> = {
  PREGNANT: "계단과 환승 부담 최소화",
  SENIOR: "여유 있는 보행 템포 반영",
  MOBILITY_IMPAIRED: "승강기와 턱낮춤 동선 우선",
  TEMPORARILY_INJURED: "계단과 언덕 구간 회피",
  CAREGIVER_WITH_CHILD: "넓은 보도와 승강기 우선",
  OTHER: "개인 보행 속도 중심 계산",
};

interface SwitchRowProps {
  title: string;
  requiredTag?: boolean;
  desc: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}

function SwitchRow({ title, requiredTag, desc, checked, onChange }: SwitchRowProps) {
  return (
    <label className="py-4 border-b border-[#F1F3F5] last:border-b-0 flex items-center justify-between gap-4 cursor-pointer">
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <span className="text-[15.5px] font-semibold text-[#111827] tracking-[-0.02em]">{title}</span>
          {requiredTag && (
            <span className="text-[11px] font-semibold text-[#1D4ED8] bg-[#EFF6FF] px-1.5 py-0.5 rounded-[5px]">
              필수
            </span>
          )}
        </div>
        <p className="mt-1 text-[13px] text-[#6B7280] leading-[1.4]">{desc}</p>
      </div>
      <span className="relative inline-flex shrink-0 items-center">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          className="sr-only"
        />
        <span
          className={`w-[51px] h-[31px] rounded-full p-[2px] flex items-center transition-colors ${
            checked ? "bg-[#1D4ED8] justify-end" : "bg-[#E5E7EB] justify-start"
          }`}
        >
          <span className="w-[27px] h-[27px] rounded-full bg-white shadow-[0_2px_5px_rgba(0,0,0,0.16)]" />
        </span>
      </span>
    </label>
  );
}

export function ProfileScreen({
  initialProfile,
  isEditMode = false,
  onComplete,
  onCancel,
  onDeleteAccount,
  showToast,
}: ProfileScreenProps) {
  const [step, setStep] = useState<number>(1);
  const [chars, setChars] = useState<string[]>(initialProfile.chars || []);
  const [devices, setDevices] = useState<string[]>(initialProfile.devices || []);
  const [avoidStairs, setAvoidStairs] = useState<boolean>(initialProfile.avoidStairs || false);
  const [elevatorRequired, setElevatorRequired] = useState<boolean>(initialProfile.elevatorRequired || false);
  const [lowFloorBusRequired, setLowFloorBusRequired] = useState<boolean>(initialProfile.lowFloorBusRequired || false);
  const [avoidSteepSlopes, setAvoidSteepSlopes] = useState<boolean>(initialProfile.avoidSteepSlopes || false);

  useEffect(() => {
    if (!isEditMode) {
      if (devices.includes("MANUAL_WHEELCHAIR") || devices.includes("POWER_WHEELCHAIR")) {
        setAvoidStairs(true);
        setElevatorRequired(true);
        setLowFloorBusRequired(true);
        setAvoidSteepSlopes(true);
      } else if (devices.includes("STROLLER")) {
        setAvoidStairs(true);
        setElevatorRequired(true);
        setLowFloorBusRequired(true);
      } else if (devices.includes("WALKER") || devices.includes("CANE") || devices.includes("CRUTCHES")) {
        setAvoidStairs(true);
        setAvoidSteepSlopes(true);
      }
    }
  }, [devices, isEditMode]);

  const toggleChar = (code: string) => {
    setChars((prev) => (prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]));
  };

  const toggleDevice = (code: string) => {
    if (code === "NONE") {
      setDevices(["NONE"]);
    } else {
      setDevices((prev) => {
        const filtered = prev.filter((d) => d !== "NONE");
        return filtered.includes(code) ? filtered.filter((d) => d !== code) : [...filtered, code];
      });
    }
  };

  const handleSave = async () => {
    if (chars.length === 0) {
      showToast("하나 이상의 이동 유형을 선택해 주세요.");
      setStep(1);
      return;
    }

    try {
      const updatedProfile: UserProfile = {
        ...initialProfile,
        chars,
        devices,
        avoidStairs,
        elevatorRequired,
        lowFloorBusRequired,
        avoidSteepSlopes,
      };
      await onComplete(updatedProfile);
      showToast(isEditMode ? "이동 프로필과 안전 조건이 저장되었습니다." : "맞춤 이동 프로필이 등록되었습니다.");
    } catch (e: any) {
      showToast(e.message || "프로필 저장 중 오류가 발생했습니다.");
    }
  };

  const handleNext = () => {
    if (step < 3) {
      setStep(step + 1);
    } else {
      void handleSave();
    }
  };

  const handleLogout = () => {
    if (confirm("로그아웃 하시겠습니까? 이 기기의 로그인 정보가 삭제됩니다.")) {
      showToast("로그아웃되었습니다.");
      if (onDeleteAccount) onDeleteAccount();
    }
  };

  const progressWidth = `${Math.round((step / 3) * 100)}%`;

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-white overflow-hidden" id="view-profile-screen">
      {/* Top Navigation & Thin Progress Bar */}
      <div className="h-[48px] px-4 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-1">
          {(isEditMode || step > 1) && (
            <button
              type="button"
              onClick={() => {
                if (step > 1) {
                  setStep(step - 1);
                } else if (isEditMode && onCancel) {
                  onCancel();
                }
              }}
              className="w-8 h-8 -ml-1 rounded-full flex items-center justify-center text-[#111827] hover:bg-[#F3F4F6] cursor-pointer"
              aria-label="이전"
            >
              <span className="ms" style={{ fontSize: 25 }}>
                chevron_left
              </span>
            </button>
          )}
          {isEditMode && <span className="text-[15px] font-bold text-[#111827]">이동 프로필 설정</span>}
        </div>

        <div className="flex items-center gap-3">
          <span className={`text-[13px] font-semibold ${step === 3 ? "text-[#1D4ED8]" : "text-[#6B7280]"}`}>
            {step} / 3
          </span>
          {isEditMode && (
            <button
              type="button"
              onClick={handleLogout}
              className="text-[12.5px] font-semibold text-[#6B7280] hover:text-[#111827] cursor-pointer"
            >
              로그아웃
            </button>
          )}
        </div>
      </div>

      <div className="h-[2px] w-full bg-[#EEF2F6] shrink-0">
        <div className="h-full bg-[#1D4ED8] transition-all duration-200" style={{ width: progressWidth }} />
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar">
        {step === 1 && (
          <div className="px-5 pt-6 pb-4">
            <h2 className="text-[22px] font-bold text-[#111827] leading-[1.34] tracking-[-0.03em]">
              해당하는 이동 유형을
              <br />
              선택해 주세요
            </h2>
            <p className="mt-2 text-[14px] text-[#6B7280] leading-[1.5]">
              복수 선택할 수 있어요. 선택한 조건에 맞춰 기준 보행 속도를 계산합니다.
            </p>

            <div className="mt-5 grid grid-cols-2 gap-2.5" id="profile-chars-container">
              {CHAR_OPTIONS.map((opt) => {
                const isSelected = chars.includes(opt.code);
                const cleanLabel = opt.label.replaceAll("·", " 및 ");
                return (
                  <button
                    type="button"
                    key={opt.code}
                    onClick={() => toggleChar(opt.code)}
                    className={`p-3.5 rounded-[14px] text-left transition-all cursor-pointer flex flex-col justify-between min-h-[92px] ${
                      isSelected
                        ? "bg-[#F4F8FF] border-[1.8px] border-[#1D4ED8]"
                        : "bg-white border-[1.4px] border-[#E5E8EB] hover:border-[#93C5FD]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className={`text-[14.5px] font-bold leading-snug tracking-[-0.02em] ${
                          isSelected ? "text-[#1E40AF]" : "text-[#111827]"
                        }`}
                      >
                        {cleanLabel}
                      </span>
                      {isSelected && (
                        <span className="w-5 h-5 rounded-full bg-[#1D4ED8] flex items-center justify-center shrink-0">
                          <span className="ms text-white" style={{ fontSize: 13 }}>
                            check
                          </span>
                        </span>
                      )}
                    </div>
                    <span className="mt-2 text-[12px] text-[#6B7280] leading-[1.35]">
                      {CHAR_DESC[opt.code] || "맞춤 이동 경로 적용"}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="px-5 pt-6 pb-4">
            <h2 className="text-[22px] font-bold text-[#111827] leading-[1.34] tracking-[-0.03em]">
              어떤 이동 보조기구를
              <br />
              주로 사용하시나요?
            </h2>
            <p className="mt-2 text-[14px] text-[#6B7280] leading-[1.5]">
              선택한 수단에 맞춰 계단 회피와 승강기 필수 조건을 자동으로 설정해 드려요.
            </p>

            <div className="mt-5 grid grid-cols-2 gap-2.5" id="profile-devices-container">
              {DEVICE_OPTIONS.map((opt) => {
                const isSelected = devices.includes(opt.code);
                const meta = DEVICE_META[opt.code] || { icon: "directions_walk", desc: "맞춤 경로 적용" };
                return (
                  <button
                    type="button"
                    key={opt.code}
                    onClick={() => toggleDevice(opt.code)}
                    className={`p-3.5 rounded-[14px] text-left transition-all cursor-pointer flex flex-col ${
                      isSelected
                        ? "bg-[#F4F8FF] border-[1.8px] border-[#1D4ED8]"
                        : "bg-white border-[1.4px] border-[#E5E8EB] hover:border-[#93C5FD]"
                    }`}
                  >
                    <div className="flex items-start justify-between mb-3">
                      <span
                        className={`w-9 h-9 rounded-[10px] flex items-center justify-center ${
                          isSelected ? "bg-[#1D4ED8] text-white" : "bg-[#F3F4F6] text-[#374151]"
                        }`}
                      >
                        <span className="ms" style={{ fontSize: 21 }}>
                          {meta.icon}
                        </span>
                      </span>
                      {isSelected && (
                        <span className="w-5 h-5 rounded-full bg-[#1D4ED8] flex items-center justify-center">
                          <span className="ms text-white" style={{ fontSize: 13 }}>
                            check
                          </span>
                        </span>
                      )}
                    </div>
                    <span
                      className={`text-[14.5px] font-bold tracking-[-0.02em] ${
                        isSelected ? "text-[#1E40AF]" : "text-[#111827]"
                      }`}
                    >
                      {opt.label}
                    </span>
                    <span className="mt-0.5 text-[11.5px] text-[#6B7280] leading-[1.35]">{meta.desc}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {step === 3 && (
          <div>
            <div className="px-5 pt-6 pb-5">
              <h2 className="text-[22px] font-bold text-[#111827] leading-[1.34] tracking-[-0.03em]">
                안전 이동 조건을
                <br />
                확인해 주세요
              </h2>
              <p className="mt-2 text-[14px] text-[#6B7280] leading-[1.5]">
                필수 조건을 만족하는 경로를 먼저 보여드려요.
              </p>
            </div>

            <div className="h-2 bg-[#F2F4F6]" />

            <div className="px-5">
              <SwitchRow
                title="계단 없는 경로 우선"
                requiredTag
                desc="도보 이동 시 계단이 없는 우회길을 우선 안내해요"
                checked={avoidStairs}
                onChange={setAvoidStairs}
              />
              <SwitchRow
                title="지하철 엘리베이터 필수"
                requiredTag
                desc="환승과 출입 시 승강기가 있는 동선으로 연결해요"
                checked={elevatorRequired}
                onChange={setElevatorRequired}
              />
              <SwitchRow
                title="저상버스 우선 탑승"
                desc="슬로프 탑승 가능한 저상버스 배차를 반영해요"
                checked={lowFloorBusRequired}
                onChange={setLowFloorBusRequired}
              />
              <SwitchRow
                title="급경사 구간 회피"
                desc="경사 4도 초과 언덕 구간을 우선 피해요"
                checked={avoidSteepSlopes}
                onChange={setAvoidSteepSlopes}
              />
            </div>

            <div className="h-2 bg-[#F2F4F6]" />

            <div className="p-5">
              <div className="bg-[#FFFBF0] rounded-[14px] p-4 flex items-start gap-2.5">
                <span className="ms ms-fill text-[#D97706] shrink-0 mt-0.5" style={{ fontSize: 20 }}>
                  info
                </span>
                <div>
                  <p className="text-[13.5px] font-bold text-[#92400E] leading-[1.4]">
                    승강기 정보가 확인되지 않은 구간은 따로 표시해요
                  </p>
                  <p className="mt-1 text-[12.5px] text-[#78350F]/90 leading-[1.52]">
                    점검 중이거나 실시간 정보가 없는 시설은 현장 확인 필요 상태로 구분해 계단 앞 우회를 줄여드려요.
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Pinned Bottom CTA */}
      <div className="px-5 py-3.5 bg-white border-t border-[#F1F3F5] shrink-0">
        <button
          type="button"
          onClick={handleNext}
          disabled={step === 1 && chars.length === 0}
          className="w-full h-[52px] bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:bg-[#CBD5E1] text-white rounded-[13px] font-semibold text-[15.5px] tracking-[-0.02em] active:scale-[0.99] transition-all cursor-pointer"
        >
          {step === 3 ? (isEditMode ? "조건 저장하고 지도 보기" : "조건 저장하고 시작하기") : "다음으로"}
        </button>
      </div>
    </div>
  );
}
