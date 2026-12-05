import React, { useRef, useState, useEffect, useCallback, useMemo } from 'react';
import { CanvasElement, Camera, ToolType, PathElement, TextElement, Point, NoteConnection, CollaboratorCursor } from '../types';
import {
  Trash2,
  Move,
  Edit2,
  GripHorizontal,
  Link2,
  X,
  LocateFixed,
  Copy,
  ClipboardCopy,
  FlipHorizontal2,
  FlipVertical2,
  RotateCw,
  RotateCcw,
} from 'lucide-react';
import { Minimap } from './Minimap';

interface RectBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

const isPointInRect = (p: Point, r: RectBox): boolean =>
  p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height;

const isPointInPolygon = (p: Point, polygon: Point[]): boolean => {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;
    const intersect =
      yi > p.y !== yj > p.y &&
      p.x < ((xj - xi) * (p.y - yi)) / (yj - yi || 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
};

const ccw = (a: Point, b: Point, c: Point): number =>
  (c.y - a.y) * (b.x - a.x) - (b.y - a.y) * (c.x - a.x);

const onSegment = (a: Point, b: Point, p: Point): boolean =>
  p.x <= Math.max(a.x, b.x) &&
  p.x >= Math.min(a.x, b.x) &&
  p.y <= Math.max(a.y, b.y) &&
  p.y >= Math.min(a.y, b.y);

const segmentsIntersect = (a: Point, b: Point, c: Point, d: Point): boolean => {
  const d1 = ccw(c, d, a);
  const d2 = ccw(c, d, b);
  const d3 = ccw(a, b, c);
  const d4 = ccw(a, b, d);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  if (d1 === 0 && onSegment(c, d, a)) return true;
  if (d2 === 0 && onSegment(c, d, b)) return true;
  if (d3 === 0 && onSegment(a, b, c)) return true;
  if (d4 === 0 && onSegment(a, b, d)) return true;
  return false;
};

const segmentIntersectsRect = (a: Point, b: Point, r: RectBox): boolean => {
  if (isPointInRect(a, r) || isPointInRect(b, r)) return true;
  const tl = { x: r.x, y: r.y };
  const tr = { x: r.x + r.width, y: r.y };
  const br = { x: r.x + r.width, y: r.y + r.height };
  const bl = { x: r.x, y: r.y + r.height };
  return (
    segmentsIntersect(a, b, tl, tr) ||
    segmentsIntersect(a, b, tr, br) ||
    segmentsIntersect(a, b, br, bl) ||
    segmentsIntersect(a, b, bl, tl)
  );
};

const polygonIntersectsRect = (polygon: Point[], r: RectBox): boolean => {
  if (polygon.length === 0) return false;
  const corners = [
    { x: r.x, y: r.y },
    { x: r.x + r.width, y: r.y },
    { x: r.x + r.width, y: r.y + r.height },
    { x: r.x, y: r.y + r.height },
    { x: r.x + r.width / 2, y: r.y + r.height / 2 },
  ];
  if (corners.some((c) => isPointInPolygon(c, polygon))) return true;
  if (polygon.some((p) => isPointInRect(p, r))) return true;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    if (segmentIntersectsRect(a, b, r)) return true;
  }
  return false;
};

const polygonIntersectsPath = (polygon: Point[], points: Point[]): boolean => {
  if (polygon.length === 0 || points.length === 0) return false;
  if (points.some((p) => isPointInPolygon(p, polygon))) return true;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    for (let j = 0; j < polygon.length; j++) {
      const c = polygon[j];
      const d = polygon[(j + 1) % polygon.length];
      if (segmentsIntersect(a, b, c, d)) return true;
    }
  }
  return false;
};

const distToSegment = (p: Point, a: Point, b: Point): number => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
};

type TransformHandleMode =
  | 'move'
  | 'rotate'
  | 'nw'
  | 'n'
  | 'ne'
  | 'e'
  | 'se'
  | 's'
  | 'sw'
  | 'w';

interface ContentBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
}

interface LassoTransformState {
  mode: TransformHandleMode;
  startPointer: Point;
  startBounds: ContentBounds;
  dx: number;
  dy: number;
  scaleX: number;
  scaleY: number;
  anchor: Point;
  rotateRad: number;
  startAngle: number;
  pivot: Point;
}

const transformPointWithState = (p: Point, t: LassoTransformState | null): Point => {
  if (!t) return p;
  if (t.mode === 'move') {
    return { x: p.x + t.dx, y: p.y + t.dy };
  }
  if (t.mode === 'rotate') {
    const cos = Math.cos(t.rotateRad);
    const sin = Math.sin(t.rotateRad);
    const rx = p.x - t.pivot.x;
    const ry = p.y - t.pivot.y;
    return {
      x: t.pivot.x + rx * cos - ry * sin,
      y: t.pivot.y + rx * sin + ry * cos,
    };
  }
  return {
    x: t.anchor.x + (p.x - t.anchor.x) * t.scaleX,
    y: t.anchor.y + (p.y - t.anchor.y) * t.scaleY,
  };
};

const safeSignedSpan = (val: number, minMag = 6): number => {
  if (Math.abs(val) < minMag) {
    return val >= 0 ? minMag : -minMag;
  }
  return val;
};

