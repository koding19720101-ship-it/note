import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Project, CanvasElement, Camera, ToolType, NoteConnection } from './types';
import { Sidebar } from './components/Sidebar';
import { Toolbar } from './components/Toolbar';
import { InfiniteCanvas } from './components/InfiniteCanvas';
import { MCPModal } from './components/MCPModal';
import { auth, onAuthStateChanged, checkRedirectResult, User } from './firebase';
import { 
  createNewProject, 
  getLocalProjects, 
  saveLocalProjects, 
  fetchCloudProjects, 
  saveProjectToCloud, 
  deleteProjectFromCloud 
} from './utils/storage';
import { exportProjectToText } from './utils/textExport';
import { captureCanvasSnapshot } from './utils/canvasExport';
import { Edit3, FolderKanban, Server, FileText, Image, FileCode } from 'lucide-react';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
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

  // Undo / Redo History Stack for elements
  const [history, setHistory] = useState<CanvasElement[][]>([]);
  const [redoStack, setRedoStack] = useState<CanvasElement[][]>([]);

  // Active Project Reference
  const activeProject = projects.find((p) => p.id === activeProjectId) || projects[0];

  // Listen to Auth State
  useEffect(() => {
    checkRedirectResult();
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      if (currentUser) {
        // Load user's cloud projects
        const cloudProjs = await fetchCloudProjects(currentUser);
        if (cloudProjs.length > 0) {
          setProjects(cloudProjs);
          setActiveProjectId(cloudProjs[0].id);
        } else {
          // Sync local projects to cloud if existing
          const localProjs = getLocalProjects();
          if (localProjs.length > 0) {
            for (const p of localProjs) {
              await saveProjectToCloud(p, currentUser);
            }
            setProjects(localProjs);
            setActiveProjectId(localProjs[0].id);
          } else {
            const initial = createNewProject(currentUser.uid, '나의 첫 게임 기획');
            await saveProjectToCloud(initial, currentUser);
            setProjects([initial]);
            setActiveProjectId(initial.id);
          }
        }
      } else {
        // Local Guest Mode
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
    });
    return () => unsubscribe();
  }, []);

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
        await saveProjectToCloud(updatedProject, user);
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

    // Push current elements to history
    setHistory((prev) => [...prev, activeProject.elements]);
    setRedoStack([]); // Clear redo stack on new action

    // Clean up stale connections if elements were deleted
    const validElementIds = new Set(newElements.map((e) => e.id));
    const currentConnections = activeProject.connections || [];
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

  // Toggle note connection (Add if not exists, Remove if exists)
  const handleToggleConnection = (fromId: string, toId: string) => {
    if (!activeProject || fromId === toId) return;

    const currentConnections = activeProject.connections || [];
    const existingIndex = currentConnections.findIndex(
      (c) => (c.fromId === fromId && c.toId === toId) || (c.fromId === toId && c.toId === fromId)
    );

    let nextConnections: NoteConnection[];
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
    }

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

  // Delete a connection by ID
  const handleDeleteConnection = (connectionId: string) => {
    if (!activeProject) return;

    const currentConnections = activeProject.connections || [];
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
    setRedoStack((prev) => [...prev, activeProject.elements]);

    const updatedProject: Project = {
      ...activeProject,
      elements: lastState,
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
    setHistory((prev) => [...prev, activeProject.elements]);

    const updatedProject: Project = {
      ...activeProject,
      elements: nextState,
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
      await saveProjectToCloud(newProj, user);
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
        await saveProjectToCloud(target, user);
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
      await deleteProjectFromCloud(id);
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

  // Export Handlers
  const handleExportText = () => {
    if (!activeProject) return;
    const success = exportProjectToText(activeProject);
    if (!success) {
      alert('텍스트 파일 다운로드 중 오류가 발생했습니다.');
    }
  };

  const handleExportPNG = () => {
    if (!activeProject) return;
    const dataUrl = captureCanvasSnapshot(activeProject.elements, activeProject.camera, 1920, 1080);
    if (dataUrl) {
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = `${activeProject.title.replace(/[^a-zA-Z0-9가-힣_-]/g, '_')}_Canvas.png`;
      link.click();
    } else {
      alert('이미지 저장 중 오류가 발생했습니다.');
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

      {/* Top Right Quick Action Header (MCP Server & Text Export) */}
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

        {/* Text File Download Button */}
        <button
          onClick={handleExportText}
          id="export-text-btn"
          className="px-2.5 py-1.5 sm:px-3 sm:py-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-semibold text-xs rounded-xl shadow-lg shadow-emerald-900/30 backdrop-blur-md flex items-center gap-1.5 transition-all"
          title="기획 노트와 아이디어를 텍스트 파일(.txt)로 다운로드"
        >
          <FileText className="w-4 h-4 text-emerald-100" />
          <span>텍스트 다운로드 (.txt)</span>
        </button>

        {/* PNG Export Button */}
        <button
          onClick={handleExportPNG}
          id="export-png-btn"
          className="p-1.5 sm:p-2 bg-slate-900/95 hover:bg-slate-800 text-slate-300 hover:text-white rounded-xl shadow-lg border border-slate-700/80 backdrop-blur-md transition-colors"
          title="캔버스 스냅샷 이미지 (PNG) 저장"
        >
          <Image className="w-4 h-4" />
        </button>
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
