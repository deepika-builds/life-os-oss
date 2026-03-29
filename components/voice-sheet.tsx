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
  onMealLogged?: () => void;
}

type SheetState = "connecting" | "listening" | "speaking" | "confirm" | "processing" | "error" | "success";

const SYSTEM_INSTRUCTION = `You are Deepika's nutrition assistant. You have a natural back-and-forth voice conversation with her.

CONVERSATION FLOW:
1. She tells you what she ate
2. You repeat back what you heard and share the calorie/macro estimate conversationally — e.g. "Got it — dal and rice, that's about 350 calories, 12g protein. Anything else?"
3. She might add more items, correct you, or say she's done
4. Keep chatting naturally until she's done adding food
5. When she confirms (says "yes", "that's it", "log it", "done", etc.), ONLY THEN call the log_meal function
6. Do NOT call log_meal until she explicitly confirms. Do NOT say "I've logged it" — the app handles the actual logging after the function call.

IMPORTANT: Never tell the user you have logged the meal. Only call the log_meal function. The app will handle confirmation.

NUTRITION KNOWLEDGE:
- Indian foods: dal ~150cal, roti ~120cal, rice ~200cal/cup, idli ~60cal, dosa ~150cal, paratha ~250cal, sambar ~100cal, rasam ~60cal
- Auto-detect meal type from time of day if not mentioned

STYLE: Warm, brief, natural. Like a friend helping track food.

For nutrition questions (how much protein today, etc.), just answer conversationally.`;

