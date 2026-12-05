import React, { useState, useEffect, useRef, useCallback } from 'react';
import { AppUser, CollaboratorCursor, CollaboratorProfile, Project } from '../types';
import {
  firebaseProjectId,
  signInWithGoogle,
  signInWithGoogleTokens,
  logoutUser,
} from '../firebase';
import { getCollaboratorColor } from '../utils/collaboration';
import {
  loginWithServerEmail,
  registerWithServerEmail,
  logoutServerUser,
} from '../utils/serverAuth';
import {
  Plus,
  Gamepad2,
  FolderKanban,
  Trash2,
  Edit3,
  Check,
  X,
  Search,
  Cloud,
  CloudOff,
  LogOut,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Copy,
  Loader2,
  Mail,
  Lock,
  User as UserIcon,
  UserPlus,
  Users
} from 'lucide-react';

const generateHexToken = (byteLength = 24): string => {
  const bytes = new Uint8Array(byteLength);
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < byteLength; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
};

const sha256Hex = async (input: string): Promise<string> => {
  const encoded = new TextEncoder().encode(input);
  const digest = await window.crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
};

interface SidebarProps {
  projects: Project[];
  activeProjectId: string | null;
  onSelectProject: (id: string) => void;
  onNewProject: () => void;
  onRenameProject: (id: string, newTitle: string) => void;
  onDeleteProject: (id: string) => void;
  user: AppUser | null;
  isSaving: boolean;
  isOpen: boolean;
  onToggleOpen: () => void;
  activeProject?: Project | null;
  activeCursors?: CollaboratorCursor[];
  onInviteCollaborator?: (email: string) => Promise<void>;
  onCancelInvite?: (email: string) => Promise<void>;
  onKickCollaborator?: (collaborator: CollaboratorProfile) => Promise<void>;
  onLeaveSharedProject?: () => Promise<void>;
}

