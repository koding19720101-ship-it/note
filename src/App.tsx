import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Project, CanvasElement, Camera, ToolType, NoteConnection, AppUser } from './types';
import { Sidebar } from './components/Sidebar';
import { Toolbar } from './components/Toolbar';
import { InfiniteCanvas } from './components/InfiniteCanvas';
import { MCPModal } from './components/MCPModal';
import { AuthBridgePage } from './components/AuthBridgePage';
import { auth, onAuthStateChanged, checkRedirectResult } from './firebase';
import { onServerAuthChange } from './utils/serverAuth';
import { 
  createNewProject, 
  getLocalProjects, 
  saveLocalProjects, 
  fetchCloudProjects, 
  saveProjectToCloud, 
  deleteProjectFromCloud 
} from './utils/storage';
import { exportNoteAsHTML, copyNoteHTMLToClipboard } from './utils/htmlExport';
import { exportCurrentViewAsSVG } from './utils/svgExport';
import { Edit3, FolderKanban, Server, Download, Code2, Check, ChevronDown, FileDown, Image as VectorImageIcon } from 'lucide-react';

export default function App() {
  useEffect(() => {
    const TARGET_TITLE = '게임 개발 기획 노트';
    const enforceTitle = () => {
      if (document.title !== TARGET_TITLE) {
        document.title = TARGET_TITLE;
      }
      const titleEl = document.querySelector('title');
      if (!titleEl || titleEl.textContent !== TARGET_TITLE) {
        if (titleEl) {
          titleEl.textContent = TARGET_TITLE;
        } else {
          const newTitle = document.createElement('title');
          newTitle.textContent = TARGET_TITLE;
          document.head.appendChild(newTitle);
        }
      }
    };

    enforceTitle();

    const observer = new MutationObserver(enforceTitle);
    observer.observe(document.head, { childList: true, characterData: true, subtree: true });

    const intervalId = setInterval(enforceTitle, 300);

    window.addEventListener('focus', enforceTitle);
    document.addEventListener('visibilitychange', enforceTitle);
    window.addEventListener('pageshow', enforceTitle);

    return () => {
      observer.disconnect();
      clearInterval(intervalId);
      window.removeEventListener('focus', enforceTitle);
      document.removeEventListener('visibilitychange', enforceTitle);
      window.removeEventListener('pageshow', enforceTitle);
    };
  }, []);

  const searchParams =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const isAuthBridgeMode = searchParams?.get('auth_bridge') === '1';
  const authBridgeSessionId = searchParams?.get('session') || '';

  if (isAuthBridgeMode) {
    return <AuthBridgePage sessionId={authBridgeSessionId} />;
  }

  return <MainWorkspace />;
}

