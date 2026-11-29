import { CanvasElement, Camera, NoteConnection, Point, TextElement } from '../types';

interface CardRect {
  x: number;
  y: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
}

const wrapTextLines = (
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] => {
  if (!text) return [];
  const paragraphs = text.split('\n');
  const result: string[] = [];

  paragraphs.forEach((paragraph) => {
    if (paragraph === '') {
      result.push('');
      return;
    }
    let currentLine = '';
    for (let i = 0; i < paragraph.length; i++) {
      const char = paragraph[i];
      const testLine = currentLine + char;
      if (ctx.measureText(testLine).width > maxWidth && currentLine.length > 0) {
        result.push(currentLine);
        currentLine = char === ' ' ? '' : char;
      } else {
        currentLine = testLine;
      }
    }
    if (currentLine.length > 0 || result.length === 0) {
      result.push(currentLine);
    }
  });

  return result;
};

const getCardRect = (
  ctx: CanvasRenderingContext2D,
  el: TextElement
): { rect: CardRect; wrappedLines: string[]; fontPx: number; lineHeight: number } => {
  const padding = 12;
  const fontPx = el.fontSize || 16;
  const lineHeight = fontPx * 1.625;

  let width = el.width || 260;
  let measuredHeight = 0;

  if (typeof document !== 'undefined') {
    const domEl = document.getElementById(`text-element-${el.id}`);
    if (domEl && domEl.offsetWidth > 0) {
      width = domEl.offsetWidth;
      measuredHeight = domEl.offsetHeight;
    }
  }

  ctx.font = `500 ${fontPx}px ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
  const innerWidth = Math.max(80, width - padding * 2);
  const displayText = el.text || '내용 없음 (더블 클릭하여 작성)';
  const wrappedLines = wrapTextLines(ctx, displayText, innerWidth);
  const estimatedHeight = Math.max(100, 40 + wrappedLines.length * lineHeight + padding);
  const height = Math.max(measuredHeight, estimatedHeight);

  return {
    rect: {
      x: el.x,
      y: el.y,
      width,
      height,
      cx: el.x + width / 2,
      cy: el.y + height / 2,
    },
    wrappedLines,
    fontPx,
    lineHeight,
  };
};

const getEdgeAnchor = (
  rect: CardRect,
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

export const captureCanvasSnapshot = (
  elements: CanvasElement[],
  camera: Camera,
  viewportWidth = 720,
  viewportHeight = 480,
  connections: NoteConnection[] = [],
  gridStyle: 'dots' | 'graph' | 'none' = 'dots',
  scale = 1,
  mimeType: 'image/png' | 'image/jpeg' = 'image/jpeg'
): string | null => {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewportWidth * scale);
    canvas.height = Math.round(viewportHeight * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.scale(scale, scale);

    // White canvas background matching the note-writing screen
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, viewportWidth, viewportHeight);

    ctx.save();
    ctx.translate(camera.x, camera.y);
    ctx.scale(camera.zoom, camera.zoom);

    // 1. Draw Grid Pattern matching InfiniteCanvas
    if (gridStyle !== 'none') {
      const gridSize = 40;
      const startX = Math.floor((-camera.x / camera.zoom) / gridSize) * gridSize - gridSize;
      const endX = Math.ceil((viewportWidth - camera.x) / camera.zoom / gridSize) * gridSize + gridSize;
      const startY = Math.floor((-camera.y / camera.zoom) / gridSize) * gridSize - gridSize;
      const endY = Math.ceil((viewportHeight - camera.y) / camera.zoom / gridSize) * gridSize + gridSize;

      if (gridStyle === 'dots') {
        ctx.fillStyle = '#cbd5e1';
        for (let x = startX; x <= endX; x += gridSize) {
          for (let y = startY; y <= endY; y += gridSize) {
            ctx.beginPath();
            ctx.arc(x, y, 1.5 / Math.sqrt(camera.zoom), 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } else if (gridStyle === 'graph') {
        ctx.strokeStyle = '#e2e8f0';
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

    // 2. Draw Pen Path Elements
    elements.forEach((el) => {
      if (el.type === 'path' && el.points.length > 0) {
        ctx.beginPath();
        ctx.strokeStyle = el.strokeColor || '#0f172a';
        ctx.lineWidth = el.strokeWidth || 4;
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

    // Pre-compute text card rects for exact edge-anchored connection lines
    const textLayouts = new Map<
      string,
      { el: TextElement; rect: CardRect; wrappedLines: string[]; fontPx: number; lineHeight: number }
    >();
    elements.forEach((el) => {
      if (el.type === 'text') {
        const layout = getCardRect(ctx, el);
        textLayouts.set(el.id, { el, ...layout });
      }
    });

    // 3. Draw Connection Lines between Text Cards (matching InfiniteCanvas SVG)
    connections.forEach((conn) => {
      const fromLayout = textLayouts.get(conn.fromId);
      const toLayout = textLayouts.get(conn.toId);
      if (!fromLayout || !toLayout) return;

      const p1 = getEdgeAnchor(fromLayout.rect, { x: toLayout.rect.cx, y: toLayout.rect.cy });
      const p2 = getEdgeAnchor(toLayout.rect, { x: fromLayout.rect.cx, y: fromLayout.rect.cy });
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      const cp1 = getControlPoint(p1, dist);
      const cp2 = getControlPoint(p2, dist);

      // Soft outer glow
      ctx.save();
      ctx.beginPath();
      ctx.strokeStyle = 'rgba(168, 85, 247, 0.22)';
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      ctx.moveTo(p1.x, p1.y);
      ctx.bezierCurveTo(cp1.x, cp1.y, cp2.x, cp2.y, p2.x, p2.y);
      ctx.stroke();

      // Gradient line
      const grad = ctx.createLinearGradient(p1.x, p1.y, p2.x, p2.y);
      grad.addColorStop(0, '#4f46e5');
      grad.addColorStop(1, '#9333ea');
      ctx.beginPath();
      ctx.strokeStyle = grad;
      ctx.lineWidth = 3;
      ctx.moveTo(p1.x, p1.y);
      ctx.bezierCurveTo(cp1.x, cp1.y, cp2.x, cp2.y, p2.x, p2.y);
      ctx.stroke();

      // White dashed overlay
      ctx.beginPath();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 10]);
      ctx.moveTo(p1.x, p1.y);
      ctx.bezierCurveTo(cp1.x, cp1.y, cp2.x, cp2.y, p2.x, p2.y);
      ctx.stroke();
      ctx.setLineDash([]);

      // Endpoint anchor dots
      [
        { pt: p1, fill: '#4f46e5' },
        { pt: p2, fill: '#9333ea' },
      ].forEach(({ pt, fill }) => {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 5, 0, Math.PI * 2);
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.stroke();
      });

      // Midpoint badge
      const midX = 0.125 * p1.x + 0.375 * cp1.x + 0.375 * cp2.x + 0.125 * p2.x;
      const midY = 0.125 * p1.y + 0.375 * cp1.y + 0.375 * cp2.y + 0.125 * p2.y;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(midX - 24, midY - 11, 48, 22, 11);
      } else {
        ctx.rect(midX - 24, midY - 11, 48, 22);
      }
      ctx.fill();
      ctx.strokeStyle = 'rgba(129, 140, 248, 0.7)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#e0e7ff';
      ctx.font = 'bold 10px ui-sans-serif, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('연결됨', midX, midY);
      ctx.restore();
    });

    // 4. Draw Sticky Text Cards matching InfiniteCanvas HTML cards
    textLayouts.forEach(({ el, rect, wrappedLines, fontPx, lineHeight }) => {
      const padding = 12;
      const isConnected = connections.some((c) => c.fromId === el.id || c.toId === el.id);

      ctx.save();
      // Drop shadow matching shadow-md
      ctx.shadowColor = 'rgba(15, 23, 42, 0.12)';
      ctx.shadowBlur = 10;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 4;

      ctx.fillStyle = el.bgColor || '#fef08a';
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(rect.x, rect.y, rect.width, rect.height, 12);
      } else {
        ctx.rect(rect.x, rect.y, rect.width, rect.height);
      }
      ctx.fill();

      // Clear shadow for border and text
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;

      ctx.strokeStyle = el.bgColor === '#ffffff' ? '#e2e8f0' : 'rgba(0, 0, 0, 0.08)';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Header divider line
      const headerDividerY = rect.y + 33;
      ctx.beginPath();
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.1)';
      ctx.lineWidth = 1;
      ctx.moveTo(rect.x + padding, headerDividerY);
      ctx.lineTo(rect.x + rect.width - padding, headerDividerY);
      ctx.stroke();

      // Header label ("기획 메모")
      ctx.fillStyle = 'rgba(71, 85, 105, 0.8)';
      ctx.font = '600 11px ui-sans-serif, system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('기획 메모', rect.x + padding, rect.y + 20);

      // Connected pill badge in header
      if (isConnected) {
        const badgeX = rect.x + padding + 54;
        const badgeY = rect.y + 12;
        ctx.fillStyle = '#4f46e5';
        ctx.beginPath();
        if (typeof ctx.roundRect === 'function') {
          ctx.roundRect(badgeX, badgeY, 38, 16, 8);
        } else {
          ctx.rect(badgeX, badgeY, 38, 16);
        }
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 9px ui-sans-serif, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('연결됨', badgeX + 19, badgeY + 8.5);
      }

      // Body text
      ctx.fillStyle = el.text ? (el.color || '#1e293b') : 'rgba(30, 41, 59, 0.4)';
      ctx.font = `${el.text ? '500' : '400'} ${fontPx}px ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';

      const bodyStartY = headerDividerY + 8;
      wrappedLines.forEach((line, idx) => {
        ctx.fillText(line, rect.x + padding, bodyStartY + idx * lineHeight);
      });

      ctx.restore();
    });

    ctx.restore();

    return mimeType === 'image/png'
      ? canvas.toDataURL('image/png')
      : canvas.toDataURL('image/jpeg', 0.85);
  } catch (err) {
    console.error('Failed to capture canvas snapshot:', err);
    return null;
  }
};

export const exportNoteScreenImage = (
  elements: CanvasElement[],
  connections: NoteConnection[],
  camera: Camera,
  gridStyle: 'dots' | 'graph' | 'none'
): string | null => {
  const viewportEl =
    typeof document !== 'undefined' ? document.getElementById('canvas-viewport') : null;
  const width = viewportEl?.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1280);
  const height = viewportEl?.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 720);
  const dpr = typeof window !== 'undefined' ? Math.min(2.5, Math.max(2, window.devicePixelRatio || 2)) : 2;

  return captureCanvasSnapshot(
    elements,
    camera,
    width,
    height,
    connections,
    gridStyle,
    dpr,
    'image/png'
  );
};
