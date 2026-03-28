"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";

interface ParsedMeal {
  name: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  saturatedFat: number;
}

interface VoiceSheetProps {
  open: boolean;
  onClose: () => void;
}

type SheetState = "connecting" | "listening" | "speaking" | "confirm" | "processing" | "error" | "success";

const SYSTEM_INSTRUCTION = `You are Deepika's nutrition assistant. Help her log meals by voice.

When she describes food:
1. Estimate accurate nutrition (calories, protein, carbs, fat, fiber, saturated fat)
2. Indian food estimates: dal ~150cal, roti ~120cal, rice ~200cal/cup, idli ~60cal, dosa ~150cal, paratha ~250cal
3. Auto-detect meal type from time of day
4. Call log_meal function with the data
5. Confirm briefly

For nutrition questions, answer conversationally and briefly.
Be warm and natural.`;

const LOG_MEAL_TOOL = {
  name: "log_meal",
  description: "Log a meal with nutritional breakdown",
  parameters: {
    type: "OBJECT",
    properties: {
      message: { type: "STRING", description: "Brief confirmation" },
      mealType: { type: "STRING", enum: ["Breakfast", "Lunch", "Dinner", "Snack"] },
      meals: {
        type: "ARRAY",
        items: {
          type: "OBJECT",
          properties: {
            name: { type: "STRING" },
            calories: { type: "NUMBER" },
            protein: { type: "NUMBER" },
            carbs: { type: "NUMBER" },
            fat: { type: "NUMBER" },
            fiber: { type: "NUMBER" },
            saturatedFat: { type: "NUMBER" },
          },
          required: ["name", "calories", "protein", "carbs", "fat", "fiber", "saturatedFat"],
        },
      },
    },
    required: ["message", "mealType", "meals"],
  },
};

