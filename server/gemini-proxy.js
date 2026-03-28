// WebSocket proxy: browser → this server → Gemini Live API
// Keeps the API key server-side and avoids browser WebSocket restrictions

const { WebSocketServer, WebSocket } = require("ws");
const dotenv = require("dotenv");
const path = require("path");

dotenv.config({ path: path.join(__dirname, "..", ".env.local") });

const PORT = 3001;
const API_KEY = process.env.GEMINI_API_KEY;

if (!API_KEY) {
  console.error("GEMINI_API_KEY not set in .env.local");
  process.exit(1);
}

const GEMINI_URL = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContent?key=${API_KEY}`;

const wss = new WebSocketServer({ port: PORT });

wss.on("connection", (clientWs) => {
  console.log("[Proxy] Browser connected");

  // Connect to Gemini
  const geminiWs = new WebSocket(GEMINI_URL);

  geminiWs.on("open", () => {
    console.log("[Proxy] Connected to Gemini Live");
  });

  // Relay: browser → Gemini
  clientWs.on("message", (data) => {
    if (geminiWs.readyState === WebSocket.OPEN) {
      geminiWs.send(data.toString());
    }
  });

  // Relay: Gemini → browser
  geminiWs.on("message", (data) => {
    if (clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(data.toString());
    }
  });

  geminiWs.on("error", (err) => {
    console.error("[Proxy] Gemini error:", err.message);
    clientWs.close(1011, "Gemini connection error");
  });

  geminiWs.on("close", (code, reason) => {
    console.log("[Proxy] Gemini closed:", code, reason?.toString());
    clientWs.close(code, reason?.toString());
  });

  clientWs.on("close", () => {
    console.log("[Proxy] Browser disconnected");
    geminiWs.close();
  });

  clientWs.on("error", () => {
    geminiWs.close();
  });
});

console.log(`[Proxy] Gemini Live proxy running on ws://localhost:${PORT}`);
