import express from "express";
import path from "path";
import os from "os";
import fs from "fs";
import crypto from "crypto";
import { GoogleGenAI } from "@google/genai";

export function createApiApp(): express.Express {
  const app = express();

  app.use(express.json({ limit: "10mb" }));

  // In-memory store for External AI Agent sync & canvas interference
  let latestCanvasContext = {
    projectTitle: "게임 기획 프로젝트",
    pathCount: 0,
    texts: [] as string[],
    updatedAt: new Date().toISOString(),
  };

  let pendingAgentInjections: Array<{ id: string; text: string; author?: string; timestamp: number }> = [];

  // =================================================================
  // Model Context Protocol (MCP) Server Integration (/api/mcp & /mcp)
  // =================================================================
  const handleMCPRequest = (req: express.Request, res: express.Response) => {
    if (req.method === "GET") {
      return res.json({
        mcpServer: "Game Canvas MCP Server",
        version: "1.0.0",
        status: "active",
        endpoints: {
          jsonrpc: "/api/mcp",
          context: "/api/agent/context",
          addCard: "/api/agent/add-card",
        },
        tools: ["get_canvas_context", "add_text_card", "get_canvas_texts"],
        resources: ["canvas://current-project"],
      });
    }

    const { jsonrpc, id, method, params } = req.body || {};

    if (jsonrpc !== "2.0" && !method) {
      return res.status(400).json({
        jsonrpc: "2.0",
        id: id || null,
        error: { code: -32600, message: "Invalid JSON-RPC 2.0 Request" },
      });
    }

    if (method === "initialize") {
      return res.json({
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: "2024-11-05",
          capabilities: {
            tools: {},
            resources: {},
          },
          serverInfo: {
            name: "game-canvas-mcp",
            version: "1.0.0",
          },
        },
      });
    }

    if (method === "notifications/initialized") {
      return res.json({ jsonrpc: "2.0", id, result: {} });
    }

    if (method === "tools/list") {
      return res.json({
        jsonrpc: "2.0",
        id,
        result: {
          tools: [
            {
              name: "get_canvas_context",
              description: "Reads the real-time infinite game planning canvas state (project title, sketch count, text memos).",
              inputSchema: {
                type: "object",
                properties: {},
              },
            },
            {
              name: "add_text_card",
              description: "Directly creates and injects a new game design text card/memo onto the infinite canvas.",
              inputSchema: {
                type: "object",
                properties: {
                  text: { type: "string", description: "Text content for the game design memo card" },
                  author: { type: "string", description: "Name of the AI Agent or tool (optional)" },
                },
                required: ["text"],
              },
            },
            {
              name: "get_canvas_texts",
              description: "Returns an array of all text notes currently on the game canvas.",
              inputSchema: {
                type: "object",
                properties: {},
              },
            },
          ],
        },
      });
    }

    if (method === "tools/call") {
      const toolName = params?.name;
      const args = params?.arguments || {};

      if (toolName === "get_canvas_context") {
        const textFormatted = `[Game Canvas State]\nProject Title: "${latestCanvasContext.projectTitle}"\nTotal Sketches/Paths: ${latestCanvasContext.pathCount}\nText Memos (${latestCanvasContext.texts.length}):\n${
          latestCanvasContext.texts.length > 0
            ? latestCanvasContext.texts.map((t, idx) => `  ${idx + 1}. "${t}"`).join("\n")
            : "  (No text notes on canvas)"
        }`;

        return res.json({
          jsonrpc: "2.0",
          id,
          result: {
            content: [{ type: "text", text: textFormatted }],
          },
        });
      }

      if (toolName === "add_text_card") {
        const textContent = String(args.text || "").trim();
        const authorName = String(args.author || "MCP Agent");

        if (!textContent) {
          return res.json({
            jsonrpc: "2.0",
            id,
            error: { code: -32602, message: "Missing required argument 'text'." },
          });
        }

        const item = {
          id: "mcp_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7),
          text: textContent,
          author: authorName,
          timestamp: Date.now(),
        };
        pendingAgentInjections.push(item);

        return res.json({
          jsonrpc: "2.0",
          id,
          result: {
            content: [{ type: "text", text: `✅ [MCP Tool Executed] Successfully added text card onto canvas: "${textContent}"` }],
          },
        });
      }

      if (toolName === "get_canvas_texts") {
        return res.json({
          jsonrpc: "2.0",
          id,
          result: {
            content: [{ type: "text", text: JSON.stringify(latestCanvasContext.texts, null, 2) }],
          },
        });
      }

      return res.json({
        jsonrpc: "2.0",
        id,
        error: { code: -32601, message: `Tool '${toolName}' not found.` },
      });
    }

    if (method === "resources/list") {
      return res.json({
        jsonrpc: "2.0",
        id,
        result: {
          resources: [
            {
              uri: "canvas://current-project",
              name: "Current Game Design Canvas",
              mimeType: "application/json",
              description: "Real-time state of the game design planning notes and drawings",
            },
          ],
        },
      });
    }

    if (method === "resources/read") {
      return res.json({
        jsonrpc: "2.0",
        id,
        result: {
          contents: [
            {
              uri: "canvas://current-project",
              mimeType: "application/json",
              text: JSON.stringify(latestCanvasContext, null, 2),
            },
          ],
        },
      });
    }

    return res.json({
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Method '${method}' is not supported.` },
    });
  };

  app.all("/api/mcp", handleMCPRequest);
  app.all("/mcp", handleMCPRequest);

  app.post("/api/agent/sync-context", (req, res) => {
    const { projectTitle, pathCount, texts } = req.body || {};
    latestCanvasContext = {
      projectTitle: projectTitle || "게임 기획 프로젝트",
      pathCount: pathCount || 0,
      texts: Array.isArray(texts) ? texts : [],
      updatedAt: new Date().toISOString(),
    };
    return res.json({ success: true, syncedAt: latestCanvasContext.updatedAt });
  });

  app.get("/api/agent/context", (_req, res) => {
    return res.json({
      status: "online",
      message: "External AI Agent Canvas Context API",
      canvas: latestCanvasContext,
    });
  });

  app.post("/api/agent/add-card", (req, res) => {
    const { text, texts, author = "External Agent" } = req.body || {};
    const textList: string[] = [];

    if (typeof text === "string" && text.trim()) textList.push(text.trim());
    if (Array.isArray(texts)) {
      texts.forEach((t: unknown) => {
        if (typeof t === "string" && t.trim()) textList.push(t.trim());
      });
    }

    if (textList.length === 0) {
      return res.status(400).json({ error: "No valid text provided in 'text' or 'texts' field." });
    }

    const addedItems: Array<{ id: string; text: string; author: string; timestamp: number }> = [];
    textList.forEach((t) => {
      const item = {
        id: "agent_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7),
        text: t,
        author: String(author),
        timestamp: Date.now(),
      };
      pendingAgentInjections.push(item);
      addedItems.push(item);
    });

    return res.json({
      success: true,
      message: `Successfully injected ${addedItems.length} text card(s) onto the canvas!`,
      injectedCards: addedItems,
    });
  });

  app.get("/api/agent/pending-injections", (_req, res) => {
    const items = [...pendingAgentInjections];
    pendingAgentInjections = [];
    return res.json({ items });
  });

  app.post("/api/agent/webhook", (req, res) => {
    const { injectText, author = "Claude/Antigravity Agent" } = req.body || {};

    let responseMessage = `[Canvas Context]\nProject: ${latestCanvasContext.projectTitle}\nDrawings: ${latestCanvasContext.pathCount}\nNotes (${latestCanvasContext.texts.length}):\n${latestCanvasContext.texts.map((t, i) => `${i + 1}. ${t}`).join("\n")}\n`;

    if (injectText) {
      const item = {
        id: "webhook_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7),
        text: String(injectText),
        author: String(author),
        timestamp: Date.now(),
      };
      pendingAgentInjections.push(item);
      responseMessage += `\n✅ Action Executed: Injected new text card onto canvas ("${injectText}")`;
    }

    return res.json({
      success: true,
      context: latestCanvasContext,
      agentResponse: responseMessage,
    });
  });

  // =================================================================
  // AI Assistant Endpoint
  // =================================================================
  app.post("/api/gemini/chat", async (req, res) => {
    try {
      const {
        projectTitle,
        texts,
        pathCount,
        userPrompt,
        history,
        provider = "gemini",
        customApiKey,
        customBaseUrl,
        customModelName,
        canvasImage,
      } = req.body;

      const userKey = (customApiKey || "").replace(/^["']|["']$/g, "").trim();

      const canvasContext = `
[현재 캔버스에 작성된 게임 기획 정보]
- 프로젝트 제목: "${projectTitle || "제목 없음"}"
- 총 드로잉/스케치 수: ${pathCount || 0}개
- 캔버스에 입력된 텍스트 메모:
${
  texts && texts.length > 0
    ? texts.map((t: string, idx: number) => `  ${idx + 1}. "${t}"`).join("\n")
    : "  (현재 텍스트 메모가 없습니다)"
}
`;

      const systemInstruction = `
너는 유능하고 전문적인 게임 기획 어시스턴트(Game Design Advisor)이다.
사용자는 무한 캔버스에 게임 스케치, 기획 메모, 시스템 아키텍처, 아이디어를 자유롭게 그려놓고 적어두었다.

너의 역할:
1. 캔버스의 텍스트 메모와 드로잉/스케치 정보 및 첨부 이미지(제공된 경우)를 종합하여 직접 눈으로 보듯 이해한다.
2. 기획의 핵심 재미 요소(Core Loop), 게임 시스템 밸런스, 타겟 유저, UX/UI, BM(수익화 모델), 레벨 디자인에 대해 구체적이고 건설적인 조언과 창의적 아이디어를 제안한다.
3. 사용자가 "캔버스에 추가해줘", "노트에 피드백 적어줘" 등 캔버스 입력을 요청하거나 중요한 제안을 할 때, 답변 본문과 별개로 답변 맨 아래에 아래와 같은 JSON 형태의 자동 텍스트 카드 추가 명령을 포함할 수 있다:

\`\`\`json
{
  "addTextElements": [
    "💡 AI 피드백: 핵심 루프 보완점...",
    "🎮 추가 시스템 제안: ..."
  ]
}
\`\`\`

친절하고 열정적이며 체계적인 톤(마크다운 헤더, 글머리 기호 활용)으로 답변한다. 한국어로 답변한다.
`;

      const promptMessage = `
${canvasContext}

[사용자의 질문/요청]
${userPrompt}
`;

      if (provider === "claude") {
        const apiKeyToUse = userKey || process.env.ANTHROPIC_API_KEY || "";
        if (!apiKeyToUse) {
          return res.json({
            error: "⚠️ Anthropic Claude API 키가 입력되지 않았습니다.\n\nAI 어시스턴트 상단에서 [Claude API 키]를 입력하거나 설정해 주세요.\n(키 발급: https://console.anthropic.com/settings/keys)",
          });
        }

        const selectedModel = customModelName || "claude-3-5-sonnet-20241022";

        const messagesForClaude: any[] = [];
        if (Array.isArray(history)) {
          for (const msg of history.slice(-6)) {
            if (!msg.content?.startsWith("⚠️") && !msg.content?.includes("오류")) {
              messagesForClaude.push({
                role: msg.role === "assistant" ? "assistant" : "user",
                content: msg.content,
              });
            }
          }
        }

        const currentContent: any[] = [{ type: "text", text: promptMessage }];
        if (canvasImage && typeof canvasImage === "string" && canvasImage.includes("base64,")) {
          const [header, base64Data] = canvasImage.split("base64,");
          const mimeType = header.match(/data:(.*?);/)?.[1] || "image/jpeg";
          currentContent.unshift({
            type: "image",
            source: {
              type: "base64",
              media_type: mimeType,
              data: base64Data,
            },
          });
        }
        messagesForClaude.push({ role: "user", content: currentContent });

        const anthropicRes = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: {
            "x-api-key": apiKeyToUse,
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            model: selectedModel,
            max_tokens: 2048,
            system: systemInstruction,
            messages: messagesForClaude,
          }),
        });

        const data = await anthropicRes.json();
        if (!anthropicRes.ok) {
          const errMsg = data?.error?.message || JSON.stringify(data);
          throw new Error(`Claude API 호출 실패 (${anthropicRes.status}): ${errMsg}`);
        }

        const replyText = data.content?.[0]?.text || "답변을 생성하지 못했습니다.";
        return res.json({ reply: replyText });
      }

      if (provider === "openai" || provider === "custom") {
        const apiKeyToUse = userKey || (provider === "openai" ? process.env.OPENAI_API_KEY : "") || "";
        if (provider === "openai" && !apiKeyToUse) {
          return res.json({
            error: "⚠️ OpenAI API 키가 입력되지 않았습니다.\n\nAI 어시스턴트 상단에서 [OpenAI API 키]를 입력해 주세요.\n(키 발급: https://platform.openai.com/api-keys)",
          });
        }

        let endpointBase = (customBaseUrl || "").trim();
        if (!endpointBase) {
          endpointBase = provider === "custom" ? "https://openrouter.ai/api/v1" : "https://api.openai.com/v1";
        }
        endpointBase = endpointBase.replace(/\/chat\/completions\/?$/, "").replace(/\/+$/, "");
        const chatUrl = `${endpointBase}/chat/completions`;

        const selectedModel = customModelName || (provider === "custom" ? "antigravity" : "gpt-4o-mini");

        const messagesForOpenAI: any[] = [{ role: "system", content: systemInstruction }];

        if (Array.isArray(history)) {
          for (const msg of history.slice(-6)) {
            if (!msg.content?.startsWith("⚠️") && !msg.content?.includes("오류")) {
              messagesForOpenAI.push({
                role: msg.role === "assistant" ? "assistant" : "user",
                content: msg.content,
              });
            }
          }
        }

        if (canvasImage && typeof canvasImage === "string" && canvasImage.includes("base64,")) {
          messagesForOpenAI.push({
            role: "user",
            content: [
              { type: "text", text: promptMessage },
              {
                type: "image_url",
                image_url: { url: canvasImage },
              },
            ],
          });
        } else {
          messagesForOpenAI.push({
            role: "user",
            content: promptMessage,
          });
        }

        const headers: Record<string, string> = {
          "Content-Type": "application/json",
        };
        if (apiKeyToUse) {
          headers["Authorization"] = `Bearer ${apiKeyToUse}`;
        }

        const openAiRes = await fetch(chatUrl, {
          method: "POST",
          headers,
          body: JSON.stringify({
            model: selectedModel,
            messages: messagesForOpenAI,
            temperature: 0.7,
          }),
        });

        const data = await openAiRes.json();
        if (!openAiRes.ok) {
          const errMsg = data?.error?.message || JSON.stringify(data);
          throw new Error(`${provider === "custom" ? "Custom AI Agent" : "OpenAI"} API 호출 실패 (${openAiRes.status}): ${errMsg}`);
        }

        const replyText = data.choices?.[0]?.message?.content || "답변을 생성하지 못했습니다.";
        return res.json({ reply: replyText });
      }

      const envKey = (process.env.GEMINI_API_KEY || "").replace(/^["']|["']$/g, "").trim();
      const activeKey = userKey || envKey;
      const isCustom = Boolean(userKey);

      if (!activeKey) {
        return res.json({
          error: "Gemini API 키가 설정되지 않았습니다. AI 어시스턴트 상단의 API 키 입력란에 Gemini API 키(AIzaSy...)를 입력해 주세요.",
        });
      }

      const userParts: any[] = [{ text: promptMessage }];
      if (canvasImage && typeof canvasImage === "string" && canvasImage.includes("base64,")) {
        const [header, base64Data] = canvasImage.split("base64,");
        const mimeType = header.match(/data:(.*?);/)?.[1] || "image/jpeg";
        userParts.push({
          inlineData: {
            mimeType,
            data: base64Data,
          },
        });
      }

      const formattedHistory: any[] = [];
      if (Array.isArray(history) && history.length > 0) {
        for (const msg of history.slice(-4)) {
          if (!msg.content?.startsWith("⚠️") && !msg.content?.includes("오류")) {
            formattedHistory.push({
              role: msg.role === "assistant" ? "model" : "user",
              parts: [{ text: msg.content }],
            });
          }
        }
      }

      const modelsToTry = customModelName ? [customModelName, "gemini-2.5-flash", "gemini-2.0-flash"] : ["gemini-2.5-flash", "gemini-2.0-flash"];

      let response: any = null;
      let lastError: any = null;
      let fallbackNotice = "";

      const attemptsToTry: { apiKey: string; includeImage: boolean; isCustomKey: boolean }[] = [];
      attemptsToTry.push({ apiKey: activeKey, includeImage: Boolean(canvasImage), isCustomKey: isCustom });
      if (canvasImage) {
        attemptsToTry.push({ apiKey: activeKey, includeImage: false, isCustomKey: isCustom });
      }

      for (const attempt of attemptsToTry) {
        const client = new GoogleGenAI({ apiKey: attempt.apiKey });
        const currentParts = attempt.includeImage ? userParts : [{ text: promptMessage }];
        const currentContents = [
          ...formattedHistory,
          { role: "user", parts: currentParts },
        ];

        for (const modelName of modelsToTry) {
          try {
            response = await client.models.generateContent({
              model: modelName,
              contents: currentContents,
              config: {
                systemInstruction,
                temperature: 0.7,
              },
            });

            if (response?.text) {
              if (!attempt.includeImage && canvasImage) {
                fallbackNotice = "\n\n*(💡 참고: 이미지 용량/한도 제한으로 텍스트 메모 기획 내용 기반으로 답변을 생성했습니다.)*";
              } else if (!attempt.isCustomKey && isCustom) {
                fallbackNotice = "\n\n*(💡 참고: 개인 API 키에 제한이 있어 기본 공유 키로 응답했습니다.)*";
              }
              break;
            }
          } catch (err: any) {
            lastError = err;
          }
        }

        if (response?.text) break;
      }

      if (!response || !response.text) {
        if (lastError) throw lastError;
        return res.json({ error: "AI 답변을 생성하지 못했습니다. 다시 시도해 주세요." });
      }

      return res.json({ reply: response.text + fallbackNotice });
    } catch (error: any) {
      const errStr = String(error?.message || error || "");
      const isUsingCustomKey = Boolean(req.body?.customApiKey && String(req.body.customApiKey).trim());

      if (errStr.includes("RESOURCE_EXHAUSTED") || errStr.includes("429") || errStr.includes("Quota exceeded") || errStr.includes("quota")) {
        if (isUsingCustomKey) {
          return res.json({
            error: "⚠️ 입력하신 개인 API 키의 분당 요청 한도(429 Rate Limit)에 도달했습니다.\n\n• 약 30초~1분 정도 기다리신 후 [다시 시도]를 눌러주세요.\n• 또는 다른 AI 엔진(Claude, OpenAI, Custom Agent 등)으로 전환하여 연속 질문이 가능합니다.",
          });
        }
        return res.json({
          error: "⚠️ Gemini API 무료 요청 한도(429 Rate Limit)에 도달했습니다.\n\n• 약 30초~1분 후 [다시 시도]를 누르시거나,\n• 상단 어시스턴트 설정에서 [Claude], [OpenAI] 또는 [Custom AI Agent]를 선택하여 제한 없이 이용하실 수 있습니다.",
        });
      }

      if (errStr.includes("PERMISSION_DENIED") || errStr.includes("403") || errStr.includes("API_KEY_INVALID") || errStr.includes("API key not valid")) {
        return res.json({
          error: "⚠️ API 키 접근 권한(403/Invalid) 오류가 발생했습니다.\n\n• 키 복사 시 오타나 공백이 포함되었는지 확인해 주세요.\n• 또는 다른 AI 엔진(Claude, OpenAI, Custom Agent 등)으로 변경하여 이용하실 수 있습니다.",
        });
      }

      return res.json({
        error: `⚠️ AI 요청 처리 중 오류가 발생했습니다: ${error?.message || "알 수 없는 오류"}`,
      });
    }
  });

  // =================================================================
  // Ephemeral One-Time Auth Bridge for Embedded Preview iFrames
  // =================================================================
  interface AuthBridgeEntry {
    claimSecretHash: string;
    idToken?: string;
    accessToken?: string;
    completed: boolean;
    expiresAt: number;
  }
  const authBridgeSessions = new Map<string, AuthBridgeEntry>();

  const pruneAuthBridgeSessions = () => {
    const now = Date.now();
    for (const [key, entry] of authBridgeSessions.entries()) {
      if (entry.expiresAt <= now) {
        authBridgeSessions.delete(key);
      }
    }
    if (authBridgeSessions.size > 100) {
      const oldestKey = authBridgeSessions.keys().next().value;
      if (oldestKey) authBridgeSessions.delete(oldestKey);
    }
  };

  const hashClaimSecret = (secret: string): string =>
    crypto.createHash("sha256").update(secret).digest("hex");

  const isValidBridgeOrigin = (req: express.Request): boolean => {
    const origin = req.headers.origin;
    if (!origin) return true;
    const hostHeader = (req.headers["x-forwarded-host"] || req.headers.host || "").toString().split(",")[0].trim();
    if (!hostHeader) return false;
    try {
      const parsed = new URL(origin);
      return parsed.host === hostHeader;
    } catch {
      return false;
    }
  };

  // =================================================================
  // Storage & Auth Persistence Adapter
  // Supports:
  // 1) Vercel KV / Upstash Redis REST API (persistent across Vercel Serverless)
  // 2) Local filesystem (.data/ on persistent Node server, os.tmpdir() on Vercel)
  // =================================================================
  const IS_VERCEL = process.env.VERCEL === "1" || Boolean(process.env.VERCEL_ENV);
  const KV_URL = (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || "").replace(/\/+$/, "");
  const KV_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || "";
  const HAS_KV = Boolean(KV_URL && KV_TOKEN);

  const kvCommand = async (args: Array<string | number>): Promise<any> => {
    const res = await fetch(KV_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${KV_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(args),
    });
    if (!res.ok) {
      throw new Error(`KV command failed (${res.status})`);
    }
    const data = await res.json();
    if (data?.error) {
      throw new Error(String(data.error));
    }
    return data?.result;
  };

  const parseHashValues = <T>(raw: unknown): T[] => {
    const out: T[] = [];
    if (Array.isArray(raw)) {
      for (let i = 1; i < raw.length; i += 2) {
        try {
          out.push(JSON.parse(String(raw[i])) as T);
        } catch {
          // Ignore malformed entry
        }
      }
    } else if (raw && typeof raw === "object") {
      for (const val of Object.values(raw)) {
        try {
          out.push(JSON.parse(String(val)) as T);
        } catch {
          // Ignore malformed entry
        }
      }
    }
    return out;
  };

  const setBridgeEntry = async (sessionId: string, entry: AuthBridgeEntry) => {
    if (HAS_KV) {
      await kvCommand(["SET", `gc:bridge:${sessionId}`, JSON.stringify(entry), "EX", 180]);
      return;
    }
    pruneAuthBridgeSessions();
    authBridgeSessions.set(sessionId, entry);
  };

  const getBridgeEntry = async (sessionId: string): Promise<AuthBridgeEntry | null> => {
    if (HAS_KV) {
      const raw = await kvCommand(["GET", `gc:bridge:${sessionId}`]);
      if (typeof raw !== "string") return null;
      try {
        return JSON.parse(raw) as AuthBridgeEntry;
      } catch {
        return null;
      }
    }
    pruneAuthBridgeSessions();
    return authBridgeSessions.get(sessionId) || null;
  };

  const deleteBridgeEntry = async (sessionId: string) => {
    if (HAS_KV) {
      await kvCommand(["DEL", `gc:bridge:${sessionId}`]);
      return;
    }
    authBridgeSessions.delete(sessionId);
  };

  app.post("/api/auth/bridge/init", async (req, res) => {
    try {
      if (!isValidBridgeOrigin(req)) {
        return res.status(403).json({ error: "Forbidden origin" });
      }
      const { sessionId, claimSecretHash } = req.body || {};
      if (
        typeof sessionId !== "string" ||
        !/^[a-zA-Z0-9_-]{32,128}$/.test(sessionId) ||
        typeof claimSecretHash !== "string" ||
        !/^[a-f0-9]{64}$/i.test(claimSecretHash)
      ) {
        return res.status(400).json({ error: "Invalid bridge initialization payload" });
      }
      const existing = await getBridgeEntry(sessionId);
      if (existing) {
        return res.status(409).json({ error: "Session already initialized" });
      }
      await setBridgeEntry(sessionId, {
        claimSecretHash: claimSecretHash.toLowerCase(),
        completed: false,
        expiresAt: Date.now() + 3 * 60 * 1000,
      });
      return res.json({ ok: true });
    } catch {
      return res.status(500).json({ error: "Bridge initialization failed" });
    }
  });

  app.post("/api/auth/bridge/complete", async (req, res) => {
    try {
      if (!isValidBridgeOrigin(req)) {
        return res.status(403).json({ error: "Forbidden origin" });
      }
      const { sessionId, idToken, accessToken } = req.body || {};
      if (typeof sessionId !== "string" || !/^[a-zA-Z0-9_-]{32,128}$/.test(sessionId)) {
        return res.status(400).json({ error: "Invalid sessionId" });
      }
      const entry = await getBridgeEntry(sessionId);
      if (!entry || entry.expiresAt <= Date.now()) {
        return res.status(404).json({ error: "Bridge session not found or expired" });
      }
      if (entry.completed) {
        return res.status(409).json({ error: "Bridge session already completed" });
      }
      const cleanIdToken = typeof idToken === "string" && idToken.length > 0 && idToken.length <= 8192 ? idToken : undefined;
      const cleanAccessToken = typeof accessToken === "string" && accessToken.length > 0 && accessToken.length <= 8192 ? accessToken : undefined;
      if (!cleanIdToken && !cleanAccessToken) {
        return res.status(400).json({ error: "Missing OAuth credential tokens" });
      }
      entry.idToken = cleanIdToken;
      entry.accessToken = cleanAccessToken;
      entry.completed = true;
      await setBridgeEntry(sessionId, entry);
      return res.json({ ok: true });
    } catch {
      return res.status(500).json({ error: "Bridge completion failed" });
    }
  });

  app.post("/api/auth/bridge/claim", async (req, res) => {
    try {
      if (!isValidBridgeOrigin(req)) {
        return res.status(403).json({ error: "Forbidden origin" });
      }
      const { sessionId, claimSecret } = req.body || {};
      if (
        typeof sessionId !== "string" ||
        !/^[a-zA-Z0-9_-]{32,128}$/.test(sessionId) ||
        typeof claimSecret !== "string" ||
        claimSecret.length < 32 ||
        claimSecret.length > 256
      ) {
        return res.status(400).json({ error: "Invalid claim payload" });
      }
      const entry = await getBridgeEntry(sessionId);
      if (!entry || entry.expiresAt <= Date.now()) {
        await deleteBridgeEntry(sessionId);
        return res.status(404).json({ error: "Session expired" });
      }
      const providedHash = Buffer.from(hashClaimSecret(claimSecret), "hex");
      const expectedHash = Buffer.from(entry.claimSecretHash, "hex");
      if (providedHash.length !== expectedHash.length || !crypto.timingSafeEqual(providedHash, expectedHash)) {
        return res.status(403).json({ error: "Invalid claim secret" });
      }
      if (!entry.completed) {
        return res.json({ status: "pending" });
      }
      const payload = {
        status: "ready",
        idToken: entry.idToken,
        accessToken: entry.accessToken,
      };
      await deleteBridgeEntry(sessionId);
      return res.json(payload);
    } catch {
      return res.status(500).json({ error: "Bridge claim failed" });
    }
  });

  // =================================================================
  // Built-in Email/Password Auth & Cloud Project Store
  // =================================================================
  interface StoredUser {
    uid: string;
    email: string;
    displayName: string;
    passwordHash: string;
    createdAt: number;
  }

  interface StoredProject {
    id: string;
    userId: string;
    title: string;
    elements: unknown[];
    connections: unknown[];
    camera: { x: number; y: number; zoom: number };
    createdAt: number;
    updatedAt: number;
  }

  interface AppDataStore {
    users: Record<string, StoredUser>;
    projects: Record<string, StoredProject>;
  }

  const DATA_DIR = IS_VERCEL ? os.tmpdir() : path.resolve(process.cwd(), ".data");
  const DATA_FILE = path.resolve(DATA_DIR, "app-auth-store.json");
  const FALLBACK_SESSION_SECRET = crypto.randomBytes(32).toString("hex");
  let cachedKvSecret: string | null = null;
  const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  const revokedTokenIds = new Map<string, number>();

  const getSigningSecret = async (): Promise<string> => {
    if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
    if (HAS_KV) {
      if (cachedKvSecret) return cachedKvSecret;
      try {
        const existing = await kvCommand(["GET", "gc:session_secret"]);
        if (typeof existing === "string" && existing.length >= 32) {
          cachedKvSecret = existing;
          return existing;
        }
        const generated = crypto.randomBytes(32).toString("hex");
        await kvCommand(["SETNX", "gc:session_secret", generated]);
        const stored = await kvCommand(["GET", "gc:session_secret"]);
        cachedKvSecret = typeof stored === "string" && stored.length >= 32 ? stored : FALLBACK_SESSION_SECRET;
        return cachedKvSecret;
      } catch {
        return FALLBACK_SESSION_SECRET;
      }
    }
    return FALLBACK_SESSION_SECRET;
  };

  const loadDataStore = (): AppDataStore => {
    try {
      if (fs.existsSync(DATA_FILE)) {
        const raw = fs.readFileSync(DATA_FILE, "utf8");
        const parsed = JSON.parse(raw);
        return {
          users: parsed && typeof parsed.users === "object" ? parsed.users : {},
          projects: parsed && typeof parsed.projects === "object" ? parsed.projects : {},
        };
      }
    } catch {
      // Fall back to empty store if unreadable
    }
    return { users: {}, projects: {} };
  };

  const localStore: AppDataStore = HAS_KV ? { users: {}, projects: {} } : loadDataStore();

  const persistLocalStore = () => {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const tempFile = `${DATA_FILE}.${process.pid}.tmp`;
      fs.writeFileSync(tempFile, JSON.stringify(localStore), "utf8");
      fs.renameSync(tempFile, DATA_FILE);
    } catch (err) {
      console.error("Failed to persist server auth store:", err);
    }
  };

  const storeOps = {
    async findUserByEmail(email: string): Promise<StoredUser | null> {
      if (HAS_KV) {
        const uid = await kvCommand(["HGET", "gc:user_emails", email]);
        if (typeof uid !== "string" || !uid) return null;
        return this.findUserById(uid);
      }
      return Object.values(localStore.users).find((u) => u.email === email) || null;
    },

    async findUserById(uid: string): Promise<StoredUser | null> {
      if (HAS_KV) {
        const raw = await kvCommand(["HGET", "gc:users", uid]);
        if (typeof raw !== "string") return null;
        try {
          return JSON.parse(raw) as StoredUser;
        } catch {
          return null;
        }
      }
      return localStore.users[uid] || null;
    },

    async createUser(user: StoredUser): Promise<boolean> {
      if (HAS_KV) {
        const claimed = await kvCommand(["HSETNX", "gc:user_emails", user.email, user.uid]);
        if (claimed !== 1) return false;
        await kvCommand(["HSET", "gc:users", user.uid, JSON.stringify(user)]);
        return true;
      }
      const exists = Object.values(localStore.users).some((u) => u.email === user.email);
      if (exists) return false;
      localStore.users[user.uid] = user;
      persistLocalStore();
      return true;
    },

    async listUserProjects(uid: string): Promise<StoredProject[]> {
      if (HAS_KV) {
        const raw = await kvCommand(["HGETALL", `gc:projects:${uid}`]);
        return parseHashValues<StoredProject>(raw).sort((a, b) => b.updatedAt - a.updatedAt);
      }
      return Object.values(localStore.projects)
        .filter((p) => p.userId === uid)
        .sort((a, b) => b.updatedAt - a.updatedAt);
    },

    async getProjectOwner(projectId: string): Promise<string | null> {
      if (HAS_KV) {
        const owner = await kvCommand(["HGET", "gc:project_owners", projectId]);
        return typeof owner === "string" && owner ? owner : null;
      }
      return localStore.projects[projectId]?.userId || null;
    },

    async getProject(projectId: string, uid: string): Promise<StoredProject | null> {
      if (HAS_KV) {
        const raw = await kvCommand(["HGET", `gc:projects:${uid}`, projectId]);
        if (typeof raw !== "string") return null;
        try {
          return JSON.parse(raw) as StoredProject;
        } catch {
          return null;
        }
      }
      return localStore.projects[projectId] || null;
    },

    async saveProject(project: StoredProject): Promise<void> {
      if (HAS_KV) {
        await kvCommand(["HSET", "gc:project_owners", project.id, project.userId]);
        await kvCommand(["HSET", `gc:projects:${project.userId}`, project.id, JSON.stringify(project)]);
        return;
      }
      localStore.projects[project.id] = project;
      persistLocalStore();
    },

    async deleteProject(projectId: string, uid: string): Promise<void> {
      if (HAS_KV) {
        await kvCommand(["HDEL", `gc:projects:${uid}`, projectId]);
        await kvCommand(["HDEL", "gc:project_owners", projectId]);
        return;
      }
      delete localStore.projects[projectId];
      persistLocalStore();
    },

    async revokeToken(jti: string, exp: number): Promise<void> {
      if (HAS_KV) {
        const ttlSec = Math.max(60, Math.ceil((exp - Date.now()) / 1000));
        await kvCommand(["SET", `gc:revoked:${jti}`, "1", "EX", ttlSec]);
        return;
      }
      revokedTokenIds.set(jti, exp);
    },

    async isTokenRevoked(jti: string): Promise<boolean> {
      if (HAS_KV) {
        const val = await kvCommand(["GET", `gc:revoked:${jti}`]);
        return val === "1";
      }
      const now = Date.now();
      for (const [k, exp] of revokedTokenIds.entries()) {
        if (exp <= now) revokedTokenIds.delete(k);
      }
      return revokedTokenIds.has(jti);
    },
  };

  const hashUserPassword = (password: string): string => {
    const salt = crypto.randomBytes(16).toString("hex");
    const derived = crypto.scryptSync(password, salt, 64).toString("hex");
    return `${salt}:${derived}`;
  };

  const verifyUserPassword = (password: string, stored: string): boolean => {
    const parts = stored.split(":");
    if (parts.length !== 2) return false;
    const [salt, expectedHex] = parts;
    if (!salt || !expectedHex) return false;
    try {
      const derived = crypto.scryptSync(password, salt, 64);
      const expected = Buffer.from(expectedHex, "hex");
      return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
    } catch {
      return false;
    }
  };

  interface TokenPayload {
    jti: string;
    uid: string;
    email: string;
    displayName: string;
    exp: number;
  }

  const signSessionToken = async (user: StoredUser): Promise<string> => {
    const secret = await getSigningSecret();
    const payload: TokenPayload = {
      jti: crypto.randomBytes(16).toString("hex"),
      uid: user.uid,
      email: user.email,
      displayName: user.displayName,
      exp: Date.now() + TOKEN_TTL_MS,
    };
    const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
    const sig = crypto.createHmac("sha256", secret).update(encoded).digest("base64url");
    return `${encoded}.${sig}`;
  };

  const verifySessionToken = async (token: string): Promise<TokenPayload | null> => {
    const parts = token.split(".");
    if (parts.length !== 2) return null;
    const [encoded, sig] = parts;
    if (!encoded || !sig) return null;
    try {
      const secret = await getSigningSecret();
      const expectedSig = crypto.createHmac("sha256", secret).update(encoded).digest("base64url");
      const providedBuf = Buffer.from(sig, "utf8");
      const expectedBuf = Buffer.from(expectedSig, "utf8");
      if (providedBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(providedBuf, expectedBuf)) {
        return null;
      }
      const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as TokenPayload;
      if (!parsed || typeof parsed.uid !== "string" || typeof parsed.exp !== "number" || parsed.exp <= Date.now()) {
        return null;
      }
      if (await storeOps.isTokenRevoked(parsed.jti)) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  };

  const extractBearerToken = (req: express.Request): string | null => {
    const authHeader = req.headers.authorization;
    if (!authHeader || typeof authHeader !== "string") return null;
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    return match ? match[1].trim() : null;
  };

  const requireServerAuth = async (
    req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ) => {
    try {
      const token = extractBearerToken(req);
      if (!token) {
        return res.status(401).json({ error: "인증 토큰이 필요합니다." });
      }
      const verified = await verifySessionToken(token);
      if (!verified) {
        return res.status(401).json({ error: "로그인 세션이 만료되었거나 유효하지 않습니다." });
      }
      const user = await storeOps.findUserById(verified.uid);
      if (!user) {
        return res.status(401).json({ error: "로그인 세션이 만료되었거나 유효하지 않습니다." });
      }
      (req as express.Request & { authUser?: StoredUser }).authUser = user;
      next();
    } catch {
      return res.status(500).json({ error: "인증 확인 중 오류가 발생했습니다." });
    }
  };

  const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  app.post("/api/auth/register", async (req, res) => {
    try {
      if (!isValidBridgeOrigin(req)) {
        return res.status(403).json({ error: "Forbidden origin" });
      }
      const rawEmail = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
      const password = typeof req.body?.password === "string" ? req.body.password : "";
      const rawName = typeof req.body?.displayName === "string" ? req.body.displayName.trim().slice(0, 60) : "";

      if (!rawEmail || rawEmail.length > 254 || !EMAIL_REGEX.test(rawEmail)) {
        return res.status(400).json({ error: "올바른 이메일 주소를 입력해 주세요." });
      }
      if (password.length < 6 || password.length > 128) {
        return res.status(400).json({ error: "비밀번호는 6자 이상 128자 이하로 입력해 주세요." });
      }

      const uid = `srv_${crypto.randomUUID()}`;
      const displayName = rawName || rawEmail.split("@")[0] || "사용자";
      const newUser: StoredUser = {
        uid,
        email: rawEmail,
        displayName,
        passwordHash: hashUserPassword(password),
        createdAt: Date.now(),
      };

      const created = await storeOps.createUser(newUser);
      if (!created) {
        return res.status(409).json({ error: "이미 가입된 이메일 주소입니다. 로그인해 주세요." });
      }

      const token = await signSessionToken(newUser);
      return res.status(201).json({
        token,
        user: {
          uid: newUser.uid,
          email: newUser.email,
          displayName: newUser.displayName,
          photoURL: null,
          provider: "local-server",
        },
      });
    } catch {
      return res.status(500).json({ error: "회원가입 처리 중 오류가 발생했습니다." });
    }
  });

  app.post("/api/auth/login", async (req, res) => {
    try {
      if (!isValidBridgeOrigin(req)) {
        return res.status(403).json({ error: "Forbidden origin" });
      }
      const rawEmail = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
      const password = typeof req.body?.password === "string" ? req.body.password : "";

      if (!rawEmail || !password) {
        return res.status(400).json({ error: "이메일과 비밀번호를 모두 입력해 주세요." });
      }

      const foundUser = await storeOps.findUserByEmail(rawEmail);
      if (!foundUser || !verifyUserPassword(password, foundUser.passwordHash)) {
        return res.status(401).json({ error: "이메일 또는 비밀번호가 올바르지 않습니다." });
      }

      const token = await signSessionToken(foundUser);
      return res.json({
        token,
        user: {
          uid: foundUser.uid,
          email: foundUser.email,
          displayName: foundUser.displayName,
          photoURL: null,
          provider: "local-server",
        },
      });
    } catch {
      return res.status(500).json({ error: "로그인 처리 중 오류가 발생했습니다." });
    }
  });

  app.post("/api/auth/logout", async (req, res) => {
    try {
      if (!isValidBridgeOrigin(req)) {
        return res.status(403).json({ error: "Forbidden origin" });
      }
      const token = extractBearerToken(req);
      if (token) {
        const verified = await verifySessionToken(token);
        if (verified) {
          await storeOps.revokeToken(verified.jti, verified.exp);
        }
      }
      return res.json({ ok: true });
    } catch {
      return res.json({ ok: true });
    }
  });

  app.get("/api/auth/me", requireServerAuth, (req, res) => {
    const authUser = (req as express.Request & { authUser: StoredUser }).authUser;
    return res.json({
      user: {
        uid: authUser.uid,
        email: authUser.email,
        displayName: authUser.displayName,
        photoURL: null,
        provider: "local-server",
      },
    });
  });

  app.get("/api/projects", requireServerAuth, async (req, res) => {
    try {
      const authUser = (req as express.Request & { authUser: StoredUser }).authUser;
      const list = await storeOps.listUserProjects(authUser.uid);
      return res.json({ projects: list });
    } catch {
      return res.status(500).json({ error: "프로젝트 목록을 불러오지 못했습니다." });
    }
  });

  app.put("/api/projects/:id", requireServerAuth, async (req, res) => {
    try {
      if (!isValidBridgeOrigin(req)) {
        return res.status(403).json({ error: "Forbidden origin" });
      }
      const authUser = (req as express.Request & { authUser: StoredUser }).authUser;
      const projectId = req.params.id;
      if (!projectId || !/^[a-zA-Z0-9_-]{3,128}$/.test(projectId)) {
        return res.status(400).json({ error: "유효하지 않은 프로젝트 ID입니다." });
      }

      const owner = await storeOps.getProjectOwner(projectId);
      if (owner && owner !== authUser.uid) {
        return res.status(403).json({ error: "해당 노트에 대한 수정 권한이 없습니다." });
      }

      const existing = owner === authUser.uid ? await storeOps.getProject(projectId, authUser.uid) : null;
      const body = req.body || {};
      const title = typeof body.title === "string" && body.title.trim() ? body.title.trim().slice(0, 200) : "제목 없음";
      const elements = Array.isArray(body.elements) ? body.elements : [];
      const connections = Array.isArray(body.connections) ? body.connections : [];
      const cam = body.camera && typeof body.camera === "object" ? body.camera : {};
      const camera = {
        x: typeof cam.x === "number" && Number.isFinite(cam.x) ? cam.x : 0,
        y: typeof cam.y === "number" && Number.isFinite(cam.y) ? cam.y : 0,
        zoom: typeof cam.zoom === "number" && Number.isFinite(cam.zoom) ? cam.zoom : 1,
      };

      const now = Date.now();
      const saved: StoredProject = {
        id: projectId,
        userId: authUser.uid,
        title,
        elements,
        connections,
        camera,
        createdAt: existing?.createdAt || (typeof body.createdAt === "number" ? body.createdAt : now),
        updatedAt: now,
      };

      await storeOps.saveProject(saved);
      return res.json({ ok: true, project: saved });
    } catch {
      return res.status(500).json({ error: "프로젝트 저장에 실패했습니다." });
    }
  });

  app.delete("/api/projects/:id", requireServerAuth, async (req, res) => {
    try {
      if (!isValidBridgeOrigin(req)) {
        return res.status(403).json({ error: "Forbidden origin" });
      }
      const authUser = (req as express.Request & { authUser: StoredUser }).authUser;
      const projectId = req.params.id;
      if (!projectId || !/^[a-zA-Z0-9_-]{3,128}$/.test(projectId)) {
        return res.status(400).json({ error: "유효하지 않은 프로젝트 ID입니다." });
      }

      const owner = await storeOps.getProjectOwner(projectId);
      if (!owner) {
        return res.status(404).json({ error: "프로젝트를 찾을 수 없습니다." });
      }
      if (owner !== authUser.uid) {
        return res.status(403).json({ error: "해당 노트에 대한 삭제 권한이 없습니다." });
      }

      await storeOps.deleteProject(projectId, authUser.uid);
      return res.json({ ok: true });
    } catch {
      return res.status(500).json({ error: "프로젝트 삭제에 실패했습니다." });
    }
  });

  // =================================================================
  // Real-time Collaboration & Live Cursors
  // =================================================================
  interface CursorRecord {
    projectId: string;
    uid: string;
    displayName: string;
    email: string;
    x: number;
    y: number;
    updatedAt: number;
  }

  const projectCollaborators = new Map<string, Set<string>>(); // projectId -> Set<email>
  const liveCursors = new Map<string, Map<string, CursorRecord>>(); // projectId -> Map<uid, CursorRecord>

  app.get("/api/projects/:id/collaborators", requireServerAuth, async (req, res) => {
    try {
      const authUser = (req as express.Request & { authUser: StoredUser }).authUser;
      const projectId = req.params.id;
      const owner = await storeOps.getProjectOwner(projectId);
      if (!owner || (owner !== authUser.uid && !(projectCollaborators.get(projectId)?.has(authUser.email)))) {
        return res.status(403).json({ error: "접근 권한이 없습니다." });
      }
      const emails = Array.from(projectCollaborators.get(projectId) || []);
      return res.json({ collaborators: emails });
    } catch {
      return res.status(500).json({ error: "공동 작업자 목록을 불러오지 못했습니다." });
    }
  });

  app.post("/api/projects/:id/collaborators", requireServerAuth, async (req, res) => {
    try {
      const authUser = (req as express.Request & { authUser: StoredUser }).authUser;
      const projectId = req.params.id;
      const owner = await storeOps.getProjectOwner(projectId);
      if (!owner || owner !== authUser.uid) {
        return res.status(403).json({ error: "프로젝트 소유자만 공동 작업자를 초대할 수 있습니다." });
      }
      const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
      if (!email || !EMAIL_REGEX.test(email)) {
        return res.status(400).json({ error: "유효한 이메일 주소를 입력해 주세요." });
      }
      if (email === authUser.email) {
        return res.status(400).json({ error: "자기 자신은 초대할 수 없습니다." });
      }

      if (!projectCollaborators.has(projectId)) {
        projectCollaborators.set(projectId, new Set());
      }
      projectCollaborators.get(projectId)?.add(email);
      return res.json({ ok: true, collaborators: Array.from(projectCollaborators.get(projectId) || []) });
    } catch {
      return res.status(500).json({ error: "공동 작업자 초대 중 오류가 발생했습니다." });
    }
  });

  app.delete("/api/projects/:id/collaborators", requireServerAuth, async (req, res) => {
    try {
      const authUser = (req as express.Request & { authUser: StoredUser }).authUser;
      const projectId = req.params.id;
      const owner = await storeOps.getProjectOwner(projectId);
      if (!owner || owner !== authUser.uid) {
        return res.status(403).json({ error: "프로젝트 소유자만 공동 작업자를 삭제할 수 있습니다." });
      }
      const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
      projectCollaborators.get(projectId)?.delete(email);
      return res.json({ ok: true, collaborators: Array.from(projectCollaborators.get(projectId) || []) });
    } catch {
      return res.status(500).json({ error: "공동 작업자 삭제 중 오류가 발생했습니다." });
    }
  });

  app.post("/api/projects/:id/cursor", requireServerAuth, async (req, res) => {
    try {
      const authUser = (req as express.Request & { authUser: StoredUser }).authUser;
      const projectId = req.params.id;
      const { x, y } = req.body || {};
      if (typeof x !== "number" || typeof y !== "number") {
        return res.status(400).json({ error: "Invalid cursor coordinates" });
      }

      if (!liveCursors.has(projectId)) {
        liveCursors.set(projectId, new Map());
      }
      const projCursors = liveCursors.get(projectId)!;
      projCursors.set(authUser.uid, {
        projectId,
        uid: authUser.uid,
        displayName: authUser.displayName,
        email: authUser.email,
        x,
        y,
        updatedAt: Date.now(),
      });

      const now = Date.now();
      for (const [uId, cRecord] of projCursors.entries()) {
        if (now - cRecord.updatedAt > 10000) {
          projCursors.delete(uId);
        }
      }

      const activeCursors = Array.from(projCursors.values()).filter((c) => c.uid !== authUser.uid);
      return res.json({ cursors: activeCursors });
    } catch {
      return res.status(500).json({ error: "Cursor sync error" });
    }
  });

  app.get("/api/health", (_req, res) => {
    res.json({
      status: "ok",
      runtime: IS_VERCEL ? "vercel" : "node",
      persistentKv: HAS_KV,
    });
  });

  return app;
}

const app = createApiApp();
export default app;