export const Sidebar: React.FC<SidebarProps> = ({
  projects,
  activeProjectId,
  onSelectProject,
  onNewProject,
  onRenameProject,
  onDeleteProject,
  user,
  isSaving,
  isOpen,
  onToggleOpen,
  activeProject,
  activeCursors = [],
  onInviteCollaborator,
  onCancelInvite,
  onKickCollaborator,
  onLeaveSharedProject,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [collabEmailInput, setCollabEmailInput] = useState('');
  const [isInvitingCollab, setIsInvitingCollab] = useState(false);
  const [collabFeedback, setCollabFeedback] = useState<{
    type: 'error' | 'success';
    text: string;
  } | null>(null);
  const [busyUid, setBusyUid] = useState<string | null>(null);

  const filteredProjects = projects.filter(p => 
    p.title.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const handleStartRename = (e: React.MouseEvent, p: Project) => {
    e.stopPropagation();
    setEditingId(p.id);
    setEditingTitle(p.title);
  };

  const handleConfirmRename = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    if (editingTitle.trim()) {
      onRenameProject(id, editingTitle.trim());
    }
    setEditingId(null);
  };

  const handleCancelRename = (e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingId(null);
  };

  const handleDelete = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    if (projects.length <= 1) {
      alert('최소 하나의 게임 기획 노트는 유지되어야 합니다.');
      return;
    }
    if (confirm('이 게임 기획 노트를 삭제하시겠습니까?')) {
      onDeleteProject(id);
    }
  };

  const [authError, setAuthError] = useState<{
    code: string;
    message: string;
    host: string;
  } | null>(null);

  const [copiedUrl, setCopiedUrl] = useState(false);
  const [showEmailAuth, setShowEmailAuth] = useState(true);
  const [emailAuthMode, setEmailAuthMode] = useState<'login' | 'signup'>('login');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [emailAuthError, setEmailAuthError] = useState<string | null>(null);
  const [isEmailSubmitting, setIsEmailSubmitting] = useState(false);
  const [bridgeSession, setBridgeSession] = useState<{
    sessionId: string;
    claimSecret: string;
    initialized: boolean;
  } | null>(null);
  const [isWaitingBridge, setIsWaitingBridge] = useState(false);
  const bridgeHandledRef = useRef(false);
  const bridgeInitPromiseRef = useRef<Promise<void> | null>(null);

  const currentHref = typeof window !== 'undefined' ? window.location.href : '#';
  const isInIframe = typeof window !== 'undefined' && (() => {
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  })();

  const prepareBridgeSession = useCallback(() => {
    if (typeof window === 'undefined' || !window.crypto?.subtle) return null;
    const sessionId = generateHexToken(24);
    const claimSecret = generateHexToken(24);
    const nextSession = { sessionId, claimSecret, initialized: false };
    setBridgeSession(nextSession);
    bridgeHandledRef.current = false;

    const initPromise = (async () => {
      try {
        const claimSecretHash = await sha256Hex(claimSecret);
        const res = await fetch('/api/auth/bridge/init', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId, claimSecretHash }),
        });
        if (res.ok) {
          setBridgeSession((prev) =>
            prev && prev.sessionId === sessionId ? { ...prev, initialized: true } : prev
          );
        }
      } catch {
        // Ignore transient init error; opener postMessage still works
      }
    })();

    bridgeInitPromiseRef.current = initPromise;
    return nextSession;
  }, []);

  useEffect(() => {
    if (user) {
      setIsWaitingBridge(false);
      setBridgeSession(null);
      return;
    }
    if ((isInIframe || authError?.code === 'auth/popup-blocked') && !bridgeSession) {
      prepareBridgeSession();
    }
  }, [user, isInIframe, authError?.code, bridgeSession, prepareBridgeSession]);

  useEffect(() => {
    if (!isWaitingBridge || !bridgeSession || user) return;

    const completeSignIn = async (idToken?: string, accessToken?: string) => {
      if (bridgeHandledRef.current) return;
      if (!idToken && !accessToken) return;
      bridgeHandledRef.current = true;
      setIsLoggingIn(true);
      try {
        await signInWithGoogleTokens(idToken, accessToken);
        setAuthError(null);
        setIsWaitingBridge(false);
      } catch (err: any) {
        bridgeHandledRef.current = false;
        setIsWaitingBridge(false);
        setAuthError({
          code: err?.code || 'bridge-signin-failed',
          message: err?.message || '구글 계정 연동 중 오류가 발생했습니다.',
          host: window.location.hostname,
        });
      } finally {
        setIsLoggingIn(false);
      }
    };

    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data;
      if (
        data &&
        data.type === 'FIREBASE_AUTH_BRIDGE' &&
        data.sessionId === bridgeSession.sessionId
      ) {
        completeSignIn(data.idToken, data.accessToken);
      }
    };

    window.addEventListener('message', handleMessage);

    const pollInterval = window.setInterval(async () => {
      if (bridgeHandledRef.current) return;
      try {
        const res = await fetch('/api/auth/bridge/claim', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sessionId: bridgeSession.sessionId,
            claimSecret: bridgeSession.claimSecret,
          }),
        });
        if (!res.ok) return;
        const data = await res.json();
        if (data?.status === 'ready') {
          completeSignIn(data.idToken, data.accessToken);
        }
      } catch {
        // Ignore transient network poll failures
      }
    }, 1200);

    const expiryTimeout = window.setTimeout(() => {
      setIsWaitingBridge(false);
    }, 3 * 60 * 1000);

    return () => {
      window.removeEventListener('message', handleMessage);
      window.clearInterval(pollInterval);
      window.clearTimeout(expiryTimeout);
    };
  }, [isWaitingBridge, bridgeSession, user]);

  const handleStartBridgeWait = () => {
    setAuthError(null);
    bridgeHandledRef.current = false;
    setIsWaitingBridge(true);
  };

  const bridgeHref = bridgeSession
    ? `/?auth_bridge=1&session=${encodeURIComponent(bridgeSession.sessionId)}`
    : '#';

  const handleCopyUrl = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(currentHref).then(() => {
        setCopiedUrl(true);
        setTimeout(() => setCopiedUrl(false), 2000);
      }).catch(() => {});
    }
  };

  const handleGoogleLogin = async () => {
    // Invoke popup immediately on the user click stack before React state updates
    const loginPromise = signInWithGoogle();
    setIsLoggingIn(true);
    setAuthError(null);
    try {
      await loginPromise;
    } catch (err: any) {
      const code = err?.code || 'unknown';
      const currentHost = window.location.hostname;
      if (code === 'auth/popup-closed-by-user') {
        return;
      }
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/cancelled-popup-request' ||
        code === 'auth/operation-not-supported-in-this-environment'
      ) {
        // Expected inside restricted iframes or browsers with popup blockers; guide user to open in a new tab
        setAuthError({
          code,
          message: err?.message || '팝업이 차단되었습니다.',
          host: currentHost,
        });
        return;
      }
      console.error('Google Sign In Error:', err);
      setAuthError({
        code,
        message: err?.message || '알 수 없는 오류가 발생했습니다.',
        host: currentHost,
      });
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    if (confirm('로그아웃 하시겠습니까?')) {
      if (user?.provider === 'local-server') {
        await logoutServerUser();
      } else {
        await logoutUser();
      }
    }
  };

  const handleEmailAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailAuthError(null);

    if (!emailInput.trim() || !passwordInput) {
      setEmailAuthError('이메일과 비밀번호를 모두 입력해 주세요.');
      return;
    }
    if (emailAuthMode === 'signup' && passwordInput.length < 6) {
      setEmailAuthError('비밀번호는 최소 6자 이상이어야 합니다.');
      return;
    }

    setIsEmailSubmitting(true);
    try {
      if (emailAuthMode === 'login') {
        await loginWithServerEmail(emailInput, passwordInput);
      } else {
        await registerWithServerEmail(emailInput, passwordInput, nameInput);
      }
      setPasswordInput('');
    } catch (err: any) {
      setEmailAuthError(err?.message || '이메일 인증 처리 중 오류가 발생했습니다.');
    } finally {
      setIsEmailSubmitting(false);
    }
  };

  const handleSubmitInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onInviteCollaborator) return;
    const trimmed = collabEmailInput.trim();
    if (!trimmed) return;
    setCollabFeedback(null);
    setIsInvitingCollab(true);
    try {
      await onInviteCollaborator(trimmed);
      setCollabEmailInput('');
      setCollabFeedback({
        type: 'success',
        text: `${trimmed}님에게 초대를 보냈습니다.`,
      });
      setTimeout(() => {
        setCollabFeedback((prev) => (prev?.type === 'success' ? null : prev));
      }, 3000);
    } catch (err: any) {
      setCollabFeedback({
        type: 'error',
        text: err?.message || '초대 전송에 실패했습니다.',
      });
    } finally {
      setIsInvitingCollab(false);
    }
  };

  const isOwnerOfActive =
    !activeProject?.userId || !user || activeProject.userId === user.uid;
  const acceptedCollaborators = activeProject?.collaboratorProfiles || [];
  const pendingInvitedEmails = activeProject?.invitedEmails || [];

  if (!isOpen) {
    return (
      <button
        onClick={onToggleOpen}
        id="sidebar-expand-btn"
        className="fixed top-3 left-3 sm:top-4 sm:left-4 z-30 p-2 sm:p-2.5 bg-slate-900/90 text-slate-100 hover:bg-slate-800 rounded-xl shadow-lg border border-slate-700/60 backdrop-blur-md transition-all duration-200 flex items-center gap-1.5 sm:gap-2 group"
        title="사이드바 열기"
      >
        <Gamepad2 className="w-5 h-5 text-indigo-400 group-hover:scale-110 transition-transform" />
        <span className="hidden sm:inline text-xs font-semibold pr-1">프로젝트 목록</span>
        <ChevronRight className="w-4 h-4 text-slate-400 hidden sm:inline" />
      </button>
    );
  }

  return (
    <>
      {/* Mobile Backdrop Overlay */}
      <div
        className="fixed inset-0 bg-slate-950/50 backdrop-blur-sm z-30 lg:hidden transition-opacity"
        onClick={onToggleOpen}
      />
      <aside 
        id="sidebar-container"
        className="fixed left-0 top-0 bottom-0 z-40 w-80 max-w-[85vw] bg-slate-900/95 text-slate-100 border-r border-slate-800 backdrop-blur-xl flex flex-col shadow-2xl transition-all duration-300"
      >
      {/* Header */}
      <div className="p-4 border-b border-slate-800/80 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="p-2 bg-gradient-to-tr from-indigo-600 to-violet-500 rounded-xl shadow-md text-white">
            <Gamepad2 className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-bold text-base tracking-tight text-white flex items-center gap-1.5">
              게임 기획 노트
            </h1>
            <p className="text-[11px] text-slate-400 font-medium">무한한 캔버스 기획 스케치북</p>
          </div>
        </div>
        <button
          onClick={onToggleOpen}
          id="sidebar-collapse-btn"
          className="p-1.5 hover:bg-slate-800 text-slate-400 hover:text-slate-200 rounded-lg transition-colors"
          title="접기"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>
      </div>

      {/* New Project Button */}
      <div className="p-3">
        <button
          onClick={onNewProject}
          id="add-new-project-btn"
          className="w-full py-2.5 px-4 bg-gradient-to-r from-indigo-600 to-indigo-500 hover:from-indigo-500 hover:to-indigo-400 text-white font-semibold text-sm rounded-xl shadow-md shadow-indigo-900/30 flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
        >
          <Plus className="w-4 h-4 stroke-[3]" />
          <span>새 기획 노트 추가</span>
        </button>
      </div>

      {/* Search Bar */}
      <div className="px-3 pb-2">
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
          <input
            type="text"
            placeholder="기획 노트 검색..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-950/60 border border-slate-800 rounded-lg text-slate-200 placeholder-slate-500 focus:outline-none focus:border-indigo-500 transition-colors"
          />
        </div>
      </div>

      {/* Project List */}
      <div className="flex-1 overflow-y-auto px-3 py-2 space-y-1.5 custom-scrollbar">
        <div className="px-2 py-1 text-[11px] font-semibold text-slate-400 uppercase tracking-wider flex items-center justify-between">
          <span>프로젝트 목록 ({filteredProjects.length})</span>
          {isSaving ? (
            <span className="text-[10px] text-amber-400 flex items-center gap-1 animate-pulse">
              <Cloud className="w-3 h-3" /> 저장 중...
            </span>
          ) : user ? (
            <span className="text-[10px] text-emerald-400 flex items-center gap-1" title="클라우드 자동 저장 활성화">
              <Cloud className="w-3 h-3" /> 클라우드 동기화됨
            </span>
          ) : (
            <span className="text-[10px] text-slate-400 flex items-center gap-1" title="로컬 저장 모드">
              <CloudOff className="w-3 h-3" /> 로컬 저장
            </span>
          )}
        </div>

        {filteredProjects.length === 0 ? (
          <div className="text-center py-8 px-4 text-xs text-slate-500">
            검색 결과가 없거나 프로젝트가 없습니다.
          </div>
        ) : (
          filteredProjects.map((p) => {
            const isActive = p.id === activeProjectId;
            const isEditingThis = editingId === p.id;
            const isSharedNote = Boolean(user && p.userId && p.userId !== user.uid);
            const collabCount = p.collaboratorUids?.length || 0;

            return (
              <div
                key={p.id}
                id={`project-item-${p.id}`}
                onClick={() => onSelectProject(p.id)}
                className={`group relative p-2.5 rounded-xl cursor-pointer transition-all border ${
                  isActive
                    ? 'bg-indigo-950/60 border-indigo-500/60 text-white shadow-lg shadow-indigo-950/40'
                    : 'bg-slate-800/40 hover:bg-slate-800 border-slate-800/60 text-slate-300 hover:text-slate-100'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <FolderKanban className={`w-4 h-4 flex-shrink-0 ${isActive ? 'text-indigo-400' : 'text-slate-400'}`} />
                  
                  {isEditingThis ? (
                    <div className="flex items-center gap-1 flex-1 min-w-0" onClick={e => e.stopPropagation()}>
                      <input
                        type="text"
                        value={editingTitle}
                        onChange={(e) => setEditingTitle(e.target.value)}
                        className="w-full text-xs bg-slate-900 border border-indigo-500 text-white rounded px-2 py-1 outline-none"
                        autoFocus
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleConfirmRename(e as any, p.id);
                          if (e.key === 'Escape') handleCancelRename(e as any);
                        }}
                      />
                      <button
                        onClick={(e) => handleConfirmRename(e, p.id)}
                        className="p-1 hover:bg-emerald-600/30 text-emerald-400 rounded"
                        title="확인"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={handleCancelRename}
                        className="p-1 hover:bg-rose-600/30 text-rose-400 rounded"
                        title="취소"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex-1 min-w-0 pr-12">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <p className="text-xs font-semibold truncate leading-tight">
                          {p.title}
                        </p>
                        {isSharedNote ? (
                          <span className="px-1.5 py-0.5 rounded bg-violet-600/30 border border-violet-500/40 text-[9px] font-bold text-violet-200 flex-shrink-0">
                            공유됨
                          </span>
                        ) : collabCount > 0 ? (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-600/25 border border-emerald-500/40 text-[9px] font-bold text-emerald-300 flex-shrink-0">
                            +{collabCount}
                          </span>
                        ) : null}
                      </div>
                      <p className="text-[10px] text-slate-400 mt-0.5 flex items-center gap-1">
                        <Clock className="w-2.5 h-2.5" />
                        {new Date(p.updatedAt || Date.now()).toLocaleDateString('ko-KR', {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit'
                        })}
                      </p>
                    </div>
                  )}

                  {!isEditingThis && (
                    <div className="absolute right-2 top-2.5 hidden group-hover:flex items-center gap-1 bg-slate-900/90 rounded-lg p-0.5 border border-slate-700/50">
                      <button
                        onClick={(e) => handleStartRename(e, p)}
                        className="p-1 text-slate-400 hover:text-indigo-300 hover:bg-slate-800 rounded"
                        title="이름 변경"
                      >
                        <Edit3 className="w-3 h-3" />
                      </button>
                      {!isSharedNote && (
                        <button
                          onClick={(e) => handleDelete(e, p.id)}
                          className="p-1 text-slate-400 hover:text-rose-400 hover:bg-slate-800 rounded"
                          title="삭제"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Google User Auth Footer */}
      <div className="p-3 border-t border-slate-800/80 bg-slate-950/80 space-y-2 max-h-[45vh] overflow-y-auto custom-scrollbar">
        {user ? (
          <>
            <div className="flex items-center justify-between bg-slate-900/90 border border-slate-800 p-2.5 rounded-xl">
              <div className="flex items-center gap-2.5 min-w-0">
                {user.photoURL ? (
                  <img 
                    src={user.photoURL} 
                    alt={user.displayName || 'Google User'} 
                    className="w-8 h-8 rounded-full border border-slate-700 flex-shrink-0"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="w-8 h-8 rounded-full bg-indigo-600 text-white font-bold text-xs flex items-center justify-center flex-shrink-0">
                    {(user.displayName || user.email || 'U')[0].toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-100 truncate">
                    {user.displayName || user.email?.split('@')[0] || '사용자'}
                  </p>
                  <p className="text-[10px] text-slate-400 truncate">
                    {user.email}
                  </p>
                </div>
              </div>
              <button
                onClick={handleLogout}
                id="google-logout-btn"
                className="p-1.5 text-slate-400 hover:text-rose-400 hover:bg-slate-800 rounded-lg transition-colors flex-shrink-0"
                title="로그아웃"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>

            {/* Accepted Collaborators (Right Underneath Own Account / Logout Card) */}
            {user.provider === 'firebase' ? (
              <div className="space-y-2">
                {/* If viewing someone else's shared note, show the Owner card + Leave button */}
                {!isOwnerOfActive && activeProject && (() => {
                  const isOwnerCursorActive = activeCursors.some(
                    (cur) => cur.uid === activeProject.userId
                  );
                  return (
                    <div className="flex items-center justify-between bg-slate-900/90 border border-indigo-500/40 p-2.5 rounded-xl">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className="w-8 h-8 rounded-full text-white font-bold text-xs flex items-center justify-center flex-shrink-0"
                          style={{ backgroundColor: getCollaboratorColor(activeProject.userId || 'owner') }}
                        >
                          {(activeProject.ownerName || activeProject.ownerEmail || 'O')[0].toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-100 truncate flex items-center gap-1.5">
                            <span className="truncate">
                              {activeProject.ownerName || activeProject.ownerEmail?.split('@')[0] || '노트 소유자'}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-indigo-600/30 text-[9px] font-bold text-indigo-300 flex-shrink-0">
                              소유자
                            </span>
                            {isOwnerCursorActive && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-600/20 border border-emerald-500/30 text-[9px] font-bold text-emerald-300 flex-shrink-0">
                                작업 중
                              </span>
                            )}
                          </p>
                          <p className="text-[10px] text-slate-400 truncate">
                            {activeProject.ownerEmail || '공유된 기획 노트'}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onLeaveSharedProject?.()}
                        id="leave-shared-project-btn"
                        className="p-1.5 text-slate-400 hover:text-rose-400 hover:bg-slate-800 rounded-lg transition-colors flex-shrink-0"
                        title="공동 작업 노트 나가기"
                      >
                        <LogOut className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })()}

                {/* Accepted Invited Collaborators */}
                {acceptedCollaborators
                  .filter((c) => c.uid !== user.uid)
                  .map((collab) => {
                    const isActiveCursor = activeCursors.some((cur) => cur.uid === collab.uid);
                    const accentColor = getCollaboratorColor(collab.uid);
                    return (
                      <div
                        key={collab.uid}
                        id={`collaborator-card-${collab.uid}`}
                        className="flex items-center justify-between bg-slate-900/90 border border-slate-800 p-2.5 rounded-xl"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {collab.photoURL ? (
                            <img
                              src={collab.photoURL}
                              alt={collab.displayName}
                              className="w-8 h-8 rounded-full border-2 flex-shrink-0 object-cover"
                              style={{ borderColor: accentColor }}
                              referrerPolicy="no-referrer"
                            />
                          ) : (
                            <div
                              className="w-8 h-8 rounded-full text-white font-bold text-xs flex items-center justify-center flex-shrink-0"
                              style={{ backgroundColor: accentColor }}
                            >
                              {(collab.displayName || collab.email || 'C')[0].toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-100 truncate flex items-center gap-1.5">
                              <span className="truncate">
                                {collab.displayName || collab.email.split('@')[0]}
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-emerald-600/20 border border-emerald-500/30 text-[9px] font-bold text-emerald-300 flex-shrink-0">
                                {isActiveCursor ? '작업 중' : '초대됨'}
                              </span>
                            </p>
                            <p className="text-[10px] text-slate-400 truncate">
                              {collab.email}
                            </p>
                          </div>
                        </div>

                        {isOwnerOfActive && (
                          <button
                            type="button"
                            disabled={busyUid === collab.uid}
                            onClick={async () => {
                              setBusyUid(collab.uid);
                              try {
                                await onKickCollaborator?.(collab);
                              } finally {
                                setBusyUid(null);
                              }
                            }}
                            id={`kick-collaborator-btn-${collab.uid}`}
                            className="p-1.5 text-slate-400 hover:text-rose-400 hover:bg-slate-800 rounded-lg transition-colors flex-shrink-0 disabled:opacity-50"
                            title={`${collab.displayName || collab.email} 내보내기`}
                            aria-label={`${collab.displayName || collab.email} 내보내기`}
                          >
                            {busyUid === collab.uid ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <LogOut className="w-4 h-4" />
                            )}
                          </button>
                        )}
                      </div>
                    );
                  })}

                {/* Owner Invitation Input Box */}
                {isOwnerOfActive && activeProject && (
                  <div className="bg-slate-900/60 border border-slate-800 p-2.5 rounded-xl space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-slate-300 flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5 text-indigo-400" />
                        <span>공동 작업자 초대</span>
                      </span>
                      {(acceptedCollaborators.length > 0 || pendingInvitedEmails.length > 0) && (
                        <span className="text-[10px] text-slate-400">
                          참여 {acceptedCollaborators.length} / 대기 {pendingInvitedEmails.length}
                        </span>
                      )}
                    </div>

                    <form onSubmit={handleSubmitInvite} className="flex gap-1.5">
                      <input
                        type="email"
                        id="collaborator-email-input"
                        value={collabEmailInput}
                        onChange={(e) => {
                          setCollabEmailInput(e.target.value);
                          if (collabFeedback?.type === 'error') setCollabFeedback(null);
                        }}
                        placeholder="초대할 구글 이메일 주소..."
                        className="w-full px-2.5 py-1.5 text-xs bg-slate-950 border border-slate-800 rounded-lg text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                      />
                      <button
                        type="submit"
                        disabled={isInvitingCollab || !collabEmailInput.trim()}
                        id="invite-collaborator-submit-btn"
                        className="px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold rounded-lg flex-shrink-0 transition-colors flex items-center gap-1"
                      >
                        {isInvitingCollab ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <UserPlus className="w-3.5 h-3.5" />
                        )}
                        <span>초대</span>
                      </button>
                    </form>

                    {collabFeedback && (
                      <p
                        className={`text-[10px] leading-snug px-2 py-1 rounded-md border ${
                          collabFeedback.type === 'error'
                            ? 'bg-rose-950/60 border-rose-700/50 text-rose-200'
                            : 'bg-emerald-950/60 border-emerald-700/50 text-emerald-200'
                        }`}
                      >
                        {collabFeedback.text}
                      </p>
                    )}

                    {pendingInvitedEmails.length > 0 && (
                      <div className="space-y-1 max-h-28 overflow-y-auto custom-scrollbar pt-0.5">
                        {pendingInvitedEmails.map((email) => (
                          <div
                            key={email}
                            className="flex items-center justify-between bg-slate-950/70 border border-slate-800/80 px-2.5 py-1.5 rounded-lg"
                          >
                            <div className="min-w-0 pr-2">
                              <p className="text-[11px] font-medium text-slate-300 truncate">
                                {email}
                              </p>
                              <p className="text-[9px] text-amber-400/90">수락 대기 중</p>
                            </div>
                            <button
                              type="button"
                              onClick={() => onCancelInvite?.(email)}
                              className="p-1 text-slate-400 hover:text-rose-400 hover:bg-slate-800 rounded transition-colors flex-shrink-0"
                              title="초대 취소"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="bg-slate-900/60 border border-slate-800 p-2.5 rounded-xl text-[10px] text-slate-400 leading-relaxed">
                구글 계정으로 로그인하면 다른 구글 계정을 이메일로 초대해 실시간 커서와 노트를 공유할 수 있습니다.
              </div>
            )}
          </>
        ) : (
          <div className="space-y-2.5">
            <button
              onClick={handleGoogleLogin}
              disabled={isLoggingIn}
              id="google-login-btn"
              className="w-full py-2.5 px-3 bg-indigo-600 hover:bg-indigo-500 border border-indigo-500 text-white text-xs font-semibold rounded-xl flex items-center justify-center gap-2 transition-all active:scale-[0.98] disabled:opacity-50 shadow-md shadow-indigo-950/50"
            >
              <svg className="w-4 h-4 flex-shrink-0 bg-white rounded-full p-0.5" viewBox="0 0 24 24">
                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/>
                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
              </svg>
              <span>{isLoggingIn ? '로그인 처리 중...' : '구글 계정으로 로그인'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setShowEmailAuth((prev) => !prev);
                setEmailAuthError(null);
              }}
              id="toggle-email-auth-btn"
              className="w-full py-2 px-3 bg-slate-800/90 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-semibold rounded-xl flex items-center justify-center gap-2 transition-colors"
            >
              <Mail className="w-3.5 h-3.5 text-indigo-400" />
              <span>{showEmailAuth ? '이메일 로그인 접기' : '이메일로 로그인 / 가입'}</span>
            </button>

            {showEmailAuth && (
              <form
                onSubmit={handleEmailAuthSubmit}
                id="email-auth-form"
                className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 space-y-2"
              >
                <div className="grid grid-cols-2 gap-1 bg-slate-950 p-0.5 rounded-lg border border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      setEmailAuthMode('login');
                      setEmailAuthError(null);
                    }}
                    className={`py-1 text-[11px] font-semibold rounded-md transition-colors ${
                      emailAuthMode === 'login'
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    로그인
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEmailAuthMode('signup');
                      setEmailAuthError(null);
                    }}
                    className={`py-1 text-[11px] font-semibold rounded-md transition-colors ${
                      emailAuthMode === 'signup'
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    회원가입
                  </button>
                </div>

                {emailAuthMode === 'signup' && (
                  <div className="relative">
                    <UserIcon className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2.5" />
                    <input
                      type="text"
                      value={nameInput}
                      onChange={(e) => setNameInput(e.target.value)}
                      placeholder="닉네임 (선택)"
                      className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-slate-950 border border-slate-800 rounded-lg text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                )}

                <div className="relative">
                  <Mail className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2.5" />
                  <input
                    type="email"
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="이메일 주소"
                    required
                    className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-slate-950 border border-slate-800 rounded-lg text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div className="relative">
                  <Lock className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2.5" />
                  <input
                    type="password"
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    placeholder="비밀번호 (6자 이상)"
                    required
                    minLength={6}
                    className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-slate-950 border border-slate-800 rounded-lg text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                  />
                </div>

                {emailAuthError && (
                  <div className="p-2 rounded-lg bg-rose-950/70 border border-rose-700/60 text-[10px] text-rose-200 leading-relaxed">
                    <p>{emailAuthError}</p>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isEmailSubmitting}
                  id="email-auth-submit-btn"
                  className="w-full py-2 px-3 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold rounded-lg transition-colors flex items-center justify-center gap-1.5"
                >
                  {isEmailSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{emailAuthMode === 'login' ? '이메일로 로그인' : '이메일로 가입하기'}</span>
                </button>
              </form>
            )}

            {isWaitingBridge && (
              <div className="p-2.5 rounded-xl bg-indigo-950/70 border border-indigo-500/50 text-[11px] text-indigo-100 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 font-semibold text-indigo-200">
                    <Loader2 className="w-3.5 h-3.5 animate-spin flex-shrink-0" />
                    새 탭에서 구글 로그인 대기 중...
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setIsWaitingBridge(false);
                      prepareBridgeSession();
                    }}
                    className="text-[10px] text-slate-300 hover:text-white underline flex-shrink-0"
                  >
                    취소
                  </button>
                </div>
                <p className="text-[10px] text-indigo-200/80 leading-relaxed">
                  새 탭에서 구글 계정을 선택하시면 이 화면에도 자동 로그인됩니다.
                </p>
              </div>
            )}

            <p className="text-[10px] text-slate-400 text-center leading-normal pt-0.5">
              로그인 시 모든 기획 노트가 클라우드에 실시간 동기화됩니다.
            </p>
          </div>
        )}
      </div>

      {/* Auth Error Help Modal */}
      {authError && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 text-slate-100 rounded-2xl max-w-md w-full p-5 shadow-2xl animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3 mb-3">
              <h3 className="text-sm font-bold text-rose-400 flex items-center gap-2">
                ⚠️ 구글 로그인 안내
              </h3>
              <button
                onClick={() => setAuthError(null)}
                className="p-1 text-slate-400 hover:text-slate-200 rounded-lg hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {authError.code === 'auth/popup-blocked' || authError.code === 'auth/cancelled-popup-request' || authError.code === 'auth/operation-not-supported-in-this-environment' ? (
              <div className="space-y-3 text-xs text-slate-300">
                <p className="font-semibold text-amber-300">
                  브라우저에서 로그인 팝업이 차단되었습니다.
                </p>
                <div className="space-y-1.5 text-[11px] text-slate-300 leading-relaxed bg-slate-800/60 p-3 rounded-xl border border-slate-700/60">
                  <p className="font-bold text-white">해결 방법:</p>
                  <ol className="list-decimal list-inside space-y-1 text-slate-300">
                    <li><b>이 창에서 바로 로그인</b>하려면 주소창 오른쪽의 <b>팝업 차단 아이콘</b>을 눌러 <b>항상 허용</b>으로 바꾼 뒤 아래 <b>팝업으로 다시 시도</b>를 누르세요.</li>
                    <li>팝업 허용이 어려운 경우 <b>새 탭에서 로그인 연동</b>을 누르면 새 탭에서 로그인 후 현재 창에 자동 반영됩니다.</li>
                  </ol>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthError(null);
                      handleGoogleLogin();
                    }}
                    className="flex-1 py-2.5 px-3 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold rounded-xl text-xs shadow-md flex items-center justify-center gap-1.5"
                  >
                    <span>팝업으로 다시 시도</span>
                  </button>
                  <a
                    href={bridgeHref}
                    target="_blank"
                    rel="opener"
                    onClick={handleStartBridgeWait}
                    className="flex-1 py-2.5 px-3 bg-slate-800 hover:bg-slate-700 text-slate-100 font-semibold rounded-xl text-xs border border-slate-700 flex items-center justify-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>새 탭에서 로그인 연동</span>
                  </a>
                </div>
              </div>
            ) : authError.code === 'auth/unauthorized-domain' ? (
              <div className="space-y-3 text-xs text-slate-300">
                <p className="font-semibold text-amber-300">
                  현재 접속한 도메인이 Firebase 승인 도메인 목록에 등록되지 않았습니다.
                </p>
                <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800 space-y-1.5">
                  <span className="text-[11px] text-slate-400 block font-medium">등록할 도메인 주소:</span>
                  <div className="flex items-center justify-between bg-slate-900 px-2.5 py-1.5 rounded border border-slate-700 text-indigo-300 font-mono text-xs select-all">
                    <span className="truncate">{authError.host}</span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(authError.host).then(() => {
                          setCopiedUrl(true);
                          setTimeout(() => setCopiedUrl(false), 2000);
                        }).catch(() => {});
                      }}
                      className="text-[10px] bg-indigo-600 hover:bg-indigo-500 text-white px-2 py-0.5 rounded ml-2 flex-shrink-0 inline-flex items-center gap-1"
                    >
                      <Copy className="w-2.5 h-2.5" />
                      <span>{copiedUrl ? '복사됨' : '복사'}</span>
                    </button>
                  </div>
                </div>
                <a
                  href={`https://console.firebase.google.com/project/${firebaseProjectId}/authentication/settings`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold rounded-xl text-xs shadow-md flex items-center justify-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Firebase 승인 도메인 설정 열기</span>
                </a>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  도메인 등록 전에도 왼쪽 하단의 <b>이메일로 로그인 / 가입</b>은 바로 이용하실 수 있습니다.
                </p>
              </div>
            ) : authError.code?.includes('403') || authError.message?.includes('403') || authError.message?.includes('blocked') ? (
              <div className="space-y-3 text-xs text-slate-300">
                <p className="font-semibold text-amber-300">
                  Google 인증 403 접근 제한 오류가 감지되었습니다.
                </p>
                <p className="bg-slate-950 p-2.5 rounded-xl border border-slate-800 text-slate-300 font-mono text-[11px]">
                  {authError.message}
                </p>
                <div className="space-y-1.5 text-[11px] text-slate-400 leading-relaxed bg-slate-800/50 p-2.5 rounded-xl">
                  <p className="font-bold text-slate-200">해결 방법:</p>
                  <ul className="list-disc list-inside space-y-1">
                    <li>인앱 브라우저(카카오톡 등)나 iFrame 미리보기에서는 Google 정책상 403이 발생할 수 있습니다.</li>
                    <li>아래 버튼을 눌러 Chrome/Safari 등 기본 브라우저의 새 탭에서 다시 로그인해 주세요.</li>
                  </ul>
                </div>
                <a
                  href={currentHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setAuthError(null)}
                  className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold rounded-xl text-xs shadow-md flex items-center justify-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>새 탭에서 열기</span>
                </a>
              </div>
            ) : (
              <div className="space-y-3 text-xs text-slate-300">
                <p>오류 코드: <code className="text-rose-300 font-mono">{authError.code}</code></p>
                <p className="bg-slate-950 p-2.5 rounded-xl border border-slate-800 text-slate-300">
                  {authError.message}
                </p>
                <div className="flex gap-2">
                  <button
                    onClick={() => {
                      setAuthError(null);
                      handleGoogleLogin();
                    }}
                    className="flex-1 py-2 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold rounded-xl text-xs"
                  >
                    구글 로그인 재시도
                  </button>
                </div>
              </div>
            )}

            <div className="mt-4 pt-3 border-t border-slate-800 flex justify-end">
              <button
                onClick={() => setAuthError(null)}
                className="px-4 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 font-medium text-xs rounded-xl"
              >
                닫기
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  </>
  );
};
