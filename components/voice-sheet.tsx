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

const LOG_MEAL_DECLARATION = {
  name: "log_meal",
  description:
    "Log a meal with nutritional breakdown. Call this when the user describes food they ate and you have estimated the nutrition.",
  parametersJsonSchema: {
    type: "object" as const,
    properties: {
      message: { type: "string", description: "Brief conversational confirmation" },
      mealType: { type: "string", enum: ["Breakfast", "Lunch", "Dinner", "Snack"] },
      meals: {
        type: "array",
        items: {
          type: "object",
          properties: {
            name: { type: "string" },
            calories: { type: "number" },
            protein: { type: "number" },
            carbs: { type: "number" },
            fat: { type: "number" },
            fiber: { type: "number" },
            saturatedFat: { type: "number" },
          },
          required: ["name", "calories", "protein", "carbs", "fat", "fiber", "saturatedFat"],
        },
      },
    },
    required: ["message", "mealType", "meals"],
  },
};

const SYSTEM_INSTRUCTION = `You are Deepika's nutrition assistant. Help her log meals by voice.

When she describes food:
1. Estimate accurate nutrition (calories, protein, carbs, fat, fiber, saturated fat)
2. Indian food estimates: dal ~150cal, roti ~120cal, rice ~200cal/cup, idli ~60cal, dosa ~150cal, paratha ~250cal
3. Auto-detect meal type from time of day
4. Call log_meal function with the data
5. Confirm briefly: "Got it — logging dal and rice as lunch, about 350 calories"

For nutrition questions, answer conversationally and briefly.
Be warm and natural.`;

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

  const sessionRef = useRef<any>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const animFrameRef = useRef<number>(0);
  const playbackCtxRef = useRef<AudioContext | null>(null);
  const audioQueueRef = useRef<Float32Array<ArrayBuffer>[]>([]);
  const isPlayingRef = useRef(false);
  const sourceNodeRef = useRef<AudioBufferSourceNode | null>(null);

  // -- Audio Playback (Gemini speaks back) --
  const playAudioQueue = useCallback(async () => {
    if (isPlayingRef.current || audioQueueRef.current.length === 0) return;
    isPlayingRef.current = true;

    while (audioQueueRef.current.length > 0) {
      const float32 = audioQueueRef.current.shift()!;
      try {
        if (!playbackCtxRef.current || playbackCtxRef.current.state === "closed") {
          playbackCtxRef.current = new AudioContext({ sampleRate: 24000 });
        }
        const ctx = playbackCtxRef.current;
        if (ctx.state === "suspended") await ctx.resume();
        const buffer = ctx.createBuffer(1, float32.length, 24000);
        buffer.copyToChannel(float32, 0);
        const source = ctx.createBufferSource();
        sourceNodeRef.current = source;
        source.buffer = buffer;
        source.connect(ctx.destination);
        source.start();
        await new Promise<void>((r) => { source.onended = () => r(); });
      } catch {}
    }
    isPlayingRef.current = false;
    sourceNodeRef.current = null;
  }, []);

  const enqueueAudio = useCallback((base64: string) => {
    const binary = atob(base64);
    const pcm16 = new Int16Array(binary.length / 2);
    for (let i = 0; i < pcm16.length; i++) {
      pcm16[i] = binary.charCodeAt(i * 2) | (binary.charCodeAt(i * 2 + 1) << 8);
    }
    const float32 = new Float32Array(pcm16.length);
    for (let i = 0; i < pcm16.length; i++) {
      float32[i] = pcm16[i] / 32768;
    }
    audioQueueRef.current.push(float32);
    playAudioQueue();
  }, [playAudioQueue]);

  // -- Cleanup --
  const stopAll = useCallback(() => {
    cancelAnimationFrame(animFrameRef.current);
    setBars(new Array(16).fill(0));

    if (sourceNodeRef.current) {
      try { sourceNodeRef.current.stop(); } catch {}
      sourceNodeRef.current = null;
    }
    audioQueueRef.current = [];
    isPlayingRef.current = false;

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
    if (sessionRef.current) {
      try { sessionRef.current.close(); } catch {}
      sessionRef.current = null;
    }
    if (playbackCtxRef.current && playbackCtxRef.current.state !== "closed") {
      playbackCtxRef.current.close().catch(() => {});
      playbackCtxRef.current = null;
    }
  }, []);

  // -- Start Gemini Live Session --
  const startSession = useCallback(async () => {
    setState("connecting");
    setUserText("");
    setGeminiText("");
    setPendingMeals([]);
    setPendingMessage("");
    setError("");

    try {
      // 1. Get API key
      log("Fetching API key...");
      const tokenRes = await fetch("/api/voice/token");
      if (!tokenRes.ok) throw new Error("GEMINI_API_KEY not configured");
      const { apiKey } = await tokenRes.json();
      log("Got API key");

      // 2. Get mic
      log("Requesting mic...");
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { sampleRate: 16000, channelCount: 1, echoCancellation: true, noiseSuppression: true },
      });
      streamRef.current = stream;

      // 3. Audio context for capture + waveform
      const audioContext = new AudioContext({ sampleRate: 16000 });
      audioContextRef.current = audioContext;

      const source = audioContext.createMediaStreamSource(stream);

      // Waveform visualization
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

      // 4. PCM16 capture via AudioWorklet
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

      // 5. Connect to Gemini Live
      log("Connecting to Gemini Live...");
      const { GoogleGenAI, Modality } = await import("@google/genai");
      const ai = new GoogleGenAI({ apiKey });

      const hour = new Date().getHours();
      const timeCtx = hour < 10 ? "morning" : hour < 14 ? "lunchtime" : hour < 17 ? "afternoon" : "evening";

      const session = await ai.live.connect({
        model: "gemini-3.1-flash-live-preview",
        callbacks: {
          onopen: () => {
            log("Connected! Speak now.");
            setState("listening");
          },
          onmessage: (msg: any) => {
            // Log what we receive
            if (msg.setupComplete) log("Setup complete");
            if (msg.serverContent?.inputTranscription) log("Got input transcription");
            if (msg.serverContent?.modelTurn) log("Model responding...");
            if (msg.serverContent?.turnComplete) log("Turn complete");
            if (msg.toolCall) log("Function call received!");
            // Input transcription (what user said)
            const inTx = msg.serverContent?.inputTranscription?.text;
            if (inTx) setUserText((p) => p + inTx);

            // Output transcription (what Gemini said)
            const outTx = msg.serverContent?.outputTranscription?.text;
            if (outTx) setGeminiText((p) => p + outTx);

            // Model audio response
            const parts = msg.serverContent?.modelTurn?.parts;
            if (parts) {
              setState("speaking");
              for (const part of parts) {
                if (part.inlineData?.data) {
                  enqueueAudio(part.inlineData.data);
                }
                if (part.text) {
                  setGeminiText((p) => p + part.text);
                }
              }
            }

            // Turn complete — back to listening
            if (msg.serverContent?.turnComplete) {
              setState((s) => s === "confirm" ? s : "listening");
              // Clear texts for next turn
              setTimeout(() => {
                setUserText("");
                setGeminiText("");
              }, 2000);
            }

            // Function call: log_meal
            if (msg.toolCall?.functionCalls) {
              for (const fc of msg.toolCall.functionCalls) {
                if (fc.name === "log_meal" && fc.args) {
                  const { message, mealType, meals } = fc.args as {
                    message: string;
                    mealType: string;
                    meals: ParsedMeal[];
                  };
                  setPendingMessage(message);
                  setPendingMealType(mealType || "Lunch");
                  setPendingMeals(meals || []);
                  setState("confirm");

                  // Acknowledge the function call
                  try {
                    session.sendToolResponse({
                      functionResponses: [{
                        name: "log_meal",
                        id: fc.id || "",
                        response: { status: "shown_to_user" },
                      }],
                    });
                  } catch {}
                }
              }
            }
          },
          onerror: (e: any) => {
            log(`Error: ${e?.message || e?.type || "unknown"}`);
            setError("Voice connection error. Try again?");
            setState("error");
          },
          onclose: (e: any) => {
            log(`Closed: ${e?.code || "?"} ${e?.reason || ""}`);
          },
        },
        config: {
          responseModalities: [Modality.AUDIO],
          systemInstruction: {
            parts: [
              { text: SYSTEM_INSTRUCTION },
              { text: `It's currently ${timeCtx}.` },
            ],
          },
          tools: [{ functionDeclarations: [LOG_MEAL_DECLARATION] }],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          realtimeInputConfig: {
            automaticActivityDetection: {
              disabled: false,
            },
          },
        },
      });

      sessionRef.current = session;

      // Pre-create playback context (needs user gesture — we're inside one from mic tap)
      playbackCtxRef.current = new AudioContext({ sampleRate: 24000 });
      log("Audio playback ready");

      // 6. Stream mic audio to Gemini
      worklet.port.onmessage = (e: MessageEvent) => {
        if (sessionRef.current) {
          try {
            sessionRef.current.sendRealtimeInput({
              audio: new Blob([e.data], { type: "audio/pcm;rate=16000" }),
            });
          } catch {}
        }
      };
    } catch (err: any) {
      console.error("[Live] Setup failed:", err);
      setError(err.message || "Could not start voice session.");
      setState("error");
    }
  }, [enqueueAudio]);

  // Start/stop with sheet
  useEffect(() => {
    if (open) {
      startSession();
    }
    return () => { stopAll(); };
  }, [open]);

  // -- Confirm / Cancel / Retry --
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
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/30 backdrop-blur-sm z-[60]"
            onClick={handleCancel}
          />
          <motion.div
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", stiffness: 300, damping: 30 }}
            className="fixed bottom-0 left-0 right-0 bg-white rounded-t-3xl z-[61] max-h-[70vh] overflow-y-auto"
          >
            <div className="flex justify-center pt-3 pb-4">
              <div className="w-8 h-1 rounded-full bg-border" />
            </div>

            <div className="px-6 pb-8">
              {/* Connecting */}
              {state === "connecting" && (
                <div className="flex flex-col items-center gap-4 py-6">
                  <div className="w-6 h-6 border-2 border-text-primary border-t-transparent rounded-full animate-spin" />
                  <p className="text-sm text-text-subtle">Connecting to Gemini Live...</p>
                </div>
              )}

              {/* Listening / Speaking */}
              {(state === "listening" || state === "speaking") && (
                <div className="flex flex-col items-center gap-4">
                  <div className="flex items-center gap-2">
                    <div className={`w-2 h-2 rounded-full animate-pulse ${
                      state === "speaking" ? "bg-status-green" : "bg-status-red"
                    }`} />
                    <p className="text-xs text-text-subtle uppercase tracking-widest">
                      {state === "speaking" ? "Gemini is speaking..." : "Listening..."}
                    </p>
                  </div>

                  {/* Waveform */}
                  <div className="flex items-center justify-center gap-[3px] h-12">
                    {bars.map((v, i) => (
                      <div
                        key={i}
                        className="w-[3px] rounded-full bg-text-primary transition-all duration-75"
                        style={{ height: `${Math.max(4, v * 48)}px` }}
                      />
                    ))}
                  </div>

                  {/* User transcript */}
                  {userText && (
                    <div className="w-full bg-surface rounded-2xl p-3">
                      <p className="text-xs text-text-subtle mb-1">You</p>
                      <p className="text-sm text-text-secondary">{userText}</p>
                    </div>
                  )}

                  {/* Gemini transcript */}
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

                  <button
                    onClick={handleCancel}
                    className="mt-2 text-xs text-text-subtle underline"
                  >
                    Close
                  </button>
                </div>
              )}

              {/* Processing */}
              {state === "processing" && (
                <div className="flex flex-col items-center gap-4 py-6">
                  <div className="w-6 h-6 border-2 border-text-primary border-t-transparent rounded-full animate-spin" />
                  <p className="text-sm text-text-subtle">Logging meal...</p>
                </div>
              )}

              {/* Confirm */}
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
                            <span className="text-text-subtle tabular-nums">
                              {meal.calories} cal · {meal.protein}g P
                            </span>
                          </div>
                        ))}
                        <div className="border-t border-border pt-2 flex justify-between text-xs font-medium">
                          <span>Total ({pendingMealType})</span>
                          <span className="tabular-nums">
                            {pendingMeals.reduce((s, m) => s + m.calories, 0)} cal ·{" "}
                            {Math.round(pendingMeals.reduce((s, m) => s + m.protein, 0))}g P
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                  <div className="flex gap-3">
                    <button onClick={handleCancel} className="flex-1 py-3 rounded-2xl border border-border text-sm font-medium text-text-secondary">
                      Cancel
                    </button>
                    <button onClick={handleConfirm} className="flex-1 py-3 rounded-2xl bg-text-primary text-white text-sm font-medium active:scale-[0.98] transition-transform">
                      Log Meal
                    </button>
                  </div>
                </div>
              )}

              {/* Success */}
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

              {/* Debug log */}
              {debugLog.length > 0 && (
                <div className="mb-4 p-2 bg-surface rounded-xl">
                  {debugLog.map((msg, i) => (
                    <p key={i} className="text-[10px] text-text-subtle font-mono">{msg}</p>
                  ))}
                </div>
              )}

              {/* Error */}
              {state === "error" && (
                <div className="flex flex-col items-center gap-4 py-6">
                  <p className="text-sm text-text-secondary text-center">{error}</p>
                  <button onClick={handleRetry} className="px-6 py-2.5 rounded-2xl bg-text-primary text-white text-sm font-medium">
                    Try again
                  </button>
                </div>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
