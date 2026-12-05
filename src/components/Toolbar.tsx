import React from 'react';
import { ToolType } from '../types';
import { 
  Hand, 
  Pencil, 
  Type, 
  Eraser, 
  Link2,
  RotateCcw, 
  RotateCw, 
  ZoomIn, 
  ZoomOut, 
  Maximize2, 
  Grid, 
  Trash,
  Palette,
  Minus,
  LocateFixed,
  Focus,
  LassoSelect
} from 'lucide-react';

interface ToolbarProps {
  currentTool: ToolType;
  onSelectTool: (tool: ToolType) => void;
  // Pen options
  strokeColor: string;
  onChangeStrokeColor: (color: string) => void;
  strokeWidth: number;
  onChangeStrokeWidth: (width: number) => void;
  // Text options
  fontSize: number;
  onChangeFontSize: (size: number) => void;
  textColor: string;
  onChangeTextColor: (color: string) => void;
  textBgColor: string;
  onChangeTextBgColor: (color: string) => void;
  // Eraser options
  eraserMode: 'stroke' | 'partial';
  onChangeEraserMode: (mode: 'stroke' | 'partial') => void;
  eraserSize: number;
  onChangeEraserSize: (size: number) => void;
  // History & Camera
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetZoom: () => void;
  connectionsCount?: number;
  onFocusConnection?: () => void;
  hasTextElements?: boolean;
  onFocusAllTexts?: () => void;
  gridStyle: 'dots' | 'graph' | 'none';
  onToggleGrid: () => void;
  onClearCanvas: () => void;
}

const PEN_COLORS = [
  '#0f172a', // Dark Navy/Black
  '#dc2626', // Red
  '#2563eb', // Blue
  '#16a34a', // Green
  '#d97706', // Yellow/Orange
  '#7c3aed', // Purple
  '#ffffff', // White
];

const STROKE_WIDTHS = [2, 4, 8, 16];

const FONT_SIZES = [
  { label: '작게', value: 14 },
  { label: '보통', value: 18 },
  { label: '크게', value: 24 },
  { label: '제목', value: 32 },
];

const TEXT_BG_COLORS = [
  { label: '노랑 스티커', value: '#fef08a' },
  { label: '민트 스티커', value: '#a7f3d0' },
  { label: '파랑 스티커', value: '#bae6fd' },
  { label: '분홍 스티커', value: '#fbcfe8' },
  { label: '보라 스티커', value: '#e9d5ff' },
  { label: '투명 (흰 상자)', value: '#ffffff' },
];

