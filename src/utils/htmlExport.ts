import { PathElement, Point, Project, TextElement } from '../types';

const escapeHtml = (str: string): string =>
  str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const sanitizeCssColor = (color: string | undefined, fallback: string): string => {
  if (!color) return fallback;
  const trimmed = color.trim();
  if (/^#[0-9a-fA-F]{3,8}$/.test(trimmed)) return trimmed;
  if (/^rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+(?:\s*,\s*[\d.]+)?\s*\)$/.test(trimmed)) return trimmed;
  return fallback;
};

interface CardRect {
  x: number;
  y: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
}

const getTextBoxSize = (el: TextElement): { width: number; height: number } => {
  if (typeof document !== 'undefined') {
    const domEl = document.getElementById(`text-element-${el.id}`);
    if (domEl && domEl.offsetWidth > 0 && domEl.offsetHeight > 0) {
      return { width: domEl.offsetWidth, height: domEl.offsetHeight };
    }
  }
  const width = el.width || 260;
  const lineCount = Math.max(2, (el.text || '').split('\n').length);
  const fontPx = el.fontSize || 16;
  const height = Math.max(110, 44 + lineCount * fontPx * 1.625 + 16);
  return { width, height };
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

const buildSmoothSvgPath = (points: Point[], offsetX: number, offsetY: number): string => {
  if (points.length === 0) return '';
  if (points.length === 1) {
    const x = (points[0].x + offsetX).toFixed(2);
    const y = (points[0].y + offsetY).toFixed(2);
    return `M ${x} ${y} L ${x} ${y}`;
  }
  let d = `M ${(points[0].x + offsetX).toFixed(2)} ${(points[0].y + offsetY).toFixed(2)}`;
  for (let i = 1; i < points.length; i++) {
    const p1 = points[i - 1];
    const p2 = points[i];
    const midX = ((p1.x + p2.x) / 2 + offsetX).toFixed(2);
    const midY = ((p1.y + p2.y) / 2 + offsetY).toFixed(2);
    d += ` Q ${(p1.x + offsetX).toFixed(2)} ${(p1.y + offsetY).toFixed(2)} ${midX} ${midY}`;
  }
  return d;
};

export const generateNoteHTML = (
  project: Project,
  gridStyle: 'dots' | 'graph' | 'none' = 'dots'
): string => {
  const elements = project.elements || [];
  const connections = project.connections || [];
  const textElements = elements.filter((e): e is TextElement => e.type === 'text');
  const pathElements = elements.filter((e): e is PathElement => e.type === 'path');

    // Compute full bounding box across ALL elements (not clipped to current viewport)
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    const textSizes = new Map<string, { width: number; height: number }>();

    textElements.forEach((el) => {
      const size = getTextBoxSize(el);
      textSizes.set(el.id, size);
      minX = Math.min(minX, el.x);
      minY = Math.min(minY, el.y);
      maxX = Math.max(maxX, el.x + size.width);
      maxY = Math.max(maxY, el.y + size.height);
    });

    pathElements.forEach((p) => {
      p.points.forEach((pt) => {
        const pad = (p.strokeWidth || 4) / 2;
        minX = Math.min(minX, pt.x - pad);
        minY = Math.min(minY, pt.y - pad);
        maxX = Math.max(maxX, pt.x + pad);
        maxY = Math.max(maxY, pt.y + pad);
      });
    });

    if (minX === Infinity) {
      minX = 0;
      minY = 0;
      maxX = 1200;
      maxY = 800;
    }

    const padding = 80;
    // Align grid offset to 40px multiples so grid dots/lines match canvas coordinates cleanly
    const originX = Math.floor((minX - padding) / 40) * 40;
    const originY = Math.floor((minY - padding) / 40) * 40;
    const offsetX = -originX;
    const offsetY = -originY;

    const boardWidth = Math.max(900, Math.ceil(maxX - originX + padding));
    const boardHeight = Math.max(600, Math.ceil(maxY - originY + padding));

    // Build SVG pen paths
    const svgPathsHtml = pathElements
      .map((el) => {
        if (!el.points || el.points.length === 0) return '';
        const d = buildSmoothSvgPath(el.points, offsetX, offsetY);
        const strokeColor = sanitizeCssColor(el.strokeColor, '#0f172a');
        const strokeWidth = Math.max(1, Number(el.strokeWidth) || 4);
        return `<path d="${d}" fill="none" stroke="${strokeColor}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" />`;
      })
      .join('\n        ');

    // Build card rect map in exported board coordinates
    const cardRectMap = new Map<string, CardRect>();
    textElements.forEach((el) => {
      const size = textSizes.get(el.id) || { width: 260, height: 110 };
      const x = el.x + offsetX;
      const y = el.y + offsetY;
      cardRectMap.set(el.id, {
        x,
        y,
        width: size.width,
        height: size.height,
        cx: x + size.width / 2,
        cy: y + size.height / 2,
      });
    });

    // Build SVG connection lines
    const svgConnectionsHtml = connections
      .map((conn) => {
        const r1 = cardRectMap.get(conn.fromId);
        const r2 = cardRectMap.get(conn.toId);
        if (!r1 || !r2) return '';

        const p1 = getEdgeAnchor(r1, { x: r2.cx, y: r2.cy });
        const p2 = getEdgeAnchor(r2, { x: r1.cx, y: r1.cy });
        const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
        const cp1 = getControlPoint(p1, dist);
        const cp2 = getControlPoint(p2, dist);

        const pathD = `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} C ${cp1.x.toFixed(2)} ${cp1.y.toFixed(2)}, ${cp2.x.toFixed(2)} ${cp2.y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
        const midX = (0.125 * p1.x + 0.375 * cp1.x + 0.375 * cp2.x + 0.125 * p2.x).toFixed(2);
        const midY = (0.125 * p1.y + 0.375 * cp1.y + 0.375 * cp2.y + 0.125 * p2.y).toFixed(2);

        return `
        <g>
          <path d="${pathD}" fill="none" stroke="rgba(168,85,247,0.22)" stroke-width="7" stroke-linecap="round" />
          <path d="${pathD}" fill="none" stroke="url(#connGrad)" stroke-width="3" stroke-linecap="round" />
          <path d="${pathD}" fill="none" stroke="rgba(255,255,255,0.7)" stroke-width="1.5" stroke-dasharray="6 10" />
          <circle cx="${p1.x.toFixed(2)}" cy="${p1.y.toFixed(2)}" r="5" fill="#4f46e5" stroke="#ffffff" stroke-width="2" />
          <circle cx="${p2.x.toFixed(2)}" cy="${p2.y.toFixed(2)}" r="5" fill="#9333ea" stroke="#ffffff" stroke-width="2" />
          <g transform="translate(${midX}, ${midY})">
            <rect x="-25" y="-11" width="50" height="22" rx="11" fill="#0f172a" fill-opacity="0.92" stroke="#818cf8" stroke-opacity="0.75" stroke-width="1" />
            <text x="0" y="0.5" fill="#e0e7ff" font-size="10" font-weight="700" text-anchor="middle" dominant-baseline="middle">연결됨</text>
          </g>
        </g>`;
      })
      .join('\n');

    // Build crisp HTML text cards
    const cardsHtml = textElements
      .map((el) => {
        const rect = cardRectMap.get(el.id)!;
        const bgColor = sanitizeCssColor(el.bgColor, '#fef08a');
        const textColor = sanitizeCssColor(el.color, '#1e293b');
        const borderColor = bgColor === '#ffffff' ? '#e2e8f0' : 'rgba(0,0,0,0.08)';
        const fontSize = Math.max(10, Number(el.fontSize) || 16);
        const isConnected = connections.some((c) => c.fromId === el.id || c.toId === el.id);
        const safeText = el.text
          ? escapeHtml(el.text)
          : '<span class="empty-note">내용 없음</span>';

        return `
      <div class="note-card" style="left:${rect.x}px;top:${rect.y}px;width:${rect.width}px;background-color:${bgColor};border-color:${borderColor};color:${textColor};">
        <div class="note-header">
          <div class="note-label">
            <span>⋮⋮</span>
            <span>기획 메모</span>
            ${isConnected ? '<span class="connected-pill">연결됨</span>' : ''}
          </div>
        </div>
        <div class="note-body" style="font-size:${fontSize}px;">${safeText}</div>
      </div>`;
      })
      .join('\n');

    const gridCss =
      gridStyle === 'dots'
        ? 'background-image: radial-gradient(#cbd5e1 1.5px, transparent 1.5px); background-size: 40px 40px;'
        : gridStyle === 'graph'
        ? 'background-image: linear-gradient(to right, #e2e8f0 1px, transparent 1px), linear-gradient(to bottom, #e2e8f0 1px, transparent 1px); background-size: 40px 40px;'
        : 'background-image: none;';

    const safeTitle = escapeHtml(project.title || '게임 기획 노트');
    const dateStr = escapeHtml(new Date(project.updatedAt || Date.now()).toLocaleString('ko-KR'));

    const htmlDocument = `<!doctype html>
<html lang="ko">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle}</title>
  <style>
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #f1f5f9;
      font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans KR", sans-serif;
      color: #0f172a;
    }
    .toolbar {
      position: fixed;
      top: 12px;
      right: 12px;
      z-index: 100;
      display: flex;
      align-items: center;
      gap: 8px;
      background: rgba(15, 23, 42, 0.92);
      color: #f8fafc;
      padding: 8px 12px;
      border-radius: 12px;
      border: 1px solid rgba(148, 163, 184, 0.25);
      box-shadow: 0 10px 25px rgba(15, 23, 42, 0.25);
      backdrop-filter: blur(8px);
      font-size: 12px;
    }
    .toolbar .title {
      font-weight: 700;
      margin-right: 4px;
      max-width: 240px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .toolbar .meta {
      color: #94a3b8;
      font-size: 11px;
      margin-right: 6px;
    }
    .toolbar button {
      background: #1e293b;
      color: #e2e8f0;
      border: 1px solid #334155;
      border-radius: 8px;
      padding: 4px 9px;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
    }
    .toolbar button:hover {
      background: #334155;
    }
    .viewport {
      width: 100vw;
      height: 100vh;
      overflow: auto;
      padding: 20px;
    }
    .board-wrapper {
      transform-origin: 0 0;
      display: inline-block;
    }
    .board {
      position: relative;
      width: ${boardWidth}px;
      height: ${boardHeight}px;
      background-color: #ffffff;
      ${gridCss}
      border-radius: 16px;
      box-shadow: 0 10px 30px rgba(15, 23, 42, 0.08);
      border: 1px solid #e2e8f0;
      overflow: hidden;
    }
    .vector-layer {
      position: absolute;
      inset: 0;
      width: ${boardWidth}px;
      height: ${boardHeight}px;
      pointer-events: none;
      z-index: 1;
    }
    .note-card {
      position: absolute;
      z-index: 10;
      border-radius: 12px;
      padding: 12px;
      border: 1px solid rgba(0, 0, 0, 0.08);
      box-shadow: 0 4px 12px rgba(15, 23, 42, 0.1);
    }
    .note-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding-bottom: 6px;
      margin-bottom: 4px;
      border-bottom: 1px solid rgba(0, 0, 0, 0.1);
      color: #475569;
    }
    .note-label {
      display: flex;
      align-items: center;
      gap: 5px;
      font-size: 11px;
      font-weight: 600;
      letter-spacing: 0.04em;
      opacity: 0.8;
    }
    .connected-pill {
      margin-left: 4px;
      padding: 1px 6px;
      background: #4f46e5;
      color: #ffffff;
      border-radius: 9999px;
      font-size: 9px;
      font-weight: 700;
    }
    .note-body {
      white-space: pre-wrap;
      word-break: break-word;
      font-weight: 500;
      line-height: 1.625;
    }
    .empty-note {
      opacity: 0.4;
      font-weight: 400;
    }
    @media print {
      .toolbar { display: none !important; }
      .viewport { overflow: visible; padding: 0; height: auto; width: auto; }
      .board { box-shadow: none; border: none; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <span class="title">${safeTitle}</span>
    <span class="meta">메모 ${textElements.length} · 연결 ${connections.length} · ${dateStr}</span>
    <button type="button" onclick="setZoom(zoom - 0.15)">-</button>
    <button type="button" id="zoomLabel" onclick="setZoom(1)">100%</button>
    <button type="button" onclick="setZoom(zoom + 0.15)">+</button>
    <button type="button" onclick="fitBoard()">전체 맞춤</button>
    <button type="button" onclick="window.print()">인쇄/PDF</button>
  </div>
  <div class="viewport" id="viewport">
    <div class="board-wrapper" id="boardWrapper">
      <div class="board">
        <svg class="vector-layer" viewBox="0 0 ${boardWidth} ${boardHeight}" width="${boardWidth}" height="${boardHeight}">
          <defs>
            <linearGradient id="connGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stop-color="#4f46e5" />
              <stop offset="100%" stop-color="#9333ea" />
            </linearGradient>
          </defs>
          ${svgPathsHtml}
          ${svgConnectionsHtml}
        </svg>
        ${cardsHtml}
      </div>
    </div>
  </div>
  <script>
    let zoom = 1;
    const wrapper = document.getElementById('boardWrapper');
    const label = document.getElementById('zoomLabel');
    function setZoom(next) {
      zoom = Math.max(0.2, Math.min(2.5, next));
      wrapper.style.transform = 'scale(' + zoom + ')';
      label.textContent = Math.round(zoom * 100) + '%';
    }
    function fitBoard() {
      const vw = window.innerWidth - 48;
      const vh = window.innerHeight - 48;
      const scale = Math.min(1, vw / ${boardWidth}, vh / ${boardHeight});
      setZoom(scale);
    }
  </script>
</body>
</html>`;

    return htmlDocument;
};

export const exportNoteAsHTML = (
  project: Project,
  gridStyle: 'dots' | 'graph' | 'none' = 'dots'
): boolean => {
  try {
    const htmlDocument = generateNoteHTML(project, gridStyle);
    const blob = new Blob([htmlDocument], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const fileTitle = (project.title || 'GameDesign').replace(/[^a-zA-Z0-9가-힣_-]/g, '_');
    link.download = `${fileTitle}_Note.html`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    return true;
  } catch (err) {
    console.error('Failed to export HTML note:', err);
    return false;
  }
};

export const copyNoteHTMLToClipboard = async (
  project: Project,
  gridStyle: 'dots' | 'graph' | 'none' = 'dots'
): Promise<boolean> => {
  try {
    const htmlDocument = generateNoteHTML(project, gridStyle);
    if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(htmlDocument);
      return true;
    }
    const textarea = document.createElement('textarea');
    textarea.value = htmlDocument;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch (err) {
    console.error('Failed to copy HTML code:', err);
    return false;
  }
};
