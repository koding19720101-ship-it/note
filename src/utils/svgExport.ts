import { PathElement, Point, Project, TextElement } from '../types';

const FONT_STACK =
  'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans KR", sans-serif';

const escapeXml = (str: string): string =>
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

const wrapTextLines = (text: string, maxWidth: number, fontSize: number): string[] => {
  if (!text) return [];
  const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  const ctx = canvas ? canvas.getContext('2d') : null;
  if (ctx) {
    ctx.font = `500 ${fontSize}px ${FONT_STACK}`;
  }

  const measure = (s: string): number => {
    if (ctx) return ctx.measureText(s).width;
    // Rough fallback if Canvas2D is unavailable
    let w = 0;
    for (const ch of s) {
      w += /[\u3131-\uD79D\u4E00-\u9FFF]/.test(ch) ? fontSize * 0.95 : fontSize * 0.56;
    }
    return w;
  };

  const lines: string[] = [];
  const paragraphs = text.split('\n');

  for (const para of paragraphs) {
    if (para.length === 0) {
      lines.push('');
      continue;
    }

    let currentLine = '';
    for (const ch of Array.from(para)) {
      const candidate = currentLine + ch;
      if (currentLine.length > 0 && measure(candidate) > maxWidth) {
        // Try breaking at last space if reasonable
        const lastSpaceIdx = currentLine.lastIndexOf(' ');
        if (lastSpaceIdx > 0 && ch !== ' ') {
          lines.push(currentLine.slice(0, lastSpaceIdx));
          currentLine = currentLine.slice(lastSpaceIdx + 1) + ch;
        } else {
          lines.push(currentLine);
          currentLine = ch === ' ' ? '' : ch;
        }
      } else {
        currentLine = candidate;
      }
    }
    if (currentLine.length > 0) {
      lines.push(currentLine);
    }
  }

  return lines;
};

