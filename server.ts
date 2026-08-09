import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";

async function startServer() {
  const app = express();
  const PORT = 3000;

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
    // Standard MCP GET request status info
    if (req.method === 'GET') {
      return res.json({
        mcpServer: "Game Canvas MCP Server",
        version: "1.0.0",
        status: "active",
        endpoints: {
          jsonrpc: "/api/mcp",
          context: "/api/agent/context",
          addCard: "/api/agent/add-card"
        },
        tools: ["get_canvas_context", "add_text_card", "get_canvas_texts"],
        resources: ["canvas://current-project"]
      });
    }

    const { jsonrpc, id, method, params } = req.body || {};

    if (jsonrpc !== "2.0" && !method) {
      return res.status(400).json({
        jsonrpc: "2.0",
        id: id || null,
        error: { code: -32600, message: "Invalid JSON-RPC 2.0 Request" }
      });
    }

    // 1. initialize
    if (method === "initialize") {
      return res.json({
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: "2024-11-05",
          capabilities: {
            tools: {},
            resources: {}
          },
          serverInfo: {
            name: "game-canvas-mcp",
            version: "1.0.0"
          }
        }
      });
    }

    // 2. notifications/initialized
    if (method === "notifications/initialized") {
      return res.json({ jsonrpc: "2.0", id, result: {} });
    }

    // 3. tools/list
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
                properties: {}
              }
            },
            {
              name: "add_text_card",
              description: "Directly creates and injects a new game design text card/memo onto the infinite canvas.",
              inputSchema: {
                type: "object",
                properties: {
                  text: { type: "string", description: "Text content for the game design memo card" },
                  author: { type: "string", description: "Name of the AI Agent or tool (optional)" }
                },
                required: ["text"]
              }
            },
            {
              name: "get_canvas_texts",
              description: "Returns an array of all text notes currently on the game canvas.",
              inputSchema: {
                type: "object",
                properties: {}
              }
            }
          ]
        }
      });
    }

    // 4. tools/call
    if (method === "tools/call") {
      const toolName = params?.name;
      const args = params?.arguments || {};

      if (toolName === "get_canvas_context") {
        const textFormatted = `[Game Canvas State]\nProject Title: "${latestCanvasContext.projectTitle}"\nTotal Sketches/Paths: ${latestCanvasContext.pathCount}\nText Memos (${latestCanvasContext.texts.length}):\n${
          latestCanvasContext.texts.length > 0
            ? latestCanvasContext.texts.map((t, idx) => `  ${idx + 1}. "${t}"`).join('\n')
            : "  (No text notes on canvas)"
        }`;

        return res.json({
          jsonrpc: "2.0",
          id,
          result: {
            content: [{ type: "text", text: textFormatted }]
          }
        });
      }

      if (toolName === "add_text_card") {
        const textContent = String(args.text || "").trim();
        const authorName = String(args.author || "MCP Agent");

        if (!textContent) {
          return res.json({
            jsonrpc: "2.0",
            id,
            error: { code: -32602, message: "Missing required argument 'text'." }
          });
        }

        const item = {
          id: "mcp_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7),
          text: textContent,
          author: authorName,
          timestamp: Date.now()
        };
        pendingAgentInjections.push(item);

        return res.json({
          jsonrpc: "2.0",
          id,
          result: {
            content: [{ type: "text", text: `✅ [MCP Tool Executed] Successfully added text card onto canvas: "${textContent}"` }]
          }
        });
      }

      if (toolName === "get_canvas_texts") {
        return res.json({
          jsonrpc: "2.0",
          id,
          result: {
            content: [{ type: "text", text: JSON.stringify(latestCanvasContext.texts, null, 2) }]
          }
        });
      }

      return res.json({
        jsonrpc: "2.0",
        id,
        error: { code: -32601, message: `Tool '${toolName}' not found.` }
      });
    }

    // 5. resources/list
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
              description: "Real-time state of the game design planning notes and drawings"
            }
          ]
        }
      });
    }

    // 6. resources/read
    if (method === "resources/read") {
      return res.json({
        jsonrpc: "2.0",
        id,
        result: {
          contents: [
            {
              uri: "canvas://current-project",
              mimeType: "application/json",
              text: JSON.stringify(latestCanvasContext, null, 2)
            }
          ]
        }
      });
    }

    // Unknown method
    return res.json({
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Method '${method}' is not supported.` }
    });
  };

  app.all("/api/mcp", handleMCPRequest);
  app.all("/mcp", handleMCPRequest);

  // 1. Sync canvas context from frontend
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

  // 2. GET canvas context for External Agents (Claude, Antigravity, Custom Agents)
  app.get("/api/agent/context", (req, res) => {
    return res.json({
      status: "online",
      message: "External AI Agent Canvas Context API",
      canvas: latestCanvasContext,
    });
  });

  // 3. POST add-card: External Agents directly interfere and inject text cards to canvas
  app.post("/api/agent/add-card", (req, res) => {
    const { text, texts, author = "External Agent" } = req.body || {};
    const textList: string[] = [];

    if (typeof text === 'string' && text.trim()) textList.push(text.trim());
    if (Array.isArray(texts)) {
      texts.forEach((t: any) => {
        if (typeof t === 'string' && t.trim()) textList.push(t.trim());
      });
    }

    if (textList.length === 0) {
      return res.status(400).json({ error: "No valid text provided in 'text' or 'texts' field." });
    }

    const addedItems: any[] = [];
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

  // 4. GET pending-injections: Polled by frontend canvas to fetch and render injected cards
  app.get("/api/agent/pending-injections", (req, res) => {
    const items = [...pendingAgentInjections];
    pendingAgentInjections = []; // Drain queue
    return res.json({ items });
  });

  // 5. POST webhook for External AI Agents (Unified Context Read + Card Injection)
  app.post("/api/agent/webhook", (req, res) => {
    const { prompt, injectText, author = "Claude/Antigravity Agent" } = req.body || {};

    let responseMessage = `[Canvas Context]\nProject: ${latestCanvasContext.projectTitle}\nDrawings: ${latestCanvasContext.pathCount}\nNotes (${latestCanvasContext.texts.length}):\n${latestCanvasContext.texts.map((t, i) => `${i + 1}. ${t}`).join('\n')}\n`;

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

  // API Route for AI Assistant (Supports Gemini, Claude, OpenAI, Custom AI Agent)
  app.post("/api/gemini/chat", async (req, res) => {
    try {
      const {
        projectTitle,
        texts,
        pathCount,
        userPrompt,
        history,
        provider = 'gemini',
        customApiKey,
        customBaseUrl,
        customModelName,
        canvasImage,
      } = req.body;

      const userKey = (customApiKey || "").replace(/^["']|["']$/g, '').trim();

      // Build context from current canvas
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

      // -------------------------------------------------------------
      // Provider 1: Anthropic Claude
      // -------------------------------------------------------------
      if (provider === 'claude') {
        const apiKeyToUse = userKey || process.env.ANTHROPIC_API_KEY || '';
        if (!apiKeyToUse) {
          return res.json({
            error: "⚠️ Anthropic Claude API 키가 입력되지 않았습니다.\n\nAI 어시스턴트 상단에서 [Claude API 키]를 입력하거나 설정해 주세요.\n(키 발급: https://console.anthropic.com/settings/keys)",
          });
        }

        const selectedModel = customModelName || "claude-3-5-sonnet-20241022";

        const messagesForClaude: any[] = [];
        if (Array.isArray(history)) {
          for (const msg of history.slice(-6)) {
            if (!msg.content?.startsWith('⚠️') && !msg.content?.includes('오류')) {
              messagesForClaude.push({
                role: msg.role === 'assistant' ? 'assistant' : 'user',
                content: msg.content,
              });
            }
          }
        }

        const currentContent: any[] = [{ type: "text", text: promptMessage }];
        if (canvasImage && typeof canvasImage === 'string' && canvasImage.includes('base64,')) {
          const [header, base64Data] = canvasImage.split('base64,');
          const mimeType = header.match(/data:(.*?);/)?.[1] || 'image/jpeg';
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

      // -------------------------------------------------------------
      // Provider 2 & 3: OpenAI or Custom AI Agent / Antigravity
      // -------------------------------------------------------------
      if (provider === 'openai' || provider === 'custom') {
        const apiKeyToUse = userKey || (provider === 'openai' ? process.env.OPENAI_API_KEY : '') || '';
        if (provider === 'openai' && !apiKeyToUse) {
          return res.json({
            error: "⚠️ OpenAI API 키가 입력되지 않았습니다.\n\nAI 어시스턴트 상단에서 [OpenAI API 키]를 입력해 주세요.\n(키 발급: https://platform.openai.com/api-keys)",
          });
        }

        let endpointBase = (customBaseUrl || "").trim();
        if (!endpointBase) {
          endpointBase = provider === 'custom' ? "https://openrouter.ai/api/v1" : "https://api.openai.com/v1";
        }
        endpointBase = endpointBase.replace(/\/chat\/completions\/?$/, '').replace(/\/+$/, '');
        const chatUrl = `${endpointBase}/chat/completions`;

        const selectedModel = customModelName || (provider === 'custom' ? "antigravity" : "gpt-4o-mini");

        const messagesForOpenAI: any[] = [{ role: "system", content: systemInstruction }];

        if (Array.isArray(history)) {
          for (const msg of history.slice(-6)) {
            if (!msg.content?.startsWith('⚠️') && !msg.content?.includes('오류')) {
              messagesForOpenAI.push({
                role: msg.role === 'assistant' ? 'assistant' : 'user',
                content: msg.content,
              });
            }
          }
        }

        if (canvasImage && typeof canvasImage === 'string' && canvasImage.includes('base64,')) {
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
          throw new Error(`${provider === 'custom' ? 'Custom AI Agent' : 'OpenAI'} API 호출 실패 (${openAiRes.status}): ${errMsg}`);
        }

        const replyText = data.choices?.[0]?.message?.content || "답변을 생성하지 못했습니다.";
        return res.json({ reply: replyText });
      }

      // -------------------------------------------------------------
      // Provider 4 (Default): Google Gemini
      // -------------------------------------------------------------
      const envKey = (process.env.GEMINI_API_KEY || "").replace(/^["']|["']$/g, '').trim();
      const activeKey = userKey || envKey;
      const isCustom = Boolean(userKey);

      if (!activeKey) {
        return res.json({
          error: "Gemini API 키가 설정되지 않았습니다. AI 어시스턴트 상단의 API 키 입력란에 Gemini API 키(AIzaSy...)를 입력해 주세요.",
        });
      }

      // Build user message parts
      const userParts: any[] = [{ text: promptMessage }];
      if (canvasImage && typeof canvasImage === 'string' && canvasImage.includes('base64,')) {
        const [header, base64Data] = canvasImage.split('base64,');
        const mimeType = header.match(/data:(.*?);/)?.[1] || 'image/jpeg';
        userParts.push({
          inlineData: {
            mimeType,
            data: base64Data,
          },
        });
      }

      // Convert prior conversation history
      const formattedHistory: any[] = [];
      if (Array.isArray(history) && history.length > 0) {
        for (const msg of history.slice(-4)) {
          if (!msg.content?.startsWith('⚠️') && !msg.content?.includes('오류')) {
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

      const replyText = response.text;
      return res.json({ reply: replyText + fallbackNotice });
    } catch (error: any) {
      const errStr = String(error?.message || error || '');
      const isUsingCustomKey = Boolean(req.body?.customApiKey && String(req.body.customApiKey).trim());

      if (errStr.includes("RESOURCE_EXHAUSTED") || errStr.includes("429") || errStr.includes("Quota exceeded") || errStr.includes("quota")) {
        if (isUsingCustomKey) {
          return res.json({
            error: "⚠️ 입력하신 개인 API 키의 분당 요청 한도(429 Rate Limit)에 도달했습니다.\n\n• 약 30초~1분 정도 기다리신 후 [다시 시도]를 눌러주세요.\n• 또는 다른 AI 엔진(Claude, OpenAI, Antigravity 등)으로 전환하여 연속 질문이 가능합니다.",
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

  app.get("/api/health", (req, res) => {
    res.json({ status: "ok" });
  });

  // Vite middleware for dev or static serving for prod
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