// Raw WebSocket connection to Gemini Live API (no SDK needed)
function connectGeminiLive(apiKey: string, config: any): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const model = "gemini-3.1-flash-live-preview";
    const url = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${apiKey}`;

    const ws = new WebSocket(url);

    ws.onopen = () => {
      // Send setup message
      ws.send(JSON.stringify({ setup: config }));
    };

    // Wait for setupComplete before resolving
    const origHandler = ws.onmessage;
    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.setupComplete) {
          ws.onmessage = origHandler; // restore
          resolve(ws);
        }
      } catch {}
    };

    ws.onerror = (e) => reject(e);

    setTimeout(() => reject(new Error("Connection timeout")), 10000);
  });
}

export function VoiceSheet({ open, onClose }: VoiceSheetProps) {
  const [state, setState] = useState<SheetState>("connecting");
  const [userText, setUserText] = useState("");
  const [geminiText, setGeminiText] = useState("");
  const [pendingMeals, setPendingMeals] = useState<ParsedMeal[]>([]);
  const [pendingMealType, setPendingMealType] = useState("Lunch");
  const [pendingMessage, setPendingMessage] = useState("");
  const [error, setError] = useState("");
  const [bars, setBars] = useState<number[]>(new Array(16).fill(0));
  const [debugLog, setDebugLog] = useState<string[]>([]);

  const log = (msg: string) => {
    console.log(`[Voice] ${msg}`);
    setDebugLog((prev) => [...prev.slice(-5), msg]);
  };

  const wsRef = useRef<WebSocket | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const animFrameRef = useRef<number>(0);
  const playbackCtxRef = useRef<AudioContext | null>(null);

  // -- Audio Playback --
  const playPcm16Base64 = useCallback(async (base64: string) => {
    try {
      if (!playbackCtxRef.current || playbackCtxRef.current.state === "closed") {
        playbackCtxRef.current = new AudioContext({ sampleRate: 24000 });
      }
      const ctx = playbackCtxRef.current;
      if (ctx.state === "suspended") await ctx.resume();

      const binary = atob(base64);
      const pcm16 = new Int16Array(binary.length / 2);
      for (let i = 0; i < pcm16.length; i++) {
        pcm16[i] = binary.charCodeAt(i * 2) | (binary.charCodeAt(i * 2 + 1) << 8);
      }
      const float32 = new Float32Array(pcm16.length);
      for (let i = 0; i < pcm16.length; i++) {
        float32[i] = pcm16[i] / 32768;
      }
      const buffer = ctx.createBuffer(1, float32.length, 24000);
      buffer.copyToChannel(float32, 0);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.start();
    } catch {}
  }, []);

  // -- Cleanup --
  const stopAll = useCallback(() => {
    cancelAnimationFrame(animFrameRef.current);
    setBars(new Array(16).fill(0));
    if (workletNodeRef.current) {
      workletNodeRef.current.disconnect();
      workletNodeRef.current = null;
    }
    if (audioContextRef.current && audioContextRef.current.state !== "closed") {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (wsRef.current) {
      try { wsRef.current.close(); } catch {}
      wsRef.current = null;
    }
    if (playbackCtxRef.current && playbackCtxRef.current.state !== "closed") {
      playbackCtxRef.current.close().catch(() => {});
      playbackCtxRef.current = null;
    }
  }, []);

  // -- Start Session --
  const startSession = useCallback(async () => {
    setState("connecting");
    setUserText("");
    setGeminiText("");
    setPendingMeals([]);
    setPendingMessage("");
    setError("");
    setDebugLog([]);

    try {
      // 1. API key
      log("Fetching API key...");
      const tokenRes = await fetch("/api/voice/token");
      if (!tokenRes.ok) throw new Error("GEMINI_API_KEY not configured");
      const { apiKey } = await tokenRes.json();
      log("Got API key");

      // 2. Mic
      log("Requesting mic...");
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { sampleRate: 16000, channelCount: 1, echoCancellation: true, noiseSuppression: true },
      });
      streamRef.current = stream;
      log("Mic ready");

      // 3. Audio context + waveform
      const audioContext = new AudioContext({ sampleRate: 16000 });
      audioContextRef.current = audioContext;
      const source = audioContext.createMediaStreamSource(stream);

      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.75;
      source.connect(analyser);
      const dataArray = new Uint8Array(analyser.frequencyBinCount);

      const updateBars = () => {
        analyser.getByteFrequencyData(dataArray);
        const newBars: number[] = [];
        for (let i = 0; i < 16; i++) {
          newBars.push(dataArray[Math.floor((i / 16) * dataArray.length)] / 255);
        }
        setBars(newBars);
        animFrameRef.current = requestAnimationFrame(updateBars);
      };
      updateBars();

      // 4. PCM16 capture
      const workletBlob = new Blob([`
        class PCMProcessor extends AudioWorkletProcessor {
          process(inputs) {
            const ch = inputs[0]?.[0];
            if (ch) {
              const pcm = new Int16Array(ch.length);
              for (let i = 0; i < ch.length; i++) {
                const s = Math.max(-1, Math.min(1, ch[i]));
                pcm[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
              }
              this.port.postMessage(pcm.buffer, [pcm.buffer]);
            }
            return true;
          }
        }
        registerProcessor("pcm16", PCMProcessor);
      `], { type: "application/javascript" });
      await audioContext.audioWorklet.addModule(URL.createObjectURL(workletBlob));
      const worklet = new AudioWorkletNode(audioContext, "pcm16");
      source.connect(worklet);
      workletNodeRef.current = worklet;

      // Pre-create playback context (user gesture)
      playbackCtxRef.current = new AudioContext({ sampleRate: 24000 });

      // 5. Connect via raw WebSocket
      log("Connecting to Gemini Live...");
      const hour = new Date().getHours();
      const timeCtx = hour < 10 ? "morning" : hour < 14 ? "lunchtime" : hour < 17 ? "afternoon" : "evening";

      const ws = await connectGeminiLive(apiKey, {
        model: "models/gemini-3.1-flash-live-preview",
        generationConfig: {
          responseModalities: ["AUDIO"],
        },
        systemInstruction: {
          parts: [
            { text: SYSTEM_INSTRUCTION },
            { text: `It's currently ${timeCtx}.` },
          ],
        },
        tools: [{ functionDeclarations: [LOG_MEAL_TOOL] }],
      });

      wsRef.current = ws;
      log("Connected! Speak now.");
      setState("listening");

      // Handle messages from Gemini
      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);

          // Input transcription
          if (data.serverContent?.inputTranscription?.text) {
            setUserText((p) => p + data.serverContent.inputTranscription.text);
          }

          // Output transcription
          if (data.serverContent?.outputTranscription?.text) {
            setGeminiText((p) => p + data.serverContent.outputTranscription.text);
          }

          // Model audio
          if (data.serverContent?.modelTurn?.parts) {
            setState("speaking");
            for (const part of data.serverContent.modelTurn.parts) {
              if (part.inlineData?.data) {
                playPcm16Base64(part.inlineData.data);
              }
              if (part.text) {
                setGeminiText((p) => p + part.text);
              }
            }
          }

          // Turn complete
          if (data.serverContent?.turnComplete) {
            setState((s) => s === "confirm" ? s : "listening");
            setTimeout(() => { setUserText(""); setGeminiText(""); }, 2000);
          }

          // Function call
          if (data.toolCall?.functionCalls) {
            for (const fc of data.toolCall.functionCalls) {
              if (fc.name === "log_meal" && fc.args) {
                log("Meal parsed!");
                setPendingMessage(fc.args.message || "");
                setPendingMealType(fc.args.mealType || "Lunch");
                setPendingMeals(fc.args.meals || []);
                setState("confirm");

                // Acknowledge
                ws.send(JSON.stringify({
                  toolResponse: {
                    functionResponses: [{
                      name: "log_meal",
                      id: fc.id || "",
                      response: { status: "shown_to_user" },
                    }],
                  },
                }));
              }
            }
          }
        } catch {}
      };

      ws.onerror = () => {
        log("WebSocket error");
        setError("Connection lost. Try again?");
        setState("error");
      };

      ws.onclose = (e) => {
        log(`Closed: ${e.code}`);
      };

      // 6. Stream audio to Gemini
      worklet.port.onmessage = (e: MessageEvent) => {
        if (wsRef.current?.readyState === WebSocket.OPEN) {
          // Convert Int16 PCM to base64
          const pcm = new Uint8Array(e.data);
          let binary = "";
          for (let i = 0; i < pcm.length; i++) {
            binary += String.fromCharCode(pcm[i]);
          }
          const base64 = btoa(binary);

          wsRef.current.send(JSON.stringify({
            realtimeInput: {
              mediaChunks: [{
                mimeType: "audio/pcm;rate=16000",
                data: base64,
              }],
            },
          }));
        }
      };
    } catch (err: any) {
      console.error("[Voice] Setup failed:", err);
      log(`Error: ${err.message}`);
      setError(err.message || "Could not start voice session.");
      setState("error");
    }
  }, [playPcm16Base64]);

  // Start/stop with sheet
  useEffect(() => {
    if (open) { startSession(); }
    return () => { stopAll(); };
  }, [open]);

  const handleConfirm = async () => {
    if (pendingMeals.length === 0) { handleCancel(); return; }
    setState("processing");
    try {
      const res = await fetch("/api/nutrition/log", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: pendingMeals.map((m) => m.name).join(" + "),
          mealType: pendingMealType,
          items: pendingMeals.map((m) => ({
            name: m.name,
            quantity: 1,
            nutrients: {
              calories: m.calories, protein: m.protein, carbs: m.carbs,
              fat: m.fat, fiber: m.fiber, saturatedFat: m.saturatedFat,
              iron: 0, calcium: 0, b12: 0, vitaminD: 0, zinc: 0, magnesium: 0,
              sodium: 0, sugar: 0, cholesterol: 0,
            },
          })),
        }),
      });
      if (!res.ok) throw new Error("Log failed");
      setState("success");
      setTimeout(() => { stopAll(); onClose(); setState("connecting"); }, 1200);
    } catch {
      setError("Failed to log meal. Try again?");
      setState("error");
    }
  };

  const handleCancel = () => { stopAll(); onClose(); setState("connecting"); };
  const handleRetry = () => { stopAll(); startSession(); };

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/30 backdrop-blur-sm z-[60]"
            onClick={handleCancel}
          />
          <motion.div
            initial={{ y: "100%" }} animate={{ y: 0 }} exit={{ y: "100%" }}
            transition={{ type: "spring", stiffness: 300, damping: 30 }}
            className="fixed bottom-0 left-0 right-0 bg-white rounded-t-3xl z-[61] max-h-[70vh] overflow-y-auto"
          >
            <div className="flex justify-center pt-3 pb-4">
              <div className="w-8 h-1 rounded-full bg-border" />
            </div>
            <div className="px-6 pb-8">
              {state === "connecting" && (
                <div className="flex flex-col items-center gap-4 py-6">
                  <div className="w-6 h-6 border-2 border-text-primary border-t-transparent rounded-full animate-spin" />
                  <p className="text-sm text-text-subtle">Connecting to Gemini Live...</p>
                </div>
              )}

              {(state === "listening" || state === "speaking") && (
                <div className="flex flex-col items-center gap-4">
                  <div className="flex items-center gap-2">
                    <div className={`w-2 h-2 rounded-full animate-pulse ${state === "speaking" ? "bg-status-green" : "bg-status-red"}`} />
                    <p className="text-xs text-text-subtle uppercase tracking-widest">
                      {state === "speaking" ? "Gemini speaking..." : "Listening..."}
                    </p>
                  </div>
                  <div className="flex items-center justify-center gap-[3px] h-12">
                    {bars.map((v, i) => (
                      <div key={i} className="w-[3px] rounded-full bg-text-primary transition-all duration-75"
                        style={{ height: `${Math.max(4, v * 48)}px` }} />
                    ))}
                  </div>
                  {userText && (
                    <div className="w-full bg-surface rounded-2xl p-3">
                      <p className="text-xs text-text-subtle mb-1">You</p>
                      <p className="text-sm text-text-secondary">{userText}</p>
                    </div>
                  )}
                  {geminiText && (
                    <div className="w-full bg-surface rounded-2xl p-3">
                      <p className="text-xs text-text-subtle mb-1">Gemini</p>
                      <p className="text-sm text-text-primary">{geminiText}</p>
                    </div>
                  )}
                  {!userText && !geminiText && (
                    <p className="text-sm text-text-subtle text-center">
                      Just speak naturally — &ldquo;I had dal and rice for lunch&rdquo;
                    </p>
                  )}
                  <button onClick={handleCancel} className="mt-2 text-xs text-text-subtle underline">Close</button>
                </div>
              )}

              {state === "processing" && (
                <div className="flex flex-col items-center gap-4 py-6">
                  <div className="w-6 h-6 border-2 border-text-primary border-t-transparent rounded-full animate-spin" />
                  <p className="text-sm text-text-subtle">Logging meal...</p>
                </div>
              )}

              {state === "confirm" && (
                <div className="flex flex-col gap-4">
                  {userText && (
                    <div>
                      <p className="text-xs text-text-subtle mb-1">You said</p>
                      <p className="text-sm text-text-secondary">{userText}</p>
                    </div>
                  )}
                  <div className="bg-surface rounded-2xl p-4">
                    <p className="text-xs text-text-subtle mb-1">Gemini</p>
                    <p className="text-sm text-text-primary">{pendingMessage}</p>
                    {pendingMeals.length > 0 && (
                      <div className="mt-3 space-y-2">
                        {pendingMeals.map((meal, i) => (
                          <div key={i} className="flex justify-between text-xs">
                            <span className="text-text-secondary">{meal.name}</span>
                            <span className="text-text-subtle tabular-nums">{meal.calories} cal · {meal.protein}g P</span>
                          </div>
                        ))}
                        <div className="border-t border-border pt-2 flex justify-between text-xs font-medium">
                          <span>Total ({pendingMealType})</span>
                          <span className="tabular-nums">
                            {pendingMeals.reduce((s, m) => s + m.calories, 0)} cal · {Math.round(pendingMeals.reduce((s, m) => s + m.protein, 0))}g P
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                  <div className="flex gap-3">
                    <button onClick={handleCancel} className="flex-1 py-3 rounded-2xl border border-border text-sm font-medium text-text-secondary">Cancel</button>
                    <button onClick={handleConfirm} className="flex-1 py-3 rounded-2xl bg-text-primary text-white text-sm font-medium active:scale-[0.98] transition-transform">Log Meal</button>
                  </div>
                </div>
              )}

              {state === "success" && (
                <div className="flex flex-col items-center gap-3 py-6">
                  <div className="w-12 h-12 rounded-full bg-status-green/10 flex items-center justify-center">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#34D399" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  </div>
                  <p className="text-sm font-medium">Meal logged!</p>
                </div>
              )}

              {state === "error" && (
                <div className="flex flex-col items-center gap-4 py-6">
                  <p className="text-sm text-text-secondary text-center">{error}</p>
                  <button onClick={handleRetry} className="px-6 py-2.5 rounded-2xl bg-text-primary text-white text-sm font-medium">Try again</button>
                </div>
              )}

              {/* Debug */}
              {debugLog.length > 0 && (
                <div className="mt-4 p-2 bg-surface rounded-xl">
                  {debugLog.map((msg, i) => (
                    <p key={i} className="text-[10px] text-text-subtle font-mono">{msg}</p>
                  ))}
                </div>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
