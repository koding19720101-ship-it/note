import React, { useRef, useState, useEffect, useMemo, useCallback } from 'react';
import {
  CanvasElement,
  Camera,
  CollaboratorCursor,
  NoteConnection,
  Point,
  TextElement,
} from '../types';
import { Map as MapIcon, Maximize2, Minimize2, RotateCcw } from 'lucide-react';

interface MinimapProps {
  elements: CanvasElement[];
  connections: NoteConnection[];
  camera: Camera;
  cardSizes: Record<string, { width: number; height: number }>;
  screenSize: { width: number; height: number };
  remoteCursors: CollaboratorCursor[];
  isSidebarOpen: boolean;
  onUpdateCamera: (camera: Camera) => void;
}

interface WorldMapping {
  minX: number;
  minY: number;
  scale: number;
  offsetX: number;
  offsetY: number;
  mapW: number;
  mapH: number;
}

export const Minimap: React.FC<MinimapProps> = ({
  elements,
  connections,
  camera,
  cardSizes,
  screenSize,
  remoteCursors,
  isSidebarOpen,
  onUpdateCamera,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const isCompact = screenSize.width > 0 && screenSize.width < 640;
  const mapW = isCompact ? 156 : 204;
  const mapH = isCompact ? 100 : 130;

  const leftInset = isSidebarOpen && screenSize.width >= 1024 ? 320 : 0;
  const visibleW = Math.max(120, (screenSize.width || window.innerWidth) - leftInset);
  const visibleH = Math.max(120, screenSize.height || window.innerHeight);

  const viewportWorld = useMemo(
    () => ({
      x: (-camera.x + leftInset) / camera.zoom,
      y: -camera.y / camera.zoom,
      width: visibleW / camera.zoom,
      height: visibleH / camera.zoom,
    }),
    [camera, leftInset, visibleW, visibleH]
  );

  const getCardRect = useCallback(
    (el: TextElement) => {
      const measured = cardSizes[el.id];
      const width = measured?.width || el.width || 260;
      const height = measured?.height || el.height || 110;
      return { x: el.x, y: el.y, width, height, cx: el.x + width / 2, cy: el.y + height / 2 };
    },
    [cardSizes]
  );

  // Compute combined world bounds covering all elements, cursors, and current viewport
  const computedMapping = useMemo((): WorldMapping => {
    let minX = viewportWorld.x;
    let minY = viewportWorld.y;
    let maxX = viewportWorld.x + viewportWorld.width;
    let maxY = viewportWorld.y + viewportWorld.height;

    elements.forEach((el) => {
      if (el.type === 'text') {
        const r = getCardRect(el);
        minX = Math.min(minX, r.x);
        minY = Math.min(minY, r.y);
        maxX = Math.max(maxX, r.x + r.width);
        maxY = Math.max(maxY, r.y + r.height);
      } else if (el.type === 'path' && el.points.length > 0) {
        el.points.forEach((p) => {
          minX = Math.min(minX, p.x);
          minY = Math.min(minY, p.y);
          maxX = Math.max(maxX, p.x);
          maxY = Math.max(maxY, p.y);
        });
      }
    });

    remoteCursors.forEach((c) => {
      minX = Math.min(minX, c.x);
      minY = Math.min(minY, c.y);
      maxX = Math.max(maxX, c.x);
      maxY = Math.max(maxY, c.y);
    });

    const rawW = Math.max(1200, maxX - minX);
    const rawH = Math.max(800, maxY - minY);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;

    const paddedW = rawW * 1.25;
    const paddedH = rawH * 1.25;
    const worldMinX = cx - paddedW / 2;
    const worldMinY = cy - paddedH / 2;

    const innerPad = 6;
    const availW = mapW - innerPad * 2;
    const availH = mapH - innerPad * 2;
    const scale = Math.min(availW / paddedW, availH / paddedH);

    const drawW = paddedW * scale;
    const drawH = paddedH * scale;
    const offsetX = innerPad + (availW - drawW) / 2;
    const offsetY = innerPad + (availH - drawH) / 2;

    return {
      minX: worldMinX,
      minY: worldMinY,
      scale,
      offsetX,
      offsetY,
      mapW,
      mapH,
    };
  }, [elements, remoteCursors, viewportWorld, getCardRect, mapW, mapH]);

  // Freeze mapping during active minimap drag so viewport dragging stays linear and jitter-free
  const dragMappingRef = useRef<WorldMapping | null>(null);
  const grabOffsetWorldRef = useRef<Point | null>(null);

  const activeMapping = isDragging && dragMappingRef.current ? dragMappingRef.current : computedMapping;

  // Render minimap canvas
  useEffect(() => {
    if (isCollapsed) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = mapW * dpr;
    canvas.height = mapH * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Light crisp paper surface
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, mapW, mapH);

    const { minX, minY, scale, offsetX, offsetY } = activeMapping;
    const toMapX = (wx: number) => offsetX + (wx - minX) * scale;
    const toMapY = (wy: number) => offsetY + (wy - minY) * scale;

    // Subtle origin crosshair at (0, 0)
    const ox = toMapX(0);
    const oy = toMapY(0);
    ctx.save();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 3]);
    if (ox >= 0 && ox <= mapW) {
      ctx.beginPath();
      ctx.moveTo(ox, 0);
      ctx.lineTo(ox, mapH);
      ctx.stroke();
    }
    if (oy >= 0 && oy <= mapH) {
      ctx.beginPath();
      ctx.moveTo(0, oy);
      ctx.lineTo(mapW, oy);
      ctx.stroke();
    }
    ctx.restore();

    // 1. Connections between text cards
    if (connections.length > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(99, 102, 241, 0.55)';
      ctx.lineWidth = 1;
      connections.forEach((conn) => {
        const fromEl = elements.find((e) => e.id === conn.fromId && e.type === 'text') as
          | TextElement
          | undefined;
        const toEl = elements.find((e) => e.id === conn.toId && e.type === 'text') as
          | TextElement
          | undefined;
        if (!fromEl || !toEl) return;
        const r1 = getCardRect(fromEl);
        const r2 = getCardRect(toEl);
        ctx.beginPath();
        ctx.moveTo(toMapX(r1.cx), toMapY(r1.cy));
        ctx.lineTo(toMapX(r2.cx), toMapY(r2.cy));
        ctx.stroke();
      });
      ctx.restore();
    }

    // 2. Pen strokes
    elements.forEach((el) => {
      if (el.type !== 'path' || el.points.length === 0) return;
      const isWhite = el.strokeColor.toLowerCase() === '#ffffff';
      ctx.beginPath();
      ctx.strokeStyle = isWhite ? '#94a3b8' : el.strokeColor;
      ctx.lineWidth = Math.max(1.1, Math.min(3, el.strokeWidth * scale));
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.moveTo(toMapX(el.points[0].x), toMapY(el.points[0].y));
      if (el.points.length === 1) {
        ctx.lineTo(toMapX(el.points[0].x) + 0.5, toMapY(el.points[0].y) + 0.5);
      } else {
        for (let i = 1; i < el.points.length; i++) {
          ctx.lineTo(toMapX(el.points[i].x), toMapY(el.points[i].y));
        }
      }
      ctx.stroke();
    });

    // 3. Text sticky cards
    elements.forEach((el) => {
      if (el.type !== 'text') return;
      const r = getCardRect(el);
      const rx = toMapX(r.x);
      const ry = toMapY(r.y);
      const rw = Math.max(4, r.width * scale);
      const rh = Math.max(3, r.height * scale);

      ctx.fillStyle = el.bgColor && el.bgColor !== '#ffffff' ? el.bgColor : '#e2e8f0';
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.25)';
      ctx.lineWidth = 0.75;
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeRect(rx, ry, rw, rh);
    });

    // 4. Remote collaborator cursors
    remoteCursors.forEach((cursor) => {
      const cx = toMapX(cursor.x);
      const cy = toMapY(cursor.y);
      ctx.beginPath();
      ctx.arc(cx, cy, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = cursor.color || '#6366f1';
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
    });

    // 5. Current viewport frame
    const vx = toMapX(viewportWorld.x);
    const vy = toMapY(viewportWorld.y);
    const vw = Math.max(8, viewportWorld.width * scale);
    const vh = Math.max(6, viewportWorld.height * scale);

    ctx.fillStyle = 'rgba(79, 70, 229, 0.14)';
    ctx.fillRect(vx, vy, vw, vh);
    ctx.strokeStyle = '#4f46e5';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(vx, vy, vw, vh);
  }, [
    isCollapsed,
    mapW,
    mapH,
    activeMapping,
    elements,
    connections,
    remoteCursors,
    viewportWorld,
    getCardRect,
  ]);

  const mapPointerToWorld = (clientX: number, clientY: number, mapping: WorldMapping): Point => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const lx = clientX - rect.left;
    const ly = clientY - rect.top;
    return {
      x: mapping.minX + (lx - mapping.offsetX) / mapping.scale,
      y: mapping.minY + (ly - mapping.offsetY) / mapping.scale,
    };
  };

  const panToViewportCenter = (centerWorld: Point) => {
    const targetScreenCenterX = leftInset + visibleW / 2;
    const targetScreenCenterY = visibleH / 2;
    onUpdateCamera({
      ...camera,
      x: targetScreenCenterX - centerWorld.x * camera.zoom,
      y: targetScreenCenterY - centerWorld.y * camera.zoom,
    });
  };

  const handleMinimapPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}

    const mapping = computedMapping;
    dragMappingRef.current = mapping;
    setIsDragging(true);

    const worldPos = mapPointerToWorld(e.clientX, e.clientY, mapping);
    const insideViewport =
      worldPos.x >= viewportWorld.x &&
      worldPos.x <= viewportWorld.x + viewportWorld.width &&
      worldPos.y >= viewportWorld.y &&
      worldPos.y <= viewportWorld.y + viewportWorld.height;

    if (insideViewport) {
      const vpCenterX = viewportWorld.x + viewportWorld.width / 2;
      const vpCenterY = viewportWorld.y + viewportWorld.height / 2;
      grabOffsetWorldRef.current = {
        x: worldPos.x - vpCenterX,
        y: worldPos.y - vpCenterY,
      };
    } else {
      grabOffsetWorldRef.current = { x: 0, y: 0 };
      panToViewportCenter(worldPos);
    }
  };

  const handleMinimapPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.stopPropagation();
    if (!isDragging || !dragMappingRef.current) return;
    const worldPos = mapPointerToWorld(e.clientX, e.clientY, dragMappingRef.current);
    const offset = grabOffsetWorldRef.current || { x: 0, y: 0 };
    panToViewportCenter({
      x: worldPos.x - offset.x,
      y: worldPos.y - offset.y,
    });
  };

  const handleMinimapPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.stopPropagation();
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {}
    setIsDragging(false);
    dragMappingRef.current = null;
    grabOffsetWorldRef.current = null;
  };

  const handleMinimapWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const zoomFactor = e.deltaY < 0 ? 1.1 : 0.9;
    const newZoom = Math.max(0.15, Math.min(5.0, camera.zoom * zoomFactor));
    const anchorX = leftInset + visibleW / 2;
    const anchorY = visibleH / 2;
    const newX = anchorX - (anchorX - camera.x) * (newZoom / camera.zoom);
    const newY = anchorY - (anchorY - camera.y) * (newZoom / camera.zoom);
    onUpdateCamera({ x: newX, y: newY, zoom: newZoom });
  };

  const handleFitAllElements = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (elements.length === 0) {
      onUpdateCamera({ x: leftInset, y: 0, zoom: 1 });
      return;
    }

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    elements.forEach((el) => {
      if (el.type === 'text') {
        const r = getCardRect(el);
        minX = Math.min(minX, r.x);
        minY = Math.min(minY, r.y);
        maxX = Math.max(maxX, r.x + r.width);
        maxY = Math.max(maxY, r.y + r.height);
      } else if (el.type === 'path' && el.points.length > 0) {
        el.points.forEach((p) => {
          minX = Math.min(minX, p.x);
          minY = Math.min(minY, p.y);
          maxX = Math.max(maxX, p.x);
          maxY = Math.max(maxY, p.y);
        });
      }
    });

    if (minX === Infinity) {
      onUpdateCamera({ x: leftInset, y: 0, zoom: 1 });
      return;
    }

    const boxW = Math.max(160, maxX - minX);
    const boxH = Math.max(120, maxY - minY);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const availW = Math.max(240, visibleW - 120);
    const availH = Math.max(200, visibleH - 180);
    const targetZoom = Math.max(0.15, Math.min(1.2, Math.min(availW / boxW, availH / boxH)));

    onUpdateCamera({
      x: leftInset + visibleW / 2 - cx * targetZoom,
      y: visibleH / 2 - cy * targetZoom,
      zoom: targetZoom,
    });
  };

  const handleResetOrigin = (e: React.MouseEvent) => {
    e.stopPropagation();
    onUpdateCamera({ x: leftInset, y: 0, zoom: 1 });
  };

  if (isCollapsed) {
    return (
      <div
        id="canvas-minimap-collapsed"
        onPointerDown={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
        className="fixed bottom-20 right-3 xl:bottom-4 xl:right-4 z-20"
      >
        <button
          type="button"
          id="minimap-expand-btn"
          onClick={() => setIsCollapsed(false)}
          className="bg-slate-900/95 hover:bg-slate-800 text-slate-100 px-3 py-2 rounded-xl shadow-xl border border-slate-700/80 backdrop-blur-md flex items-center gap-1.5 text-xs font-semibold transition-all whitespace-nowrap"
          title="미니맵 열기"
        >
          <MapIcon className="w-4 h-4 text-indigo-400" />
          <span>미니맵</span>
        </button>
      </div>
    );
  }

  return (
    <div
      id="canvas-minimap"
      onPointerDown={(e) => e.stopPropagation()}
      onPointerMove={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onWheel={handleMinimapWheel}
      className="fixed bottom-20 right-3 xl:bottom-4 xl:right-4 z-20 bg-slate-900/95 text-slate-100 p-2 rounded-2xl shadow-2xl border border-slate-700/80 backdrop-blur-md flex flex-col gap-1.5 select-none"
    >
      {/* Header Controls */}
      <div className="flex items-center justify-between gap-2 px-0.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <MapIcon className="w-3.5 h-3.5 text-indigo-400 flex-shrink-0" />
          <span className="text-[11px] font-bold text-slate-100 whitespace-nowrap">미니맵</span>
          <span className="text-[10px] font-mono tabular-nums text-slate-400 whitespace-nowrap">
            {Math.round(camera.zoom * 100)}%
          </span>
        </div>
        <div className="flex items-center gap-0.5 flex-shrink-0">
          <button
            type="button"
            id="minimap-fit-btn"
            onClick={handleFitAllElements}
            className="p-1 rounded-lg hover:bg-slate-800 text-slate-300 hover:text-indigo-300 transition-colors"
            title="전체 작업물 한눈에 보기"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            id="minimap-origin-btn"
            onClick={handleResetOrigin}
            className="p-1 rounded-lg hover:bg-slate-800 text-slate-300 hover:text-indigo-300 transition-colors"
            title="시작 위치(100%)로 이동"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            id="minimap-collapse-btn"
            onClick={() => setIsCollapsed(true)}
            className="p-1 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white transition-colors"
            title="미니맵 접기"
          >
            <Minimize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Interactive Minimap Viewport Canvas */}
      <canvas
        ref={canvasRef}
        id="minimap-canvas"
        width={mapW}
        height={mapH}
        style={{ width: `${mapW}px`, height: `${mapH}px` }}
        onPointerDown={handleMinimapPointerDown}
        onPointerMove={handleMinimapPointerMove}
        onPointerUp={handleMinimapPointerUp}
        onPointerCancel={handleMinimapPointerUp}
        className={`rounded-xl border border-slate-700/70 touch-none block ${
          isDragging ? 'cursor-grabbing' : 'cursor-grab'
        }`}
      />
    </div>
  );
};
