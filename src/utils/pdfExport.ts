import jsPDF from 'jspdf';
import { Project, Camera } from '../types';
import { captureCanvasSnapshot } from './canvasExport';

export const exportProjectToPDF = async (
  project: Project,
  camera: Camera
): Promise<boolean> => {
  try {
    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
    });

    const pageWidth = doc.internal.pageSize.getWidth(); // 210mm
    const pageHeight = doc.internal.pageSize.getHeight(); // 297mm
    const margin = 15;

    // --- PAGE 1: TITLE & CANVAS PREVIEW ---
    // Background Header
    doc.setFillColor(15, 23, 42); // #0f172a (Dark Slate)
    doc.rect(0, 0, pageWidth, 45, 'F');

    // Header Title
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(20);
    doc.setFont('helvetica', 'bold');
    doc.text(project.title || '게임 기획 프로젝트', margin, 22);

    // Subtitle
    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(148, 163, 184); // #94a3b8
    const dateStr = new Date(project.updatedAt || Date.now()).toLocaleString('ko-KR');
    doc.text(`Infinite Canvas Game Design Document  |  Exported: ${dateStr}`, margin, 32);

    // Metadata Summary Stats Boxes
    const textElements = project.elements.filter((e) => e.type === 'text');
    const pathElements = project.elements.filter((e) => e.type === 'path');

    let currentY = 55;

    // Canvas Snapshot Image
    doc.setFontSize(12);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(30, 41, 59);
    doc.text('1. Canvas Visual Snapshot', margin, currentY);
    currentY += 6;

    const snapshotDataUrl = captureCanvasSnapshot(project.elements, camera, 1200, 800);
    if (snapshotDataUrl) {
      const imgWidth = pageWidth - margin * 2; // 180mm
      const imgHeight = 115; // 115mm
      doc.setDrawColor(203, 213, 225); // #cbd5e1 border
      doc.rect(margin, currentY, imgWidth, imgHeight);
      doc.addImage(snapshotDataUrl, 'JPEG', margin + 1, currentY + 1, imgWidth - 2, imgHeight - 2);
      currentY += imgHeight + 12;
    } else {
      currentY += 10;
    }

    // Summary Statistics Cards
    doc.setFontSize(12);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(30, 41, 59);
    doc.text('2. Project Summary Statistics', margin, currentY);
    currentY += 6;

    const boxWidth = (pageWidth - margin * 2 - 10) / 3;
    const boxHeight = 22;

    // Stat 1: Total Elements
    doc.setFillColor(241, 245, 249);
    doc.roundedRect(margin, currentY, boxWidth, boxHeight, 3, 3, 'F');
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text('Total Elements', margin + 6, currentY + 8);
    doc.setFontSize(14);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(`${project.elements.length} items`, margin + 6, currentY + 17);

    // Stat 2: Text Memos
    doc.setFillColor(254, 249, 195); // soft yellow
    doc.roundedRect(margin + boxWidth + 5, currentY, boxWidth, boxHeight, 3, 3, 'F');
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(161, 98, 7);
    doc.text('Planning Notes', margin + boxWidth + 11, currentY + 8);
    doc.setFontSize(14);
    doc.setFont('helvetica', 'bold');
    doc.text(`${textElements.length} notes`, margin + boxWidth + 11, currentY + 17);

    // Stat 3: Sketches & Drawings
    doc.setFillColor(238, 242, 255); // soft indigo
    doc.roundedRect(margin + (boxWidth + 5) * 2, currentY, boxWidth, boxHeight, 3, 3, 'F');
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(67, 56, 202);
    doc.text('Sketches & Paths', margin + (boxWidth + 5) * 2 + 6, currentY + 8);
    doc.setFontSize(14);
    doc.setFont('helvetica', 'bold');
    doc.text(`${pathElements.length} paths`, margin + (boxWidth + 5) * 2 + 6, currentY + 17);

    currentY += boxHeight + 15;

    // --- PAGE 2: DETAILED TEXT MEMO & GAME DESIGN NOTES ---
    if (textElements.length > 0) {
      doc.addPage();
      currentY = 20;

      // Header Banner Page 2
      doc.setFontSize(14);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(15, 23, 42);
      doc.text('3. Game Planning Notes & System Documentation', margin, currentY);
      currentY += 8;

      doc.setDrawColor(226, 232, 240);
      doc.line(margin, currentY, pageWidth - margin, currentY);
      currentY += 10;

      textElements.forEach((el, index) => {
        const textContent = el.text || '(empty note)';
        const lines = doc.splitTextToSize(textContent, pageWidth - margin * 2 - 16);
        const cardHeight = Math.max(22, lines.length * 6 + 12);

        // Check page overflow
        if (currentY + cardHeight > pageHeight - 20) {
          doc.addPage();
          currentY = 20;
        }

        // Draw Note Box
        doc.setFillColor(248, 250, 252);
        doc.setDrawColor(226, 232, 240);
        doc.roundedRect(margin, currentY, pageWidth - margin * 2, cardHeight, 3, 3, 'FD');

        // Left accent bar
        doc.setFillColor(99, 102, 241); // indigo accent
        doc.rect(margin, currentY, 3, cardHeight, 'F');

        // Note index badge
        doc.setFontSize(9);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(79, 70, 229);
        doc.text(`Note #${index + 1}`, margin + 8, currentY + 8);

        // Note Content Text
        doc.setFontSize(10);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(51, 65, 85);
        doc.text(lines, margin + 8, currentY + 15);

        currentY += cardHeight + 6;
      });
    }

    // Save PDF
    const filename = `${project.title.replace(/[^a-zA-Z0-9가-힣_-]/g, '_')}_GameDesign.pdf`;
    doc.save(filename);
    return true;
  } catch (err) {
    console.error('Failed to export PDF:', err);
    return false;
  }
};