export const Toolbar: React.FC<ToolbarProps> = ({
  currentTool,
  onSelectTool,
  strokeColor,
  onChangeStrokeColor,
  strokeWidth,
  onChangeStrokeWidth,
  fontSize,
  onChangeFontSize,
  textColor,
  onChangeTextColor,
  textBgColor,
  onChangeTextBgColor,
  eraserMode,
  onChangeEraserMode,
  eraserSize,
  onChangeEraserSize,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  zoom,
  onZoomIn,
  onZoomOut,
  onResetZoom,
  connectionsCount = 0,
  onFocusConnection,
  hasTextElements = false,
  onFocusAllTexts,
  gridStyle,
  onToggleGrid,
  onClearCanvas,
}) => {
  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-20 flex flex-col-reverse items-center gap-2 max-w-[calc(100vw-1rem)] pointer-events-none">
      {/* Main Tools Container */}
      <div id="canvas-toolbar" className="pointer-events-auto bg-slate-900/95 text-slate-100 p-1.5 sm:p-2 rounded-2xl shadow-2xl border border-slate-700/80 backdrop-blur-md flex items-center gap-1 sm:gap-1.5 max-w-full overflow-x-auto custom-scrollbar">
        {/* Hand / Move Tool */}
        <button
          onClick={() => onSelectTool('move')}
          id="tool-move-btn"
          className={`p-2 sm:p-2.5 rounded-xl font-medium text-xs flex items-center gap-1.5 transition-all ${
            currentTool === 'move'
              ? 'bg-indigo-600 text-white shadow-md shadow-indigo-900/40'
              : 'hover:bg-slate-800 text-slate-300 hover:text-white'
          }`}
          title="이동 툴 (캔버스 이동 / 선택)"
        >
          <Hand className="w-4 h-4" />
          <span className="hidden sm:inline">이동</span>
        </button>

        {/* Lasso Selection Tool */}
        <button
          onClick={() => onSelectTool('lasso')}
          id="tool-lasso-btn"
          className={`p-2 sm:p-2.5 rounded-xl font-medium text-xs flex items-center gap-1.5 transition-all flex-shrink-0 ${
            currentTool === 'lasso'
              ? 'bg-indigo-600 text-white shadow-md shadow-indigo-900/40 ring-2 ring-indigo-400'
              : 'hover:bg-slate-800 text-slate-300 hover:text-white'
          }`}
          title="올가미 툴 (영역 선택 · 이동 · 크기/모양 조절 · 회전 · Ctrl+C/V 복사·붙여넣기)"
        >
          <LassoSelect className="w-4 h-4" />
          <span className="hidden sm:inline">올가미</span>
        </button>

        {/* Pen Tool */}
        <button
          onClick={() => onSelectTool('pen')}
          id="tool-pen-btn"
          className={`p-2 sm:p-2.5 rounded-xl font-medium text-xs flex items-center gap-1.5 transition-all ${
            currentTool === 'pen'
              ? 'bg-indigo-600 text-white shadow-md shadow-indigo-900/40'
              : 'hover:bg-slate-800 text-slate-300 hover:text-white'
          }`}
          title="펜 툴 (자유 드로잉)"
        >
          <Pencil className="w-4 h-4" />
          <span className="hidden sm:inline">펜</span>
        </button>

        {/* Text Tool */}
        <button
          onClick={() => onSelectTool('text')}
          id="tool-text-btn"
          className={`p-2 sm:p-2.5 rounded-xl font-medium text-xs flex items-center gap-1.5 transition-all ${
            currentTool === 'text'
              ? 'bg-indigo-600 text-white shadow-md shadow-indigo-900/40'
              : 'hover:bg-slate-800 text-slate-300 hover:text-white'
          }`}
          title="텍스트 툴 (기획 메모 입력)"
        >
          <Type className="w-4 h-4" />
          <span className="hidden sm:inline">텍스트</span>
        </button>

        {/* Eraser Tool */}
        <button
          onClick={() => onSelectTool('eraser')}
          id="tool-eraser-btn"
          className={`p-2 sm:p-2.5 rounded-xl font-medium text-xs flex items-center gap-1.5 transition-all ${
            currentTool === 'eraser'
              ? 'bg-indigo-600 text-white shadow-md shadow-indigo-900/40'
              : 'hover:bg-slate-800 text-slate-300 hover:text-white'
          }`}
          title="지우개 툴 (드로잉/메모 지우기)"
        >
          <Eraser className="w-4 h-4" />
          <span className="hidden sm:inline">지우개</span>
        </button>

        {/* Connect Tool */}
        <button
          onClick={() => onSelectTool('connect')}
          id="tool-connect-btn"
          className={`p-2 sm:p-2.5 rounded-xl font-medium text-xs flex items-center gap-1.5 transition-all flex-shrink-0 ${
            currentTool === 'connect'
              ? 'bg-indigo-600 text-white shadow-md shadow-indigo-900/40 ring-2 ring-indigo-400'
              : 'hover:bg-slate-800 text-slate-300 hover:text-white'
          }`}
          title="텍스트 연결 툴 (텍스트 2개를 차례로 눌러 선으로 연결)"
        >
          <Link2 className="w-4 h-4" />
          <span className="hidden sm:inline">텍스트 연결</span>
        </button>

        {/* Jump to Connected Two Texts */}
        {connectionsCount > 0 && onFocusConnection && (
          <button
            onClick={onFocusConnection}
            id="focus-connected-texts-btn"
            className="p-2 sm:px-2.5 sm:py-2 rounded-xl font-semibold text-xs flex items-center gap-1.5 transition-all flex-shrink-0 bg-violet-600/90 hover:bg-violet-500 text-white shadow-md shadow-violet-950/40 border border-violet-400/50 active:scale-95"
            title="연결된 두 텍스트가 있는 곳으로 화면 바로 이동"
          >
            <LocateFixed className="w-4 h-4 flex-shrink-0" />
            <span className="hidden sm:inline whitespace-nowrap">
              연결된 둘 보기{connectionsCount > 1 ? ` (${connectionsCount})` : ''}
            </span>
          </button>
        )}

        <div className="w-px h-5 sm:h-6 bg-slate-700/80 mx-0.5 sm:mx-1 flex-shrink-0" />

        {/* Undo / Redo */}
        <button
          onClick={onUndo}
          disabled={!canUndo}
          id="undo-btn"
          className="p-1.5 sm:p-2 hover:bg-slate-800 disabled:opacity-30 text-slate-300 hover:text-white rounded-lg transition-colors flex-shrink-0"
          title="실행 취소 (Ctrl+Z)"
        >
          <RotateCcw className="w-4 h-4" />
        </button>
        <button
          onClick={onRedo}
          disabled={!canRedo}
          id="redo-btn"
          className="p-1.5 sm:p-2 hover:bg-slate-800 disabled:opacity-30 text-slate-300 hover:text-white rounded-lg transition-colors flex-shrink-0"
          title="다시 실행 (Ctrl+Y)"
        >
          <RotateCw className="w-4 h-4" />
        </button>

        <div className="w-px h-5 sm:h-6 bg-slate-700/80 mx-0.5 sm:mx-1 flex-shrink-0" />

        {/* Zoom Controls */}
        <div className="flex items-center gap-0.5 sm:gap-1 bg-slate-950/60 px-1.5 sm:px-2 py-1 rounded-xl border border-slate-800 flex-shrink-0">
          <button
            onClick={onZoomOut}
            id="zoom-out-btn"
            className="p-1 hover:bg-slate-800 text-slate-300 hover:text-white rounded"
            title="축소"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onResetZoom}
            id="reset-zoom-btn"
            className="text-[10px] sm:text-[11px] font-mono text-indigo-300 hover:text-indigo-200 px-0.5 sm:px-1 font-semibold"
            title="100% 확대율 초기화"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            onClick={onZoomIn}
            id="zoom-in-btn"
            className="p-1 hover:bg-slate-800 text-slate-300 hover:text-white rounded"
            title="확대"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          {hasTextElements && onFocusAllTexts && (
            <button
              onClick={onFocusAllTexts}
              id="focus-all-texts-btn"
              className="p-1 hover:bg-indigo-600/40 text-indigo-300 hover:text-white rounded transition-colors"
              title="텍스트들이 있는 곳으로 화면 바로 이동"
            >
              <Focus className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Grid Toggle */}
        <button
          onClick={onToggleGrid}
          id="toggle-grid-btn"
          className={`p-1.5 sm:p-2 rounded-lg transition-colors flex-shrink-0 ${
            gridStyle !== 'none' ? 'text-indigo-400 bg-slate-800' : 'text-slate-400 hover:bg-slate-800'
          }`}
          title={`배경 격자 변경 (${gridStyle === 'dots' ? '점격자' : gridStyle === 'graph' ? '모눈종이' : '순백색'})`}
        >
          <Grid className="w-4 h-4" />
        </button>

        {/* Clear All */}
        <button
          onClick={onClearCanvas}
          id="clear-canvas-btn"
          className="p-1.5 sm:p-2 hover:bg-rose-950/80 text-rose-400 hover:text-rose-300 rounded-lg transition-colors flex-shrink-0"
          title="캔버스 전체 지우기"
        >
          <Trash className="w-4 h-4" />
        </button>
      </div>

      {/* Sub-toolbar for Pen Options */}
      {currentTool === 'pen' && (
        <div className="pointer-events-auto bg-slate-900/95 text-slate-100 px-3 py-2 rounded-2xl shadow-xl border border-slate-700/80 backdrop-blur-md flex items-center gap-2.5 sm:gap-3 max-w-full overflow-x-auto custom-scrollbar animate-in fade-in slide-in-from-bottom-2 sm:slide-in-from-top-1">
          <div className="flex items-center gap-1.5 flex-shrink-0">
            <span className="text-[11px] font-medium text-slate-400">색상:</span>
            {PEN_COLORS.map((c) => (
              <button
                key={c}
                onClick={() => onChangeStrokeColor(c)}
                className={`w-5 h-5 rounded-full border border-slate-700 transition-transform flex-shrink-0 ${
                  strokeColor === c ? 'scale-125 ring-2 ring-indigo-400' : 'hover:scale-110'
                }`}
                style={{ backgroundColor: c }}
              />
            ))}
            <input
              type="color"
              value={strokeColor}
              onChange={(e) => onChangeStrokeColor(e.target.value)}
              className="w-5 h-5 rounded cursor-pointer bg-transparent border-0 flex-shrink-0"
              title="커스텀 색상 선택"
            />
          </div>

          <div className="w-px h-4 bg-slate-700/80 flex-shrink-0" />

          <div className="flex items-center gap-1.5 flex-shrink-0">
            <span className="text-[11px] font-medium text-slate-400">두께:</span>
            {STROKE_WIDTHS.map((w) => (
              <button
                key={w}
                onClick={() => onChangeStrokeWidth(w)}
                className={`px-2 py-0.5 text-[11px] font-semibold rounded-md border transition-all ${
                  strokeWidth === w
                    ? 'bg-indigo-600 border-indigo-400 text-white'
                    : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {w}px
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Sub-toolbar for Text Options */}
      {currentTool === 'text' && (
        <div className="pointer-events-auto bg-slate-900/95 text-slate-100 px-3 py-2 rounded-2xl shadow-xl border border-slate-700/80 backdrop-blur-md flex items-center gap-2.5 sm:gap-3 max-w-full overflow-x-auto custom-scrollbar animate-in fade-in slide-in-from-bottom-2 sm:slide-in-from-top-1">
          <div className="flex items-center gap-1.5 flex-shrink-0">
            <span className="text-[11px] font-medium text-slate-400">크기:</span>
            {FONT_SIZES.map((f) => (
              <button
                key={f.value}
                onClick={() => onChangeFontSize(f.value)}
                className={`px-2 py-0.5 text-[11px] font-semibold rounded-md border transition-all ${
                  fontSize === f.value
                    ? 'bg-indigo-600 border-indigo-400 text-white'
                    : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="w-px h-4 bg-slate-700/80 flex-shrink-0" />

          <div className="flex items-center gap-1.5 flex-shrink-0">
            <span className="text-[11px] font-medium text-slate-400">스티커:</span>
            {TEXT_BG_COLORS.map((bg) => (
              <button
                key={bg.value}
                onClick={() => onChangeTextBgColor(bg.value)}
                className={`w-5 h-5 rounded-md border border-slate-700 transition-transform flex-shrink-0 ${
                  textBgColor === bg.value ? 'scale-125 ring-2 ring-indigo-400' : 'hover:scale-110'
                }`}
                style={{ backgroundColor: bg.value }}
                title={bg.label}
              />
            ))}
          </div>
        </div>
      )}

      {/* Sub-toolbar for Eraser Options */}
      {currentTool === 'eraser' && (
        <div className="pointer-events-auto bg-slate-900/95 text-slate-100 px-3 py-2 rounded-2xl shadow-xl border border-slate-700/80 backdrop-blur-md flex items-center gap-2.5 sm:gap-3 max-w-full overflow-x-auto custom-scrollbar animate-in fade-in slide-in-from-bottom-2 sm:slide-in-from-top-1">
          <div className="flex items-center gap-1.5 flex-shrink-0">
            <span className="text-[11px] font-medium text-slate-400">모드:</span>
            <button
              onClick={() => onChangeEraserMode('stroke')}
              className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg border transition-all ${
                eraserMode === 'stroke'
                  ? 'bg-rose-600 border-rose-400 text-white shadow-md shadow-rose-950/50'
                  : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
              }`}
              title="획 지우기: 닿은 선이나 메모를 전체 지웁니다"
            >
              획 지우기
            </button>
            <button
              onClick={() => onChangeEraserMode('partial')}
              className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg border transition-all ${
                eraserMode === 'partial'
                  ? 'bg-rose-600 border-rose-400 text-white shadow-md shadow-rose-950/50'
                  : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
              }`}
              title="부분 지우기: 지우개가 지나는 지점만 지웁니다"
            >
              부분 지우기
            </button>
          </div>

          <div className="w-px h-4 bg-slate-700/80 flex-shrink-0" />

          <div className="flex items-center gap-1.5 flex-shrink-0">
            <span className="text-[11px] font-medium text-slate-400">크기:</span>
            {[10, 20, 40].map((sz) => (
              <button
                key={sz}
                onClick={() => onChangeEraserSize(sz)}
                className={`px-2 py-0.5 text-[11px] font-semibold rounded-md border transition-all ${
                  eraserSize === sz
                    ? 'bg-indigo-600 border-indigo-400 text-white'
                    : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {sz === 10 ? '작게' : sz === 20 ? '보통' : '크게'}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Sub-toolbar for Connect Tool Guidance */}
      {currentTool === 'connect' && (
        <div className="pointer-events-auto bg-slate-900/95 text-slate-100 px-3.5 py-2.5 rounded-2xl shadow-xl border border-indigo-500/60 backdrop-blur-md flex items-center gap-2.5 max-w-full overflow-x-auto custom-scrollbar animate-in fade-in slide-in-from-bottom-2 text-xs">
          <Link2 className="w-4 h-4 text-indigo-400 flex-shrink-0 animate-pulse" />
          <span className="text-slate-200 font-medium whitespace-nowrap">
            텍스트 2개를 차례로 누르면 선으로 연결됩니다. <span className="text-slate-400">(연결된 두 텍스트를 다시 누르거나 선 위 ✕ 클릭 시 해제)</span>
          </span>
        </div>
      )}

      {/* Sub-toolbar for Lasso Tool Guidance */}
      {currentTool === 'lasso' && (
        <div className="pointer-events-auto bg-slate-900/95 text-slate-100 px-3.5 py-2.5 rounded-2xl shadow-xl border border-indigo-500/60 backdrop-blur-md flex items-center gap-2.5 max-w-full overflow-x-auto custom-scrollbar animate-in fade-in slide-in-from-bottom-2 text-xs">
          <LassoSelect className="w-4 h-4 text-indigo-400 flex-shrink-0" />
          <span className="text-slate-200 font-medium whitespace-nowrap">
            원하는 드로잉과 메모를 올가미로 감싸 선택하세요.{' '}
            <span className="text-slate-400">(크기 조절 · 자유/±90° 회전 · 좌우/상하 반전 · Ctrl+C/X/V 복사·붙여넣기 · Delete)</span>
          </span>
        </div>
      )}
    </div>
  );
};
