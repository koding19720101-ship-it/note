import { CanvasElement, Camera } from '../types';

export const captureCanvasSnapshot = (
  elements: CanvasElement[],
  camera: Camera,
  viewportWidth = 720,
  viewportHeight = 480
): string | null => {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = viewportWidth;
    canvas.height = viewportHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Fill canvas background
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, viewportWidth, viewportHeight);

    ctx.save();
    // Transform coordinates based on camera zoom & pan
    ctx.translate(camera.x, camera.y);
    ctx.scale(camera.zoom, camera.zoom);

    // Draw grid dots
    ctx.fillStyle = '#334155';
    const gridSize = 40;
    const startX = Math.floor((-camera.x / camera.zoom) / gridSize) * gridSize - gridSize;
    const endX = Math.ceil((viewportWidth - camera.x) / camera.zoom / gridSize) * gridSize + gridSize;
    const startY = Math.floor((-camera.y / camera.zoom) / gridSize) * gridSize - gridSize;
    const endY = Math.ceil((viewportHeight - camera.y) / camera.zoom / gridSize) * gridSize + gridSize;

    for (let x = startX; x <= endX; x += gridSize) {
      for (let y = startY; y <= endY; y += gridSize) {
        ctx.beginPath();
        ctx.arc(x, y, 1.5 / Math.sqrt(camera.zoom), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Draw path elements (pen drawings)
    elements.forEach((el) => {
      if (el.type === 'path' && el.points.length > 0) {
        ctx.beginPath();
        ctx.strokeStyle = el.strokeColor || '#38bdf8';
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
      } else if (el.type === 'text') {
        // Draw text sticky cards
        const padding = 12;
        const fontPx = el.fontSize || 16;
        const textLines = (el.text || '').split('\n');

        ctx.font = `bold ${fontPx}px sans-serif`;
        const maxLineWidth = Math.max(
          ...(textLines.map((l) => ctx.measureText(l).width) || [100])
        );
        const cardWidth = Math.max(el.width || 240, maxLineWidth + padding * 2);
        const cardHeight = Math.max(80, textLines.length * (fontPx * 1.3) + padding * 2.5);

        // Card background
        ctx.fillStyle = el.bgColor || '#fef08a';
        ctx.beginPath();
        if (typeof ctx.roundRect === 'function') {
          ctx.roundRect(el.x, el.y, cardWidth, cardHeight, 10);
        } else {
          ctx.rect(el.x, el.y, cardWidth, cardHeight);
        }
        ctx.fill();

        // Border
        ctx.strokeStyle = 'rgba(0,0,0,0.15)';
        ctx.lineWidth = 1;
        ctx.stroke();

        // Text lines
        ctx.fillStyle = el.color || '#1e293b';
        textLines.forEach((line, idx) => {
          ctx.fillText(line, el.x + padding, el.y + padding + fontPx + idx * (fontPx * 1.3));
        });
      }
    });

    ctx.restore();

    return canvas.toDataURL('image/jpeg', 0.6);
  } catch (err) {
    console.error('Failed to capture canvas snapshot:', err);
    return null;
  }
};
