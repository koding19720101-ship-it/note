import { Project } from '../types';

export const exportProjectToText = (project: Project): boolean => {
  try {
    const textElements = project.elements.filter((e) => e.type === 'text');
    const pathElements = project.elements.filter((e) => e.type === 'path');
    const dateStr = new Date(project.updatedAt || Date.now()).toLocaleString('ko-KR');

    let content = `==================================================\n`;
    content += `🎮 GAME DESIGN DOCUMENT - ${project.title || '게임 기획 프로젝트'}\n`;
    content += `==================================================\n`;
    content += `최종 수정일: ${dateStr}\n`;
    content += `총 요약: 전체 요소 ${project.elements.length}개 (기획 노트 ${textElements.length}개, 드로잉/스케치 ${pathElements.length}개)\n\n`;

    content += `--------------------------------------------------\n`;
    content += `📝 기획 노트 및 아이디어 목록 (총 ${textElements.length}개)\n`;
    content += `--------------------------------------------------\n\n`;

    if (textElements.length === 0) {
      content += `(캔버스에 작성된 텍스트 노트가 없습니다.)\n`;
    } else {
      textElements.forEach((el, index) => {
        const noteText = el.text || '(내용 없음)';
        content += `[노트 #${index + 1}]\n`;
        content += `${noteText}\n`;
        content += `--------------------------------------------------\n\n`;
      });
    }

    content += `==================================================\n`;
    content += `Generated from Infinite Game Canvas Design Board\n`;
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
