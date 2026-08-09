import React, { useState } from 'react';
import { Project } from '../types';
import { User, signInWithGoogle, logoutUser } from '../firebase';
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
  LogIn, 
  ChevronLeft, 
  ChevronRight,
  Clock,
  Sparkles
} from 'lucide-react';

interface SidebarProps {
  projects: Project[];
  activeProjectId: string | null;
  onSelectProject: (id: string) => void;
  onNewProject: () => void;
  onRenameProject: (id: string, newTitle: string) => void;
  onDeleteProject: (id: string) => void;
  user: User | null;
  isSaving: boolean;
  isOpen: boolean;
  onToggleOpen: () => void;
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
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);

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

  const handleGoogleLogin = async (useRedirect = false) => {
    try {
      setIsLoggingIn(true);
      setAuthError(null);
      await signInWithGoogle(useRedirect);
    } catch (err: any) {
      console.error('Google Sign In Error:', err);
      const currentHost = window.location.hostname;
      setAuthError({
        code: err?.code || 'unknown',
        message: err?.message || '알 수 없는 오류가 발생했습니다.',
        host: currentHost,
      });
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleGoogleLogout = async () => {
    if (confirm('로그아웃 하시겠습니까?')) {
      await logoutUser();
    }
  };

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
            <p className="text-[11px] text-slate-400 font-medium">무한 캔버스 기획 스케치북</p>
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
                      <p className="text-xs font-semibold truncate leading-tight">
                        {p.title}
                      </p>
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
                      <button
                        onClick={(e) => handleDelete(e, p.id)}
                        className="p-1 text-slate-400 hover:text-rose-400 hover:bg-slate-800 rounded"
                        title="삭제"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Google User Auth Footer */}
      <div className="p-3 border-t border-slate-800/80 bg-slate-950/80">
        {user ? (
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
                  {user.displayName ? user.displayName[0] : 'U'}
                </div>
              )}
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-100 truncate">
                  {user.displayName || '구글 사용자'}
                </p>
                <p className="text-[10px] text-slate-400 truncate">
                  {user.email}
                </p>
              </div>
            </div>
            <button
              onClick={handleGoogleLogout}
              id="google-logout-btn"
              className="p-1.5 text-slate-400 hover:text-rose-400 hover:bg-slate-800 rounded-lg transition-colors flex-shrink-0"
              title="로그아웃"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            <button
              onClick={() => handleGoogleLogin(false)}
              disabled={isLoggingIn}
              id="google-login-btn"
              className="w-full py-2 px-3 bg-indigo-600 hover:bg-indigo-500 border border-indigo-500 text-white text-xs font-semibold rounded-xl flex items-center justify-center gap-2 transition-all active:scale-[0.98] disabled:opacity-50 shadow-md shadow-indigo-950/50"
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
              onClick={() => handleGoogleLogin(true)}
              disabled={isLoggingIn}
              className="w-full py-1.5 px-3 bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] rounded-lg border border-slate-700/60 transition-all flex items-center justify-center gap-1.5"
              title="팝업이 안 뜨거나 차단될 때 사용하세요"
            >
              <span>리다이렉트(페이지 이동) 로그인</span>
            </button>

            <p className="text-[10px] text-slate-400 text-center leading-normal">
              구글 로그인 시 모든 기획 노트가 클라우드에 자동 저장되어 다른 기기에서도 확인 가능합니다.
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
                ⚠️ 구글 로그인 오류 안내
              </h3>
              <button
                onClick={() => setAuthError(null)}
                className="p-1 text-slate-400 hover:text-slate-200 rounded-lg hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {authError.code === 'auth/unauthorized-domain' ? (
              <div className="space-y-3 text-xs text-slate-300">
                <p className="font-semibold text-amber-300">
                  현재 접속한 도메인이 Firebase 승인 도메인 목록에 등록되지 않았습니다.
                </p>
                <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800 space-y-1.5">
                  <span className="text-[11px] text-slate-400 block font-medium">등록할 도메인 주소:</span>
                  <div className="flex items-center justify-between bg-slate-900 px-2.5 py-1.5 rounded border border-slate-700 text-indigo-300 font-mono text-xs select-all">
                    <span>{authError.host}</span>
                    <button
                      onClick={() => {
                        navigator.clipboard.writeText(authError.host);
                        alert(`'${authError.host}' 주소가 복사되었습니다!`);
                      }}
                      className="text-[10px] bg-indigo-600 hover:bg-indigo-500 text-white px-2 py-0.5 rounded ml-2 flex-shrink-0"
                    >
                      복사
                    </button>
                  </div>
                </div>

                <div className="space-y-1 text-[11px] text-slate-400 leading-relaxed bg-slate-800/50 p-2.5 rounded-xl">
                  <p className="font-bold text-slate-200">🛠️ Firebase 콘솔 해결 방법 (1분 소요):</p>
                  <ol className="list-decimal list-inside space-y-1">
                    <li><a href="https://console.firebase.google.com" target="_blank" rel="noreferrer" className="text-indigo-400 underline">Firebase 콘솔</a> 이동</li>
                    <li>해당 프로젝트 선택 &gt; <b>Authentication</b> 메뉴</li>
                    <li><b>Settings(설정)</b> &gt; <b>Authorized domains(승인된 도메인)</b></li>
                    <li>위에서 복사한 <code className="text-amber-300">{authError.host}</code> 추가 후 저장</li>
                  </ol>
                </div>
              </div>
            ) : authError.code?.includes('403') || authError.message?.includes('403') || authError.message?.includes('blocked') ? (
              <div className="space-y-3 text-xs text-slate-300">
                <p className="font-semibold text-amber-300">
                  Google API 또는 Firebase 403 권한 차단 오류가 발생했습니다.
                </p>
                <p className="bg-slate-950 p-2.5 rounded-xl border border-slate-800 text-slate-300 font-mono text-[11px]">
                  {authError.message}
                </p>
                <div className="space-y-1.5 text-[11px] text-slate-400 leading-relaxed bg-slate-800/50 p-2.5 rounded-xl">
                  <p className="font-bold text-slate-200">🛠️ 403 오류 해결 가이드:</p>
                  <ul className="list-disc list-inside space-y-1">
                    <li><b>GCP API 키 리퍼러 제한:</b> Google Cloud 콘솔 &gt; 사용자 인증 정보에서 API 키 제한에 현재 도메인(<code className="text-amber-300">{authError.host}</code>)이 추가되어 있는지 확인하세요.</li>
                    <li><b>Identity Toolkit API:</b> Google Cloud 콘솔에서 Identity Toolkit API가 활성화되어 있는지 확인하세요.</li>
                    <li><b>리다이렉트 로그인 사용:</b> 아래 버튼을 눌러 리다이렉트 방식으로 다시 시도해 보세요.</li>
                  </ul>
                </div>
                <div className="flex gap-2 pt-1">
                  <button
                    onClick={() => {
                      setAuthError(null);
                      handleGoogleLogin(true);
                    }}
                    className="flex-1 py-2 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold rounded-xl text-xs shadow-md"
                  >
                    리다이렉트 방식으로 로그인 시도
                  </button>
                </div>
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
                      handleGoogleLogin(true);
                    }}
                    className="flex-1 py-2 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold rounded-xl text-xs"
                  >
                    리다이렉트 로그인 재시도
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