const normalizeAngleDeg = (deg: number): number => {
  let n = deg % 360;
  if (n > 180) n -= 360;
  if (n <= -180) n += 360;
  return Math.round(n * 100) / 100;
};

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
  remoteCursors?: CollaboratorCursor[];
  ownerUid?: string;
  isSidebarOpen?: boolean;
  onPointerWorldMove?: (pos: Point) => void;
  onUpdateElements: (elements: CanvasElement[]) => void;
  onToggleConnection?: (fromId: string, toId: string) => void;
  onDeleteConnection?: (connectionId: string) => void;
  onFocusConnection?: (connectionId: string) => void;
  onFocusNoteConnections?: (noteId: string) => void;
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
  remoteCursors = [],
  ownerUid,
  isSidebarOpen = false,
  onPointerWorldMove,
  onUpdateElements,
  onToggleConnection,
  onDeleteConnection,
  onFocusConnection,
  onFocusNoteConnections,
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
  const [hoveredConnectTargetId, setHoveredConnectTargetId] = useState<string | null>(null);
  const [pointerWorldPos, setPointerWorldPos] = useState<Point | null>(null);
  const [cardSizes, setCardSizes] = useState<Record<string, { width: number; height: number }>>({});
  const cardElementsRef = useRef<Record<string, HTMLDivElement | null>>({});

  // Lasso selection & transform state
  const [lassoPoints, setLassoPoints] = useState<Point[]>([]);
  const [isDrawingLasso, setIsDrawingLasso] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [lassoTransform, setLassoTransform] = useState<LassoTransformState | null>(null);
  const isDraggingSelection = lassoTransform !== null;

  // Clipboard & pointer tracking for Ctrl+C / Ctrl+X / Ctrl+V
  const lastPointerWorldRef = useRef<Point | null>(null);
  const clipboardRef = useRef<{
    elements: CanvasElement[];
    bounds: ContentBounds;
    pasteCount: number;
    wasCut: boolean;
  } | null>(null);
  const [lassoFeedback, setLassoFeedback] = useState<string | null>(null);
  const lassoFeedbackTimerRef = useRef<number | null>(null);

  // Measure actual rendered sizes of text cards so connection lines attach cleanly to edges
  useEffect(() => {
    const observer = new ResizeObserver((entries) => {
      setCardSizes((prev) => {
        let changed = false;
        const next = { ...prev };
        entries.forEach((entry) => {
          const target = entry.target as HTMLElement;
          const id = target.dataset.elementId;
          if (!id) return;
          const w = target.offsetWidth;
          const h = target.offsetHeight;
          if (!next[id] || next[id].width !== w || next[id].height !== h) {
            next[id] = { width: w, height: h };
            changed = true;
          }
        });
        return changed ? next : prev;
      });
    });

    Object.keys(cardElementsRef.current).forEach((key) => {
      const node = cardElementsRef.current[key];
      if (node) observer.observe(node);
    });

    return () => observer.disconnect();
  }, [elements]);

  // Clear connection & lasso state when switching tools
  useEffect(() => {
    if (currentTool !== 'connect') {
      setSelectedConnectNoteId(null);
      setHoveredConnectTargetId(null);
      setPointerWorldPos(null);
    } else {
      setEditingTextId(null);
    }
    if (currentTool !== 'lasso') {
      setLassoPoints([]);
      setIsDrawingLasso(false);
      setSelectedIds([]);
      setLassoTransform(null);
    } else {
      setEditingTextId(null);
    }
  }, [currentTool]);

  // Prune selectedIds if underlying elements are deleted or undone
  useEffect(() => {
    if (selectedIds.length === 0) return;
    const validIds = new Set(elements.map((e) => e.id));
    const pruned = selectedIds.filter((id) => validIds.has(id));
    if (pruned.length !== selectedIds.length) {
      setSelectedIds(pruned);
    }
  }, [elements, selectedIds]);

  // State to track screen size for canvas redraw & off-screen collaborator cursor indicators
  const [screenSize, setScreenSize] = useState({ width: window.innerWidth, height: window.innerHeight });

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

  // Helper: get rectangle geometry for a text element
  const getCardRect = useCallback(
    (el: TextElement, delta: Point = { x: 0, y: 0 }) => {
      const measured = cardSizes[el.id];
      const width = measured?.width || el.width || 260;
      const height = measured?.height || el.height || 110;
      const x = el.x + delta.x;
      const y = el.y + delta.y;
      return { x, y, width, height, cx: x + width / 2, cy: y + height / 2 };
    },
    [cardSizes]
  );

  // Raw content bounding box of selected lasso elements (before active transform)
  const rawSelectionBounds = useMemo((): ContentBounds | null => {
    if (currentTool !== 'lasso' || selectedIds.length === 0) return null;
    const selectedSet = new Set(selectedIds);
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    elements.forEach((el) => {
      if (!selectedSet.has(el.id)) return;
      if (el.type === 'text') {
        const r = getCardRect(el);
        const rot = el.rotation || 0;
        if (Math.abs(rot) > 0.01) {
          const rad = (rot * Math.PI) / 180;
          const cos = Math.cos(rad);
          const sin = Math.sin(rad);
          const hw = r.width / 2;
          const hh = r.height / 2;
          const corners = [
            { x: -hw, y: -hh },
            { x: hw, y: -hh },
            { x: hw, y: hh },
            { x: -hw, y: hh },
          ];
          corners.forEach((c) => {
            const wx = r.cx + c.x * cos - c.y * sin;
            const wy = r.cy + c.x * sin + c.y * cos;
            minX = Math.min(minX, wx);
            minY = Math.min(minY, wy);
            maxX = Math.max(maxX, wx);
            maxY = Math.max(maxY, wy);
          });
        } else {
          minX = Math.min(minX, r.x);
          minY = Math.min(minY, r.y);
          maxX = Math.max(maxX, r.x + r.width);
          maxY = Math.max(maxY, r.y + r.height);
        }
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
    let width = maxX - minX;
    let height = maxY - minY;
    if (width < 16) {
      const midX = (minX + maxX) / 2;
      minX = midX - 8;
      maxX = midX + 8;
      width = 16;
    }
    if (height < 16) {
      const midY = (minY + maxY) / 2;
      minY = midY - 8;
      maxY = midY + 8;
      height = 16;
    }
    return {
      minX,
      minY,
      maxX,
      maxY,
      width,
      height,
      cx: (minX + maxX) / 2,
      cy: (minY + maxY) / 2,
    };
  }, [currentTool, selectedIds, elements, getCardRect]);

  // Helper: apply current transform state to a single text element's rect/size/rotation
  const getTransformedCardGeometry = useCallback(
    (el: TextElement, t: LassoTransformState | null) => {
      const base = getCardRect(el);
      const baseRot = el.rotation || 0;
      if (!t) return { ...base, rotation: baseRot };
      if (t.mode === 'move') {
        return {
          ...base,
          x: base.x + t.dx,
          y: base.y + t.dy,
          cx: base.cx + t.dx,
          cy: base.cy + t.dy,
          rotation: baseRot,
        };
      }
      if (t.mode === 'rotate') {
        const nextCenter = transformPointWithState({ x: base.cx, y: base.cy }, t);
        const deltaDeg = (t.rotateRad * 180) / Math.PI;
        return {
          ...base,
          x: nextCenter.x - base.width / 2,
          y: nextCenter.y - base.height / 2,
          cx: nextCenter.x,
          cy: nextCenter.y,
          rotation: normalizeAngleDeg(baseRot + deltaDeg),
        };
      }
      const nextCenter = transformPointWithState({ x: base.cx, y: base.cy }, t);
      const nextWidth = Math.max(120, Math.round(base.width * Math.abs(t.scaleX)));
      return {
        x: nextCenter.x - nextWidth / 2,
        y: nextCenter.y - base.height / 2,
        width: nextWidth,
        height: base.height,
        cx: nextCenter.x,
        cy: nextCenter.y,
        rotation: baseRot,
      };
    },
    [getCardRect]
  );

  // Delete, duplicate, flip, or rotate currently selected lasso elements
  const handleDeleteSelected = useCallback(() => {
    if (selectedIds.length === 0) return;
    const selectedSet = new Set(selectedIds);
    onUpdateElements(elements.filter((el) => !selectedSet.has(el.id)));
    setSelectedIds([]);
    setLassoTransform(null);
  }, [selectedIds, elements, onUpdateElements]);

  const handleDuplicateSelected = useCallback(() => {
    if (selectedIds.length === 0) return;
    const selectedSet = new Set(selectedIds);
    const offset = 28;
    const clones: CanvasElement[] = [];
    const newIds: string[] = [];

    elements.forEach((el) => {
      if (!selectedSet.has(el.id)) return;
      if (el.type === 'path') {
        const newId = 'path_' + Math.random().toString(36).substring(2, 9);
        clones.push({
          ...el,
          id: newId,
          points: el.points.map((p) => ({ x: p.x + offset, y: p.y + offset })),
        });
        newIds.push(newId);
      } else {
        const newId = 'txt_' + Math.random().toString(36).substring(2, 9);
        clones.push({
          ...el,
          id: newId,
          x: el.x + offset,
          y: el.y + offset,
        });
        newIds.push(newId);
      }
    });

    if (clones.length > 0) {
      onUpdateElements([...elements, ...clones]);
      setSelectedIds(newIds);
    }
  }, [selectedIds, elements, onUpdateElements]);

  const handleFlipSelected = useCallback(
    (axis: 'horizontal' | 'vertical') => {
      if (!rawSelectionBounds || selectedIds.length === 0) return;
      const selectedSet = new Set(selectedIds);
      const { cx, cy } = rawSelectionBounds;

      const updated = elements.map((el) => {
        if (!selectedSet.has(el.id)) return el;
        if (el.type === 'path') {
          return {
            ...el,
            points: el.points.map((p) =>
              axis === 'horizontal'
                ? { x: 2 * cx - p.x, y: p.y }
                : { x: p.x, y: 2 * cy - p.y }
            ),
          };
        }
        const rect = getCardRect(el);
        if (axis === 'horizontal') {
          return { ...el, x: 2 * cx - (rect.x + rect.width) };
        }
        return { ...el, y: 2 * cy - (rect.y + rect.height) };
      });

      onUpdateElements(updated);
    },
    [rawSelectionBounds, selectedIds, elements, getCardRect, onUpdateElements]
  );

  const showLassoFeedback = useCallback((message: string) => {
    if (lassoFeedbackTimerRef.current !== null) {
      window.clearTimeout(lassoFeedbackTimerRef.current);
    }
    setLassoFeedback(message);
    lassoFeedbackTimerRef.current = window.setTimeout(() => {
      setLassoFeedback(null);
      lassoFeedbackTimerRef.current = null;
    }, 1800);
  }, []);

  useEffect(() => {
    return () => {
      if (lassoFeedbackTimerRef.current !== null) {
        window.clearTimeout(lassoFeedbackTimerRef.current);
      }
    };
  }, []);

  const handleRotateSelected = useCallback(
    (angleDeg: number) => {
      if (!rawSelectionBounds || selectedIds.length === 0) return;
      const selectedSet = new Set(selectedIds);
      const { cx, cy } = rawSelectionBounds;
      const rad = (angleDeg * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);

      const updated = elements.map((el) => {
        if (!selectedSet.has(el.id)) return el;
        if (el.type === 'path') {
          return {
            ...el,
            points: el.points.map((p) => {
              const rx = p.x - cx;
              const ry = p.y - cy;
              return {
                x: cx + rx * cos - ry * sin,
                y: cy + rx * sin + ry * cos,
              };
            }),
          };
        }
        const rect = getCardRect(el);
        const rx = rect.cx - cx;
        const ry = rect.cy - cy;
        const nextCx = cx + rx * cos - ry * sin;
        const nextCy = cy + rx * sin + ry * cos;
        return {
          ...el,
          x: nextCx - rect.width / 2,
          y: nextCy - rect.height / 2,
          rotation: normalizeAngleDeg((el.rotation || 0) + angleDeg),
        };
      });

      onUpdateElements(updated);
    },
    [rawSelectionBounds, selectedIds, elements, getCardRect, onUpdateElements]
  );

  const handleCopySelected = useCallback(
    (isCut = false) => {
      if (!rawSelectionBounds || selectedIds.length === 0) return;
      const selectedSet = new Set(selectedIds);
      const snapshots: CanvasElement[] = [];

      elements.forEach((el) => {
        if (!selectedSet.has(el.id)) return;
        if (el.type === 'path') {
          snapshots.push({
            ...el,
            points: el.points.map((p) => ({ x: p.x, y: p.y })),
          });
        } else {
          snapshots.push({ ...el });
        }
      });

      if (snapshots.length === 0) return;

      clipboardRef.current = {
        elements: snapshots,
        bounds: { ...rawSelectionBounds },
        pasteCount: 0,
        wasCut: isCut,
      };

      if (isCut) {
        onUpdateElements(elements.filter((el) => !selectedSet.has(el.id)));
        setSelectedIds([]);
        setLassoTransform(null);
        showLassoFeedback(`${snapshots.length}개 항목을 잘라냈습니다 (Ctrl+V로 붙여넣기)`);
      } else {
        showLassoFeedback(`${snapshots.length}개 항목을 복사했습니다 (Ctrl+V로 붙여넣기)`);
      }
    },
    [rawSelectionBounds, selectedIds, elements, onUpdateElements, showLassoFeedback]
  );

  const handlePasteClipboard = useCallback(() => {
    const clip = clipboardRef.current;
    if (!clip || clip.elements.length === 0) return false;

    clip.pasteCount += 1;
    const count = clip.pasteCount;

    const vw = screenSize.width || window.innerWidth;
    const vh = screenSize.height || window.innerHeight;
    const viewLeft = -camera.x / camera.zoom;
    const viewTop = -camera.y / camera.zoom;
    const viewRight = (vw - camera.x) / camera.zoom;
    const viewBottom = (vh - camera.y) / camera.zoom;
    const viewCx = (viewLeft + viewRight) / 2;
    const viewCy = (viewTop + viewBottom) / 2;

    const isOriginalVisible =
      clip.bounds.cx >= viewLeft &&
      clip.bounds.cx <= viewRight &&
      clip.bounds.cy >= viewTop &&
      clip.bounds.cy <= viewBottom;

    let dx = 0;
    let dy = 0;

    if (isOriginalVisible) {
      const step = clip.wasCut ? Math.max(0, count - 1) : count;
      dx = 28 * step;
      dy = 28 * step;
    } else {
      const pointer = lastPointerWorldRef.current;
      const isPointerVisible =
        pointer !== null &&
        pointer.x >= viewLeft &&
        pointer.x <= viewRight &&
        pointer.y >= viewTop &&
        pointer.y <= viewBottom;
      const baseCx = isPointerVisible && pointer ? pointer.x : viewCx;
      const baseCy = isPointerVisible && pointer ? pointer.y : viewCy;
      const cascade = 24 * (count - 1);
      dx = baseCx - clip.bounds.cx + cascade;
      dy = baseCy - clip.bounds.cy + cascade;
    }

    const clones: CanvasElement[] = [];
    const newIds: string[] = [];

    clip.elements.forEach((el) => {
      if (el.type === 'path') {
        const newId = 'path_' + Math.random().toString(36).substring(2, 9);
        clones.push({
          ...el,
          id: newId,
          points: el.points.map((p) => ({ x: p.x + dx, y: p.y + dy })),
        });
        newIds.push(newId);
      } else {
        const newId = 'txt_' + Math.random().toString(36).substring(2, 9);
        clones.push({
          ...el,
          id: newId,
          x: el.x + dx,
          y: el.y + dy,
        });
        newIds.push(newId);
      }
    });

    onUpdateElements([...elements, ...clones]);
    if (currentTool !== 'lasso') {
      onSelectTool?.('lasso');
    }
    setSelectedIds(newIds);
    setLassoTransform(null);
    showLassoFeedback(`${clones.length}개 항목을 붙여넣었습니다`);
    return true;
  }, [camera, screenSize, elements, currentTool, onUpdateElements, onSelectTool, showLassoFeedback]);

  // Track spacebar for quick panning & Escape / Delete / Ctrl+C / Ctrl+X / Ctrl+V / Ctrl+D
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const active = document.activeElement as HTMLElement | null;
      const isEditableFocused = (el: HTMLElement | null) =>
        Boolean(el && (['INPUT', 'TEXTAREA'].includes(el.tagName) || el.isContentEditable));

      if (isEditableFocused(target) || isEditableFocused(active)) {
        return;
      }

      if (e.code === 'Space') {
        setIsSpacePressed(true);
        return;
      }

      if (e.code === 'Escape') {
        setSelectedConnectNoteId(null);
        setHoveredConnectTargetId(null);
        setSelectedIds([]);
        setLassoPoints([]);
        setIsDrawingLasso(false);
        setLassoTransform(null);
        return;
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && currentTool === 'lasso' && selectedIds.length > 0) {
        e.preventDefault();
        handleDeleteSelected();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
        const keyLower = e.key.toLowerCase();
        const isCopy = e.code === 'KeyC' || keyLower === 'c';
        const isCut = e.code === 'KeyX' || keyLower === 'x';
        const isPaste = e.code === 'KeyV' || keyLower === 'v';
        const isDup = e.code === 'KeyD' || keyLower === 'd';

        if (isCopy || isCut) {
          const winSel = window.getSelection();
          if (winSel && !winSel.isCollapsed && winSel.toString().length > 0) {
            return;
          }
          if (currentTool === 'lasso' && selectedIds.length > 0) {
            e.preventDefault();
            handleCopySelected(isCut);
          }
        } else if (isPaste) {
          if (clipboardRef.current && clipboardRef.current.elements.length > 0) {
            e.preventDefault();
            handlePasteClipboard();
          }
        } else if (isDup && currentTool === 'lasso' && selectedIds.length > 0) {
          e.preventDefault();
          handleDuplicateSelected();
        }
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
  }, [
    currentTool,
    selectedIds,
    handleDeleteSelected,
    handleDuplicateSelected,
    handleCopySelected,
    handlePasteClipboard,
  ]);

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

    // 2. Render Saved Pen Path Elements (with live lasso transform & selection highlight)
    const selectedSet = new Set(selectedIds);

    elements.forEach((el) => {
      if (el.type === 'path' && el.points.length > 0) {
        const isSelected = selectedSet.has(el.id);
        const pts =
          isSelected && lassoTransform
            ? el.points.map((p) => transformPointWithState(p, lassoTransform))
            : el.points;

        if (isSelected) {
          ctx.beginPath();
          ctx.strokeStyle = 'rgba(99, 102, 241, 0.28)';
          ctx.lineWidth = el.strokeWidth + 8 / camera.zoom;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let i = 1; i < pts.length; i++) {
            const p1 = pts[i - 1];
            const p2 = pts[i];
            ctx.quadraticCurveTo(p1.x, p1.y, (p1.x + p2.x) / 2, (p1.y + p2.y) / 2);
          }
          ctx.stroke();
        }

        ctx.beginPath();
        ctx.strokeStyle = el.strokeColor;
        ctx.lineWidth = el.strokeWidth;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) {
          const p1 = pts[i - 1];
          const p2 = pts[i];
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

    // 4. Render Active Lasso Polygon Overlay
    if (currentTool === 'lasso' && isDrawingLasso && lassoPoints.length > 1) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(lassoPoints[0].x, lassoPoints[0].y);
      for (let i = 1; i < lassoPoints.length; i++) {
        ctx.lineTo(lassoPoints[i].x, lassoPoints[i].y);
      }
      ctx.closePath();
      ctx.fillStyle = 'rgba(99, 102, 241, 0.12)';
      ctx.fill();
      ctx.strokeStyle = '#4f46e5';
      ctx.lineWidth = 2 / camera.zoom;
      ctx.setLineDash([6 / camera.zoom, 4 / camera.zoom]);
      ctx.stroke();
      ctx.restore();
    }

    // 5. Render Eraser Circle Cursor Overlay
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
  }, [
    elements,
    camera,
    currentPath,
    strokeColor,
    strokeWidth,
    gridStyle,
    currentTool,
    eraserCursorPos,
    eraserSize,
    selectedIds,
    lassoTransform,
    isDrawingLasso,
    lassoPoints,
  ]);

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

  // Visual bounding box (padded) for currently selected lasso elements
  const selectionBounds = useMemo(() => {
    if (currentTool !== 'lasso' || !rawSelectionBounds) return null;
    const pad = 10 / Math.max(0.5, camera.zoom);

    if (!lassoTransform || lassoTransform.mode === 'rotate') {
      return {
        x: rawSelectionBounds.minX - pad,
        y: rawSelectionBounds.minY - pad,
        width: rawSelectionBounds.width + pad * 2,
        height: rawSelectionBounds.height + pad * 2,
      };
    }

    if (lassoTransform.mode === 'move') {
      return {
        x: rawSelectionBounds.minX + lassoTransform.dx - pad,
        y: rawSelectionBounds.minY + lassoTransform.dy - pad,
        width: rawSelectionBounds.width + pad * 2,
        height: rawSelectionBounds.height + pad * 2,
      };
    }

    const sb = lassoTransform.startBounds;
    const p1 = transformPointWithState({ x: sb.minX, y: sb.minY }, lassoTransform);
    const p2 = transformPointWithState({ x: sb.maxX, y: sb.maxY }, lassoTransform);
    const minX = Math.min(p1.x, p2.x);
    const maxX = Math.max(p1.x, p2.x);
    const minY = Math.min(p1.y, p2.y);
    const maxY = Math.max(p1.y, p2.y);
    return {
      x: minX - pad,
      y: minY - pad,
      width: Math.max(16, maxX - minX) + pad * 2,
      height: Math.max(16, maxY - minY) + pad * 2,
    };
  }, [currentTool, rawSelectionBounds, lassoTransform, camera.zoom]);

  const startLassoTransform = useCallback(
    (mode: TransformHandleMode, world: Point, pointerId?: number) => {
      if (!rawSelectionBounds) return;
      if (pointerId !== undefined && containerRef.current) {
        try {
          containerRef.current.setPointerCapture(pointerId);
        } catch {}
      }
      const sb = rawSelectionBounds;
      const anchorMap: Record<TransformHandleMode, Point> = {
        move: { x: sb.cx, y: sb.cy },
        rotate: { x: sb.cx, y: sb.cy },
        nw: { x: sb.maxX, y: sb.maxY },
        n: { x: sb.cx, y: sb.maxY },
        ne: { x: sb.minX, y: sb.maxY },
        e: { x: sb.minX, y: sb.cy },
        se: { x: sb.minX, y: sb.minY },
        s: { x: sb.cx, y: sb.minY },
        sw: { x: sb.maxX, y: sb.minY },
        w: { x: sb.maxX, y: sb.cy },
      };
      const startAngle = Math.atan2(world.y - sb.cy, world.x - sb.cx);
      setLassoTransform({
        mode,
        startPointer: world,
        startBounds: sb,
        dx: 0,
        dy: 0,
        scaleX: 1,
        scaleY: 1,
        anchor: anchorMap[mode],
        rotateRad: 0,
        startAngle,
        pivot: { x: sb.cx, y: sb.cy },
      });
    },
    [rawSelectionBounds]
  );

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
    lastPointerWorldRef.current = world;
    onPointerWorldMove?.(world);

    if (currentTool === 'lasso') {
      if (selectionBounds && isPointInRect(world, selectionBounds)) {
        startLassoTransform('move', world);
      } else {
        setSelectedIds([]);
        setLassoTransform(null);
        setIsDrawingLasso(true);
        setLassoPoints([world]);
      }
    } else if (currentTool === 'pen') {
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
    } else if (currentTool === 'connect') {
      // Clicking empty canvas cancels active first-text selection
      if (selectedConnectNoteId) {
        setSelectedConnectNoteId(null);
        setHoveredConnectTargetId(null);
      }
    }
  };

  // Handle Pointer Move
  const handlePointerMove = (e: React.PointerEvent) => {
    const world = screenToWorld(e.clientX, e.clientY);
    lastPointerWorldRef.current = world;
    onPointerWorldMove?.(world);

    if (isPanning) {
      onUpdateCamera({
        ...camera,
        x: e.clientX - panStart.x,
        y: e.clientY - panStart.y,
      });
      return;
    }

    if (currentTool === 'lasso') {
      if (lassoTransform) {
        setLassoTransform((prev) => {
          if (!prev) return null;
          const dx = world.x - prev.startPointer.x;
          const dy = world.y - prev.startPointer.y;
          const sb = prev.startBounds;

          if (prev.mode === 'move') {
            return { ...prev, dx, dy };
          }

          if (prev.mode === 'rotate') {
            const currAngle = Math.atan2(world.y - prev.pivot.y, world.x - prev.pivot.x);
            let deltaAngle = currAngle - prev.startAngle;
            while (deltaAngle > Math.PI) deltaAngle -= Math.PI * 2;
            while (deltaAngle < -Math.PI) deltaAngle += Math.PI * 2;
            if (e.shiftKey) {
              const snapStep = Math.PI / 12;
              deltaAngle = Math.round(deltaAngle / snapStep) * snapStep;
            }
            return { ...prev, rotateRad: deltaAngle };
          }

          let scaleX = 1;
          let scaleY = 1;

          if (prev.mode === 'e') {
            scaleX = safeSignedSpan(sb.width + dx) / sb.width;
          } else if (prev.mode === 'w') {
            scaleX = safeSignedSpan(sb.width - dx) / sb.width;
          } else if (prev.mode === 's') {
            scaleY = safeSignedSpan(sb.height + dy) / sb.height;
          } else if (prev.mode === 'n') {
            scaleY = safeSignedSpan(sb.height - dy) / sb.height;
          } else {
            const newW = prev.mode.includes('e') ? sb.width + dx : sb.width - dx;
            const newH = prev.mode.includes('s') ? sb.height + dy : sb.height - dy;
            scaleX = safeSignedSpan(newW) / sb.width;
            scaleY = safeSignedSpan(newH) / sb.height;
            if (e.shiftKey) {
              const uniform = Math.max(Math.abs(scaleX), Math.abs(scaleY));
              scaleX = scaleX < 0 ? -uniform : uniform;
              scaleY = scaleY < 0 ? -uniform : uniform;
            }
          }

          return { ...prev, scaleX, scaleY };
        });
        return;
      }
      if (isDrawingLasso) {
        setLassoPoints((prev) => {
          const last = prev[prev.length - 1];
          if (last && Math.hypot(world.x - last.x, world.y - last.y) < 3 / camera.zoom) {
            return prev;
          }
          return [...prev, world];
        });
        return;
      }
    }

    if (currentTool === 'connect' && selectedConnectNoteId) {
      setPointerWorldPos(world);
    }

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

    if (currentTool === 'lasso') {
      if (lassoTransform) {
        const hasChange =
          (lassoTransform.mode === 'move' &&
            Math.hypot(lassoTransform.dx, lassoTransform.dy) > 0.5) ||
          (lassoTransform.mode === 'rotate' && Math.abs(lassoTransform.rotateRad) > 0.002) ||
          (lassoTransform.mode !== 'move' &&
            lassoTransform.mode !== 'rotate' &&
            (Math.abs(lassoTransform.scaleX - 1) > 0.002 ||
              Math.abs(lassoTransform.scaleY - 1) > 0.002));

        if (hasChange) {
          const selectedSet = new Set(selectedIds);
          const updated = elements.map((el) => {
            if (!selectedSet.has(el.id)) return el;
            if (el.type === 'text') {
              const nextGeom = getTransformedCardGeometry(el, lassoTransform);
              return {
                ...el,
                x: nextGeom.x,
                y: nextGeom.y,
                width: nextGeom.width,
                rotation: nextGeom.rotation,
              };
            }
            return {
              ...el,
              points: el.points.map((p) => transformPointWithState(p, lassoTransform)),
            };
          });
          onUpdateElements(updated);
        }
        setLassoTransform(null);
      } else if (isDrawingLasso) {
        let minLx = Infinity;
        let minLy = Infinity;
        let maxLx = -Infinity;
        let maxLy = -Infinity;
        lassoPoints.forEach((p) => {
          minLx = Math.min(minLx, p.x);
          minLy = Math.min(minLy, p.y);
          maxLx = Math.max(maxLx, p.x);
          maxLy = Math.max(maxLy, p.y);
        });
        const span = lassoPoints.length > 0 ? Math.hypot(maxLx - minLx, maxLy - minLy) : 0;
        const tapCenter = lassoPoints[0];

        const matchedIds: string[] = [];
        if (lassoPoints.length >= 3 && span >= 8 / camera.zoom) {
          elements.forEach((el) => {
            if (el.type === 'text') {
              if (polygonIntersectsRect(lassoPoints, getCardRect(el))) {
                matchedIds.push(el.id);
              }
            } else if (el.type === 'path') {
              if (polygonIntersectsPath(lassoPoints, el.points)) {
                matchedIds.push(el.id);
              }
            }
          });
        } else if (tapCenter) {
          // Single click / tap hit-test with lasso tool
          const hitRadius = 14 / camera.zoom;
          for (let i = elements.length - 1; i >= 0; i--) {
            const el = elements[i];
            if (el.type === 'text') {
              if (isPointInRect(tapCenter, getCardRect(el))) {
                matchedIds.push(el.id);
                break;
              }
            } else if (el.type === 'path' && el.points.length > 0) {
              const r = hitRadius + el.strokeWidth / 2;
              const hit =
                el.points.length === 1
                  ? Math.hypot(tapCenter.x - el.points[0].x, tapCenter.y - el.points[0].y) <= r
                  : el.points.some(
                      (p, idx) =>
                        idx < el.points.length - 1 &&
                        distToSegment(tapCenter, p, el.points[idx + 1]) <= r
                    );
              if (hit) {
                matchedIds.push(el.id);
                break;
              }
            }
          }
        }

        setSelectedIds(matchedIds);
        setIsDrawingLasso(false);
        setLassoPoints([]);
      }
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
    if (currentTool === 'lasso') {
      if (selectedIds.includes(id)) {
        e.stopPropagation();
        const world = screenToWorld(e.clientX, e.clientY);
        startLassoTransform('move', world, e.pointerId);
      }
      // If not selected yet, let pointerdown bubble to #canvas-viewport so lasso can start anywhere
      return;
    }

    e.stopPropagation();

    if (currentTool === 'connect') {
      setEditingTextId(null);
      if (selectedConnectNoteId === null) {
        setSelectedConnectNoteId(id);
        setPointerWorldPos(screenToWorld(e.clientX, e.clientY));
      } else if (selectedConnectNoteId === id) {
        // Clicked same text again -> cancel selection
        setSelectedConnectNoteId(null);
        setHoveredConnectTargetId(null);
      } else {
        // Clicked second text -> toggle line connection
        onToggleConnection?.(selectedConnectNoteId, id);
        setSelectedConnectNoteId(null);
        setHoveredConnectTargetId(null);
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
    setEditingTextId(null);
    if (currentTool !== 'connect') {
      onSelectTool?.('connect');
    }

    if (selectedConnectNoteId === null) {
      setSelectedConnectNoteId(noteId);
    } else if (selectedConnectNoteId === noteId) {
      setSelectedConnectNoteId(null);
      setHoveredConnectTargetId(null);
    } else {
      onToggleConnection?.(selectedConnectNoteId, noteId);
      setSelectedConnectNoteId(null);
      setHoveredConnectTargetId(null);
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
    if (isDraggingSelection) return 'cursor-grabbing';
    if (currentTool === 'move') return 'cursor-default';
    if (currentTool === 'lasso') return 'cursor-crosshair';
    if (currentTool === 'connect') return 'cursor-pointer';
    if (currentTool === 'pen') return 'cursor-crosshair';
    if (currentTool === 'text') return 'cursor-text';
    if (currentTool === 'eraser') return 'cursor-cell';
    return 'cursor-default';
  };

  // Helper: compute intersection point on card border towards target point
  const getEdgeAnchor = (
    rect: { x: number; y: number; width: number; height: number; cx: number; cy: number },
    target: Point
  ): { x: number; y: number; side: 'left' | 'right' | 'top' | 'bottom' } => {
    const dx = target.x - rect.cx;
    const dy = target.y - rect.cy;
    if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) {
      return { x: rect.x + rect.width, y: rect.cy, side: 'right' };
    }
    const hw = rect.width / 2;
    const hh = rect.height / 2;
    const tx = Math.abs(dx) > 0.001 ? hw / Math.abs(dx) : Infinity;
    const ty = Math.abs(dy) > 0.001 ? hh / Math.abs(dy) : Infinity;
    const t = Math.min(tx, ty);
    const side: 'left' | 'right' | 'top' | 'bottom' =
      tx < ty ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'bottom' : 'top';
    return {
      x: rect.cx + dx * t,
      y: rect.cy + dy * t,
      side,
    };
  };

  const getControlPoint = (
    anchor: { x: number; y: number; side: 'left' | 'right' | 'top' | 'bottom' },
    dist: number
  ): Point => {
    const offset = Math.max(40, Math.min(140, dist * 0.35));
    if (anchor.side === 'right') return { x: anchor.x + offset, y: anchor.y };
    if (anchor.side === 'left') return { x: anchor.x - offset, y: anchor.y };
    if (anchor.side === 'bottom') return { x: anchor.x, y: anchor.y + offset };
    return { x: anchor.x, y: anchor.y - offset };
  };

  const selectedSourceEl = selectedConnectNoteId
    ? (elements.find((e) => e.id === selectedConnectNoteId && e.type === 'text') as TextElement | undefined)
    : undefined;

  return (
    <div
      ref={containerRef}
      id="canvas-viewport"
      className={`relative w-full h-screen overflow-hidden bg-white select-none touch-none ${getCursorClass()}`}
      onWheel={handleWheel}
      onPointerEnter={(e) => {
        const world = screenToWorld(e.clientX, e.clientY);
        lastPointerWorldRef.current = world;
        onPointerWorldMove?.(world);
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onPointerLeave={handlePointerUp}
    >
      {/* Lasso Copy / Paste Feedback Toast */}
      {lassoFeedback && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-30 bg-slate-900/95 text-slate-100 px-3.5 py-1.5 rounded-xl shadow-xl border border-indigo-400/60 text-xs font-semibold pointer-events-none">
          {lassoFeedback}
        </div>
      )}

      {/* Active First-Selection Top Banner */}
      {currentTool === 'connect' && selectedSourceEl && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-30 bg-indigo-600 text-white px-4 py-2 rounded-full shadow-xl border border-indigo-400 flex items-center gap-2 text-xs font-bold pointer-events-auto animate-in fade-in slide-in-from-top-2">
          <Link2 className="w-4 h-4 animate-pulse flex-shrink-0" />
          <span>1번째 텍스트 선택됨 — 연결할 2번째 텍스트를 누르세요</span>
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              setSelectedConnectNoteId(null);
              setHoveredConnectTargetId(null);
            }}
            className="ml-1 px-2 py-0.5 bg-indigo-800/80 hover:bg-indigo-900 rounded-full text-[10px] transition-colors"
          >
            선택 취소
          </button>
        </div>
      )}

      {/* Canvas Layer */}
      <canvas ref={canvasRef} className="absolute inset-0 block w-full h-full touch-none" />

      {/* SVG Layer & Interactive HTML Layer for Text Elements and Connections */}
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
              <stop offset="0%" stopColor="#4f46e5" />
              <stop offset="100%" stopColor="#9333ea" />
            </linearGradient>
          </defs>

          {connections.map((conn) => {
            const fromEl = elements.find((e) => e.id === conn.fromId && e.type === 'text') as TextElement | undefined;
            const toEl = elements.find((e) => e.id === conn.toId && e.type === 'text') as TextElement | undefined;
            if (!fromEl || !toEl) return null;

            const r1 = getTransformedCardGeometry(
              fromEl,
              lassoTransform && selectedIds.includes(fromEl.id) ? lassoTransform : null
            );
            const r2 = getTransformedCardGeometry(
              toEl,
              lassoTransform && selectedIds.includes(toEl.id) ? lassoTransform : null
            );
            const p1 = getEdgeAnchor(r1, { x: r2.cx, y: r2.cy });
            const p2 = getEdgeAnchor(r2, { x: r1.cx, y: r1.cy });

            const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
            const cp1 = getControlPoint(p1, dist);
            const cp2 = getControlPoint(p2, dist);

            // Cubic Bezier midpoint at t = 0.5
            const midX = 0.125 * p1.x + 0.375 * cp1.x + 0.375 * cp2.x + 0.125 * p2.x;
            const midY = 0.125 * p1.y + 0.375 * cp1.y + 0.375 * cp2.y + 0.125 * p2.y;
            const pathD = `M ${p1.x} ${p1.y} C ${cp1.x} ${cp1.y}, ${cp2.x} ${cp2.y}, ${p2.x} ${p2.y}`;

            return (
              <g key={conn.id} className="pointer-events-auto group">
                {/* Wide invisible stroke for easy hover & click */}
                <path
                  d={pathD}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={24}
                  className="cursor-pointer"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteConnection?.(conn.id);
                  }}
                />
                {/* Outer Glow */}
                <path
                  d={pathD}
                  fill="none"
                  stroke="#a855f7"
                  strokeWidth={7}
                  strokeOpacity={0.22}
                  className="group-hover:stroke-rose-500 group-hover:stroke-opacity-40 transition-all"
                />
                {/* Solid Base Line */}
                <path
                  d={pathD}
                  fill="none"
                  stroke="url(#lineGrad)"
                  strokeWidth={3}
                  strokeLinecap="round"
                  className="group-hover:stroke-rose-500 transition-colors"
                />
                {/* Animated Flow Dash Overlay */}
                <path
                  d={pathD}
                  fill="none"
                  stroke="#ffffff"
                  strokeWidth={1.5}
                  strokeOpacity={0.65}
                  strokeDasharray="6 10"
                  className="animate-[dash_6s_linear_infinite]"
                />
                {/* Endpoint Anchor Dots */}
                <circle cx={p1.x} cy={p1.y} r={5} fill="#4f46e5" stroke="#ffffff" strokeWidth={2} />
                <circle cx={p2.x} cy={p2.y} r={5} fill="#9333ea" stroke="#ffffff" strokeWidth={2} />

                {/* Interactive Connection Badge */}
                <foreignObject
                  x={midX - 50}
                  y={midY - 14}
                  width={100}
                  height={28}
                  className="overflow-visible"
                >
                  <div className="w-full h-full bg-slate-900/95 rounded-full shadow-md border border-indigo-400/70 flex items-center justify-between overflow-hidden">
                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onFocusConnection?.(conn.id);
                      }}
                      className="flex-1 h-full px-2 hover:bg-indigo-600 text-indigo-100 hover:text-white text-[10px] font-bold flex items-center justify-center gap-1 transition-colors"
                      title="이 두 텍스트가 있는 곳으로 화면 이동"
                    >
                      <LocateFixed className="w-3 h-3 flex-shrink-0 text-indigo-300" />
                      <span>둘 보기</span>
                    </button>
                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteConnection?.(conn.id);
                      }}
                      className="h-full px-1.5 hover:bg-rose-600 text-rose-300 hover:text-white border-l border-slate-700/80 flex items-center justify-center transition-colors"
                      title="연결 해제"
                    >
                      <X className="w-3 h-3 flex-shrink-0" />
                    </button>
                  </div>
                </foreignObject>
              </g>
            );
          })}

          {/* Live Preview Line while choosing second text */}
          {currentTool === 'connect' && selectedSourceEl && (pointerWorldPos || hoveredConnectTargetId) && (() => {
            const r1 = getCardRect(selectedSourceEl);
            const targetEl =
              hoveredConnectTargetId && hoveredConnectTargetId !== selectedSourceEl.id
                ? (elements.find((e) => e.id === hoveredConnectTargetId && e.type === 'text') as TextElement | undefined)
                : undefined;

            const targetPoint = targetEl
              ? (() => {
                  const r2 = getCardRect(targetEl);
                  return getEdgeAnchor(r2, { x: r1.cx, y: r1.cy });
                })()
              : pointerWorldPos;

            if (!targetPoint) return null;

            const p1 = getEdgeAnchor(r1, targetPoint);
            const dist = Math.hypot(targetPoint.x - p1.x, targetPoint.y - p1.y);
            const cp1 = getControlPoint(p1, dist);
            const cp2 = targetEl
              ? getControlPoint(targetPoint as { x: number; y: number; side: 'left' | 'right' | 'top' | 'bottom' }, dist)
              : targetPoint;

            return (
              <g className="pointer-events-none">
                <path
                  d={`M ${p1.x} ${p1.y} C ${cp1.x} ${cp1.y}, ${cp2.x} ${cp2.y}, ${targetPoint.x} ${targetPoint.y}`}
                  fill="none"
                  stroke="#6366f1"
                  strokeWidth={3}
                  strokeDasharray="8 6"
                  strokeLinecap="round"
                />
                <circle cx={p1.x} cy={p1.y} r={5} fill="#4f46e5" stroke="#ffffff" strokeWidth={2} />
                <circle cx={targetPoint.x} cy={targetPoint.y} r={5} fill="#a855f7" stroke="#ffffff" strokeWidth={2} />
              </g>
            );
          })()}
        </svg>

        {elements.map((el) => {
          if (el.type !== 'text') return null;

          const isEditing = editingTextId === el.id;
          const isSelectedForConnect = selectedConnectNoteId === el.id;
          const isHoveredTarget =
            currentTool === 'connect' &&
            selectedConnectNoteId !== null &&
            selectedConnectNoteId !== el.id &&
            hoveredConnectTargetId === el.id;
          const isAlreadyConnectedToSelected =
            selectedConnectNoteId !== null &&
            connections.some(
              (c) =>
                (c.fromId === selectedConnectNoteId && c.toId === el.id) ||
                (c.toId === selectedConnectNoteId && c.fromId === el.id)
            );
          const hasConnection = connections.some((c) => c.fromId === el.id || c.toId === el.id);
          const isLassoSelected = currentTool === 'lasso' && selectedIds.includes(el.id);
          const liveCardGeom =
            isLassoSelected && lassoTransform
              ? getTransformedCardGeometry(el, lassoTransform)
              : null;
          const cardRotation = liveCardGeom ? liveCardGeom.rotation : el.rotation || 0;

          return (
            <div
              key={el.id}
              ref={(node) => {
                cardElementsRef.current[el.id] = node;
              }}
              data-element-id={el.id}
              id={`text-element-${el.id}`}
              className={`absolute pointer-events-auto group rounded-xl p-3 shadow-md border touch-none z-10 ${
                isDraggingSelection && isLassoSelected ? '' : 'transition-all'
              } ${
                isLassoSelected
                  ? 'ring-4 ring-indigo-500 border-indigo-500 shadow-xl shadow-indigo-500/25 cursor-move'
                  : isSelectedForConnect
                  ? 'ring-4 ring-indigo-500 border-indigo-500 shadow-xl shadow-indigo-500/25 scale-[1.02]'
                  : isHoveredTarget
                  ? isAlreadyConnectedToSelected
                    ? 'ring-4 ring-rose-500 border-rose-500 shadow-xl shadow-rose-500/20 scale-[1.02] cursor-pointer'
                    : 'ring-4 ring-violet-500 border-violet-500 shadow-xl shadow-violet-500/20 scale-[1.02] cursor-pointer'
                  : currentTool === 'connect'
                  ? 'hover:ring-2 hover:ring-indigo-400 hover:border-indigo-400 cursor-pointer'
                  : currentTool === 'move'
                  ? 'cursor-move hover:shadow-xl hover:border-indigo-400'
                  : currentTool === 'eraser'
                  ? 'hover:ring-2 hover:ring-rose-500 cursor-pointer'
                  : currentTool === 'lasso'
                  ? 'cursor-crosshair'
                  : ''
              }`}
              style={{
                left: `${liveCardGeom ? liveCardGeom.x : el.x}px`,
                top: `${liveCardGeom ? liveCardGeom.y : el.y}px`,
                width: `${liveCardGeom ? liveCardGeom.width : el.width || 260}px`,
                backgroundColor: el.bgColor || '#fef08a',
                borderColor: el.bgColor === '#ffffff' ? '#e2e8f0' : 'rgba(0,0,0,0.08)',
                color: el.color || '#1e293b',
                transform: Math.abs(cardRotation) > 0.01 ? `rotate(${cardRotation}deg)` : undefined,
                transformOrigin: 'center center',
              }}
              onPointerEnter={() => {
                if (currentTool === 'connect' && selectedConnectNoteId) {
                  setHoveredConnectTargetId(el.id);
                }
              }}
              onPointerLeave={() => {
                if (hoveredConnectTargetId === el.id) {
                  setHoveredConnectTargetId(null);
                }
              }}
              onPointerDown={(e) => handleStartDragText(e, el.id, el.x, el.y)}
            >
              {/* Header Bar for Sticky Box */}
              <div className="flex items-center justify-between gap-2 pb-1.5 mb-1 border-b border-black/10 text-slate-600">
                <div className="flex items-center gap-1 text-[11px] font-semibold tracking-wider uppercase opacity-75">
                  <GripHorizontal className="w-3.5 h-3.5" />
                  <span>기획 메모</span>
                  {hasConnection && (
                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onFocusNoteConnections?.(el.id);
                      }}
                      className="ml-1 px-1.5 py-0.2 bg-indigo-600 hover:bg-violet-600 text-white rounded-full text-[9px] font-bold flex items-center gap-0.5 transition-colors cursor-pointer"
                      title="연결된 두 텍스트 위치로 화면 바로 이동"
                    >
                      <LocateFixed className="w-2.5 h-2.5" />
                      <span>연결됨</span>
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-1 opacity-90 sm:opacity-60 sm:group-hover:opacity-100 transition-opacity">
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
                    title={isSelectedForConnect ? '선택 취소' : '다른 텍스트와 선으로 연결'}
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

              {/* Selection / Hover banner in connection mode */}
              {isSelectedForConnect && (
                <div className="mb-2 px-2 py-1 bg-indigo-600 text-white rounded-md text-[10px] font-bold flex items-center justify-between shadow">
                  <span>1번째 선택됨 — 연결할 텍스트 클릭</span>
                  <span className="text-[9px] opacity-80 underline">다시 누르면 취소</span>
                </div>
              )}
              {isHoveredTarget && (
                <div
                  className={`mb-2 px-2 py-1 text-white rounded-md text-[10px] font-bold flex items-center justify-between shadow ${
                    isAlreadyConnectedToSelected ? 'bg-rose-600' : 'bg-violet-600'
                  }`}
                >
                  <span>
                    {isAlreadyConnectedToSelected
                      ? '이미 연결됨 — 누르면 선 연결 해제'
                      : '2번째 대상 — 누르면 선으로 연결!'}
                  </span>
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
                  onDoubleClick={() => {
                    if (currentTool !== 'connect' && currentTool !== 'eraser') {
                      setEditingTextId(el.id);
                    }
                  }}
                  className={`whitespace-pre-wrap break-words font-medium leading-relaxed ${
                    currentTool === 'connect' ? 'cursor-pointer' : 'cursor-text'
                  }`}
                  style={{ fontSize: `${el.fontSize || 16}px` }}
                >
                  {el.text || <span className="opacity-40 font-normal">내용 없음 (더블 클릭하여 작성)</span>}
                </div>
              )}
            </div>
          );
        })}

        {/* Lasso Selection Bounding Box, Resize/Rotate Handles & Action Controls */}
        {currentTool === 'lasso' && selectionBounds && selectedIds.length > 0 && (() => {
          const invZoom = 1 / camera.zoom;
          const rotateDeg =
            lassoTransform?.mode === 'rotate'
              ? (lassoTransform.rotateRad * 180) / Math.PI
              : 0;
          const boxTopScreen = selectionBounds.y * camera.zoom + camera.y;
          const placeBarBelow = boxTopScreen < 135;
          const handleConfigs: {
            mode: 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
            left: string;
            top: string;
            cursor: string;
            title: string;
          }[] = [
            { mode: 'nw', left: '0%', top: '0%', cursor: 'nwse-resize', title: '좌상단 크기 조절 (Shift: 비율 유지)' },
            { mode: 'n', left: '50%', top: '0%', cursor: 'ns-resize', title: '위쪽 높이 조절' },
            { mode: 'ne', left: '100%', top: '0%', cursor: 'nesw-resize', title: '우상단 크기 조절 (Shift: 비율 유지)' },
            { mode: 'e', left: '100%', top: '50%', cursor: 'ew-resize', title: '오른쪽 너비 조절' },
            { mode: 'se', left: '100%', top: '100%', cursor: 'nwse-resize', title: '우하단 크기 조절 (Shift: 비율 유지)' },
            { mode: 's', left: '50%', top: '100%', cursor: 'ns-resize', title: '아래쪽 높이 조절' },
            { mode: 'sw', left: '0%', top: '100%', cursor: 'nesw-resize', title: '좌하단 크기 조절 (Shift: 비율 유지)' },
            { mode: 'w', left: '0%', top: '50%', cursor: 'ew-resize', title: '왼쪽 너비 조절' },
          ];

          return (
            <div
              id="lasso-selection-box"
              className="absolute pointer-events-none z-20 rounded-xl border-2 border-dashed border-indigo-500 bg-indigo-500/[0.04]"
              style={{
                left: `${selectionBounds.x}px`,
                top: `${selectionBounds.y}px`,
                width: `${selectionBounds.width}px`,
                height: `${selectionBounds.height}px`,
                transform: rotateDeg !== 0 ? `rotate(${rotateDeg}deg)` : undefined,
                transformOrigin: 'center center',
              }}
            >
              {/* Top-Center Rotation Stem & Knob */}
              <div
                className="absolute left-1/2 pointer-events-none bg-indigo-500"
                style={{
                  top: `${-28 * invZoom}px`,
                  height: `${28 * invZoom}px`,
                  width: `${1.5 * invZoom}px`,
                  transform: 'translateX(-50%)',
                }}
              />
              <button
                type="button"
                id="lasso-rotate-handle"
                aria-label="선택 영역 회전"
                title="드래그하여 자유 회전 (Shift: 15° 단위 회전)"
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  const world = screenToWorld(e.clientX, e.clientY);
                  startLassoTransform('rotate', world, e.pointerId);
                }}
                onClick={(e) => e.stopPropagation()}
                style={{
                  left: '50%',
                  top: `${-28 * invZoom}px`,
                  transform: `translate(-50%, -50%) scale(${invZoom})`,
                }}
                className="absolute pointer-events-auto touch-none w-7 h-7 rounded-full bg-white hover:bg-indigo-50 border-2 border-indigo-600 text-indigo-600 shadow-md flex items-center justify-center cursor-grab active:cursor-grabbing transition-colors"
              >
                <RotateCw className="w-3.5 h-3.5" />
              </button>

              {lassoTransform?.mode === 'rotate' && (
                <div
                  style={{
                    left: '50%',
                    top: `${-54 * invZoom}px`,
                    transform: `translate(-50%, -100%) scale(${invZoom})`,
                    transformOrigin: 'bottom center',
                  }}
                  className="absolute pointer-events-none px-2 py-0.5 rounded-md bg-slate-900/95 text-white text-[11px] font-bold border border-indigo-400/60 shadow-lg whitespace-nowrap"
                >
                  {Math.round(rotateDeg)}°
                </div>
              )}

              {/* 8 Resize / Stretch / Flip-across Handles */}
              {handleConfigs.map((h) => (
                <div
                  key={h.mode}
                  id={`lasso-handle-${h.mode}`}
                  data-handle={h.mode}
                  title={h.title}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const world = screenToWorld(e.clientX, e.clientY);
                    startLassoTransform(h.mode, world, e.pointerId);
                  }}
                  style={{
                    left: h.left,
                    top: h.top,
                    cursor: h.cursor,
                    transform: `translate(-50%, -50%) scale(${invZoom})`,
                  }}
                  className="absolute pointer-events-auto touch-none w-3.5 h-3.5 rounded-sm bg-white hover:bg-indigo-100 border-2 border-indigo-600 shadow-sm transition-colors"
                />
              ))}

              {/* Floating Action Bar Above (or Below if near top edge) Selection */}
              {!lassoTransform && (
                <div
                  className="absolute left-0 pointer-events-auto"
                  style={{
                    top: placeBarBelow ? `calc(100% + ${16 * invZoom}px)` : `${-52 * invZoom}px`,
                    transform: `scale(${invZoom})`,
                    transformOrigin: '0 0',
                  }}
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  <div
                    className={`${
                      placeBarBelow ? '' : '-translate-y-full'
                    } flex items-center gap-0.5 bg-slate-900/95 text-slate-100 px-2 py-1 rounded-xl shadow-xl border border-indigo-500/60 backdrop-blur-md whitespace-nowrap`}
                  >
                    <span className="text-[11px] font-bold text-indigo-300 px-1.5 flex items-center gap-1">
                      <Move className="w-3 h-3" />
                      {selectedIds.length}개 선택
                    </span>
                    <div className="w-px h-4 bg-slate-700 mx-0.5" />
                    <button
                      type="button"
                      id="lasso-flip-x-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleFlipSelected('horizontal');
                      }}
                      className="px-2 py-1 rounded-lg hover:bg-indigo-600/30 text-indigo-200 hover:text-white text-[11px] font-semibold flex items-center gap-1 transition-colors"
                      title="좌우 반전"
                    >
                      <FlipHorizontal2 className="w-3.5 h-3.5" />
                      <span>좌우 반전</span>
                    </button>
                    <button
                      type="button"
                      id="lasso-flip-y-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleFlipSelected('vertical');
                      }}
                      className="px-2 py-1 rounded-lg hover:bg-indigo-600/30 text-indigo-200 hover:text-white text-[11px] font-semibold flex items-center gap-1 transition-colors"
                      title="상하 반전"
                    >
                      <FlipVertical2 className="w-3.5 h-3.5" />
                      <span>상하 반전</span>
                    </button>
                    <button
                      type="button"
                      id="lasso-rotate-ccw-90-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleRotateSelected(-90);
                      }}
                      className="px-1.5 py-1 rounded-lg hover:bg-indigo-600/30 text-indigo-200 hover:text-white text-[11px] font-semibold flex items-center gap-1 transition-colors"
                      title="반시계 방향 90° 회전"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>-90°</span>
                    </button>
                    <button
                      type="button"
                      id="lasso-rotate-90-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleRotateSelected(90);
                      }}
                      className="px-1.5 py-1 rounded-lg hover:bg-indigo-600/30 text-indigo-200 hover:text-white text-[11px] font-semibold flex items-center gap-1 transition-colors"
                      title="시계 방향 90° 회전"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                      <span>+90°</span>
                    </button>
                    <div className="w-px h-4 bg-slate-700 mx-0.5" />
                    <button
                      type="button"
                      id="lasso-copy-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleCopySelected(false);
                      }}
                      className="px-2 py-1 rounded-lg hover:bg-indigo-600/30 text-indigo-200 hover:text-white text-[11px] font-semibold flex items-center gap-1 transition-colors"
                      title="복사 (Ctrl+C · Ctrl+V로 붙여넣기)"
                    >
                      <ClipboardCopy className="w-3.5 h-3.5" />
                      <span>복사</span>
                    </button>
                    <button
                      type="button"
                      id="lasso-duplicate-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDuplicateSelected();
                      }}
                      className="px-2 py-1 rounded-lg hover:bg-indigo-600/30 text-indigo-200 hover:text-white text-[11px] font-semibold flex items-center gap-1 transition-colors"
                      title="선택 항목 복제 (Ctrl+D)"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>복제</span>
                    </button>
                    <button
                      type="button"
                      id="lasso-delete-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteSelected();
                      }}
                      className="px-2 py-1 rounded-lg hover:bg-rose-600/30 text-rose-300 hover:text-rose-200 text-[11px] font-semibold flex items-center gap-1 transition-colors"
                      title="선택 항목 삭제 (Delete)"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>삭제</span>
                    </button>
                    <button
                      type="button"
                      id="lasso-clear-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedIds([]);
                      }}
                      className="p-1 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white transition-colors"
                      title="선택 해제 (Esc)"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* Remote Collaborator Live Mouse Cursors */}
        {remoteCursors.map((cursor) => {
          const isOwner = Boolean(ownerUid && cursor.uid === ownerUid);
          const displayLabel = cursor.displayName || cursor.email.split('@')[0];
          return (
            <div
              key={cursor.uid}
              data-testid={`remote-cursor-${cursor.uid}`}
              className="absolute pointer-events-none z-30"
              style={{
                left: `${cursor.x}px`,
                top: `${cursor.y}px`,
                transform: `scale(${1 / camera.zoom})`,
                transformOrigin: '0 0',
                transition: 'left 220ms linear, top 220ms linear',
              }}
            >
              <svg
                width="22"
                height="22"
                viewBox="0 0 24 24"
                fill="none"
                className="drop-shadow-md -translate-x-[2px] -translate-y-[2px]"
              >
                <path
                  d="M4 3L11.2 20.5L13.8 13.8L20.5 11.2L4 3Z"
                  fill={cursor.color}
                  stroke="#ffffff"
                  strokeWidth="2"
                  strokeLinejoin="round"
                />
              </svg>
              <div
                className="ml-3.5 -mt-1 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-bold text-white shadow-lg whitespace-nowrap border border-white/30"
                style={{ backgroundColor: cursor.color }}
              >
                {cursor.photoURL && (
                  <img
                    src={cursor.photoURL}
                    alt={displayLabel}
                    className="w-3.5 h-3.5 rounded-full object-cover border border-white/50"
                    referrerPolicy="no-referrer"
                  />
                )}
                <span>{displayLabel}</span>
                {isOwner && (
                  <span className="px-1 py-0.2 rounded bg-black/25 text-[9px] font-extrabold">
                    소유자
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Off-screen Collaborator Cursor Edge Indicators (Click to jump to their cursor) */}
      {remoteCursors.map((cursor) => {
        const vw = screenSize.width || window.innerWidth;
        const vh = screenSize.height || window.innerHeight;
        const sx = cursor.x * camera.zoom + camera.x;
        const sy = cursor.y * camera.zoom + camera.y;
        const minVisibleX = isSidebarOpen && vw >= 1024 ? 332 : 16;
        const isOffScreen = sx < minVisibleX || sx > vw - 16 || sy < 56 || sy > vh - 76;
        if (!isOffScreen) return null;

        const padLeft = isSidebarOpen && vw >= 1024 ? 380 : 76;
        const padRight = 76;
        const padTop = 70;
        const padBottom = 88;
        const clampedX = Math.max(padLeft, Math.min(vw - padRight, sx));
        const clampedY = Math.max(padTop, Math.min(vh - padBottom, sy));
        const angleDeg = (Math.atan2(sy - vh / 2, sx - vw / 2) * 180) / Math.PI;
        const isOwner = Boolean(ownerUid && cursor.uid === ownerUid);
        const displayLabel = cursor.displayName || cursor.email.split('@')[0];

        return (
          <button
            key={`edge-${cursor.uid}`}
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onUpdateCamera({
                ...camera,
                x: vw / 2 - cursor.x * camera.zoom,
                y: vh / 2 - cursor.y * camera.zoom,
              });
            }}
            style={{
              left: `${clampedX}px`,
              top: `${clampedY}px`,
              transform: 'translate(-50%, -50%)',
              backgroundColor: cursor.color,
            }}
            className="fixed z-20 px-2.5 py-1 rounded-lg text-[11px] font-bold text-white shadow-xl border border-white/40 flex items-center gap-1.5 hover:scale-105 active:scale-95 transition-transform cursor-pointer"
            title={`${displayLabel}님 위치로 화면 이동`}
          >
            <span
              className="inline-block text-[10px] leading-none"
              style={{ transform: `rotate(${angleDeg}deg)` }}
            >
              ➜
            </span>
            <span className="truncate max-w-[110px]">
              {displayLabel}
              {isOwner ? ' (소유자)' : ''}
            </span>
          </button>
        );
      })}

      {/* Interactive Canvas Minimap */}
      <Minimap
        elements={elements}
        connections={connections}
        camera={camera}
        cardSizes={cardSizes}
        screenSize={screenSize}
        remoteCursors={remoteCursors}
        isSidebarOpen={isSidebarOpen}
        onUpdateCamera={onUpdateCamera}
      />
    </div>
  );
};
