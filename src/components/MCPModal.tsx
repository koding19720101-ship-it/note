import React, { useState } from 'react';
import { X, Copy, Check, Server, Terminal, Cpu, Send, Zap, BookOpen, Layers } from 'lucide-react';

interface MCPModalProps {
  isOpen: boolean;
  onClose: () => void;
  projectTitle: string;
  textNotes?: string[];
  onInjectTestCard: (text: string) => void;
}

export const MCPModal: React.FC<MCPModalProps> = ({
  isOpen,
  onClose,
  projectTitle,
  textNotes = [],
  onInjectTestCard,
}) => {
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [mcpTestText, setMcpTestText] = useState('🎮 [MCP Agent] 몬스터 AI 패턴 및 스킬 쿨타임 기획 노드 추가');
  const [isTestSending, setIsTestSending] = useState(false);
  const [testSuccessMessage, setTestSuccessMessage] = useState<string | null>(null);

  if (!isOpen) return null;

  const baseUrl = typeof window !== 'undefined' ? window.location.origin : '';
  const mcpServerUrl = `${baseUrl}/api/mcp`;

  const claudeConfigSnippet = `{
  "mcpServers": {
    "game-canvas-mcp": {
      "url": "${mcpServerUrl}"
    }
  }
}`;

  const pythonExample = `import requests

# 1. MCP Tools List
res = requests.post("${mcpServerUrl}", json={
    "jsonrpc": "2.0",
    "id": 1,
    "method": "tools/list"
})
print("MCP Tools:", res.json())

# 2. Add Text Card onto Canvas via MCP
res = requests.post("${mcpServerUrl}", json={
    "jsonrpc": "2.0",
    "id": 2,
    "method": "tools/call",
    "params": {
        "name": "add_text_card",
        "arguments": {
            "text": "💡 [MCP Python Client] 새로운 스킬 트리 시스템 아이디어",
            "author": "Python MCP Client"
        }
    }
})
print("MCP Call Result:", res.json())`;

  const handleCopy = (text: string, fieldName: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(fieldName);
    setTimeout(() => setCopiedField(null), 2000);
  };

  const handleTestMCPCall = async (toolName: string) => {
    setIsTestSending(true);
    setTestSuccessMessage(null);

    try {
      let bodyData: any = {
        jsonrpc: "2.0",
        id: Date.now(),
        method: "tools/call",
        params: { name: toolName, arguments: {} }
      };

      if (toolName === "add_text_card") {
        bodyData.params.arguments = {
          text: mcpTestText,
          author: "MCP Tester"
        };
      }

      const res = await fetch('/api/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyData)
      });

      const data = await res.json();
      if (data?.result?.content?.[0]?.text) {
        setTestSuccessMessage(data.result.content[0].text);
        if (toolName === "add_text_card") {
          onInjectTestCard(mcpTestText);
        }
      }
    } catch (err: any) {
      setTestSuccessMessage(`❌ 오류: ${err?.message || 'MCP 요청 실패'}`);
    } finally {
      setIsTestSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-700/80 rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 bg-slate-800/90 border-b border-slate-700/60">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-cyan-600 to-blue-500 flex items-center justify-center text-white shadow-md">
              <Server className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-100 flex items-center gap-2">
                MCP (Model Context Protocol) 서버 연동
                <span className="text-[10px] font-semibold bg-cyan-950 text-cyan-300 border border-cyan-700/50 px-2 py-0.5 rounded-full">
                  JSON-RPC 2.0 LIVE
                </span>
              </h2>
              <p className="text-xs text-slate-400">
                Claude Desktop, Cursor, Windsurf, Custom MCP AI Client와 무한한 캔버스를 직접 연결합니다.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-200 p-1.5 rounded-lg hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 space-y-5 overflow-y-auto custom-scrollbar text-xs text-slate-300">
          
          {/* Active Status Badge */}
          <div className="bg-cyan-950/40 border border-cyan-800/40 rounded-xl p-3.5 flex items-start gap-3">
            <Zap className="w-5 h-5 text-cyan-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-semibold text-cyan-200 text-xs">
                MCP 서버 표준 호환 엔드포인트가 동작 중입니다
              </p>
              <p className="text-slate-300 text-[11px] leading-relaxed">
                현재 프로젝트(&quot;{projectTitle}&quot;)의 캔버스 텍스트와 드로잉 정보를 MCP 프로토콜 표준인 <code className="text-cyan-300 bg-slate-950 px-1 py-0.5 rounded">tools/list</code>, <code className="text-cyan-300 bg-slate-950 px-1 py-0.5 rounded">tools/call</code>, <code className="text-cyan-300 bg-slate-950 px-1 py-0.5 rounded">resources/read</code>로 자유롭게 연동 가능합니다.
              </p>
            </div>
          </div>

          {/* Endpoint URL Box */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-slate-200 flex items-center gap-1.5 text-xs">
                <Cpu className="w-4 h-4 text-cyan-400" />
                MCP 서버 접속 URL
              </h3>
              <button
                onClick={() => handleCopy(mcpServerUrl, 'mcpUrl')}
                className="flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 transition text-[11px]"
              >
                {copiedField === 'mcpUrl' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedField === 'mcpUrl' ? 'URL 복사됨' : 'URL 복사'}
              </button>
            </div>
            <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 font-mono text-cyan-300 text-[11px] break-all select-all">
              {mcpServerUrl}
            </div>
          </div>

          {/* Claude Desktop / Cursor Config Snippet */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-slate-200 flex items-center gap-1.5 text-xs">
                <BookOpen className="w-4 h-4 text-indigo-400" />
                Claude Desktop / Cursor Config (<code className="text-indigo-300">claude_desktop_config.json</code>)
              </h3>
              <button
                onClick={() => handleCopy(claudeConfigSnippet, 'configSnippet')}
                className="flex items-center gap-1 px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-medium transition text-[11px]"
              >
                {copiedField === 'configSnippet' ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedField === 'configSnippet' ? '설정 복사 완료' : 'JSON 설정 복사'}
              </button>
            </div>
            <textarea
              readOnly
              value={claudeConfigSnippet}
              rows={6}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 font-mono text-[11px] text-slate-300 focus:outline-none resize-none select-all"
            />
          </div>

          {/* Current Canvas Notes List */}
          <div className="space-y-2">
            <h3 className="font-semibold text-slate-200 flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5">
                <BookOpen className="w-4 h-4 text-cyan-400" />
                현재 캔버스 기획 노트 ({textNotes.length}개)
              </span>
              <span className="text-[10px] text-slate-400 font-normal">
                MCP <code className="text-cyan-300">get_canvas_texts</code> 로 외부 연동 가능
              </span>
            </h3>
            <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 max-h-36 overflow-y-auto custom-scrollbar space-y-1.5">
              {textNotes.length === 0 ? (
                <p className="text-slate-500 italic text-[11px] text-center py-2">
                  캔버스에 등록된 텍스트 노트가 없습니다.
                </p>
              ) : (
                textNotes.map((note, idx) => (
                  <div key={idx} className="bg-slate-900 border border-slate-800 p-2 rounded-lg text-[11px] text-slate-200 flex items-start gap-2">
                    <span className="text-cyan-400 font-mono shrink-0 font-bold">#{idx + 1}</span>
                    <span className="break-all">{note}</span>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Test MCP Tools Interactive Section */}
          <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-3">
            <h3 className="font-semibold text-slate-200 flex items-center gap-1.5 text-xs">
              <Terminal className="w-4 h-4 text-emerald-400" />
              MCP 도구 (Tools) 테스트
            </h3>

            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => handleTestMCPCall('get_canvas_context')}
                disabled={isTestSending}
                className="py-2 px-3 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-medium rounded-lg text-xs flex items-center justify-center gap-1.5 transition disabled:opacity-50"
              >
                <Layers className="w-3.5 h-3.5 text-cyan-400" />
                get_canvas_context 실행
              </button>
              <button
                onClick={() => handleTestMCPCall('get_canvas_texts')}
                disabled={isTestSending}
                className="py-2 px-3 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-medium rounded-lg text-xs flex items-center justify-center gap-1.5 transition disabled:opacity-50"
              >
                <BookOpen className="w-3.5 h-3.5 text-indigo-400" />
                get_canvas_texts 실행
              </button>
            </div>

            <div className="flex gap-2 pt-1">
              <input
                type="text"
                value={mcpTestText}
                onChange={(e) => setMcpTestText(e.target.value)}
                placeholder="MCP add_text_card로 전달할 기획 메모..."
                className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
              />
              <button
                onClick={() => handleTestMCPCall('add_text_card')}
                disabled={isTestSending || !mcpTestText.trim()}
                className="flex items-center gap-1.5 bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white font-semibold px-4 py-2 rounded-lg transition disabled:opacity-50 text-xs shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                add_text_card
              </button>
            </div>

            {testSuccessMessage && (
              <div className="bg-slate-900 border border-slate-800 p-2.5 rounded-lg text-[11px] font-mono text-cyan-300 break-all whitespace-pre-wrap">
                {testSuccessMessage}
              </div>
            )}
          </div>

        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 bg-slate-800/80 border-t border-slate-700/60 flex items-center justify-between">
          <p className="text-[11px] text-slate-400">
            * MCP JSON-RPC 2.0 사양이 완벽하게 적용되었습니다.
          </p>
          <button
            onClick={onClose}
            className="px-4 py-1.5 bg-slate-700 hover:bg-slate-600 text-slate-200 font-medium rounded-lg text-xs transition"
          >
            닫기
          </button>
        </div>

      </div>
    </div>
  );
};
