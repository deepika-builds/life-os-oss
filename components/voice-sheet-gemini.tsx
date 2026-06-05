"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import { GoogleGenAI, Modality, type Session, type LiveServerMessage } from "@google/genai";
import { getGeminiTools } from "@/lib/voice-context/gemini-adapter";
import { fetchSessionSnapshot, buildSystemInstruction } from "@/lib/voice-context/session-context";
import { executeTool, isLogMealHandoff, type LogMealHandoff } from "@/lib/voice-context/tool-functions";
import { localDateString } from "@/lib/date";

interface ParsedMeal {
  name: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  saturatedFat: number;
}

interface VoiceSheetGeminiProps {
  onClose: () => void;
  onMealLogged?: () => void;
  onSwitchProvider: () => void;
  selectedDate?: string;
}

type SheetState = "connecting" | "listening" | "speaking" | "confirm" | "processing" | "error" | "success";

const MODEL = "gemini-3.1-flash-live-preview";

// Eval events are buffered and flushed on a short interval (and on
// pagehide / unmount) rather than fired one-fetch-per-event. During a
// session dozens of events fire in quick succession; batching them via
// navigator.sendBeacon (with a keepalive fetch fallback) avoids hammering
// the server and survives the page being torn down. The server contract
// is unchanged — each buffered event is still POSTed as its own
// { provider, event, payload, ts } body.
const EVAL_LOG_URL = "/api/voice/eval-log";
const EVAL_FLUSH_INTERVAL_MS = 5000;

interface BufferedEvalEvent {
  provider: "gemini";
  event: string;
  payload?: unknown;
  ts: string;
}

const evalBuffer: BufferedEvalEvent[] = [];

function sendEvalEvent(evt: BufferedEvalEvent): boolean {
  const body = JSON.stringify(evt);
  if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
    try {
      const blob = new Blob([body], { type: "application/json" });
      if (navigator.sendBeacon(EVAL_LOG_URL, blob)) return true;
    } catch {}
  }
  // Fallback: keepalive fetch so it survives page teardown.
  fetch(EVAL_LOG_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    keepalive: true,
  }).catch(() => {});
  return true;
}

function flushEvalBuffer() {
  if (evalBuffer.length === 0) return;
  // Drain the buffer; re-queueing on failure would risk unbounded growth
  // on a flaky network, which is exactly what we're avoiding here.
  const pending = evalBuffer.splice(0, evalBuffer.length);
  for (const evt of pending) sendEvalEvent(evt);
}

function logEvent(event: string, payload?: unknown) {
  evalBuffer.push({
    provider: "gemini",
    event,
    payload,
    ts: new Date().toISOString(),
  });
}

