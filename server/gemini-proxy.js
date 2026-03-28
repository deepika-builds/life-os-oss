// WebSocket proxy: browser → this server → Gemini Live API
const { WebSocketServer, WebSocket } = require("ws");

// In production (Railway), env vars are set directly. Locally, read from .env.local
if (!process.env.GEMINI_API_KEY) {
  try {
    require("dotenv").config({ path: require("path").join(__dirname, "..", ".env.local") });
  } catch {}
}

const PORT = process.env.PORT || 3001;
const API_KEY = process.env.GEMINI_API_KEY;

if (!API_KEY) {
  console.error("GEMINI_API_KEY not set");
  process.exit(1);
}

const GEMINI_URL = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContent?key=${API_KEY}`;

const wss = new WebSocketServer({ port: PORT });

wss.on("connection", (clientWs) => {
  console.log("[Proxy] Browser connected, connecting to Gemini...");

  const geminiWs = new WebSocket(GEMINI_URL);
  let geminiReady = false;
  const buffer = [];

  geminiWs.on("open", () => {
    console.log("[Proxy] Gemini connected, flushing buffer (" + buffer.length + " msgs)");
    geminiReady = true;
    for (const msg of buffer) {
      geminiWs.send(msg);
    }
    buffer.length = 0;
  });

  // Browser → Gemini (buffer until ready)
  clientWs.on("message", (data) => {
    const str = data.toString();
    if (geminiReady && geminiWs.readyState === WebSocket.OPEN) {
      geminiWs.send(str);
    } else {
      buffer.push(str);
    }
  });

  // Gemini → Browser
  geminiWs.on("message", (data) => {
    if (clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(data.toString());
    }
  });

  geminiWs.on("error", (err) => {
    console.error("[Proxy] Gemini error:", err.message);
    clientWs.close(1011, "Gemini error");
  });

  geminiWs.on("close", (code, reason) => {
    console.log("[Proxy] Gemini closed:", code, reason?.toString());
    if (clientWs.readyState === WebSocket.OPEN) clientWs.close(code, reason?.toString());
  });

  clientWs.on("close", () => {
    console.log("[Proxy] Browser disconnected");
    if (geminiWs.readyState === WebSocket.OPEN) geminiWs.close();
  });

  clientWs.on("error", () => {
    if (geminiWs.readyState === WebSocket.OPEN) geminiWs.close();
  });
});

console.log(`[Proxy] Gemini Live proxy on port ${PORT}`);