function MainWorkspace() {
  const [firebaseUser, setFirebaseUser] = useState<AppUser | null>(null);
  const [serverUser, setServerUser] = useState<AppUser | null>(null);
  const [authInitialized, setAuthInitialized] = useState(false);
  const user: AppUser | null = serverUser || firebaseUser;
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);

  // Note Title Editing state
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [editingTitleValue, setEditingTitleValue] = useState('');

  // Modals state
  const [isMCPModalOpen, setIsMCPModalOpen] = useState(false);

  // Canvas State
  const [currentTool, setCurrentTool] = useState<ToolType>('pen');
  const [strokeColor, setStrokeColor] = useState('#0f172a');
  const [strokeWidth, setStrokeWidth] = useState(4);
  const [fontSize, setFontSize] = useState(18);
  const [textColor, setTextColor] = useState('#1e293b');
  const [textBgColor, setTextBgColor] = useState('#fef08a');
  const [eraserMode, setEraserMode] = useState<'stroke' | 'partial'>('stroke');
  const [eraserSize, setEraserSize] = useState<number>(20);
  const [gridStyle, setGridStyle] = useState<'dots' | 'graph' | 'none'>('dots');

  // UI state
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isExportMenuOpen, setIsExportMenuOpen] = useState(false);
  const [htmlCopied, setHtmlCopied] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isExportMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setIsExportMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsExportMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [isExportMenuOpen]);

  // Undo / Redo History Stack for elements & connections
  interface HistorySnapshot {
    elements: CanvasElement[];
    connections: NoteConnection[];
  }
  const [history, setHistory] = useState<HistorySnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<HistorySnapshot[]>([]);

  // Active Project Reference
  const activeProject = projects.find((p) => p.id === activeProjectId) || projects[0];

  // Listen to Firebase Auth & Built-in Server Auth states
  useEffect(() => {
    checkRedirectResult();
    const unsubFirebase = onAuthStateChanged(auth, (currentUser) => {
      if (currentUser) {
        setFirebaseUser({
          uid: currentUser.uid,
          email: currentUser.email,
          displayName: currentUser.displayName,
          photoURL: currentUser.photoURL,
          provider: 'firebase',
        });
      } else {
        setFirebaseUser(null);
      }
      setAuthInitialized(true);
    });
    const unsubServer = onServerAuthChange((srvUser) => {
      setServerUser(srvUser);
    });
    return () => {
      unsubFirebase();
      unsubServer();
    };
  }, []);

  // Load and sync projects whenever active user changes
  useEffect(() => {
    if (!authInitialized && !serverUser) return;
    let cancelled = false;

    const syncProjects = async () => {
      if (user) {
        try {
          const cloudProjs = await fetchCloudProjects(user);
          if (cancelled) return;
          if (cloudProjs.length > 0) {
            setProjects(cloudProjs);
            setActiveProjectId(cloudProjs[0].id);
            if (user.provider === 'local-server') {
              saveLocalProjects(cloudProjs, user.uid);
            }
          } else {
            const localProjs =
              user.provider === 'local-server'
                ? getLocalProjects(user.uid).length > 0
                  ? getLocalProjects(user.uid)
                  : getLocalProjects()
                : getLocalProjects();
            if (localProjs.length > 0) {
              for (const p of localProjs) {
                await saveProjectToCloud(p, user);
              }
              if (cancelled) return;
              setProjects(localProjs);
              setActiveProjectId(localProjs[0].id);
              if (user.provider === 'local-server') {
                saveLocalProjects(localProjs, user.uid);
              }
            } else {
              const initial = createNewProject(user.uid, '나의 첫 게임 기획');
              await saveProjectToCloud(initial, user);
              if (cancelled) return;
              setProjects([initial]);
              setActiveProjectId(initial.id);
              if (user.provider === 'local-server') {
                saveLocalProjects([initial], user.uid);
              }
            }
          }
        } catch (err) {
          console.error('Cloud sync failed on login:', err);
          if (cancelled) return;
          const backupProjs =
            user.provider === 'local-server' && getLocalProjects(user.uid).length > 0
              ? getLocalProjects(user.uid)
              : getLocalProjects();
          if (backupProjs.length > 0) {
            setProjects(backupProjs);
            setActiveProjectId(backupProjs[0].id);
          } else {
            const initial = createNewProject(user.uid, '나의 첫 게임 기획');
            saveLocalProjects([initial], user.provider === 'local-server' ? user.uid : undefined);
            setProjects([initial]);
            setActiveProjectId(initial.id);
          }
        }
      } else {
        const localProjs = getLocalProjects();
        if (localProjs.length > 0) {
          setProjects(localProjs);
          setActiveProjectId(localProjs[0].id);
        } else {
          const initial = createNewProject(undefined, '게임 기획 노트 #1');
          saveLocalProjects([initial]);
          setProjects([initial]);
          setActiveProjectId(initial.id);
        }
      }
    };

    syncProjects();
    return () => {
      cancelled = true;
    };
  }, [authInitialized, user?.uid, user?.provider]);

  // Keyboard Shortcuts (Undo/Redo)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ignore if typing inside input or textarea
      if (['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName)) {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key === 'z') {
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'y') {
        handleRedo();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [history, redoStack, activeProject]);

  // Sync canvas context to server for External Agents
  useEffect(() => {
    if (!activeProject) return;

    const textList = activeProject.elements
      .filter((e) => e.type === 'text')
      .map((e) => e.text)
      .filter(Boolean);
    const pathCount = activeProject.elements.filter((e) => e.type === 'path').length;

    fetch('/api/agent/sync-context', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectTitle: activeProject.title,
        pathCount,
        texts: textList,
      }),
    }).catch(() => {});
  }, [activeProject]);

  // Poll for external agent injected cards every 3 seconds
  useEffect(() => {
    const interval = setInterval(async () => {
      try {
        const res = await fetch('/api/agent/pending-injections');
        const data = await res.json();
        if (data && Array.isArray(data.items) && data.items.length > 0) {
          data.items.forEach((item: any) => {
            if (item.text) {
              handleAddTextToCanvas(`🤖 [${item.author || '외부 에이전트'} 간섭]\n${item.text}`);
            }
          });
        }
      } catch {
        // Ignore polling network failures
      }
    }, 3000);

    return () => clearInterval(interval);
  }, [activeProject]);

  // Auto-Save Effect (Debounced)
  const saveTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const saveActiveProject = useCallback((updatedProject: Project) => {
    setIsSaving(true);
    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);

    saveTimeoutRef.current = setTimeout(async () => {
      if (user) {
        if (user.provider === 'local-server') {
          setProjects((prev) => {
            const nextList = prev.map((p) => (p.id === updatedProject.id ? updatedProject : p));
            saveLocalProjects(nextList, user.uid);
            return nextList;
          });
        }
        try {
          await saveProjectToCloud(updatedProject, user);
        } catch {
          // Keep local backup intact if serverless session reset on cold start
        }
      } else {
        // Local Save
        setProjects((prev) => {
          const nextList = prev.map((p) => (p.id === updatedProject.id ? updatedProject : p));
          saveLocalProjects(nextList);
          return nextList;
        });
      }
      setIsSaving(false);
    }, 600);
  }, [user]);

  // Update elements in active project with Undo history tracking
  const handleUpdateElements = (newElements: CanvasElement[]) => {
    if (!activeProject) return;

    const currentConnections = activeProject.connections || [];

    // Push current snapshot to history
    setHistory((prev) => [
      ...prev,
      { elements: activeProject.elements, connections: currentConnections },
    ]);
    setRedoStack([]); // Clear redo stack on new action

    // Clean up stale connections if elements were deleted
    const validElementIds = new Set(newElements.map((e) => e.id));
    const validConnections = currentConnections.filter(
      (c) => validElementIds.has(c.fromId) && validElementIds.has(c.toId)
    );

    const updatedProject: Project = {
      ...activeProject,
      elements: newElements,
      connections: validConnections,
      updatedAt: Date.now(),
    };

    setProjects((prev) =>
      prev.map((p) => (p.id === updatedProject.id ? updatedProject : p))
    );

    saveActiveProject(updatedProject);
  };

  // Compute camera state to immediately frame target canvas elements
  const computeCameraForElements = useCallback(
    (targetElements: CanvasElement[]): Camera | null => {
      if (!activeProject || targetElements.length === 0) return null;

      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;

      targetElements.forEach((el) => {
        if (el.type === 'text') {
          const domEl = document.getElementById(`text-element-${el.id}`);
          const w = domEl?.offsetWidth || el.width || 260;
          const h = domEl?.offsetHeight || el.height || 130;
          minX = Math.min(minX, el.x);
          minY = Math.min(minY, el.y);
          maxX = Math.max(maxX, el.x + w);
          maxY = Math.max(maxY, el.y + h);
        } else if (el.type === 'path' && el.points.length > 0) {
          el.points.forEach((p) => {
            minX = Math.min(minX, p.x);
            minY = Math.min(minY, p.y);
            maxX = Math.max(maxX, p.x);
            maxY = Math.max(maxY, p.y);
          });
        }
      });

      if (minX === Infinity) return null;

      const boxWidth = Math.max(120, maxX - minX);
      const boxHeight = Math.max(80, maxY - minY);
      const centerX = (minX + maxX) / 2;
      const centerY = (minY + maxY) / 2;

      const vw = window.innerWidth || 1200;
      const vh = window.innerHeight || 800;
      const leftInset = isSidebarOpen && vw >= 1024 ? 320 : 0;
      const availableW = Math.max(280, vw - leftInset - 140);
      const availableH = Math.max(220, vh - 190);

      const fitZoom = Math.min(availableW / boxWidth, availableH / boxHeight);
      const targetZoom = Math.max(0.2, Math.min(1.05, fitZoom));

      const screenCenterX = leftInset + (vw - leftInset) / 2;
      const screenCenterY = vh / 2 - 20;

      return {
        x: screenCenterX - centerX * targetZoom,
        y: screenCenterY - centerY * targetZoom,
        zoom: targetZoom,
      };
    },
    [activeProject, isSidebarOpen]
  );

  // Track cycling index when jumping between multiple connected pairs
  const [focusConnectionIndex, setFocusConnectionIndex] = useState(0);

  const handleFocusConnection = useCallback(
    (connectionId?: string) => {
      if (!activeProject) return;
      const conns = activeProject.connections || [];
      if (conns.length === 0) return;

      let targetConn = connectionId
        ? conns.find((c) => c.id === connectionId)
        : conns[focusConnectionIndex % conns.length];

      if (!targetConn) {
        targetConn = conns[0];
      }

      if (!connectionId) {
        setFocusConnectionIndex((prev) => (prev + 1) % conns.length);
      }

      const fromEl = activeProject.elements.find((e) => e.id === targetConn!.fromId);
      const toEl = activeProject.elements.find((e) => e.id === targetConn!.toId);
      const targets = [fromEl, toEl].filter((e): e is CanvasElement => Boolean(e));
      const nextCam = computeCameraForElements(targets);
      if (nextCam) {
        handleUpdateCamera(nextCam);
      }
    },
    [activeProject, focusConnectionIndex, computeCameraForElements]
  );

  const handleFocusNoteConnections = useCallback(
    (noteId: string) => {
      if (!activeProject) return;
      const conns = (activeProject.connections || []).filter(
        (c) => c.fromId === noteId || c.toId === noteId
      );
      const relatedIds = new Set<string>([noteId]);
      conns.forEach((c) => {
        relatedIds.add(c.fromId);
        relatedIds.add(c.toId);
      });
      const targets = activeProject.elements.filter((e) => relatedIds.has(e.id));
      const nextCam = computeCameraForElements(targets);
      if (nextCam) {
        handleUpdateCamera(nextCam);
      }
    },
    [activeProject, computeCameraForElements]
  );

  const handleFocusAllTexts = useCallback(() => {
    if (!activeProject) return;
    const textEls = activeProject.elements.filter((e) => e.type === 'text');
    const targets = textEls.length > 0 ? textEls : activeProject.elements;
    const nextCam = computeCameraForElements(targets);
    if (nextCam) {
      handleUpdateCamera(nextCam);
    }
  }, [activeProject, computeCameraForElements]);

  // Toggle note connection (Add if not exists, Remove if exists)
  const handleToggleConnection = (fromId: string, toId: string) => {
    if (!activeProject || fromId === toId) return;

    const currentConnections = activeProject.connections || [];
    setHistory((prev) => [
      ...prev,
      { elements: activeProject.elements, connections: currentConnections },
    ]);
    setRedoStack([]);

    const existingIndex = currentConnections.findIndex(
      (c) => (c.fromId === fromId && c.toId === toId) || (c.fromId === toId && c.toId === fromId)
    );

    let nextConnections: NoteConnection[];
    let nextCamera = activeProject.camera;

    if (existingIndex >= 0) {
      // Exists -> Remove (취소)
      nextConnections = currentConnections.filter((_, idx) => idx !== existingIndex);
    } else {
      // Add new connection
      const newConn: NoteConnection = {
        id: 'conn_' + Math.random().toString(36).substring(2, 9),
        fromId,
        toId,
      };
      nextConnections = [...currentConnections, newConn];

      // Immediately move screen so both connected texts are framed together
      const fromEl = activeProject.elements.find((e) => e.id === fromId);
      const toEl = activeProject.elements.find((e) => e.id === toId);
      const targets = [fromEl, toEl].filter((e): e is CanvasElement => Boolean(e));
      const computed = computeCameraForElements(targets);
      if (computed) {
        nextCamera = computed;
      }
    }

    const updatedProject: Project = {
      ...activeProject,
      connections: nextConnections,
      camera: nextCamera,
      updatedAt: Date.now(),
    };

    setProjects((prev) =>
      prev.map((p) => (p.id === updatedProject.id ? updatedProject : p))
    );

    saveActiveProject(updatedProject);
  };

  // Delete a connection by ID
  const handleDeleteConnection = (connectionId: string) => {
    if (!activeProject) return;

    const currentConnections = activeProject.connections || [];
    setHistory((prev) => [
      ...prev,
      { elements: activeProject.elements, connections: currentConnections },
    ]);
    setRedoStack([]);

    const nextConnections = currentConnections.filter((c) => c.id !== connectionId);

    const updatedProject: Project = {
      ...activeProject,
      connections: nextConnections,
      updatedAt: Date.now(),
    };

    setProjects((prev) =>
      prev.map((p) => (p.id === updatedProject.id ? updatedProject : p))
    );

    saveActiveProject(updatedProject);
  };

  // Update camera state
  const handleUpdateCamera = (newCamera: Camera) => {
    if (!activeProject) return;

    const updatedProject: Project = {
      ...activeProject,
      camera: newCamera,
    };

    setProjects((prev) =>
      prev.map((p) => (p.id === updatedProject.id ? updatedProject : p))
    );

    saveActiveProject(updatedProject);
  };

  // Undo action
  const handleUndo = () => {
    if (history.length === 0 || !activeProject) return;

    const lastState = history[history.length - 1];
    setHistory((prev) => prev.slice(0, prev.length - 1));
    setRedoStack((prev) => [
      ...prev,
      { elements: activeProject.elements, connections: activeProject.connections || [] },
    ]);

    const updatedProject: Project = {
      ...activeProject,
      elements: lastState.elements,
      connections: lastState.connections,
      updatedAt: Date.now(),
    };

    setProjects((prev) =>
      prev.map((p) => (p.id === updatedProject.id ? updatedProject : p))
    );

    saveActiveProject(updatedProject);
  };

  // Redo action
  const handleRedo = () => {
    if (redoStack.length === 0 || !activeProject) return;

    const nextState = redoStack[redoStack.length - 1];
    setRedoStack((prev) => prev.slice(0, prev.length - 1));
    setHistory((prev) => [
      ...prev,
      { elements: activeProject.elements, connections: activeProject.connections || [] },
    ]);

    const updatedProject: Project = {
      ...activeProject,
      elements: nextState.elements,
      connections: nextState.connections,
      updatedAt: Date.now(),
    };

    setProjects((prev) =>
      prev.map((p) => (p.id === updatedProject.id ? updatedProject : p))
    );

    saveActiveProject(updatedProject);
  };

  // Project Management Handlers
  const handleNewProject = async () => {
    const newProj = createNewProject(user?.uid, `게임 기획 #${projects.length + 1}`);
    const nextList = [newProj, ...projects];
    setProjects(nextList);
    setActiveProjectId(newProj.id);
    setHistory([]);
    setRedoStack([]);

    if (user) {
      if (user.provider === 'local-server') {
        saveLocalProjects(nextList, user.uid);
      }
      try {
        await saveProjectToCloud(newProj, user);
      } catch {
        // Ignore transient sync error; backup already saved
      }
    } else {
      saveLocalProjects(nextList);
    }
  };

  const handleRenameProject = async (id: string, newTitle: string) => {
    const nextList = projects.map((p) => (p.id === id ? { ...p, title: newTitle, updatedAt: Date.now() } : p));
    setProjects(nextList);

    const target = nextList.find((p) => p.id === id);
    if (target) {
      if (user) {
        if (user.provider === 'local-server') {
          saveLocalProjects(nextList, user.uid);
        }
        try {
          await saveProjectToCloud(target, user);
        } catch {
          // Ignore transient sync error
        }
      } else {
        saveLocalProjects(nextList);
      }
    }
  };

  const handleDeleteProject = async (id: string) => {
    const nextList = projects.filter((p) => p.id !== id);
    setProjects(nextList);

    if (activeProjectId === id && nextList.length > 0) {
      setActiveProjectId(nextList[0].id);
    }

    if (user) {
      if (user.provider === 'local-server') {
        saveLocalProjects(nextList, user.uid);
      }
      try {
        await deleteProjectFromCloud(id, user);
      } catch {
        // Ignore transient sync error
      }
    } else {
      saveLocalProjects(nextList);
    }
  };

  // Add AI feedback text sticker directly to canvas
  const handleAddTextToCanvas = (text: string) => {
    if (!activeProject) return;

    const camera = activeProject.camera || { x: 0, y: 0, zoom: 1 };
    const centerX = (-camera.x + (window.innerWidth || 800) / 2) / camera.zoom;
    const centerY = (-camera.y + (window.innerHeight || 600) / 2) / camera.zoom;

    const count = activeProject.elements.length;
    const offsetX = (count * 25) % 200 - 100;
    const offsetY = (count * 25) % 200 - 100;

    const newTextElement: CanvasElement = {
      id: 'text_ai_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
      type: 'text',
      x: centerX + offsetX,
      y: centerY + offsetY,
      text: text,
      fontSize: 16,
      color: '#1e1b4b',
      bgColor: '#e0e7ff', // Soft indigo background sticker for AI feedback
      width: 280,
    };

    handleUpdateElements([...activeProject.elements, newTextElement]);
  };

  // Export Handlers: download standalone HTML, download current-view SVG, or copy HTML code
  const handleExportHTML = () => {
    if (!activeProject) return;
    exportNoteAsHTML(activeProject, gridStyle);
    setIsExportMenuOpen(false);
  };

  const handleExportSVG = () => {
    if (!activeProject) return;
    exportCurrentViewAsSVG(activeProject, gridStyle);
    setIsExportMenuOpen(false);
  };

  const handleCopyHTML = async () => {
    if (!activeProject) return;
    const ok = await copyNoteHTMLToClipboard(activeProject, gridStyle);
    if (ok) {
      setHtmlCopied(true);
      setTimeout(() => {
        setHtmlCopied(false);
        setIsExportMenuOpen(false);
      }, 1200);
    }
  };

  const handleClearCanvas = () => {
    if (confirm('현재 캔버스의 모든 드로잉과 메모를 지우시겠습니까?')) {
      handleUpdateElements([]);
    }
  };

  if (!activeProject) {
    return (
      <div className="w-screen h-screen flex items-center justify-center bg-slate-950 text-slate-100 font-sans">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin" />
          <p className="text-sm font-medium">게임 기획 노트를 준비하고 있습니다...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative w-screen h-screen overflow-hidden font-sans text-slate-900 bg-white">
      {/* Left Sidebar */}
      <Sidebar
        projects={projects}
        activeProjectId={activeProject.id}
        onSelectProject={(id) => {
          setActiveProjectId(id);
          setHistory([]);
          setRedoStack([]);
        }}
        onNewProject={handleNewProject}
        onRenameProject={handleRenameProject}
        onDeleteProject={handleDeleteProject}
        user={user}
        isSaving={isSaving}
        isOpen={isSidebarOpen}
        onToggleOpen={() => setIsSidebarOpen((prev) => !prev)}
      />

      {/* Top Left Project Title Header & Editor */}
      <div
        id="project-title-header"
        className={`fixed top-3 sm:top-4 z-20 transition-all duration-300 flex items-center gap-1.5 sm:gap-2 bg-slate-900/95 text-slate-100 px-2 sm:px-3.5 py-1.5 sm:py-2 rounded-xl border border-slate-700/80 shadow-lg backdrop-blur-md ${
          isSidebarOpen ? 'left-12 sm:left-44 lg:left-84' : 'left-12 sm:left-44'
        }`}
      >
        <FolderKanban className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-indigo-400 flex-shrink-0" />
        {isEditingTitle ? (
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={editingTitleValue}
              onChange={(e) => setEditingTitleValue(e.target.value)}
              onBlur={() => {
                if (editingTitleValue.trim()) {
                  handleRenameProject(activeProject.id, editingTitleValue.trim());
                }
                setIsEditingTitle(false);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  if (editingTitleValue.trim()) {
                    handleRenameProject(activeProject.id, editingTitleValue.trim());
                  }
                  setIsEditingTitle(false);
                } else if (e.key === 'Escape') {
                  setIsEditingTitle(false);
                }
              }}
              autoFocus
              className="bg-slate-950 border border-indigo-500 text-white text-xs font-semibold px-2 py-0.5 rounded outline-none w-28 sm:w-48"
              placeholder="기획 노트 이름 입력..."
            />
          </div>
        ) : (
          <button
            onClick={() => {
              setEditingTitleValue(activeProject.title);
              setIsEditingTitle(true);
            }}
            id="edit-note-title-btn"
            className="flex items-center gap-1.5 sm:gap-2 text-left hover:text-indigo-300 transition-colors group"
            title="노트 이름 변경 (클릭하여 수정)"
          >
            <span className="text-[11px] sm:text-xs font-bold truncate max-w-[85px] min-[400px]:max-w-[120px] sm:max-w-[200px] md:max-w-[280px]">
              {activeProject.title}
            </span>
            <Edit3 className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-slate-400 group-hover:text-indigo-400 transition-colors flex-shrink-0" />
          </button>
        )}
      </div>

      {/* Top Right Quick Action Header (MCP Server & Download) */}
      <div
        id="top-right-header-actions"
        className="fixed top-3 sm:top-4 right-3 sm:right-4 z-20 flex items-center gap-1.5 sm:gap-2"
      >
        {/* MCP Server Integration Button */}
        <button
          onClick={() => setIsMCPModalOpen(true)}
          id="mcp-server-btn"
          className="px-2.5 py-1.5 sm:px-3 sm:py-2 bg-slate-900/95 hover:bg-slate-800 text-cyan-300 hover:text-cyan-200 font-semibold text-xs rounded-xl shadow-lg border border-cyan-800/60 backdrop-blur-md flex items-center gap-1.5 transition-all group"
          title="Model Context Protocol (MCP) 서버 연동 설정 및 노드 확인"
        >
          <Server className="w-4 h-4 text-cyan-400 group-hover:scale-110 transition-transform" />
          <span className="hidden md:inline">MCP 서버 연동</span>
        </button>

        {/* Download Dropdown Button (HTML Download / SVG Vector Download / Copy HTML Code) */}
        <div ref={exportMenuRef} className="relative">
          <button
            onClick={() => setIsExportMenuOpen((prev) => !prev)}
            id="export-html-btn"
            className="px-2.5 py-1.5 sm:px-3.5 sm:py-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-semibold text-xs rounded-xl shadow-lg shadow-emerald-900/30 backdrop-blur-md flex items-center gap-1.5 transition-all active:scale-95"
            title="HTML 파일, 벡터 이미지(SVG) 다운로드 또는 HTML 코드 복사 선택"
          >
            {htmlCopied ? (
              <Check className="w-4 h-4 text-emerald-100" />
            ) : (
              <Download className="w-4 h-4 text-emerald-100" />
            )}
            <span>{htmlCopied ? '코드 복사됨!' : '다운로드'}</span>
            <ChevronDown className={`w-3.5 h-3.5 text-emerald-100 transition-transform ${isExportMenuOpen ? 'rotate-180' : ''}`} />
          </button>

          {isExportMenuOpen && (
            <div
              id="export-dropdown-menu"
              className="absolute right-0 mt-2 w-64 bg-slate-900/95 border border-slate-700/80 rounded-xl shadow-2xl backdrop-blur-md p-1.5 z-50 flex flex-col gap-1"
            >
              <button
                type="button"
                onClick={handleExportSVG}
                id="export-download-svg-btn"
                className="w-full px-3 py-2 text-left text-xs font-semibold text-slate-100 hover:bg-cyan-600/20 hover:text-cyan-300 rounded-lg flex items-center gap-2.5 transition-colors"
              >
                <VectorImageIcon className="w-4 h-4 text-cyan-400 flex-shrink-0" />
                <div>
                  <div>벡터 이미지 다운로드 (SVG)</div>
                  <div className="text-[10px] font-normal text-slate-400">현재 화면을 깨짐 없는 .svg로 저장</div>
                </div>
              </button>

              <button
                type="button"
                onClick={handleExportHTML}
                id="export-download-file-btn"
                className="w-full px-3 py-2 text-left text-xs font-semibold text-slate-100 hover:bg-emerald-600/20 hover:text-emerald-300 rounded-lg flex items-center gap-2.5 transition-colors"
              >
                <FileDown className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                <div>
                  <div>HTML 파일 다운로드</div>
                  <div className="text-[10px] font-normal text-slate-400">전체 노트를 .html로 저장</div>
                </div>
              </button>

              <button
                type="button"
                onClick={handleCopyHTML}
                id="export-copy-html-btn"
                className="w-full px-3 py-2 text-left text-xs font-semibold text-slate-100 hover:bg-indigo-600/20 hover:text-indigo-300 rounded-lg flex items-center gap-2.5 transition-colors"
              >
                {htmlCopied ? (
                  <Check className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                ) : (
                  <Code2 className="w-4 h-4 text-indigo-400 flex-shrink-0" />
                )}
                <div>
                  <div>{htmlCopied ? '복사 완료!' : 'HTML 코드 복사'}</div>
                  <div className="text-[10px] font-normal text-slate-400">전체 HTML 소스를 클립보드에 복사</div>
                </div>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Floating Canvas Toolbar */}
      <Toolbar
        currentTool={currentTool}
        onSelectTool={setCurrentTool}
        strokeColor={strokeColor}
        onChangeStrokeColor={setStrokeColor}
        strokeWidth={strokeWidth}
        onChangeStrokeWidth={setStrokeWidth}
        fontSize={fontSize}
        onChangeFontSize={setFontSize}
        textColor={textColor}
        onChangeTextColor={setTextColor}
        textBgColor={textBgColor}
        onChangeTextBgColor={setTextBgColor}
        eraserMode={eraserMode}
        onChangeEraserMode={setEraserMode}
        eraserSize={eraserSize}
        onChangeEraserSize={setEraserSize}
        canUndo={history.length > 0}
        canRedo={redoStack.length > 0}
        onUndo={handleUndo}
        onRedo={handleRedo}
        zoom={activeProject.camera.zoom}
        onZoomIn={() =>
          handleUpdateCamera({
            ...activeProject.camera,
            zoom: Math.min(5.0, activeProject.camera.zoom * 1.2),
          })
        }
        onZoomOut={() =>
          handleUpdateCamera({
            ...activeProject.camera,
            zoom: Math.max(0.15, activeProject.camera.zoom * 0.8),
          })
        }
        onResetZoom={() =>
          handleUpdateCamera({
            ...activeProject.camera,
            zoom: 1.0,
          })
        }
        connectionsCount={(activeProject.connections || []).length}
        onFocusConnection={() => handleFocusConnection()}
        hasTextElements={activeProject.elements.some((e) => e.type === 'text')}
        onFocusAllTexts={handleFocusAllTexts}
        gridStyle={gridStyle}
        onToggleGrid={() =>
          setGridStyle((prev) => (prev === 'dots' ? 'graph' : prev === 'graph' ? 'none' : 'dots'))
        }
        onClearCanvas={handleClearCanvas}
      />

      {/* Main Interactive Infinite Canvas */}
      <InfiniteCanvas
        elements={activeProject.elements}
        connections={activeProject.connections || []}
        camera={activeProject.camera}
        currentTool={currentTool}
        onSelectTool={setCurrentTool}
        strokeColor={strokeColor}
        strokeWidth={strokeWidth}
        fontSize={fontSize}
        textColor={textColor}
        textBgColor={textBgColor}
        eraserMode={eraserMode}
        eraserSize={eraserSize}
        gridStyle={gridStyle}
        onUpdateElements={handleUpdateElements}
        onToggleConnection={handleToggleConnection}
        onDeleteConnection={handleDeleteConnection}
        onFocusConnection={(connId) => handleFocusConnection(connId)}
        onFocusNoteConnections={handleFocusNoteConnections}
        onUpdateCamera={handleUpdateCamera}
      />

      {/* MCP Server Integration Modal */}
      <MCPModal
        isOpen={isMCPModalOpen}
        onClose={() => setIsMCPModalOpen(false)}
        projectTitle={activeProject.title}
        textNotes={activeProject.elements.filter((e) => e.type === 'text').map((e) => e.text || '')}
        onInjectTestCard={handleAddTextToCanvas}
      />
    </div>
  );
}
