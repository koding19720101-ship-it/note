import React, { useState } from 'react';
import { Gamepad2, CheckCircle2, AlertCircle, Loader2, X } from 'lucide-react';
import { GoogleAuthProvider, signInWithGoogleResult } from '../firebase';

interface AuthBridgePageProps {
  sessionId: string;
}

export const AuthBridgePage: React.FC<AuthBridgePageProps> = ({ sessionId }) => {
  const [status, setStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isValidSession = /^[a-zA-Z0-9_-]{32,128}$/.test(sessionId);

  const handleBridgeLogin = async () => {
    if (!isValidSession) {
      setStatus('error');
      setErrorMessage('유효하지 않은 로그인 세션입니다. 미리보기 창에서 다시 시도해 주세요.');
      return;
    }

    const loginPromise = signInWithGoogleResult();
    setStatus('loading');
    setErrorMessage(null);

    try {
      const result = await loginPromise;
      const cred = GoogleAuthProvider.credentialFromResult(result);
      const idToken = cred?.idToken;
      const accessToken = cred?.accessToken;

      if (!idToken && !accessToken) {
        throw new Error('Google 인증 토큰을 가져오지 못했습니다.');
      }

      let deliveredViaOpener = false;
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(
            {
              type: 'FIREBASE_AUTH_BRIDGE',
              sessionId,
              idToken,
              accessToken,
            },
            window.location.origin
          );
          deliveredViaOpener = true;
        }
      } catch {
        // Ignore cross-window access restriction and fall back to same-origin bridge endpoint
      }

      if (!deliveredViaOpener) {
        const res = await fetch('/api/auth/bridge/complete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId, idToken, accessToken }),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data?.error || '미리보기 창으로 로그인 정보를 전달하지 못했습니다.');
        }
      } else {
        // Also complete on server silently in case opener message listener wasn't attached yet
        fetch('/api/auth/bridge/complete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId, idToken, accessToken }),
        }).catch(() => {});
      }

      setUserEmail(result.user.email);
      setStatus('success');

      setTimeout(() => {
        try {
          window.close();
        } catch {
          // Ignore if browser prevents script-closing a user-opened tab
        }
      }, 900);
    } catch (err: any) {
      if (err?.code === 'auth/popup-closed-by-user') {
        setStatus('idle');
        return;
      }
      setStatus('error');
      setErrorMessage(err?.message || '구글 로그인 중 오류가 발생했습니다.');
    }
  };

  return (
    <div className="min-h-screen w-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4 font-sans">
      <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl p-6 space-y-5">
        <div className="flex items-center gap-3 border-b border-slate-800 pb-4">
          <div className="p-2.5 bg-gradient-to-tr from-indigo-600 to-violet-500 rounded-xl shadow-md text-white">
            <Gamepad2 className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-base font-bold text-white">게임 기획 노트 — Google 로그인</h1>
            <p className="text-xs text-slate-400">미리보기 화면 계정 연동</p>
          </div>
        </div>

        {status === 'success' ? (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-emerald-950/60 border border-emerald-700/60 flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-400 flex-shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-sm font-bold text-emerald-200">로그인이 완료되었습니다!</p>
                {userEmail && (
                  <p className="text-xs text-emerald-300/90 font-medium">{userEmail}</p>
                )}
                <p className="text-xs text-slate-300 leading-relaxed pt-1">
                  미리보기 탭으로 돌아가시면 자동으로 로그인되어 클라우드 저장이 활성화됩니다. 이 탭은 닫으셔도 됩니다.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                try {
                  window.close();
                } catch {}
              }}
              className="w-full py-2.5 px-4 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-xl border border-slate-700 flex items-center justify-center gap-1.5 transition-colors"
            >
              <X className="w-4 h-4" />
              <span>이 탭 닫기</span>
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-xs text-slate-300 leading-relaxed">
              미리보기 창에서는 브라우저 보안 정책상 로그인 팝업이 제한됩니다. 아래 버튼을 눌러 구글 계정을 선택하면, 원래 보시던 미리보기 창에 계정이 바로 연동됩니다.
            </p>

            {status === 'error' && errorMessage && (
              <div className="p-3 rounded-xl bg-rose-950/60 border border-rose-700/60 flex items-start gap-2.5 text-xs text-rose-200">
                <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}

            <button
              type="button"
              onClick={handleBridgeLogin}
              disabled={status === 'loading' || !isValidSession}
              id="bridge-google-login-btn"
              className="w-full py-3 px-4 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-semibold rounded-xl shadow-lg shadow-indigo-950/60 flex items-center justify-center gap-2.5 transition-all active:scale-[0.99]"
            >
              {status === 'loading' ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>구글 로그인 진행 중...</span>
                </>
              ) : (
                <>
                  <svg className="w-4 h-4 flex-shrink-0 bg-white rounded-full p-0.5" viewBox="0 0 24 24">
                    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
                  </svg>
                  <span>Google 계정으로 로그인 계속하기</span>
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
