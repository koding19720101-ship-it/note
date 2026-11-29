import { Project, PathElement, TextElement } from '../types';

const getNotePreview = (text?: string, maxLen = 40): string => {
  const clean = (text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '(내용 없음)';
  return clean.length > maxLen ? `${clean.slice(0, maxLen)}...` : clean;
};

const getTextBoxSize = (el: TextElement): { width: number; height: number } => {
  if (typeof document !== 'undefined') {
    const domEl = document.getElementById(`text-element-${el.id}`);
    if (domEl && domEl.offsetWidth > 0 && domEl.offsetHeight > 0) {
      return { width: domEl.offsetWidth, height: domEl.offsetHeight };
    }
  }
  return {
    width: el.width || 260,
    height: el.height || 110,
  };
};

export const exportProjectToText = (project: Project): boolean => {
  try {
    const textElements = project.elements.filter((e): e is TextElement => e.type === 'text');
    const pathElements = project.elements.filter((e): e is PathElement => e.type === 'path');
    const connections = project.connections || [];
    const dateStr = new Date(project.updatedAt || Date.now()).toLocaleString('ko-KR');

    // Quick lookup from text ID -> 1-based index & element
    const textIndexMap = new Map<string, number>();
    const textElementMap = new Map<string, TextElement>();
    textElements.forEach((el, idx) => {
      textIndexMap.set(el.id, idx + 1);
      textElementMap.set(el.id, el);
    });

    let content = `==================================================\n`;
    content += `🎮 GAME DESIGN DOCUMENT - ${project.title || '게임 기획 프로젝트'}\n`;
    content += `==================================================\n`;
    content += `최종 수정일: ${dateStr}\n`;
    content += `총 요약: 전체 요소 ${project.elements.length}개 (텍스트 메모 ${textElements.length}개, 선 연결 ${connections.length}개, 드로잉/스케치 ${pathElements.length}개)\n\n`;

    // 1. 텍스트 메모 목록 (좌표 및 연결 여부 포함)
    content += `--------------------------------------------------\n`;
    content += `📝 1. 텍스트 메모 및 좌표 / 연결 정보 (총 ${textElements.length}개)\n`;
    content += `--------------------------------------------------\n\n`;

    if (textElements.length === 0) {
      content += `(캔버스에 작성된 텍스트 노트가 없습니다.)\n\n`;
    } else {
      textElements.forEach((el, index) => {
        const noteText = el.text || '(내용 없음)';
        const { width, height } = getTextBoxSize(el);
        const startX = Math.round(el.x);
        const startY = Math.round(el.y);
        const endX = Math.round(el.x + width);
        const endY = Math.round(el.y + height);
        const centerX = Math.round(el.x + width / 2);
        const centerY = Math.round(el.y + height / 2);

        const relatedConnections = connections.filter(
          (c) => c.fromId === el.id || c.toId === el.id
        );
        const isConnected = relatedConnections.length > 0;

        content += `[텍스트 #${index + 1}] (ID: ${el.id})\n`;
        content += `- 좌표: (x: ${startX}, y: ${startY}) | 중심 좌표: (x: ${centerX}, y: ${centerY})\n`;
        content += `- 영역: x: ${startX} ~ ${endX}, y: ${startY} ~ ${endY} (크기: ${width}x${height}px)\n`;
        content += `- 연결 여부: ${isConnected ? `연결됨 (${relatedConnections.length}개)` : '연결 안 됨'}\n`;

        if (isConnected) {
          content += `- 연결된 대상:\n`;
          relatedConnections.forEach((conn) => {
            const partnerId = conn.fromId === el.id ? conn.toId : conn.fromId;
            const partnerEl = textElementMap.get(partnerId);
            const partnerNum = textIndexMap.get(partnerId);
            if (partnerEl && partnerNum !== undefined) {
              const pSize = getTextBoxSize(partnerEl);
              const pCx = Math.round(partnerEl.x + pSize.width / 2);
              const pCy = Math.round(partnerEl.y + pSize.height / 2);
              content += `  · [텍스트 #${partnerNum}] "${getNotePreview(partnerEl.text)}" | 좌표: (x: ${Math.round(partnerEl.x)}, y: ${Math.round(partnerEl.y)}, 중심: ${pCx}, ${pCy})\n`;
            } else {
              content += `  · [알 수 없는 텍스트] (ID: ${partnerId})\n`;
            }
          });
        }

        content += `- 내용:\n${noteText}\n`;
        content += `--------------------------------------------------\n\n`;
      });
    }

    // 2. 드로잉 & 스케치 데이터 (AI 파싱용 좌표 및 SVG 데이터)
    content += `--------------------------------------------------\n`;
    content += `🎨 2. 캔버스 드로잉 & 스케치 벡터 데이터 (총 ${pathElements.length}개 - AI 모델 해석용)\n`;
    content += `--------------------------------------------------\n\n`;

    if (pathElements.length === 0) {
      content += `(캔버스에 작성된 드로잉 스케치가 없습니다.)\n\n`;
    } else {
      let minCanvasX = Infinity;
      let minCanvasY = Infinity;
      let maxCanvasX = -Infinity;
      let maxCanvasY = -Infinity;

      pathElements.forEach((path, index) => {
        if (!path.points || path.points.length === 0) return;

        const xs = path.points.map((p) => p.x);
        const ys = path.points.map((p) => p.y);

        const minX = Math.round(Math.min(...xs));
        const maxX = Math.round(Math.max(...xs));
        const minY = Math.round(Math.min(...ys));
        const maxY = Math.round(Math.max(...ys));

        minCanvasX = Math.min(minCanvasX, minX);
        minCanvasY = Math.min(minCanvasY, minY);
        maxCanvasX = Math.max(maxCanvasX, maxX);
        maxCanvasY = Math.max(maxCanvasY, maxY);

        const width = maxX - minX;
        const height = maxY - minY;
        const centerX = Math.round((minX + maxX) / 2);
        const centerY = Math.round((minY + maxY) / 2);

        // Generate SVG Path command "d" attribute
        let svgPathD = `M ${Math.round(path.points[0].x)} ${Math.round(path.points[0].y)}`;
        for (let i = 1; i < path.points.length; i++) {
          svgPathD += ` L ${Math.round(path.points[i].x)} ${Math.round(path.points[i].y)}`;
        }

        content += `[스케치 #${index + 1}]\n`;
        content += `- 선 색상: ${path.strokeColor || '#000000'}, 두께: ${path.strokeWidth || 2}px, 포인트 수: ${path.points.length}개\n`;
        content += `- 경계 영역 (Bounding Box): x: ${minX} ~ ${maxX}, y: ${minY} ~ ${maxY} (중심: x ${centerX}, y ${centerY} | 크기: ${width}x${height}px)\n`;
        content += `- 시작점: (${Math.round(path.points[0].x)}, ${Math.round(path.points[0].y)}), 종료점: (${Math.round(path.points[path.points.length - 1].x)}, ${Math.round(path.points[path.points.length - 1].y)})\n`;
        content += `- SVG Path 문자열: d="${svgPathD}"\n\n`;
      });

      // Include full standalone SVG XML string for AI image/vector visualizers
      if (minCanvasX !== Infinity) {
        const svgW = Math.max(200, maxCanvasX - minCanvasX + 40);
        const svgH = Math.max(200, maxCanvasY - minCanvasY + 40);
        const viewBox = `${minCanvasX - 20} ${minCanvasY - 20} ${svgW} ${svgH}`;

        content += `[전체 드로잉 종합 SVG 그래픽 코드]\n`;
        content += `\`\`\`xml\n`;
        content += `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="${svgW}" height="${svgH}">\n`;
        pathElements.forEach((path) => {
          if (!path.points || path.points.length === 0) return;
          let d = `M ${Math.round(path.points[0].x)} ${Math.round(path.points[0].y)}`;
          for (let i = 1; i < path.points.length; i++) {
            d += ` L ${Math.round(path.points[i].x)} ${Math.round(path.points[i].y)}`;
          }
          content += `  <path d="${d}" stroke="${path.strokeColor}" stroke-width="${path.strokeWidth}" fill="none" stroke-linecap="round" stroke-linejoin="round" />\n`;
        });
        content += `</svg>\n`;
        content += `\`\`\`\n\n`;
      }
    }

    // 3. 텍스트 간 선 연결 관계 (Connections)
    content += `--------------------------------------------------\n`;
    content += `🔗 3. 텍스트 간 선 연결 관계 (총 ${connections.length}개)\n`;
    content += `--------------------------------------------------\n\n`;

    if (connections.length === 0) {
      content += `(선으로 연결된 텍스트가 없습니다.)\n\n`;
    } else {
      connections.forEach((conn, index) => {
        const fromNote = textElementMap.get(conn.fromId);
        const toNote = textElementMap.get(conn.toId);
        const fromNum = textIndexMap.get(conn.fromId);
        const toNum = textIndexMap.get(conn.toId);

        const fromLabel = fromNote && fromNum !== undefined
          ? `[텍스트 #${fromNum}] "${getNotePreview(fromNote.text)}" (좌표: x: ${Math.round(fromNote.x)}, y: ${Math.round(fromNote.y)})`
          : `알 수 없는 텍스트 (${conn.fromId})`;

        const toLabel = toNote && toNum !== undefined
          ? `[텍스트 #${toNum}] "${getNotePreview(toNote.text)}" (좌표: x: ${Math.round(toNote.x)}, y: ${Math.round(toNote.y)})`
          : `알 수 없는 텍스트 (${conn.toId})`;

        content += `[연결선 #${index + 1}]\n`;
        content += `- 텍스트 A: ${fromLabel}\n`;
        content += `- 텍스트 B: ${toLabel}\n`;
        if (fromNote && toNote) {
          const s1 = getTextBoxSize(fromNote);
          const s2 = getTextBoxSize(toNote);
          const dist = Math.round(
            Math.hypot(
              toNote.x + s2.width / 2 - (fromNote.x + s1.width / 2),
              toNote.y + s2.height / 2 - (fromNote.y + s1.height / 2)
            )
          );
          content += `- 두 텍스트 중심 간 거리: ${dist}px\n`;
        }
        content += `\n`;
      });
    }

    content += `==================================================\n`;
    content += `Generated from Infinite Game Canvas Design Board\n`;
    content += `AI Models (Gemini/Claude/GPT) can parse the text & SVG path data above.\n`;
    content += `==================================================\n`;

    // Create Blob and trigger text file download
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const safeTitle = (project.title || 'GameDesign').replace(/[^a-zA-Z0-9가-힣_-]/g, '_');
    link.download = `${safeTitle}_Notes.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    return true;
  } catch (err) {
    console.error('Failed to export text file:', err);
    return false;
  }
};
