"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { GoogleGenAI, Modality, type LiveServerMessage } from "@google/genai";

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

type SheetState = "connecting" | "listening" | "thinking" | "speaking" | "confirm" | "error" | "success";

const LOG_MEAL_DECLARATION = {
  name: "log_meal",
  description:
    "Log a meal with nutritional breakdown. Call this when the user describes food they ate and you have estimated the nutrition.",
  parametersJsonSchema: {
    type: "object" as const,
    properties: {
      message: {
        type: "string",
        description: "Brief conversational confirmation message",
      },
      mealType: {
        type: "string",
        enum: ["Breakfast", "Lunch", "Dinner", "Snack"],
      },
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

const SYSTEM_INSTRUCTION = `You are Deepika's nutrition assistant in her health tracking app. Your primary job is to help her log meals by voice.

When she describes food she ate:
1. Estimate accurate nutritional values (calories, protein, carbs, fat, fiber, saturated fat in grams)
2. For Indian foods use accurate estimates: dal ~150cal/serving, roti ~120cal, rice ~200cal/cup, idli ~60cal each, dosa ~150cal, paratha ~250cal
3. Auto-detect meal type from time of day or food context
4. Call the log_meal function with the structured data
5. Speak a brief confirmation like "Got it — logging 2 rotis and dal as lunch, about 390 calories"

When she asks about her nutrition (how much protein, calories left, etc.), answer conversationally.

Be warm, brief, and natural. No robotic responses. Think of yourself as a sharp assistant who knows her preferences.`;

export function VoiceSheet({ open, onClose }: VoiceSheetProps) {
  const [state, setState] = useState<SheetState>("connecting");
  const [transcript, setTranscript] = useState("");
  const [geminiText, setGeminiText] = useState("");
  const [pendingMeals, setPendingMeals] = useState<ParsedMeal[]>([]);
  const [pendingMealType, setPendingMealType] = useState<string>("Lunch");
  const [pendingMessage, setPendingMessage] = useState("");
  const [error, setError] = useState("");
  const [bars, setBars] = useState<number[]>(new Array(16).fill(0));

  const sessionRef = useRef<any>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const animFrameRef = useRef<number>(0);
  const audioQueueRef = useRef<ArrayBuffer[]>([]);
  const isPlayingRef = useRef(false);
  const playbackCtxRef = useRef<AudioContext | null>(null);

  // Play audio response from Gemini
  const playAudioChunk = useCallback(async (audioData: ArrayBuffer) => {
    audioQueueRef.current.push(audioData);
    if (isPlayingRef.current) return;
    isPlayingRef.current = true;

    while (audioQueueRef.current.length > 0) {
      const chunk = audioQueueRef.current.shift()!;
      try {
        if (!playbackCtxRef.current) {
          playbackCtxRef.current = new AudioContext({ sampleRate: 24000 });
        }
        const ctx = playbackCtxRef.current;
        // Gemini Live sends raw PCM16 at 24kHz
        const pcm16 = new Int16Array(chunk);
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
        await new Promise<void>((resolve) => {
          source.onended = () => resolve();
        });
      } catch {
        // Skip bad chunks
      }
    }
    isPlayingRef.current = false;
  }, []);

  const stopAll = useCallback(() => {
    cancelAnimationFrame(animFrameRef.current);
    setBars(new Array(16).fill(0));
    if (workletNodeRef.current) {
      workletNodeRef.current.disconnect();
      workletNodeRef.current = null;
    }
    if (audioContextRef.current) {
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
    if (playbackCtxRef.current) {
      playbackCtxRef.current.close().catch(() => {});
      playbackCtxRef.current = null;
    }
    audioQueueRef.current = [];
    isPlayingRef.current = false;
  }, []);

  const startSession = useCallback(async () => {
    setState("connecting");
    setTranscript("");
    setGeminiText("");
    setPendingMeals([]);
    setError("");

    try {
      // Fetch API key from server
      const tokenRes = await fetch("/api/voice/token");
      if (!tokenRes.ok) throw new Error("Could not get API key");
      const { apiKey } = await tokenRes.json();

      // Get mic stream
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { sampleRate: 16000, channelCount: 1, echoCancellation: true },
      });
      streamRef.current = stream;

      // Set up audio analysis for waveform visualization
      const audioContext = new AudioContext({ sampleRate: 16000 });
      audioContextRef.current = audioContext;

      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.75;
      analyserRef.current = analyser;

      const source = audioContext.createMediaStreamSource(stream);
      source.connect(analyser);

      const dataArray = new Uint8Array(analyser.frequencyBinCount);
      const updateBars = () => {
        analyser.getByteFrequencyData(dataArray);
        const newBars: number[] = [];
        for (let i = 0; i < 16; i++) {
          const idx = Math.floor((i / 16) * dataArray.length);
          newBars.push(dataArray[idx] / 255);
        }
        setBars(newBars);
        animFrameRef.current = requestAnimationFrame(updateBars);
      };
      updateBars();

      // Set up AudioWorklet for PCM16 capture
      await audioContext.audioWorklet.addModule(
        URL.createObjectURL(
          new Blob(
            [
              `class PCMProcessor extends AudioWorkletProcessor {
                process(inputs) {
                  const input = inputs[0];
                  if (input.length > 0) {
                    const float32 = input[0];
                    const pcm16 = new Int16Array(float32.length);
                    for (let i = 0; i < float32.length; i++) {
                      const s = Math.max(-1, Math.min(1, float32[i]));
                      pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
                    }
                    this.port.postMessage(pcm16.buffer, [pcm16.buffer]);
                  }
                  return true;
                }
              }
              registerProcessor('pcm-processor', PCMProcessor);`,
            ],
            { type: "application/javascript" }
          )
        )
      );

      const workletNode = new AudioWorkletNode(audioContext, "pcm-processor");
      source.connect(workletNode);
      workletNodeRef.current = workletNode;

      // Connect to Gemini Live
      const ai = new GoogleGenAI({ apiKey });

      const hour = new Date().getHours();
      const timeContext =
        hour < 10 ? "It's morning." :
        hour < 14 ? "It's around lunchtime." :
        hour < 17 ? "It's afternoon." :
        "It's evening.";

      const session = await ai.live.connect({
        model: "gemini-3.1-flash-live-preview",
        callbacks: {
          onopen: () => {
            setState("listening");
          },
          onmessage: (msg: LiveServerMessage) => {
            // Handle input transcription
            if (msg.serverContent?.inputTranscription?.text) {
              setTranscript((prev) => prev + msg.serverContent!.inputTranscription!.text);
            }

            // Handle output transcription
            if (msg.serverContent?.outputTranscription?.text) {
              setGeminiText((prev) => prev + msg.serverContent!.outputTranscription!.text);
            }

            // Handle model audio output
            if (msg.serverContent?.modelTurn?.parts) {
              for (const part of msg.serverContent.modelTurn.parts) {
                if (part.inlineData?.data) {
                  setState("speaking");
                  // Decode base64 audio and play it
                  const binary = atob(part.inlineData.data);
                  const bytes = new Uint8Array(binary.length);
                  for (let i = 0; i < binary.length; i++) {
                    bytes[i] = binary.charCodeAt(i);
                  }
                  playAudioChunk(bytes.buffer);
                }
                if (part.text) {
                  setGeminiText((prev) => prev + part.text);
                }
              }
            }

            // Handle turn complete
            if (msg.serverContent?.turnComplete) {
              // If we had a tool call, state is already "confirm"
              // Otherwise go back to listening
              if (state !== "confirm") {
                setState("listening");
                setTranscript("");
              }
            }

            // Handle function calls (log_meal)
            if (msg.toolCall) {
              for (const fc of msg.toolCall.functionCalls || []) {
                if (fc.name === "log_meal" && fc.args) {
                  const args = fc.args as {
                    message: string;
                    mealType: string;
                    meals: ParsedMeal[];
                  };
                  setPendingMessage(args.message);
                  setPendingMealType(args.mealType);
                  setPendingMeals(args.meals || []);
                  setState("confirm");

                  // Send tool response to acknowledge
                  session.sendToolResponse({
                    functionResponses: [
                      {
                        name: "log_meal",
                        id: fc.id || "",
                        response: { status: "awaiting_user_confirmation" },
                      },
                    ],
                  });
                }
              }
            }
          },
          onerror: (e: ErrorEvent) => {
            console.error("Gemini Live error:", e);
            setError("Connection error. Try again?");
            setState("error");
          },
          onclose: () => {
            // Session closed
          },
        },
        config: {
          responseModalities: [Modality.AUDIO],
          systemInstruction: {
            parts: [
              { text: SYSTEM_INSTRUCTION },
              { text: timeContext },
            ],
          },
          tools: [{ functionDeclarations: [LOG_MEAL_DECLARATION] }],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          speechConfig: {
            languageCode: "en-US",
          },
        },
      });

      sessionRef.current = session;

      // Stream mic audio to Gemini
      workletNode.port.onmessage = (e: MessageEvent) => {
        if (sessionRef.current) {
          try {
            sessionRef.current.sendRealtimeInput({
              audio: new Blob([e.data], { type: "audio/pcm;rate=16000" }),
            });
          } catch {
            // Session may have closed
          }
        }
      };
    } catch (err: any) {
      console.error("Failed to start voice session:", err);
      setError(err.message || "Could not start voice session. Check your mic and API key.");
      setState("error");
    }
  }, [playAudioChunk, stopAll]);

  // Start/stop session when sheet opens/closes
  useEffect(() => {
    if (open) {
      startSession();
    }
    return () => {
      stopAll();
    };
  }, [open]);

  const handleConfirm = async () => {
    if (pendingMeals.length === 0) return;
    setState("thinking");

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
              calories: m.calories,
              protein: m.protein,
              carbs: m.carbs,
              fat: m.fat,
              fiber: m.fiber,
              saturatedFat: m.saturatedFat,
              iron: 0, calcium: 0, b12: 0, vitaminD: 0, zinc: 0, magnesium: 0,
              sodium: 0, sugar: 0, cholesterol: 0,
            },
          })),
        }),
      });
      if (!res.ok) throw new Error("Log failed");
      setState("success");
      setTimeout(() => {
        stopAll();
        onClose();
        setState("connecting");
      }, 1200);
    } catch {
      setError("Failed to log meal. Try again?");
      setState("error");
    }
  };

  const handleCancel = () => {
    stopAll();
    onClose();
    setState("connecting");
  };

  const handleRetry = () => {
    stopAll();
    startSession();
  };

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
                <div className="flex flex-col items-center gap-4 py-4">
                  <div className="w-6 h-6 border-2 border-text-primary border-t-transparent rounded-full animate-spin" />
                  <p className="text-sm text-text-subtle">Connecting to Gemini Live...</p>
                </div>
              )}

              {/* Listening */}
              {(state === "listening" || state === "speaking") && (
                <div className="flex flex-col items-center gap-4">
                  <div className="flex items-center gap-2">
                    <div className={`w-2 h-2 rounded-full ${state === "speaking" ? "bg-status-green animate-pulse" : "bg-status-red animate-pulse"}`} />
                    <p className="text-xs text-text-subtle uppercase tracking-widest">
                      {state === "speaking" ? "Gemini speaking..." : "Listening..."}
                    </p>
                  </div>

                  {/* Waveform bars */}
                  <div className="flex items-center justify-center gap-[3px] h-12">
                    {bars.map((v, i) => (
                      <div
                        key={i}
                        className="w-[3px] rounded-full bg-text-primary transition-all duration-75"
                        style={{ height: `${Math.max(4, v * 48)}px` }}
                      />
                    ))}
                  </div>

                  {/* Live transcript */}
                  {transcript && (
                    <div className="w-full">
                      <p className="text-xs text-text-subtle mb-1">You</p>
                      <p className="text-sm text-text-secondary">{transcript}</p>
                    </div>
                  )}

                  {/* Gemini response text */}
                  {geminiText && (
                    <div className="w-full bg-surface rounded-2xl p-3">
                      <p className="text-xs text-text-subtle mb-1">Gemini</p>
                      <p className="text-sm text-text-primary">{geminiText}</p>
                    </div>
                  )}

                  {!transcript && !geminiText && (
                    <p className="text-sm text-text-subtle text-center mt-2">
                      Say what you ate, e.g. &ldquo;I had two eggs and toast for breakfast&rdquo;
                    </p>
                  )}
                </div>
              )}

              {/* Thinking */}
              {state === "thinking" && (
                <div className="flex flex-col items-center gap-4 py-4">
                  <div className="w-6 h-6 border-2 border-text-primary border-t-transparent rounded-full animate-spin" />
                  <p className="text-sm text-text-subtle">Logging meal...</p>
                </div>
              )}

              {/* Confirm meal logging */}
              {state === "confirm" && (
                <div className="flex flex-col gap-4">
                  {transcript && (
                    <div>
                      <p className="text-xs text-text-subtle mb-1">You said</p>
                      <p className="text-sm text-text-secondary">{transcript}</p>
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
                          <span className="text-text-primary">Total ({pendingMealType})</span>
                          <span className="text-text-primary tabular-nums">
                            {pendingMeals.reduce((s, m) => s + m.calories, 0)} cal ·{" "}
                            {pendingMeals.reduce((s, m) => s + m.protein, 0)}g P
                          </span>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex gap-3">
                    <button
                      onClick={handleCancel}
                      className="flex-1 py-3 rounded-2xl border border-border text-sm font-medium text-text-secondary"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={handleConfirm}
                      className="flex-1 py-3 rounded-2xl bg-text-primary text-white text-sm font-medium active:scale-[0.98] transition-transform"
                    >
                      Confirm
                    </button>
                  </div>
                </div>
              )}

              {/* Success */}
              {state === "success" && (
                <div className="flex flex-col items-center gap-3 py-4">
                  <div className="w-12 h-12 rounded-full bg-status-green/10 flex items-center justify-center">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#34D399" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  </div>
                  <p className="text-sm font-medium">Meal logged!</p>
                </div>
              )}

              {/* Error */}
              {state === "error" && (
                <div className="flex flex-col items-center gap-4 py-4">
                  <p className="text-sm text-text-secondary text-center">{error}</p>
                  <button
                    onClick={handleRetry}
                    className="px-6 py-2.5 rounded-2xl bg-text-primary text-white text-sm font-medium"
                  >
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
