import { Project, PathElement } from '../types';

export const exportProjectToText = (project: Project): boolean => {
  try {
    const textElements = project.elements.filter((e) => e.type === 'text');
    const pathElements = project.elements.filter((e) => e.type === 'path') as PathElement[];
    const dateStr = new Date(project.updatedAt || Date.now()).toLocaleString('ko-KR');

    let content = `==================================================\n`;
    content += `🎮 GAME DESIGN DOCUMENT - ${project.title || '게임 기획 프로젝트'}\n`;
    content += `==================================================\n`;
    content += `최종 수정일: ${dateStr}\n`;
    content += `총 요약: 전체 요소 ${project.elements.length}개 (기획 노트 ${textElements.length}개, 드로잉/스케치 ${pathElements.length}개)\n\n`;

    // 1. 기획 노트 목록
    content += `--------------------------------------------------\n`;
    content += `📝 1. 기획 노트 및 아이디어 메모 (총 ${textElements.length}개)\n`;
    content += `--------------------------------------------------\n\n`;

    if (textElements.length === 0) {
      content += `(캔버스에 작성된 텍스트 노트가 없습니다.)\n\n`;
    } else {
      textElements.forEach((el: any, index) => {
        const noteText = el.text || '(내용 없음)';
        content += `[노트 #${index + 1}]\n`;
        content += `위치: (x: ${Math.round(el.x)}, y: ${Math.round(el.y)})\n`;
        content += `${noteText}\n`;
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

    // 3. 노트 간 연관 관계 (Connections)
    const connections = project.connections || [];
    content += `--------------------------------------------------\n`;
    content += `🔗 3. 노트 간 연관 관계 연결 (총 ${connections.length}개)\n`;
    content += `--------------------------------------------------\n\n`;

    if (connections.length === 0) {
      content += `(연결된 연관 노트가 없습니다.)\n\n`;
    } else {
      connections.forEach((conn, index) => {
        const fromNote = textElements.find((e) => e.id === conn.fromId) as any;
        const toNote = textElements.find((e) => e.id === conn.toId) as any;
        const fromTitle = fromNote ? (fromNote.text || '').split('\n')[0].substring(0, 30) : '알 수 없는 노트';
        const toTitle = toNote ? (toNote.text || '').split('\n')[0].substring(0, 30) : '알 수 없는 노트';

        content += `[연관 관계 #${index + 1}]\n`;
        content += `- 출발 노트: "${fromTitle}"\n`;
        content += `- 연결 노트: "${toTitle}"\n\n`;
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
