import React, { useState } from "react";
import { signInDemo, signUpDemo } from "../utils/demoSession";

interface AuthScreenProps {
  onAuthSuccess: (email: string) => Promise<void>;
  showToast: (msg: string) => void;
}

export function AuthScreen({ onAuthSuccess, showToast }: AuthScreenProps) {
  const [isLogin, setIsLogin] = useState<boolean>(true);
  const [email, setEmail] = useState<string>("");
  const [password, setPassword] = useState<string>("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!email.trim() || !password.trim()) {
      setErrorMsg("이메일과 비밀번호를 모두 입력해 주세요.");
      return;
    }

    if (!isLogin && password.length < 8) {
      setErrorMsg("비밀번호는 최소 8자 이상이어야 합니다.");
      return;
    }

    try {
      if (isLogin) {
        const session = signInDemo(email, password);
        showToast("로그인되었습니다. 이동 프로필을 불러오는 중입니다.");
        await onAuthSuccess(session.email);
      } else {
        const guidance = signUpDemo();
        showToast(guidance.message);
        setEmail("test@eta.com");
        setPassword("");
        setIsLogin(true);
      }
    } catch (err: any) {
      if (err.message.includes("INVALID_CREDENTIALS")) {
        setErrorMsg("이메일 또는 비밀번호가 올바르지 않습니다.");
      } else {
        setErrorMsg(err.message || "인증 오류가 발생했습니다.");
      }
    }
  };

  const fillDemoCredentials = () => {
    setIsLogin(true);
    setEmail("test@eta.com");
    setPassword("password123");
    setErrorMsg(null);
  };

  return (
    <div
      className="flex-1 min-h-0 flex flex-col justify-between bg-white px-5 py-7 overflow-y-auto custom-scrollbar"
      id="view-login-screen"
    >
      <div className="flex-1 flex flex-col justify-center">
        {/* Brand Lockup */}
        <div className="flex items-center gap-3 mb-6">
          <div className="w-11 h-11 rounded-[13px] bg-[#1D4ED8] flex items-center justify-center shadow-[0_6px_16px_rgba(29,78,216,0.24)]">
            <svg width="24" height="24" viewBox="0 0 40 40" fill="none">
              <path
                d="M20 5C12.82 5 7 10.82 7 18C7 26.8 18.2 35.1 19.3 35.9C19.72 36.2 20.28 36.2 20.7 35.9C21.8 35.1 33 26.8 33 18C33 10.82 27.18 5 20 5Z"
                fill="#FFFFFF"
                fillOpacity="0.18"
                stroke="#FFFFFF"
                strokeWidth="2.8"
              />
              <circle cx="20" cy="17.5" r="5.5" fill="#FFFFFF" />
            </svg>
          </div>
          <span className="text-[24px] font-extrabold tracking-[-0.04em] text-[#111827]">
            My <span className="text-[#1D4ED8]">ETA</span>
          </span>
        </div>

        <h1 className="text-[23px] font-bold leading-[1.34] tracking-[-0.03em] text-[#111827]">
          나의 이동 속도를 반영한
          <br />
          배리어프리 길찾기
        </h1>
        <p className="mt-2 text-[14px] leading-[1.52] text-[#6B7280] mb-7">
          휠체어, 유모차, 보행 속도에 맞춰 계단 없는 동선과 실제 도착 시간을 안내합니다.
        </p>

        {/* Clean Underline Mode Tabs */}
        <div className="flex border-b border-[#E5E8EB] mb-5">
          <button
            type="button"
            onClick={() => {
              setIsLogin(true);
              setErrorMsg(null);
            }}
            className={`flex-1 pb-2.5 text-[14px] font-bold transition-colors relative cursor-pointer ${
              isLogin ? "text-[#111827]" : "text-[#8B95A1]"
            }`}
          >
            로그인
            {isLogin && <span className="absolute left-4 right-4 -bottom-px h-[2.5px] bg-[#111827] rounded-full" />}
          </button>
          <button
            type="button"
            onClick={() => {
              setIsLogin(false);
              setErrorMsg(null);
            }}
            className={`flex-1 pb-2.5 text-[14px] font-bold transition-colors relative cursor-pointer ${
              !isLogin ? "text-[#111827]" : "text-[#8B95A1]"
            }`}
          >
            간편 가입
            {!isLogin && <span className="absolute left-4 right-4 -bottom-px h-[2.5px] bg-[#111827] rounded-full" />}
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-[12.5px] font-semibold text-[#4B5563] mb-1.5">이메일</label>
            <input
              type="email"
              placeholder="test@eta.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full h-[46px] text-[14.5px] px-3.5 bg-[#F3F4F6] border border-transparent focus:border-[#1D4ED8] focus:bg-white rounded-[12px] focus:outline-none text-[#111827] transition-colors"
            />
          </div>
          <div>
            <label className="block text-[12.5px] font-semibold text-[#4B5563] mb-1.5">
              비밀번호 {!isLogin && "(8자 이상)"}
            </label>
            <input
              type="password"
              placeholder="비밀번호 입력"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full h-[46px] text-[14.5px] px-3.5 bg-[#F3F4F6] border border-transparent focus:border-[#1D4ED8] focus:bg-white rounded-[12px] focus:outline-none text-[#111827] transition-colors"
            />
          </div>

          {errorMsg && (
            <div className="px-3.5 py-2.5 bg-[#FEF2F2] text-[#B91C1C] text-[13px] font-semibold rounded-[11px] flex items-start gap-2">
              <span className="ms ms-fill text-[#DC2626] shrink-0" style={{ fontSize: 18 }}>
                error
              </span>
              <span>{errorMsg}</span>
            </div>
          )}

          <button
            type="submit"
            className="w-full h-[52px] mt-1 bg-[#1D4ED8] hover:bg-[#1E40AF] text-white rounded-[13px] font-semibold text-[15.5px] tracking-[-0.02em] active:scale-[0.99] transition-all cursor-pointer"
          >
            {isLogin ? "시작하기" : "체험 계정 안내받기"}
          </button>
        </form>

        <button
          type="button"
          onClick={fillDemoCredentials}
          className="mt-4 w-full py-2.5 px-3 rounded-[11px] bg-[#F8FAFC] hover:bg-[#F1F5F9] border border-[#EEF2F6] flex items-center justify-between text-[12.5px] text-[#4B5563] cursor-pointer transition-colors"
        >
          <span>
            체험 계정 <b className="text-[#111827] font-semibold ml-1">test@eta.com</b> /{" "}
            <b className="text-[#111827] font-semibold">password123</b>
          </span>
          <span className="text-[#1D4ED8] font-semibold">자동 입력</span>
        </button>
      </div>

      <div className="pt-5 border-t border-[#F1F3F5] flex items-start gap-2 text-[12px] text-[#6B7280] leading-[1.5]">
        <span className="ms text-[#059669] shrink-0" style={{ fontSize: 17 }}>
          verified_user
        </span>
        <span>원본 GPS 경로는 저장하지 않고 평균 이동 속도 보정에만 활용합니다.</span>
      </div>
    </div>
  );
}
