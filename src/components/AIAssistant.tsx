import React, { useState } from 'react';
import { Project, ChatMessage } from '../types';
import { captureCanvasSnapshot } from '../utils/canvasExport';
import { 
  Sparkles, 
  X, 
  Send, 
  Bot, 
  User as UserIcon, 
  Lightbulb, 
  RefreshCw, 
  CheckCircle2, 
  FileText, 
  Pencil, 
  ChevronRight,
  MessageSquare,
  Key,
  Eye,
  EyeOff,
  PlusCircle,
  ImageIcon,
  RotateCcw,
  Link as LinkIcon
} from 'lucide-react';

interface AIAssistantProps {
  project: Project;
  isOpen: boolean;
  onToggleOpen: () => void;
  onAddTextToCanvas: (text: string) => void;
}

const QUICK_PROMPTS = [
  '🎮 이 게임 기획의 핵심 재미 요소(Core Loop)와 개선점을 분석해줘.',
  '⚔️ 현재 캔버스 메모를 바탕으로 추가할 만한 대표 게임 시스템 3가지를 제안해줘.',
  '🎨 레벨 디자인 및 난이도 곡선(Progression Curve) 아이디어를 알려줘.',
  '💰 이 게임 장르에 어울리는 자연스러운 BM(수익화 모델)을 추천해줘.',
  '📝 지금 피드백 요약본을 캔버스 메모로 직접 추가해줘.',
];