const getTextBoxSize = (
  el: TextElement,
  wrappedLineCount: number
): { width: number; height: number } => {
  const fontPx = Math.max(10, Number(el.fontSize) || 16);
  const lineHeight = fontPx * 1.625;
  const minComputedHeight = Math.max(110, 44 + Math.max(1, wrappedLineCount) * lineHeight + 14);

  if (typeof document !== 'undefined') {
    const domEl = document.getElementById(`text-element-${el.id}`);
    if (domEl && domEl.offsetWidth > 0 && domEl.offsetHeight > 0) {
      return {
        width: domEl.offsetWidth,
        height: Math.max(domEl.offsetHeight, minComputedHeight),
      };
    }
  }

  return {
    width: el.width || 260,
    height: minComputedHeight,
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

const buildSmoothSvgPath = (points: Point[]): string => {
  if (points.length === 0) return '';
  if (points.length === 1) {
    const x = points[0].x.toFixed(2);
    const y = points[0].y.toFixed(2);
    return `M ${x} ${y} L ${x} ${y}`;
  }
  let d = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  for (let i = 1; i < points.length; i++) {
    const p1 = points[i - 1];
    const p2 = points[i];
    const midX = ((p1.x + p2.x) / 2).toFixed(2);
    const midY = ((p1.y + p2.y) / 2).toFixed(2);
    d += ` Q ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} ${midX} ${midY}`;
  }
  return d;
};

export const generateCurrentViewSVG = (
  project: Project,
  gridStyle: 'dots' | 'graph' | 'none' = 'dots'
): string => {
  const viewportEl =
    typeof document !== 'undefined' ? document.getElementById('canvas-viewport') : null;
  const vw = Math.max(320, viewportEl?.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1280));
  const vh = Math.max(240, viewportEl?.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 720));

  const camera = project.camera || { x: 0, y: 0, zoom: 1 };
  const zoom = Math.max(0.05, camera.zoom || 1);
  const worldMinX = -camera.x / zoom;
  const worldMinY = -camera.y / zoom;
  const worldWidth = vw / zoom;
  const worldHeight = vh / zoom;

  const elements = project.elements || [];
  const connections = project.connections || [];
  const textElements = elements.filter((e): e is TextElement => e.type === 'text');
  const pathElements = elements.filter((e): e is PathElement => e.type === 'path');

  // Precompute wrapped text lines & card bounding rects
  const wrappedLinesMap = new Map<string, string[]>();
  const cardRectMap = new Map<string, CardRect>();

  textElements.forEach((el) => {
    const domEl = typeof document !== 'undefined' ? document.getElementById(`text-element-${el.id}`) : null;
    const width = domEl?.offsetWidth && domEl.offsetWidth > 0 ? domEl.offsetWidth : el.width || 260;
    const fontSize = Math.max(10, Number(el.fontSize) || 16);
    const innerWidth = Math.max(80, width - 24);
    const wrapped = el.text ? wrapTextLines(el.text, innerWidth, fontSize) : [];
    wrappedLinesMap.set(el.id, wrapped);

    const size = getTextBoxSize(el, wrapped.length);
    cardRectMap.set(el.id, {
      x: el.x,
      y: el.y,
      width: size.width,
      height: size.height,
      cx: el.x + size.width / 2,
      cy: el.y + size.height / 2,
    });
  });

  // Grid pattern matching InfiniteCanvas world spacing (40px)
  const dotRadius = (1.5 / Math.sqrt(zoom)).toFixed(3);
  const graphStrokeWidth = (1 / zoom).toFixed(3);
  const gridRectX = (worldMinX - 80).toFixed(2);
  const gridRectY = (worldMinY - 80).toFixed(2);
  const gridRectW = (worldWidth + 160).toFixed(2);
  const gridRectH = (worldHeight + 160).toFixed(2);

  let gridFillRect = '';
  if (gridStyle === 'dots') {
    gridFillRect = `<rect x="${gridRectX}" y="${gridRectY}" width="${gridRectW}" height="${gridRectH}" fill="url(#svgGridDots)" />`;
  } else if (gridStyle === 'graph') {
    gridFillRect = `<rect x="${gridRectX}" y="${gridRectY}" width="${gridRectW}" height="${gridRectH}" fill="url(#svgGridGraph)" />`;
  }

  // Pure SVG pen strokes
  const svgPaths = pathElements
    .map((el) => {
      if (!el.points || el.points.length === 0) return '';
      const d = buildSmoothSvgPath(el.points);
      const strokeColor = sanitizeCssColor(el.strokeColor, '#0f172a');
      const strokeWidth = Math.max(1, Number(el.strokeWidth) || 4);
      return `<path d="${d}" fill="none" stroke="${strokeColor}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" />`;
    })
    .filter(Boolean)
    .join('\n      ');

  // Pure SVG connection lines & center labels
  const svgConnections = connections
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

      return `<g>
        <path d="${pathD}" fill="none" stroke="#a855f7" stroke-opacity="0.22" stroke-width="7" stroke-linecap="round" />
        <path d="${pathD}" fill="none" stroke="url(#connGrad)" stroke-width="3" stroke-linecap="round" />
        <path d="${pathD}" fill="none" stroke="#ffffff" stroke-opacity="0.7" stroke-width="1.5" stroke-dasharray="6 10" />
        <circle cx="${p1.x.toFixed(2)}" cy="${p1.y.toFixed(2)}" r="5" fill="#4f46e5" stroke="#ffffff" stroke-width="2" />
        <circle cx="${p2.x.toFixed(2)}" cy="${p2.y.toFixed(2)}" r="5" fill="#9333ea" stroke="#ffffff" stroke-width="2" />
        <g transform="translate(${midX}, ${midY})">
          <rect x="-25" y="-11" width="50" height="22" rx="11" fill="#0f172a" fill-opacity="0.92" stroke="#818cf8" stroke-opacity="0.75" stroke-width="1" />
          <text x="0" y="1" fill="#e0e7ff" font-size="10" font-weight="700" font-family="${escapeXml(FONT_STACK)}" text-anchor="middle" dominant-baseline="middle">연결됨</text>
        </g>
      </g>`;
    })
    .filter(Boolean)
    .join('\n      ');

  // Pure SVG text cards (scales cleanly to any zoom level without rasterization)
  const cardClipDefs: string[] = [];
  const svgCards = textElements
    .map((el, idx) => {
      const rect = cardRectMap.get(el.id)!;
      const bgColor = sanitizeCssColor(el.bgColor, '#fef08a');
      const textColor = sanitizeCssColor(el.color, '#1e293b');
      const borderColor = bgColor === '#ffffff' ? '#e2e8f0' : 'rgba(0,0,0,0.08)';
      const fontSize = Math.max(10, Number(el.fontSize) || 16);
      const lineHeight = fontSize * 1.625;
      const isConnected = connections.some((c) => c.fromId === el.id || c.toId === el.id);
      const wrappedLines = wrappedLinesMap.get(el.id) || [];
      const clipId = `cardClip_${idx}`;

      cardClipDefs.push(
        `<clipPath id="${clipId}"><rect x="${rect.x.toFixed(2)}" y="${rect.y.toFixed(2)}" width="${rect.width.toFixed(2)}" height="${rect.height.toFixed(2)}" rx="12" ry="12" /></clipPath>`
      );

      const headerLineY = (rect.y + 34).toFixed(2);
      const bodyStartX = (rect.x + 12).toFixed(2);
      const bodyFirstY = rect.y + 44 + fontSize * 0.9;

      const bodyTextSvg =
        wrappedLines.length > 0
          ? `<text x="${bodyStartX}" y="${bodyFirstY.toFixed(2)}" fill="${textColor}" font-size="${fontSize}" font-weight="500" font-family="${escapeXml(FONT_STACK)}" xml:space="preserve">
          ${wrappedLines
            .map((line, lineIdx) => {
              const dy = lineIdx === 0 ? '0' : lineHeight.toFixed(2);
              const content = line.length > 0 ? escapeXml(line) : ' ';
              return `<tspan x="${bodyStartX}" dy="${dy}">${content}</tspan>`;
            })
            .join('\n          ')}
        </text>`
          : `<text x="${bodyStartX}" y="${bodyFirstY.toFixed(2)}" fill="${textColor}" fill-opacity="0.4" font-size="${fontSize}" font-weight="400" font-family="${escapeXml(FONT_STACK)}">내용 없음</text>`;

      // 6-dot grip icon
      const gripX = rect.x + 13;
      const gripY = rect.y + 19;
      const gripDots = [
        [0, 0],
        [4.5, 0],
        [9, 0],
        [0, 4.5],
        [4.5, 4.5],
        [9, 4.5],
      ]
        .map(
          ([dx, dy]) =>
            `<circle cx="${(gripX + dx).toFixed(2)}" cy="${(gripY + dy).toFixed(2)}" r="1.1" fill="#475569" fill-opacity="0.75" />`
        )
        .join('');

      const connectedBadge = isConnected
        ? `<g transform="translate(${(rect.x + 76).toFixed(2)}, ${(rect.y + 14.5).toFixed(2)})">
            <rect x="0" y="0" width="38" height="15" rx="7.5" fill="#4f46e5" />
            <text x="19" y="8" fill="#ffffff" font-size="9" font-weight="700" font-family="${escapeXml(FONT_STACK)}" text-anchor="middle" dominant-baseline="middle">연결됨</text>
          </g>`
        : '';

      return `<g filter="url(#cardShadow)" clip-path="url(#${clipId})">
        <rect x="${rect.x.toFixed(2)}" y="${rect.y.toFixed(2)}" width="${rect.width.toFixed(2)}" height="${rect.height.toFixed(2)}" rx="12" ry="12" fill="${bgColor}" stroke="${borderColor}" stroke-width="1" />
        ${gripDots}
        <text x="${(rect.x + 28).toFixed(2)}" y="${(rect.y + 22.5).toFixed(2)}" fill="#475569" fill-opacity="0.8" font-size="11" font-weight="600" letter-spacing="0.4" font-family="${escapeXml(FONT_STACK)}">기획 메모</text>
        ${connectedBadge}
        <line x1="${(rect.x + 12).toFixed(2)}" y1="${headerLineY}" x2="${(rect.x + rect.width - 12).toFixed(2)}" y2="${headerLineY}" stroke="#000000" stroke-opacity="0.1" stroke-width="1" />
        ${bodyTextSvg}
      </g>`;
    })
    .join('\n      ');

  const safeTitle = escapeXml(project.title || '게임 기획 노트');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vw} ${vh}" width="${vw}" height="${vh}">
  <title>${safeTitle}</title>
  <defs>
    <clipPath id="viewportClip">
      <rect x="0" y="0" width="${vw}" height="${vh}" />
    </clipPath>
    <linearGradient id="connGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#4f46e5" />
      <stop offset="100%" stop-color="#9333ea" />
    </linearGradient>
    <pattern id="svgGridDots" width="40" height="40" patternUnits="userSpaceOnUse">
      <circle cx="0" cy="0" r="${dotRadius}" fill="#cbd5e1" />
      <circle cx="40" cy="0" r="${dotRadius}" fill="#cbd5e1" />
      <circle cx="0" cy="40" r="${dotRadius}" fill="#cbd5e1" />
      <circle cx="40" cy="40" r="${dotRadius}" fill="#cbd5e1" />
    </pattern>
    <pattern id="svgGridGraph" width="40" height="40" patternUnits="userSpaceOnUse">
      <path d="M 40 0 L 0 0 0 40" fill="none" stroke="#e2e8f0" stroke-width="${graphStrokeWidth}" />
    </pattern>
    <filter id="cardShadow" x="-10%" y="-10%" width="120%" height="125%">
      <feDropShadow dx="0" dy="4" stdDeviation="6" flood-color="#0f172a" flood-opacity="0.1" />
    </filter>
    ${cardClipDefs.join('\n    ')}
  </defs>
  <rect x="0" y="0" width="${vw}" height="${vh}" fill="#ffffff" />
  <g clip-path="url(#viewportClip)">
    <g transform="translate(${camera.x.toFixed(2)}, ${camera.y.toFixed(2)}) scale(${zoom.toFixed(4)})">
      ${gridFillRect}
      ${svgPaths}
      ${svgConnections}
      ${svgCards}
    </g>
  </g>
</svg>
`;
};

export const exportCurrentViewAsSVG = (
  project: Project,
  gridStyle: 'dots' | 'graph' | 'none' = 'dots'
): boolean => {
  try {
    const svgContent = generateCurrentViewSVG(project, gridStyle);
    const blob = new Blob([svgContent], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const fileTitle = (project.title || 'GameDesign').replace(/[^a-zA-Z0-9가-힣_-]/g, '_');
    link.download = `${fileTitle}_View.svg`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    return true;
  } catch (err) {
    console.error('Failed to export SVG vector image:', err);
    return false;
  }
};