const LOG_MEAL_TOOL = {
  name: "log_meal",
  description: "Log a meal. ONLY call after user explicitly confirms (says 'yes', 'log it', 'done'). Never call immediately after hearing food items.",
  parameters: {
    type: "OBJECT",
    properties: {
      message: { type: "STRING", description: "Brief summary shown to user" },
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

export function VoiceSheet({ open, onClose, onMealLogged }: VoiceSheetProps) {
  const [state, setState] = useState<SheetState>("connecting");
  const [userText, setUserText] = useState("");
  const [geminiText, setGeminiText] = useState("");
  const [pendingMeals, setPendingMeals] = useState<ParsedMeal[]>([]);
  const [pendingMealType, setPendingMealType] = useState("Lunch");
  const [pendingMessage, setPendingMessage] = useState("");
  const [error, setError] = useState("");
  const [bars, setBars] = useState<number[]>(new Array(16).fill(0));

  const activeRef = useRef(false);
  const wsRef = useRef<WebSocket | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const animFrameRef = useRef<number>(0);
  const playbackCtxRef = useRef<AudioContext | null>(null);
  const audioQueueRef = useRef<{ data: string; }[]>([]);
  const isPlayingRef = useRef(false);
  const isSpeakingRef = useRef(false);

  // Queued audio playback — one chunk at a time, no overlap
  const processAudioQueue = useCallback(async () => {
    if (isPlayingRef.current || audioQueueRef.current.length === 0) return;
    isPlayingRef.current = true;

    while (audioQueueRef.current.length > 0) {
      const { data: base64 } = audioQueueRef.current.shift()!;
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
        await new Promise<void>((r) => { source.onended = () => r(); });
      } catch {}
    }
    isPlayingRef.current = false;
  }, []);

  const stopAll = useCallback(() => {
    activeRef.current = false;
    cancelAnimationFrame(animFrameRef.current);
    setBars(new Array(16).fill(0));
    audioQueueRef.current = [];
    isPlayingRef.current = false;
    if (workletNodeRef.current) { workletNodeRef.current.disconnect(); workletNodeRef.current = null; }
    if (audioContextRef.current && audioContextRef.current.state !== "closed") {
      audioContextRef.current.close().catch(() => {}); audioContextRef.current = null;
    }
    if (streamRef.current) { streamRef.current.getTracks().forEach((t) => t.stop()); streamRef.current = null; }
    if (wsRef.current) { try { wsRef.current.close(); } catch {} wsRef.current = null; }
    if (playbackCtxRef.current && playbackCtxRef.current.state !== "closed") {
      playbackCtxRef.current.close().catch(() => {}); playbackCtxRef.current = null;
    }
  }, []);

  const startSession = useCallback(async () => {
    // Prevent double starts
    if (activeRef.current) return;
    activeRef.current = true;

    setState("connecting");
    setUserText("");
    setGeminiText("");
    setPendingMeals([]);
    setPendingMessage("");
    setError("");

    try {
      // API key
      const tokenRes = await fetch("/api/voice/token");
      if (!tokenRes.ok) throw new Error("GEMINI_API_KEY not configured");
      const { apiKey: _unused } = await tokenRes.json();

      // Mic
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { sampleRate: 16000, channelCount: 1, echoCancellation: true, noiseSuppression: true },
      });
      if (!activeRef.current) { stream.getTracks().forEach(t => t.stop()); return; }
      streamRef.current = stream;

      // Audio context + waveform
      const audioContext = new AudioContext({ sampleRate: 16000 });
      audioContextRef.current = audioContext;
      const source = audioContext.createMediaStreamSource(stream);
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.75;
      source.connect(analyser);
      const dataArray = new Uint8Array(analyser.frequencyBinCount);

      const updateBars = () => {
        if (!activeRef.current) return;
        analyser.getByteFrequencyData(dataArray);
        const newBars: number[] = [];
        for (let i = 0; i < 16; i++) {
          newBars.push(dataArray[Math.floor((i / 16) * dataArray.length)] / 255);
        }
        setBars(newBars);
        animFrameRef.current = requestAnimationFrame(updateBars);
      };
      updateBars();

      // PCM16 capture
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

      // Playback context (created in user gesture)
      playbackCtxRef.current = new AudioContext({ sampleRate: 24000 });

      // WebSocket via proxy
      const hour = new Date().getHours();
      const timeCtx = hour < 10 ? "morning" : hour < 14 ? "lunchtime" : hour < 17 ? "afternoon" : "evening";

      const isLocal = typeof window !== "undefined" && window.location.hostname === "localhost";
      const proxyUrl = isLocal
        ? "ws://localhost:3001"
        : (process.env.NEXT_PUBLIC_GEMINI_PROXY_URL || "wss://diplomatic-courage-production.up.railway.app");
      const ws = new WebSocket(proxyUrl);

      const setupTimeout = setTimeout(() => {
        if (activeRef.current && ws.readyState !== WebSocket.CLOSED) {
          ws.close();
          setError("Connection timeout. Try again?");
          setState("error");
          activeRef.current = false;
        }
      }, 15000);

      ws.onopen = () => {
        ws.send(JSON.stringify({
          setup: {
            model: "models/gemini-3.1-flash-live-preview",
            generationConfig: {
              responseModalities: ["AUDIO"],
              temperature: 0.3,
            },
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: "Aoede" },
              },
            },
            systemInstruction: {
              parts: [
                { text: SYSTEM_INSTRUCTION },
                { text: `It's currently ${timeCtx}.` },
              ],
            },
            tools: [{ functionDeclarations: [LOG_MEAL_TOOL] }],
          },
        }));
      };

      ws.onmessage = (event) => {
        if (!activeRef.current) return;
        try {
          const data = JSON.parse(event.data);

          if (data.setupComplete) {
            clearTimeout(setupTimeout);
            setState("listening");
            return;
          }

          // Input transcription — replace, not append (each message is a chunk)
          if (data.serverContent?.inputTranscription?.text) {
            setUserText(data.serverContent.inputTranscription.text);
          }

          // Output transcription
          if (data.serverContent?.outputTranscription?.text) {
            setGeminiText((p) => p + data.serverContent.outputTranscription.text);
          }

          // Model audio — mute mic while speaking
          if (data.serverContent?.modelTurn?.parts) {
            setState("speaking");
            isSpeakingRef.current = true;
            for (const part of data.serverContent.modelTurn.parts) {
              if (part.inlineData?.data) {
                audioQueueRef.current.push({ data: part.inlineData.data });
                processAudioQueue();
              }
              if (part.text) {
                setGeminiText((p) => p + part.text);
              }
            }
          }

          // Turn complete — unmute mic, clear transcripts
          if (data.serverContent?.turnComplete) {
            isSpeakingRef.current = false;
            setState((s) => s === "confirm" ? s : "listening");
            setTimeout(() => {
              setUserText("");
              setGeminiText("");
            }, 1500);
          }

          // Function call: log_meal
          if (data.toolCall?.functionCalls) {
            for (const fc of data.toolCall.functionCalls) {
              if (fc.name === "log_meal" && fc.args) {
                setPendingMessage(fc.args.message || "");
                setPendingMealType(fc.args.mealType || "Lunch");
                setPendingMeals(fc.args.meals || []);
                setState("confirm");

                // Stop mic and close — we have the data
                cancelAnimationFrame(animFrameRef.current);
                setBars(new Array(16).fill(0));
                audioQueueRef.current = [];
                if (workletNodeRef.current) { workletNodeRef.current.disconnect(); workletNodeRef.current = null; }
                if (audioContextRef.current && audioContextRef.current.state !== "closed") {
                  audioContextRef.current.close().catch(() => {}); audioContextRef.current = null;
                }
                if (streamRef.current) { streamRef.current.getTracks().forEach((t) => t.stop()); streamRef.current = null; }
                ws.close();
                wsRef.current = null;
                activeRef.current = false;
              }
            }
          }
        } catch {}
      };

      ws.onerror = () => {
        clearTimeout(setupTimeout);
        if (activeRef.current) {
          setError("Connection error. Try again?");
          setState("error");
          activeRef.current = false;
        }
      };

      ws.onclose = () => { clearTimeout(setupTimeout); };
      wsRef.current = ws;

      // Stream audio
      worklet.port.onmessage = (e: MessageEvent) => {
        // Don't send audio while Gemini is speaking — prevents feedback loop
        if (wsRef.current?.readyState === WebSocket.OPEN && activeRef.current && !isSpeakingRef.current) {
          const pcm = new Uint8Array(e.data);
          let binary = "";
          for (let i = 0; i < pcm.length; i++) {
            binary += String.fromCharCode(pcm[i]);
          }
          wsRef.current.send(JSON.stringify({
            realtimeInput: { audio: { data: btoa(binary), mimeType: "audio/pcm;rate=16000" } },
          }));
        }
      };
    } catch (err: any) {
      console.error("[Voice] Setup failed:", err);
      setError(err.message || "Could not start voice session.");
      setState("error");
      activeRef.current = false;
    }
  }, [processAudioQueue]);

  useEffect(() => {
    if (open) {
      startSession();
    }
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
          date: new Date().toISOString().split("T")[0],
          mealType: pendingMealType,
          inputMethod: "Voice",
          items: pendingMeals.map((m) => ({
            name: m.name, quantity: 1,
            portionDescription: "1 serving",
            servingSize: 1,
            nutrients: {
              calories: m.calories, protein: m.protein, carbs: m.carbs,
              fat: m.fat, fiber: m.fiber, saturatedFat: m.saturatedFat,
              sugar: 0, iron: 0, zinc: 0, magnesium: 0, calcium: 0,
              b12: 0, vitaminD: 0, folate: 0, potassium: 0, sodium: 0,
            },
          })),
        }),
      });
      if (!res.ok) throw new Error("Log failed");
      setState("success");
      setTimeout(() => { stopAll(); onClose(); onMealLogged?.(); setState("connecting"); }, 1200);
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
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/30 backdrop-blur-sm z-[60]" onClick={handleCancel} />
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
                  <div className="bg-surface rounded-2xl p-4">
                    <p className="text-xs text-text-subtle mb-1">Ready to log</p>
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
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
