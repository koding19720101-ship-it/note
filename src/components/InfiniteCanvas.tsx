import React, { useRef, useState, useEffect, useCallback } from 'react';
import { CanvasElement, Camera, ToolType, PathElement, TextElement, Point, NoteConnection } from '../types';
import { Trash2, Move, Edit2, GripHorizontal, Link2, X } from 'lucide-react';

interface InfiniteCanvasProps {
  elements: CanvasElement[];
  connections?: NoteConnection[];
  camera: Camera;
  currentTool: ToolType;
  onSelectTool?: (tool: ToolType) => void;
  strokeColor: string;
  strokeWidth: number;
  fontSize: number;
  textColor: string;
  textBgColor: string;
  eraserMode?: 'stroke' | 'partial';
  eraserSize?: number;
  gridStyle: 'dots' | 'graph' | 'none';
  onUpdateElements: (elements: CanvasElement[]) => void;
  onToggleConnection?: (fromId: string, toId: string) => void;
  onDeleteConnection?: (connectionId: string) => void;
  onUpdateCamera: (camera: Camera) => void;
}

export const InfiniteCanvas: React.FC<InfiniteCanvasProps> = ({
  elements,
  connections = [],
  camera,
  currentTool,
  onSelectTool,
  strokeColor,
  strokeWidth,
  fontSize,
  textColor,
  textBgColor,
  eraserMode = 'stroke',
  eraserSize = 20,
  gridStyle,
  onUpdateElements,
  onToggleConnection,
  onDeleteConnection,
  onUpdateCamera,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Drawing state
  const [isMouseDown, setIsMouseDown] = useState(false);
  const [currentPath, setCurrentPath] = useState<Point[]>([]);
  const [isSpacePressed, setIsSpacePressed] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [panStart, setPanStart] = useState<Point>({ x: 0, y: 0 });

  // Selected/Dragged element state
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [draggedTextId, setDraggedTextId] = useState<string | null>(null);
  const [dragOffset, setDragOffset] = useState<Point>({ x: 0, y: 0 });
  const [eraserCursorPos, setEraserCursorPos] = useState<Point | null>(null);

  // Note connection selection state
  const [selectedConnectNoteId, setSelectedConnectNoteId] = useState<string | null>(null);

  // Clear connection selection if tool changes away from connect
  useEffect(() => {
    if (currentTool !== 'connect') {
      setSelectedConnectNoteId(null);
    }
  }, [currentTool]);

  // State to trigger canvas redraw on window/container resize
  const [, setScreenSize] = useState({ width: window.innerWidth, height: window.innerHeight });

  useEffect(() => {
    const handleResize = () => {
      if (containerRef.current) {
        setScreenSize({
          width: containerRef.current.clientWidth,
          height: containerRef.current.clientHeight,
        });
      }
    };

    window.addEventListener('resize', handleResize);
    const observer = new ResizeObserver(handleResize);
    if (containerRef.current) {
      observer.observe(containerRef.current);
    }

    return () => {
      window.removeEventListener('resize', handleResize);
      observer.disconnect();
    };
  }, []);

  // Track spacebar for quick panning
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName)) {
        setIsSpacePressed(true);
      }
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setIsSpacePressed(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, []);

  // Convert Screen Coordinates to World Coordinates
  const screenToWorld = useCallback(
    (screenX: number, screenY: number): Point => {
      return {
        x: (screenX - camera.x) / camera.zoom,
        y: (screenY - camera.y) / camera.zoom,
      };
    },
    [camera]
  );

  // Erase function for stroke vs partial mode
  const eraseAtPosition = useCallback(
    (world: Point) => {
      const radius = eraserSize / (2 * camera.zoom);

      if (eraserMode === 'stroke') {
        // Stroke mode: remove entire elements touched
        const nextElements = elements.filter((el) => {
          if (el.type === 'path') {
            return !el.points.some((p) => Math.hypot(p.x - world.x, p.y - world.y) <= radius);
          }
          return true;
        });
        if (nextElements.length !== elements.length) {
          onUpdateElements(nextElements);
        }
      } else {
        // Partial mode: remove points within radius and split path into sub-paths
        let modified = false;
        const newElementsList: CanvasElement[] = [];

        elements.forEach((el) => {
          if (el.type !== 'path') {
            newElementsList.push(el);
            return;
          }

          const hasEraseTarget = el.points.some((p) => Math.hypot(p.x - world.x, p.y - world.y) <= radius);
          if (!hasEraseTarget) {
            newElementsList.push(el);
            return;
          }

          modified = true;
          const segments: Point[][] = [];
          let currentSeg: Point[] = [];

          el.points.forEach((p) => {
            const dist = Math.hypot(p.x - world.x, p.y - world.y);
            if (dist > radius) {
              currentSeg.push(p);
            } else {
              if (currentSeg.length > 0) {
                segments.push(currentSeg);
                currentSeg = [];
              }
            }
          });
          if (currentSeg.length > 0) {
            segments.push(currentSeg);
          }

          // Add resulting segments
          segments.forEach((seg) => {
            if (seg.length >= 2) {
              newElementsList.push({
                id: 'path_' + Math.random().toString(36).substring(2, 9),
                type: 'path',
                points: seg,
                strokeColor: el.strokeColor,
                strokeWidth: el.strokeWidth,
              });
            }
          });
        });

        if (modified) {
          onUpdateElements(newElementsList);
        }
      }
    },
    [elements, camera, eraserMode, eraserSize, onUpdateElements]
  );

  // Render Canvas (Draw Paths & Grid & Eraser Cursor)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = containerRef.current?.clientWidth || window.innerWidth;
    const height = containerRef.current?.clientHeight || window.innerHeight;

    // Set high-DPI scaling
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);

    // Clear canvas
    ctx.clearRect(0, 0, width, height);

    ctx.save();
    // Transform by Camera Pan and Zoom
    ctx.translate(camera.x, camera.y);
    ctx.scale(camera.zoom, camera.zoom);

    // 1. Draw Grid Pattern
    if (gridStyle !== 'none') {
      const gridSize = 40;
      const startX = Math.floor((-camera.x / camera.zoom) / gridSize) * gridSize - gridSize;
      const endX = Math.ceil((width - camera.x) / camera.zoom / gridSize) * gridSize + gridSize;
      const startY = Math.floor((-camera.y / camera.zoom) / gridSize) * gridSize - gridSize;
      const endY = Math.ceil((height - camera.y) / camera.zoom / gridSize) * gridSize + gridSize;

      if (gridStyle === 'dots') {
        ctx.fillStyle = '#cbd5e1'; // Light grey dot
        for (let x = startX; x <= endX; x += gridSize) {
          for (let y = startY; y <= endY; y += gridSize) {
            ctx.beginPath();
            ctx.arc(x, y, 1.5 / Math.sqrt(camera.zoom), 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } else if (gridStyle === 'graph') {
        ctx.strokeStyle = '#e2e8f0'; // Very light grid line
        ctx.lineWidth = 1 / camera.zoom;
        ctx.beginPath();
        for (let x = startX; x <= endX; x += gridSize) {
          ctx.moveTo(x, startY);
          ctx.lineTo(x, endY);
        }
        for (let y = startY; y <= endY; y += gridSize) {
          ctx.moveTo(startX, y);
          ctx.lineTo(endX, y);
        }
        ctx.stroke();
      }
    }

    // 2. Render Saved Pen Path Elements
    elements.forEach((el) => {
      if (el.type === 'path' && el.points.length > 0) {
        ctx.beginPath();
        ctx.strokeStyle = el.strokeColor;
        ctx.lineWidth = el.strokeWidth;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        ctx.moveTo(el.points[0].x, el.points[0].y);
        for (let i = 1; i < el.points.length; i++) {
          const p1 = el.points[i - 1];
          const p2 = el.points[i];
          const midX = (p1.x + p2.x) / 2;
          const midY = (p1.y + p2.y) / 2;
          ctx.quadraticCurveTo(p1.x, p1.y, midX, midY);
        }
        ctx.stroke();
      }
    });

    // 3. Render Current Drawing Path
    if (currentPath.length > 0) {
      ctx.beginPath();
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = strokeWidth;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      ctx.moveTo(currentPath[0].x, currentPath[0].y);
      for (let i = 1; i < currentPath.length; i++) {
        const p1 = currentPath[i - 1];
        const p2 = currentPath[i];
        const midX = (p1.x + p2.x) / 2;
        const midY = (p1.y + p2.y) / 2;
        ctx.quadraticCurveTo(p1.x, p1.y, midX, midY);
      }
      ctx.stroke();
    }

    // 4. Render Eraser Circle Cursor Overlay
    if (currentTool === 'eraser' && eraserCursorPos) {
      const radius = eraserSize / (2 * camera.zoom);
      ctx.beginPath();
      ctx.arc(eraserCursorPos.x, eraserCursorPos.y, Math.max(2, radius), 0, Math.PI * 2);
      ctx.strokeStyle = '#f43f5e';
      ctx.lineWidth = 1.5 / camera.zoom;
      ctx.setLineDash([4 / camera.zoom, 3 / camera.zoom]);
      ctx.stroke();
      ctx.fillStyle = 'rgba(244, 63, 94, 0.18)';
      ctx.fill();
      ctx.setLineDash([]);
    }

    ctx.restore();
  }, [elements, camera, currentPath, strokeColor, strokeWidth, gridStyle, currentTool, eraserCursorPos, eraserSize]);

  // Handle Mouse Wheel Zoom
  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const zoomFactor = e.deltaY < 0 ? 1.08 : 0.92;
    const newZoom = Math.max(0.15, Math.min(5.0, camera.zoom * zoomFactor));

    // Zoom towards mouse cursor
    const mouseX = e.clientX;
    const mouseY = e.clientY;

    const newX = mouseX - (mouseX - camera.x) * (newZoom / camera.zoom);
    const newY = mouseY - (mouseY - camera.y) * (newZoom / camera.zoom);

    onUpdateCamera({ x: newX, y: newY, zoom: newZoom });
  };

  // Handle Pointer Down
  const handlePointerDown = (e: React.PointerEvent) => {
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {}

    // If middle click or space key or Move tool selected
    if (e.button === 1 || isSpacePressed || currentTool === 'move') {
      setIsPanning(true);
      setPanStart({ x: e.clientX - camera.x, y: e.clientY - camera.y });
      return;
    }

    const world = screenToWorld(e.clientX, e.clientY);

    if (currentTool === 'pen') {
      setIsMouseDown(true);
      setCurrentPath([world]);
    } else if (currentTool === 'text') {
      // Add new text element
      const newText: TextElement = {
        id: 'txt_' + Math.random().toString(36).substring(2, 9),
        type: 'text',
        x: world.x,
        y: world.y,
        text: '기획 메모를 입력하세요',
        fontSize: fontSize,
        color: textColor,
        bgColor: textBgColor,
        width: 260,
      };
      onUpdateElements([...elements, newText]);
      setEditingTextId(newText.id);
    } else if (currentTool === 'eraser') {
      setIsMouseDown(true);
      setEraserCursorPos(world);
      eraseAtPosition(world);
    }
  };

  // Handle Pointer Move
  const handlePointerMove = (e: React.PointerEvent) => {
    if (isPanning) {
      onUpdateCamera({
        ...camera,
        x: e.clientX - panStart.x,
        y: e.clientY - panStart.y,
      });
      return;
    }

    const world = screenToWorld(e.clientX, e.clientY);

    if (currentTool === 'eraser') {
      setEraserCursorPos(world);
      if (isMouseDown) {
        eraseAtPosition(world);
      }
    }

    if (draggedTextId && currentTool === 'move') {
      const updated = elements.map((el) => {
        if (el.id === draggedTextId && el.type === 'text') {
          return {
            ...el,
            x: world.x - dragOffset.x,
            y: world.y - dragOffset.y,
          };
        }
        return el;
      });
      onUpdateElements(updated);
      return;
    }

    if (isMouseDown && currentTool === 'pen') {
      setCurrentPath((prev) => [...prev, world]);
    }
  };

  // Handle Pointer Up
  const handlePointerUp = (e?: React.PointerEvent) => {
    if (e) {
      try {
        if ((e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) {
          (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
        }
      } catch {}
    }

    if (isPanning) {
      setIsPanning(false);
    }

    if (draggedTextId) {
      setDraggedTextId(null);
    }

    if (isMouseDown && currentTool === 'pen' && currentPath.length > 1) {
      const newPathElement: PathElement = {
        id: 'path_' + Math.random().toString(36).substring(2, 9),
        type: 'path',
        points: currentPath,
        strokeColor,
        strokeWidth,
      };
      onUpdateElements([...elements, newPathElement]);
    }

    setIsMouseDown(false);
    setCurrentPath([]);
  };

  // Text element drag start or click handler
  const handleStartDragText = (e: React.PointerEvent, id: string, textX: number, textY: number) => {
    e.stopPropagation();

    if (currentTool === 'connect') {
      if (selectedConnectNoteId === null) {
        setSelectedConnectNoteId(id);
      } else if (selectedConnectNoteId === id) {
        // Clicked same note again -> cancel selection
        setSelectedConnectNoteId(null);
      } else {
        // Clicked second note -> toggle connection
        onToggleConnection?.(selectedConnectNoteId, id);
        setSelectedConnectNoteId(null);
      }
      return;
    }

    if (currentTool === 'eraser') {
      // Erase text box
      onUpdateElements(elements.filter((el) => el.id !== id));
      return;
    }

    if (currentTool === 'move') {
      const world = screenToWorld(e.clientX, e.clientY);
      setDraggedTextId(id);
      setDragOffset({ x: world.x - textX, y: world.y - textY });
    }
  };

  const handleNoteLinkButtonClick = (e: React.MouseEvent, noteId: string) => {
    e.stopPropagation();
    if (currentTool !== 'connect') {
      onSelectTool?.('connect');
    }

    if (selectedConnectNoteId === null) {
      setSelectedConnectNoteId(noteId);
    } else if (selectedConnectNoteId === noteId) {
      setSelectedConnectNoteId(null);
    } else {
      onToggleConnection?.(selectedConnectNoteId, noteId);
      setSelectedConnectNoteId(null);
    }
  };

  const handleUpdateTextContent = (id: string, newText: string) => {
    const updated = elements.map((el) => {
      if (el.id === id && el.type === 'text') {
        return { ...el, text: newText };
      }
      return el;
    });
    onUpdateElements(updated);
  };

  const handleDeleteElement = (id: string) => {
    onUpdateElements(elements.filter((el) => el.id !== id));
  };

  // Get cursor style according to tool
  const getCursorClass = () => {
    if (isPanning || isSpacePressed) return 'cursor-grab active:cursor-grabbing';
    if (currentTool === 'move') return 'cursor-default';
    if (currentTool === 'connect') return 'cursor-pointer';
    if (currentTool === 'pen') return 'cursor-crosshair';
    if (currentTool === 'text') return 'cursor-text';
    if (currentTool === 'eraser') return 'cursor-cell';
    return 'cursor-default';
  };

  return (
    <div
      ref={containerRef}
      id="canvas-viewport"
      className={`relative w-full h-screen overflow-hidden bg-white select-none touch-none ${getCursorClass()}`}
      onWheel={handleWheel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onPointerLeave={handlePointerUp}
    >
      {/* Canvas Layer */}
      <canvas ref={canvasRef} className="absolute inset-0 block w-full h-full touch-none" />

      {/* SVG Layer & Interactive HTML Layer for Text Elements and Note Connections */}
      <div
        className="absolute inset-0 pointer-events-none touch-none"
        style={{
          transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.zoom})`,
          transformOrigin: '0 0',
        }}
      >
        {/* Render Connection Lines Layer */}
        <svg className="absolute overflow-visible top-0 left-0 w-full h-full pointer-events-none z-0">
          <defs>
            <linearGradient id="lineGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#6366f1" />
              <stop offset="100%" stopColor="#a855f7" />
            </linearGradient>
          </defs>
          {connections.map((conn) => {
            const fromEl = elements.find((e) => e.id === conn.fromId && e.type === 'text') as TextElement | undefined;
            const toEl = elements.find((e) => e.id === conn.toId && e.type === 'text') as TextElement | undefined;
            if (!fromEl || !toEl) return null;

            const w1 = fromEl.width || 260;
            const h1 = 110;
            const w2 = toEl.width || 260;
            const h2 = 110;

            const x1 = fromEl.x + w1 / 2;
            const y1 = fromEl.y + h1 / 2;
            const x2 = toEl.x + w2 / 2;
            const y2 = toEl.y + h2 / 2;

            const dx = Math.max(40, Math.abs(x2 - x1) * 0.4);
            const cx1 = x1 < x2 ? x1 + dx : x1 - dx;
            const cy1 = y1;
            const cx2 = x1 < x2 ? x2 - dx : x2 + dx;
            const cy2 = y2;

            const midX = (x1 + x2) / 2;
            const midY = (y1 + y2) / 2;

            return (
              <g key={conn.id} className="pointer-events-auto group">
                {/* Wide invisible stroke for easy hover & click */}
                <path
                  d={`M ${x1} ${y1} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${x2} ${y2}`}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={24}
                  className="cursor-pointer"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteConnection?.(conn.id);
                  }}
                />
                {/* Outer Glow */}
                <path
                  d={`M ${x1} ${y1} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${x2} ${y2}`}
                  fill="none"
                  stroke="#a855f7"
                  strokeWidth={5}
                  strokeOpacity={0.4}
                  className="group-hover:stroke-opacity-100 transition-all"
                />
                {/* Curved Line */}
                <path
                  d={`M ${x1} ${y1} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${x2} ${y2}`}
                  fill="none"
                  stroke="url(#lineGrad)"
                  strokeWidth={3}
                  strokeDasharray="8 4"
                  className="animate-[dash_20s_linear_infinite]"
                />
                {/* Interactive Connection Badge */}
                <foreignObject
                  x={midX - 42}
                  y={midY - 14}
                  width={84}
                  height={28}
                  className="overflow-visible"
                >
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteConnection?.(conn.id);
                    }}
                    className="w-full h-full px-2 py-1 bg-slate-900/90 hover:bg-rose-600 text-indigo-200 hover:text-white rounded-full text-[10px] font-bold shadow-lg border border-indigo-500/60 hover:border-rose-400 flex items-center justify-center gap-1 transition-all group-hover:scale-105 active:scale-95"
                    title="연결 해제 (클릭 시 연결 취소)"
                  >
                    <Link2 className="w-3 h-3 flex-shrink-0 text-indigo-400 group-hover:text-white" />
                    <span>연관노트</span>
                    <X className="w-3 h-3 text-rose-300 group-hover:text-white flex-shrink-0" />
                  </button>
                </foreignObject>
              </g>
            );
          })}
        </svg>

        {elements.map((el) => {
          if (el.type !== 'text') return null;

          const isEditing = editingTextId === el.id;
          const isSelectedForConnect = selectedConnectNoteId === el.id;
          const hasConnection = connections.some((c) => c.fromId === el.id || c.toId === el.id);

          return (
            <div
              key={el.id}
              id={`text-element-${el.id}`}
              className={`absolute pointer-events-auto group rounded-xl p-3 shadow-md border transition-all touch-none z-10 ${
                isSelectedForConnect
                  ? 'ring-4 ring-indigo-500 border-indigo-500 shadow-xl shadow-indigo-500/20 scale-[1.02]'
                  : currentTool === 'connect'
                  ? 'hover:ring-2 hover:ring-indigo-400 hover:border-indigo-400 cursor-pointer'
                  : currentTool === 'move'
                  ? 'cursor-move hover:shadow-xl hover:border-indigo-400'
                  : currentTool === 'eraser'
                  ? 'hover:ring-2 hover:ring-rose-500 cursor-pointer'
                  : ''
              }`}
              style={{
                left: `${el.x}px`,
                top: `${el.y}px`,
                width: el.width ? `${el.width}px` : '260px',
                backgroundColor: el.bgColor || '#fef08a',
                borderColor: el.bgColor === '#ffffff' ? '#e2e8f0' : 'rgba(0,0,0,0.08)',
                color: el.color || '#1e293b',
              }}
              onPointerDown={(e) => handleStartDragText(e, el.id, el.x, el.y)}
            >
              {/* Header Bar for Sticky Box */}
              <div className="flex items-center justify-between gap-2 pb-1.5 mb-1 border-b border-black/10 text-slate-600">
                <div className="flex items-center gap-1 text-[11px] font-semibold tracking-wider uppercase opacity-75">
                  <GripHorizontal className="w-3.5 h-3.5" />
                  <span>기획 메모</span>
                  {hasConnection && (
                    <span className="ml-1 px-1.5 py-0.2 bg-indigo-600 text-white rounded-full text-[9px] font-bold lowercase">
                      연결됨
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                  <button
                    onPointerDown={(e) => e.stopPropagation()}
                    onTouchStart={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => handleNoteLinkButtonClick(e, el.id)}
                    className={`p-1.5 sm:p-1 rounded-lg touch-manipulation transition-colors ${
                      isSelectedForConnect
                        ? 'bg-indigo-600 text-white'
                        : 'hover:bg-black/10 active:bg-black/20 text-slate-700'
                    }`}
                    title={isSelectedForConnect ? '선택 취소' : '다른 노트와 연결'}
                  >
                    <Link2 className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                  </button>
                  <button
                    onPointerDown={(e) => e.stopPropagation()}
                    onTouchStart={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      setEditingTextId(isEditing ? null : el.id);
                    }}
                    className="p-1.5 sm:p-1 hover:bg-black/10 active:bg-black/20 text-slate-700 rounded-lg touch-manipulation"
                    title={isEditing ? '완료' : '편집'}
                  >
                    <Edit2 className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                  </button>
                  <button
                    onPointerDown={(e) => e.stopPropagation()}
                    onTouchStart={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteElement(el.id);
                    }}
                    className="p-1.5 sm:p-1 bg-rose-500/10 hover:bg-rose-500/20 active:bg-rose-500/30 text-rose-600 rounded-lg touch-manipulation"
                    title="삭제"
                  >
                    <Trash2 className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                  </button>
                </div>
              </div>

              {/* Selection banner when active in connection mode */}
              {isSelectedForConnect && (
                <div className="mb-2 px-2 py-1 bg-indigo-600 text-white rounded-md text-[10px] font-bold flex items-center justify-between shadow">
                  <span>🔗 연결할 대상 노트를 클릭하세요</span>
                  <span className="text-[9px] opacity-80 underline cursor-pointer">다시 누르면 취소</span>
                </div>
              )}

              {/* Textarea or Formatted Content */}
              {isEditing ? (
                <textarea
                  value={el.text}
                  onChange={(e) => handleUpdateTextContent(el.id, e.target.value)}
                  onBlur={() => setEditingTextId(null)}
                  autoFocus
                  className="w-full bg-transparent border-0 outline-none resize-y text-slate-900 font-medium leading-relaxed custom-scrollbar"
                  style={{
                    fontSize: `${el.fontSize || 16}px`,
                    minHeight: '80px',
                  }}
                  placeholder="게임 기획 아이디어를 적어보세요..."
                />
              ) : (
                <div
                  onDoubleClick={() => setEditingTextId(el.id)}
                  className="whitespace-pre-wrap break-words font-medium leading-relaxed cursor-text"
                  style={{ fontSize: `${el.fontSize || 16}px` }}
                >
                  {el.text || <span className="opacity-40 font-normal">내용 없음 (더블 클릭하여 작성)</span>}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