export function VoiceSheetGemini({ onClose, onMealLogged, onSwitchProvider, selectedDate }: VoiceSheetGeminiProps) {
  const [state, setState] = useState<SheetState>("connecting");
  const [userText, setUserText] = useState("");
  const [agentText, setAgentText] = useState("");
  const [pendingMeals, setPendingMeals] = useState<ParsedMeal[]>([]);
  const [pendingMealType, setPendingMealType] = useState("Lunch");
  const [pendingMessage, setPendingMessage] = useState("");
  const [error, setError] = useState("");
  const [bars, setBars] = useState<number[]>(new Array(16).fill(0));

  const activeRef = useRef(false);
  const sessionRef = useRef<Session | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const animFrameRef = useRef<number>(0);
  const playbackCtxRef = useRef<AudioContext | null>(null);
  const audioQueueRef = useRef<{ data: string }[]>([]);
  const isPlayingRef = useRef(false);
  const isSpeakingRef = useRef(false);
  const lastUserSpeechEndRef = useRef<number>(0);
  const sessionStartRef = useRef<number>(0);
  const toolCallCountRef = useRef(0);
  const errorCountRef = useRef(0);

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
        await new Promise<void>((r) => {
          source.onended = () => r();
        });
      } catch {}
    }
    isPlayingRef.current = false;
  }, []);

  const stopAll = useCallback(() => {
    if (sessionStartRef.current > 0) {
      logEvent("session_end", {
        duration_seconds: Math.round((Date.now() - sessionStartRef.current) / 1000),
        total_tool_calls: toolCallCountRef.current,
        total_errors: errorCountRef.current,
      });
      sessionStartRef.current = 0;
    }
    activeRef.current = false;
    cancelAnimationFrame(animFrameRef.current);
    setBars(new Array(16).fill(0));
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
      try {
        sessionRef.current.close();
      } catch {}
      sessionRef.current = null;
    }
    if (playbackCtxRef.current && playbackCtxRef.current.state !== "closed") {
      playbackCtxRef.current.close().catch(() => {});
      playbackCtxRef.current = null;
    }
  }, []);

  const handleToolCall = useCallback(
    async (
      fc: { id?: string; name?: string; args?: Record<string, unknown> },
      onLogMeal: (handoff: LogMealHandoff) => void
    ) => {
      const callId = fc.id ?? "";
      const name = fc.name ?? "";
      const start = Date.now();
      logEvent("tool_call_attempt", { name, args: fc.args });
      toolCallCountRef.current += 1;

      try {
        const result = await executeTool(name, fc.args ?? {});
        logEvent("tool_call_complete", {
          name,
          latency_ms: Date.now() - start,
          success: true,
        });

        if (isLogMealHandoff(result)) {
          sessionRef.current?.sendToolResponse({
            functionResponses: [{ id: callId, name, response: { output: { logged: false, status: "awaiting user confirmation in UI" } } }],
          });
          onLogMeal(result);
        } else {
          sessionRef.current?.sendToolResponse({
            functionResponses: [{ id: callId, name, response: { output: result } }],
          });
        }
      } catch (err) {
        errorCountRef.current += 1;
        logEvent("tool_call_complete", {
          name,
          latency_ms: Date.now() - start,
          success: false,
          error: (err as Error).message,
        });
        sessionRef.current?.sendToolResponse({
          functionResponses: [{ id: callId, name, response: { output: { error: (err as Error).message } } }],
        });
      }
    },
    []
  );

  const startSession = useCallback(async () => {
    if (activeRef.current) return;
    activeRef.current = true;
    sessionStartRef.current = Date.now();
    toolCallCountRef.current = 0;
    errorCountRef.current = 0;

    setState("connecting");
    setUserText("");
    setAgentText("");
    setPendingMeals([]);
    setPendingMessage("");
    setError("");

    try {
      // 1. Mint ephemeral token
      const tokenRes = await fetch("/api/voice/gemini-token", { method: "POST" });
      if (!tokenRes.ok) {
        const errBody = await tokenRes.json().catch(() => ({}));
        throw new Error(errBody.error || "Failed to mint Gemini token");
      }
      const { token: ephemeralToken } = await tokenRes.json();
      if (!ephemeralToken) throw new Error("No token returned");

      // 2. Build snapshot for system instruction
      const snapshot = await fetchSessionSnapshot();
      const systemInstruction = buildSystemInstruction(snapshot);

      // 3. Mic
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { sampleRate: 16000, channelCount: 1, echoCancellation: true, noiseSuppression: true },
      });
      if (!activeRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;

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

      const workletBlob = new Blob(
        [
          `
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
      `,
        ],
        { type: "application/javascript" }
      );
      await audioContext.audioWorklet.addModule(URL.createObjectURL(workletBlob));
      const worklet = new AudioWorkletNode(audioContext, "pcm16");
      source.connect(worklet);
      workletNodeRef.current = worklet;

      playbackCtxRef.current = new AudioContext({ sampleRate: 24000 });

      // 4. Connect via SDK — handles URL/protocol for ephemeral tokens automatically
      const ai = new GoogleGenAI({
        apiKey: ephemeralToken,
        httpOptions: { apiVersion: "v1alpha" },
      });

      logEvent("session_start", { model: MODEL });

      const geminiTools = getGeminiTools();

      const session = await ai.live.connect({
        model: MODEL,
        config: {
          responseModalities: [Modality.AUDIO],
          temperature: 0.85,
          systemInstruction: { parts: [{ text: systemInstruction }] },
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          tools: geminiTools as any,
          inputAudioTranscription: {},
          outputAudioTranscription: {},
        },
        callbacks: {
          onopen: () => {
            setState("listening");
          },
          onmessage: (msg: LiveServerMessage) => {
            if (!activeRef.current) return;

            // Input transcription
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const sc = msg.serverContent as any;
            if (sc?.inputTranscription?.text) {
              if (!isSpeakingRef.current && (userText === "" || lastUserSpeechEndRef.current === 0)) {
                setAgentText("");
              }
              setUserText(sc.inputTranscription.text);
              lastUserSpeechEndRef.current = Date.now();
            }

            // Output transcription
            if (sc?.outputTranscription?.text) {
              setAgentText((p) => p + sc.outputTranscription.text);
            }

            // User interrupted — clear stale text
            if (sc?.interrupted) {
              setAgentText("");
              setUserText("");
              audioQueueRef.current = [];
            }

            // Model turn (audio + text parts)
            if (sc?.modelTurn?.parts) {
              const becameSpeaking = !isSpeakingRef.current;
              setState("speaking");
              isSpeakingRef.current = true;
              for (const part of sc.modelTurn.parts) {
                if (part.inlineData?.data) {
                  if (becameSpeaking && lastUserSpeechEndRef.current > 0) {
                    logEvent("first_audio_chunk", {
                      ms_since_user_end: Date.now() - lastUserSpeechEndRef.current,
                    });
                    lastUserSpeechEndRef.current = 0;
                  }
                  audioQueueRef.current.push({ data: part.inlineData.data });
                  processAudioQueue();
                }
                if (part.text) setAgentText((p) => p + part.text);
              }
            }

            // Generation complete (audio may still be playing)
            if (sc?.turnComplete) {
              isSpeakingRef.current = false;
              setState((s) => (s === "confirm" ? s : "listening"));
            }

            // Tool call
            if (msg.toolCall?.functionCalls) {
              for (const fc of msg.toolCall.functionCalls) {
                handleToolCall(fc, (handoff) => {
                  setPendingMessage(handoff.args.message || "");
                  setPendingMealType(handoff.args.mealType || "Lunch");
                  setPendingMeals(handoff.args.meals || []);
                  setState("confirm");

                  cancelAnimationFrame(animFrameRef.current);
                  setBars(new Array(16).fill(0));
                  audioQueueRef.current = [];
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
                  try {
                    sessionRef.current?.close();
                  } catch {}
                  sessionRef.current = null;
                  activeRef.current = false;
                });
              }
            }
          },
          onerror: (e: ErrorEvent) => {
            errorCountRef.current += 1;
            logEvent("error", { type: "websocket_error", message: e.message });
            console.error("[Gemini Voice] WS error:", e);
            if (activeRef.current) {
              setError(e.message || "Connection error. Try again?");
              setState("error");
              activeRef.current = false;
            }
          },
          onclose: (e: CloseEvent) => {
            if (e.code && e.code !== 1000 && e.code !== 1005) {
              errorCountRef.current += 1;
              logEvent("error", { type: `websocket_close_${e.code}`, reason: e.reason });
              console.warn("[Gemini Voice] WS closed", e.code, e.reason);
            }
          },
        },
      });

      sessionRef.current = session;

      // 5. Stream mic PCM to the session
      worklet.port.onmessage = (e: MessageEvent) => {
        if (!sessionRef.current || !activeRef.current || isSpeakingRef.current) return;
        const pcm = new Uint8Array(e.data);
        let binary = "";
        for (let i = 0; i < pcm.length; i++) binary += String.fromCharCode(pcm[i]);
        try {
          sessionRef.current.sendRealtimeInput({
            audio: { data: btoa(binary), mimeType: "audio/pcm;rate=16000" },
          });
        } catch {}
      };
    } catch (err) {
      console.error("[Gemini Voice] Setup failed:", err);
      errorCountRef.current += 1;
      logEvent("error", { type: "setup_failed", message: (err as Error).message });
      setError((err as Error).message || "Could not start voice session.");
      setState("error");
      activeRef.current = false;
    }
  }, [processAudioQueue, handleToolCall, userText]);

  // Keep the latest startSession in a ref so the mount-only effect below can
  // call it without listing it as a dependency (useEffectEvent-style). This
  // lets us drop the eslint-disable while preserving mount-only behavior.
  const startSessionRef = useRef(startSession);
  startSessionRef.current = startSession;

  // Flush buffered eval events on a short interval and when the page is being
  // hidden/unloaded so events aren't lost on teardown. Defined before the
  // session effect so its cleanup runs LAST on unmount — i.e. after stopAll()
  // has pushed the final session_end event into the buffer.
  useEffect(() => {
    const interval = setInterval(flushEvalBuffer, EVAL_FLUSH_INTERVAL_MS);
    const onPageHide = () => flushEvalBuffer();
    window.addEventListener("pagehide", onPageHide);
    return () => {
      clearInterval(interval);
      window.removeEventListener("pagehide", onPageHide);
      flushEvalBuffer();
    };
  }, []);

  useEffect(() => {
    startSessionRef.current();
    return () => {
      stopAll();
    };
  }, [stopAll]);

  const handleConfirm = async () => {
    if (pendingMeals.length === 0) {
      handleCancel();
      return;
    }
    setState("processing");
    try {
      const res = await fetch("/api/nutrition/log", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date: selectedDate ?? localDateString(),
          mealType: pendingMealType,
          inputMethod: "Voice",
          items: pendingMeals.map((m) => ({
            name: m.name,
            quantity: 1,
            portionDescription: "1 serving",
            servingSize: 1,
            nutrients: {
              calories: m.calories,
              protein: m.protein,
              carbs: m.carbs,
              fat: m.fat,
              fiber: m.fiber,
              saturatedFat: m.saturatedFat,
              sugar: 0,
              iron: 0,
              zinc: 0,
              magnesium: 0,
              calcium: 0,
              b12: 0,
              vitaminD: 0,
              folate: 0,
              potassium: 0,
              sodium: 0,
            },
          })),
        }),
      });
      if (!res.ok) throw new Error("Log failed");
      setState("success");
      setTimeout(() => {
        stopAll();
        onClose();
        onMealLogged?.();
      }, 1200);
    } catch {
      setError("Failed to log meal. Try again?");
      setState("error");
    }
  };

  const handleCancel = () => {
    stopAll();
    onClose();
  };
  const handleRetry = () => {
    stopAll();
    startSession();
  };

  return (
    <>
      {state === "connecting" && (
        <div className="flex flex-col items-center gap-4 py-6">
          <div className="w-6 h-6 border-2 border-text-primary border-t-transparent rounded-full animate-spin" />
          <p className="text-sm text-text-subtle">Connecting to Gemini Live…</p>
          <button onClick={onSwitchProvider} className="text-xs text-text-subtle underline">
            Use OpenAI instead
          </button>
        </div>
      )}

      {(state === "listening" || state === "speaking") && (
        <div className="flex flex-col items-center gap-4">
          <div className="flex items-center gap-2">
            <div
              className={`w-2 h-2 rounded-full animate-pulse ${
                state === "speaking" ? "bg-status-green" : "bg-status-red"
              }`}
            />
            <p className="text-xs text-text-subtle uppercase tracking-widest">
              Gemini · {state === "speaking" ? "speaking" : "listening"}
            </p>
          </div>
          <div className="flex items-center justify-center gap-[3px] h-12">
            {bars.map((v, i) => (
              <div
                key={i}
                className="w-[3px] rounded-full bg-text-primary transition-all duration-75"
                style={{ height: `${Math.max(4, v * 48)}px` }}
              />
            ))}
          </div>
          {userText && (
            <div className="w-full bg-surface rounded-2xl p-3">
              <p className="text-xs text-text-subtle mb-1">You</p>
              <p className="text-sm text-text-secondary">{userText}</p>
            </div>
          )}
          {agentText && (
            <div className="w-full bg-surface rounded-2xl p-3">
              <p className="text-xs text-text-subtle mb-1">Gemini</p>
              <p className="text-sm text-text-primary">{agentText}</p>
            </div>
          )}
          {!userText && !agentText && (
            <p className="text-sm text-text-subtle text-center">
              Ask anything — &ldquo;What should I have for dinner?&rdquo; · &ldquo;How am I doing today?&rdquo;
            </p>
          )}
          <button onClick={handleCancel} className="mt-2 text-xs text-text-subtle underline">
            Close
          </button>
        </div>
      )}

      {state === "processing" && (
        <div className="flex flex-col items-center gap-4 py-6">
          <div className="w-6 h-6 border-2 border-text-primary border-t-transparent rounded-full animate-spin" />
          <p className="text-sm text-text-subtle">Logging meal…</p>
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
              Log Meal
            </button>
          </div>
        </div>
      )}

      {state === "success" && (
        <div className="flex flex-col items-center gap-3 py-6">
          <div className="w-12 h-12 rounded-full bg-status-green/10 flex items-center justify-center">
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#34D399"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <polyline points="20 6 9 17 4 12" />
            </svg>
          </div>
          <p className="text-sm font-medium">Meal logged!</p>
        </div>
      )}

      {state === "error" && (
        <div className="flex flex-col items-center gap-4 py-6">
          <p className="text-sm text-text-secondary text-center">{error}</p>
          <button
            onClick={handleRetry}
            className="px-6 py-2.5 rounded-2xl bg-text-primary text-white text-sm font-medium"
          >
            Try again
          </button>
          <button onClick={onSwitchProvider} className="text-xs text-text-subtle underline">
            Use Gemini instead
          </button>
        </div>
      )}
    </>
  );
}