export const AIAssistant: React.FC<AIAssistantProps> = ({
  project,
  isOpen,
  onToggleOpen,
  onAddTextToCanvas,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome_msg',
      role: 'assistant',
      content: `안녕하세요! 🎮 게임 기획 전문 Gemini AI 어시스턴트입니다.\n현재 캔버스에 그려둔 드로잉 스케치(그림)와 기획 메모를 눈으로 보듯 직접 분석해 드립니다.\n\n어떤 부분에 대해 기획 조언이나 피드백을 드릴까요? 피드백은 바로 캔버스 노트 카드로 추가하실 수 있습니다!`,
      timestamp: Date.now(),
    },
  ]);
  const [inputPrompt, setInputPrompt] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [includeImage, setIncludeImage] = useState(true);

  // Extract text contents & drawings count from active project
  const textElements = project.elements
    .filter((e) => e.type === 'text')
    .map((e: any) => e.text)
    .filter(Boolean);
  const pathCount = project.elements.filter((e) => e.type === 'path').length;

  const [customApiKey, setCustomApiKey] = useState(() => {
    return localStorage.getItem('gemini_custom_api_key') || '';
  });
  const [showApiKeySecret, setShowApiKeySecret] = useState(false);

  const handleSaveApiKey = (key: string) => {
    const cleanedKey = key.replace(/^["']|["']$/g, '').trim();
    setCustomApiKey(cleanedKey);
    localStorage.setItem('gemini_custom_api_key', cleanedKey);
  };

  const handleSendMessage = async (promptToSend?: string) => {
    const text = (promptToSend || inputPrompt).trim();
    if (!text || isLoading) return;

    // Check if the user pasted an API key in the chat
    const isApiKeyString = text.startsWith('AIzaSy') && text.length > 25 && !text.includes(' ');
    
    if (isApiKeyString) {
      handleSaveApiKey(text);
      if (!promptToSend) setInputPrompt('');
      
      const keyMessage: ChatMessage = {
        id: 'user_' + Date.now(),
        role: 'user',
        content: `[API 키 입력] ${text.slice(0, 8)}...${text.slice(-4)}`,
        timestamp: Date.now(),
      };
      const confirmMessage: ChatMessage = {
        id: 'assistant_' + Date.now(),
        role: 'assistant',
        content: `🔑 **Gemini API 키가 성공적으로 저장되었습니다!**\n\n이제 사용량 제한 걱정 없이 캔버스 기획안 분석 및 AI 피드백을 자유롭게 받아보실 수 있습니다.\n무엇이든 물어보세요!`,
        timestamp: Date.now(),
      };
      setMessages((prev) => [...prev, keyMessage, confirmMessage]);
      return;
    }

    const userMessage: ChatMessage = {
      id: 'user_' + Date.now(),
      role: 'user',
      content: text,
      timestamp: Date.now(),
    };

    setMessages((prev) => [...prev, userMessage]);
    if (!promptToSend) setInputPrompt('');
    setIsLoading(true);

    const activeApiKey = (customApiKey || localStorage.getItem('gemini_custom_api_key') || '').replace(/^["']|["']$/g, '').trim();

    try {
      // Capture canvas snapshot image for Gemini vision analysis if enabled
      const canvasImage = includeImage
        ? captureCanvasSnapshot(
            project.elements,
            project.camera || { x: 0, y: 0, zoom: 1 }
          )
        : null;

      const response = await fetch('/api/gemini/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectTitle: project.title,
          texts: textElements,
          pathCount,
          userPrompt: text,
          history: messages.slice(-6), // Send last few messages for context
          customApiKey: activeApiKey || undefined,
          canvasImage,
        }),
      });

      let data: any = {};
      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        data = await response.json();
      } else {
        const textResp = await response.text();
        throw new Error(`서버 응답 오류 (${response.status}): ${textResp.slice(0, 150)}`);
      }

      if (data.error) {
        throw new Error(data.error);
      }

      let replyText = data.reply || '';

      // Check if AI reply contains structured JSON for auto-adding text elements to canvas
      const jsonMatch = replyText.match(/```json\s*([\s\S]*?)\s*```/);
      if (jsonMatch && jsonMatch[1]) {
        try {
          const parsed = JSON.parse(jsonMatch[1]);
          if (parsed.addTextElements && Array.isArray(parsed.addTextElements)) {
            parsed.addTextElements.forEach((noteText: string) => {
              if (typeof noteText === 'string' && noteText.trim()) {
                onAddTextToCanvas(noteText.trim());
              }
            });
          }
          // Clean up the raw JSON block from display text for cleaner UI
          replyText = replyText.replace(/```json\s*[\s\S]*?\s*```/g, '').trim();
        } catch (e) {
          console.error('Failed to parse JSON action block from Gemini response:', e);
        }
      }

      const assistantMessage: ChatMessage = {
        id: 'ai_' + Date.now(),
        role: 'assistant',
        content: replyText,
        timestamp: Date.now(),
      };

      setMessages((prev) => [...prev, assistantMessage]);
    } catch (err: any) {
      console.error(err);
      const errorMessage: ChatMessage = {
        id: 'err_' + Date.now(),
        role: 'assistant',
        content: `⚠️ 오류: ${err.message || 'AI와 통신에 실패했습니다.'}`,
        timestamp: Date.now(),
      };
      setMessages((prev) => [...prev, errorMessage]);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <>
      {/* Top Right AI Assistant Toggle Button */}
      {!isOpen && (
        <button
          onClick={onToggleOpen}
          id="ai-assistant-open-btn"
          className="fixed top-3 right-3 sm:top-4 sm:right-4 z-30 px-2.5 py-2 sm:px-3.5 sm:py-2.5 bg-gradient-to-r from-violet-600 via-indigo-600 to-purple-600 hover:from-violet-500 hover:to-purple-500 text-white font-bold text-xs rounded-xl shadow-xl shadow-indigo-900/30 border border-indigo-400/40 backdrop-blur-md flex items-center gap-1.5 sm:gap-2 transition-all hover:scale-105 active:scale-95 group"
        >
          <Sparkles className="w-4 h-4 text-amber-300 animate-pulse group-hover:rotate-12 transition-transform" />
          <span className="hidden sm:inline">AI 기획 어시스턴트</span>
          <span className="inline sm:hidden">AI 어시스턴트</span>
        </button>
      )}

      {/* AI Assistant Sliding Drawer */}
      {isOpen && (
        <>
          {/* Mobile Backdrop */}
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm z-30 lg:hidden"
            onClick={onToggleOpen}
          />
          <div
            id="ai-assistant-drawer"
            className="fixed right-0 top-0 bottom-0 z-40 w-full sm:w-[420px] max-w-full bg-slate-900/95 text-slate-100 border-l border-slate-800 backdrop-blur-2xl flex flex-col shadow-2xl transition-all duration-300"
          >
          {/* Header */}
          <div className="p-4 border-b border-slate-800 flex items-center justify-between bg-gradient-to-r from-indigo-950/80 to-purple-950/80">
            <div className="flex items-center gap-2.5">
              <div className="p-2 bg-gradient-to-tr from-violet-500 to-indigo-500 rounded-xl text-white shadow-md">
                <Sparkles className="w-5 h-5 text-amber-300" />
              </div>
              <div>
                <h2 className="font-bold text-sm text-white flex items-center gap-2">
                  Gemini AI 기획 어시스턴트
                </h2>
                <p className="text-[11px] text-slate-300">캔버스 기반 실시간 기획 분석</p>
              </div>
            </div>
            <button
              onClick={onToggleOpen}
              id="ai-assistant-close-btn"
              className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors"
              title="닫기"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* API Key Input Banner */}
          <div className="p-3 bg-slate-950/90 border-b border-indigo-900/50 text-xs">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] font-semibold text-indigo-300 flex items-center gap-1.5">
                <Key className="w-3.5 h-3.5 text-amber-300" />
                Gemini API 키 입력
              </span>
              <span className="text-[10px] text-slate-400">
                {customApiKey ? '✅ API 키 저장됨' : '🔑 키 입력 필요'}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <div className="relative flex-1">
                <input
                  type={showApiKeySecret ? 'text' : 'password'}
                  value={customApiKey}
                  onChange={(e) => handleSaveApiKey(e.target.value)}
                  placeholder="AIzaSy... (API 키를 여기에 붙여넣으세요)"
                  id="gemini-api-key-input"
                  className="w-full bg-slate-900 border border-slate-700 focus:border-indigo-500 text-slate-100 placeholder-slate-500 rounded-lg pl-2.5 pr-8 py-1.5 text-xs font-mono outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowApiKeySecret(!showApiKeySecret)}
                  className="absolute right-2 top-2 text-slate-400 hover:text-slate-200"
                  title={showApiKeySecret ? '숨기기' : '보기'}
                >
                  {showApiKeySecret ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
              {customApiKey && (
                <button
                  type="button"
                  onClick={() => handleSaveApiKey('')}
                  className="px-2 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white rounded-lg text-[10px] whitespace-nowrap transition-colors"
                  title="저장된 API 키 지우기"
                >
                  지우기
                </button>
              )}
            </div>
            <div className="flex items-center justify-between mt-1.5 text-[10px] text-slate-400">
              <span>미입력 시 서버 기본 키가 사용됩니다.</span>
              <a
                href="https://aistudio.google.com/app/apikey"
                target="_blank"
                rel="noopener noreferrer"
                className="text-indigo-400 hover:text-indigo-300 underline font-medium flex items-center gap-0.5"
              >
                무료 API 키 발급 ↗
              </a>
            </div>
          </div>

          {/* Canvas Context Card */}
          <div className="p-3 bg-slate-950/70 border-b border-slate-800/80 text-xs">
            <div className="flex items-center justify-between mb-1.5 text-[11px] text-indigo-300 font-semibold">
              <span className="flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                현재 캔버스 실시간 감지중
              </span>
              <span className="text-slate-400 font-normal truncate max-w-[150px]">"{project.title}"</span>
            </div>
            <div className="flex items-center justify-between gap-2 text-slate-300 text-[11px] bg-slate-900/80 p-2 rounded-lg border border-slate-800">
              <span className="flex items-center gap-1">
                <FileText className="w-3.5 h-3.5 text-amber-400" />
                메모 <strong>{textElements.length}</strong>
              </span>
              <span className="flex items-center gap-1">
                <Pencil className="w-3.5 h-3.5 text-indigo-400" />
                그림 <strong>{pathCount}</strong>
              </span>
              <button
                type="button"
                onClick={() => setIncludeImage(!includeImage)}
                className={`flex items-center gap-1.5 px-2 py-0.5 rounded border text-[10px] font-semibold transition-all ${
                  includeImage
                    ? 'text-purple-200 bg-purple-950/80 border-purple-600/80 shadow-sm'
                    : 'text-slate-400 bg-slate-900 border-slate-700 opacity-60 hover:opacity-100'
                }`}
                title={includeImage ? '캔버스 이미지 스냅샷을 질문과 함께 전송합니다 (클릭시 OFF)' : '텍스트 메모만 전송하여 토큰/요청 한도를 아낍니다 (클릭시 ON)'}
              >
                <ImageIcon className="w-3 h-3 text-purple-300" />
                <span>이미지 {includeImage ? 'ON' : 'OFF'}</span>
              </button>
            </div>
          </div>

          {/* Message List */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4 custom-scrollbar">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex gap-3 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                {msg.role === 'assistant' && (
                  <div className="w-7 h-7 rounded-lg bg-gradient-to-tr from-violet-600 to-indigo-600 text-white flex items-center justify-center flex-shrink-0 mt-0.5 shadow">
                    <Bot className="w-4 h-4" />
                  </div>
                )}

                <div
                  className={`max-w-[85%] rounded-2xl p-3 text-xs leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-indigo-600 text-white rounded-tr-none shadow-md'
                      : 'bg-slate-800/90 text-slate-100 rounded-tl-none border border-slate-700/60 shadow-sm'
                  }`}
                >
                  <p className="whitespace-pre-wrap">{msg.content}</p>

                  {/* Button to add AI feedback directly onto canvas */}
                  {msg.role === 'assistant' && msg.id !== 'welcome_msg' && !msg.content.startsWith('⚠️') && !msg.content.includes('오류') && (
                    <button
                      onClick={() => onAddTextToCanvas(msg.content)}
                      className="mt-2.5 flex items-center gap-1.5 text-[11px] font-semibold text-indigo-200 hover:text-white bg-indigo-950/80 hover:bg-indigo-900 border border-indigo-700/60 rounded-lg px-2.5 py-1.5 transition-all shadow-sm active:scale-95 group"
                      title="이 AI 피드백을 캔버스 노트 스티커로 붙입니다"
                    >
                      <PlusCircle className="w-3.5 h-3.5 text-amber-300 group-hover:scale-110 transition-transform" />
                      <span>캔버스에 피드백 노트로 추가</span>
                    </button>
                  )}

                  {/* Action buttons for error messages */}
                  {msg.role === 'assistant' && (msg.content.includes('⚠️') || msg.content.includes('오류') || msg.content.includes('Quota')) && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      {customApiKey && (
                        <button
                          onClick={() => {
                            handleSaveApiKey('');
                            setTimeout(() => handleSendMessage(), 150);
                          }}
                          className="flex items-center gap-1.5 text-[11px] font-medium text-amber-200 hover:text-white bg-amber-950/90 hover:bg-amber-900 border border-amber-700/70 rounded-lg px-2.5 py-1.5 transition-all shadow-sm active:scale-95"
                        >
                          <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
                          <span>커스텀 API 키 지우고 기본 키로 재시도</span>
                        </button>
                      )}
                      <button
                        onClick={() => handleSendMessage()}
                        className="flex items-center gap-1.5 text-[11px] font-medium text-slate-200 hover:text-white bg-slate-700/80 hover:bg-slate-600 border border-slate-600 rounded-lg px-2.5 py-1.5 transition-all active:scale-95"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>다시 시도</span>
                      </button>
                    </div>
                  )}
                </div>

                {msg.role === 'user' && (
                  <div className="w-7 h-7 rounded-lg bg-slate-700 text-slate-200 flex items-center justify-center flex-shrink-0 mt-0.5">
                    <UserIcon className="w-4 h-4" />
                  </div>
                )}
              </div>
            ))}

            {isLoading && (
              <div className="flex items-center gap-2.5 text-xs text-indigo-300 bg-slate-800/60 p-3 rounded-2xl w-fit border border-slate-700/50 animate-pulse">
                <Bot className="w-4 h-4 text-indigo-400 animate-spin" />
                <span>캔버스 내용을 바탕으로 기획 분석 중입니다...</span>
              </div>
            )}
          </div>

          {/* Quick Prompts */}
          <div className="px-3 py-2 bg-slate-950/50 border-t border-slate-800/80">
            <div className="flex items-center gap-1 mb-1.5 text-[11px] font-semibold text-slate-400">
              <Lightbulb className="w-3.5 h-3.5 text-amber-400" />
              <span>추천 질문 목록</span>
            </div>
            <div className="flex flex-col gap-1 max-h-32 overflow-y-auto custom-scrollbar">
              {QUICK_PROMPTS.map((prompt, idx) => (
                <button
                  key={idx}
                  onClick={() => handleSendMessage(prompt)}
                  disabled={isLoading}
                  className="text-left text-[11px] p-2 bg-slate-900 hover:bg-indigo-950/80 text-slate-300 hover:text-indigo-200 border border-slate-800 hover:border-indigo-500/50 rounded-lg transition-all flex items-center justify-between group disabled:opacity-50"
                >
                  <span className="truncate pr-2">{prompt}</span>
                  <ChevronRight className="w-3 h-3 text-slate-500 group-hover:text-indigo-400 group-hover:translate-x-0.5 transition-transform flex-shrink-0" />
                </button>
              ))}
            </div>
          </div>

          {/* Input Box */}
          <div className="p-3 border-t border-slate-800 bg-slate-950">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendMessage();
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={inputPrompt}
                onChange={(e) => setInputPrompt(e.target.value)}
                placeholder="캔버스 기획에 관해 궁금한 점을 질문해보세요..."
                disabled={isLoading}
                className="flex-1 bg-slate-900 border border-slate-800 focus:border-indigo-500 rounded-xl px-3 py-2 text-xs text-slate-100 placeholder-slate-500 outline-none transition-colors"
              />
              <button
                type="submit"
                disabled={!inputPrompt.trim() || isLoading}
                id="ai-send-btn"
                className="p-2 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 disabled:opacity-40 text-white rounded-xl shadow transition-all active:scale-95"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      </>
    )}
  </>
  );
};
