"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import { getOpenAITools } from "@/lib/voice-context/openai-adapter";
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

interface VoiceSheetOpenAIProps {
  onClose: () => void;
  onMealLogged?: () => void;
  onSwitchProvider: () => void;
  selectedDate?: string;
}

type SheetState =
  | "connecting"
  | "listening"
  | "speaking"
  | "confirm"
  | "processing"
  | "error"
  | "success";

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
  provider: "openai";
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
    provider: "openai",
    event,
    payload,
    ts: new Date().toISOString(),
  });
}

export function VoiceSheetOpenAI({ onClose, onMealLogged, onSwitchProvider, selectedDate }: VoiceSheetOpenAIProps) {
  const [state, setState] = useState<SheetState>("connecting");
  const [userText, setUserText] = useState("");
  const [agentText, setAgentText] = useState("");
  const [pendingMeals, setPendingMeals] = useState<ParsedMeal[]>([]);
  const [pendingMealType, setPendingMealType] = useState("Lunch");
  const [pendingMessage, setPendingMessage] = useState("");
  const [error, setError] = useState("");
  const [bars, setBars] = useState<number[]>(new Array(16).fill(0));

  const activeRef = useRef(false);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const dcRef = useRef<RTCDataChannel | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const animFrameRef = useRef<number>(0);
  const lastUserSpeechEndRef = useRef<number>(0);
  const sessionStartRef = useRef<number>(0);
  const toolCallCountRef = useRef(0);
  const errorCountRef = useRef(0);
  const sawFirstAudioForTurnRef = useRef(false);
  const lastResponseEndedAtRef = useRef<number>(0);
  const unmuteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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
    if (unmuteTimerRef.current) {
      clearTimeout(unmuteTimerRef.current);
      unmuteTimerRef.current = null;
    }
    cancelAnimationFrame(animFrameRef.current);
    setBars(new Array(16).fill(0));
    if (dcRef.current) {
      try {
        dcRef.current.close();
      } catch {}
      dcRef.current = null;
    }
    if (pcRef.current) {
      try {
        pcRef.current.close();
      } catch {}
      pcRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioElRef.current) {
      audioElRef.current.srcObject = null;
      audioElRef.current = null;
    }
    if (audioCtxRef.current && audioCtxRef.current.state !== "closed") {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    analyserRef.current = null;
  }, []);

  const sendEvent = useCallback((evt: Record<string, unknown>) => {
    if (dcRef.current?.readyState !== "open") return;
    dcRef.current.send(JSON.stringify(evt));
  }, []);

  // Mute / unmute the mic track. Called while the agent is speaking to prevent
  // its voice (echo through speakers) from triggering semantic VAD and cancelling
  // the response.
  const setMicEnabled = useCallback((enabled: boolean) => {
    if (!streamRef.current) return;
    for (const track of streamRef.current.getAudioTracks()) {
      track.enabled = enabled;
    }
  }, []);

  // Unmute the mic with a delay so speaker tail-off doesn't bounce back into
  // the mic and immediately trigger VAD on the model's own residual audio.
  const unmuteAfterDelay = useCallback(
    (ms: number) => {
      if (unmuteTimerRef.current) clearTimeout(unmuteTimerRef.current);
      unmuteTimerRef.current = setTimeout(() => {
        setMicEnabled(true);
        unmuteTimerRef.current = null;
      }, ms);
    },
    [setMicEnabled]
  );

  const sendToolOutput = useCallback(
    (callId: string, output: unknown) => {
      sendEvent({
        type: "conversation.item.create",
        item: {
          type: "function_call_output",
          call_id: callId,
          output: typeof output === "string" ? output : JSON.stringify(output),
        },
      });
      // Trigger model to continue speaking based on tool result
      sendEvent({ type: "response.create" });
    },
    [sendEvent]
  );

  const handleToolCall = useCallback(
    async (
      callId: string,
      name: string,
      argsStr: string,
      onLogMeal: (handoff: LogMealHandoff) => void
    ) => {
      let args: Record<string, unknown> = {};
      try {
        args = JSON.parse(argsStr || "{}");
      } catch {}
      const start = Date.now();
      logEvent("tool_call_attempt", { name, args });
      toolCallCountRef.current += 1;

      try {
        const result = await executeTool(name, args);
        logEvent("tool_call_complete", {
          name,
          latency_ms: Date.now() - start,
          success: true,
        });

        if (isLogMealHandoff(result)) {
          sendToolOutput(callId, { logged: false, status: "awaiting user confirmation in UI" });
          onLogMeal(result);
        } else {
          sendToolOutput(callId, result);
        }
      } catch (err) {
        errorCountRef.current += 1;
        logEvent("tool_call_complete", {
          name,
          latency_ms: Date.now() - start,
          success: false,
          error: (err as Error).message,
        });
        sendToolOutput(callId, { error: (err as Error).message });
      }
    },
    [sendToolOutput]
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
      // 1. Mint ephemeral key
      const tokenRes = await fetch("/api/voice/openai-token", { method: "POST" });
      if (!tokenRes.ok) {
        const errBody = await tokenRes.json().catch(() => ({}));
        throw new Error(errBody.error || "Failed to get OpenAI session token");
      }
      const { clientSecret, model } = await tokenRes.json();
      if (!clientSecret) throw new Error("No client_secret returned");

      // 2. Build the system instruction with live snapshot
      const snapshot = await fetchSessionSnapshot();
      const systemInstruction = buildSystemInstruction(snapshot);

      // 3. Mic
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (!activeRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;

      // Visualizer based on mic
      const audioCtx = new AudioContext();
      audioCtxRef.current = audioCtx;
      const src = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.75;
      src.connect(analyser);
      analyserRef.current = analyser;
      const dataArray = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        if (!activeRef.current) return;
        analyser.getByteFrequencyData(dataArray);
        const newBars: number[] = [];
        for (let i = 0; i < 16; i++) {
          newBars.push(dataArray[Math.floor((i / 16) * dataArray.length)] / 255);
        }
        setBars(newBars);
        animFrameRef.current = requestAnimationFrame(tick);
      };
      tick();

      // 4. WebRTC peer connection
      const pc = new RTCPeerConnection();
      pcRef.current = pc;

      // Remote audio
      const audioEl = new Audio();
      audioEl.autoplay = true;
      audioElRef.current = audioEl;
      pc.ontrack = (e) => {
        audioEl.srcObject = e.streams[0];
      };

      // Add mic
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      // Data channel for events
      const dc = pc.createDataChannel("oai-events");
      dcRef.current = dc;

      dc.onopen = () => {
        logEvent("session_start", { model });
        // GA gpt-realtime-2 nests audio config under `audio` and uses
        // semantic_vad under audio.input.turn_detection. Voice is already
        // locked in at the ephemeral token mint so we don't restate it here.
        sendEvent({
          type: "session.update",
          session: {
            type: "realtime",
            instructions: systemInstruction,
            audio: {
              input: {
                transcription: { model: "whisper-1" },
                turn_detection: { type: "semantic_vad", create_response: true },
              },
            },
            tools: getOpenAITools(),
            tool_choice: "auto",
          },
        });
        setState("listening");
      };

      // Track active function call args by call_id (delta-streamed)
      const fnArgsBuf: Record<string, { name: string; args: string }> = {};

      dc.onmessage = (e) => {
        if (!activeRef.current) return;
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(e.data);
        } catch {
          return;
        }

        const t = msg.type as string;

        // User STARTED a new turn — wipe previous transcripts and reset.
        // BUT: if this fires within 1s of the agent finishing, it's almost
        // certainly the speaker tail-off bouncing back. Ignore it.
        if (t === "input_audio_buffer.speech_started") {
          const sinceResponseEnd = Date.now() - lastResponseEndedAtRef.current;
          if (lastResponseEndedAtRef.current > 0 && sinceResponseEnd < 1200) {
            logEvent("echo_suppressed", { ms_since_response: sinceResponseEnd });
            return;
          }
          setUserText("");
          setAgentText("");
          setState("listening");
          sawFirstAudioForTurnRef.current = false;
          return;
        }

        // User transcript (final, replaces partial)
        if (t === "conversation.item.input_audio_transcription.completed") {
          const transcript = (msg as { transcript?: string }).transcript ?? "";
          setUserText(transcript);
          lastUserSpeechEndRef.current = Date.now();
          return;
        }
        if (t === "input_audio_buffer.speech_stopped") {
          lastUserSpeechEndRef.current = Date.now();
          return;
        }

        // RESPONSE STARTED — mute mic immediately so the model doesn't hear
        // its own voice through the speakers and trigger VAD on itself.
        // gpt-realtime-2 uses response.created; older models used the first
        // delta event. Cover both.
        if (
          t === "response.created" ||
          t === "response.output_audio.delta" ||
          t === "response.audio.delta" ||
          t === "response.output_audio_transcript.delta" ||
          t === "response.audio_transcript.delta"
        ) {
          // Cancel any pending unmute (a new response started before previous tail ended)
          if (unmuteTimerRef.current) {
            clearTimeout(unmuteTimerRef.current);
            unmuteTimerRef.current = null;
          }
          if (
            t === "response.audio_transcript.delta" ||
            t === "response.output_audio_transcript.delta"
          ) {
            const delta = (msg as { delta?: string }).delta ?? "";
            setAgentText((p) => p + delta);
          }
          if (!sawFirstAudioForTurnRef.current && lastUserSpeechEndRef.current > 0) {
            logEvent("first_audio_chunk", {
              ms_since_user_end: Date.now() - lastUserSpeechEndRef.current,
            });
            sawFirstAudioForTurnRef.current = true;
          }
          setMicEnabled(false);
          setState("speaking");
          return;
        }

        // RESPONSE FINISHED — unmute mic AFTER a short delay so the tail of
        // the agent's audio finishes playing through speakers before we open
        // the mic again. Otherwise the speaker tail bounces back, VAD fires,
        // we cancel the next response. Track the response-end timestamp so
        // we can also suppress speech_started events that fire during this
        // window.
        if (
          t === "output_audio_buffer.stopped" ||
          t === "response.output_audio.done" ||
          t === "response.audio.done" ||
          t === "response.done"
        ) {
          lastResponseEndedAtRef.current = Date.now();
          setState("listening");
          unmuteAfterDelay(700);
          return;
        }

        // Function call args streaming
        if (t === "response.function_call_arguments.delta") {
          const m = msg as { call_id?: string; name?: string; delta?: string };
          if (m.call_id) {
            if (!fnArgsBuf[m.call_id]) fnArgsBuf[m.call_id] = { name: m.name ?? "", args: "" };
            if (m.name) fnArgsBuf[m.call_id].name = m.name;
            fnArgsBuf[m.call_id].args += m.delta ?? "";
          }
          return;
        }
        if (t === "response.function_call_arguments.done") {
          const m = msg as { call_id?: string; name?: string; arguments?: string };
          const callId = m.call_id ?? "";
          const buf = fnArgsBuf[callId];
          const name = m.name ?? buf?.name ?? "";
          const argsStr = m.arguments ?? buf?.args ?? "";
          delete fnArgsBuf[callId];
          handleToolCall(callId, name, argsStr, (handoff) => {
            setPendingMessage(handoff.args.message || "");
            setPendingMealType(handoff.args.mealType || "Lunch");
            setPendingMeals(handoff.args.meals || []);
            setState("confirm");
            // Stop mic + tear down all refs uniformly (closes AudioContext,
            // clears timers, stops tracks). stopAll handles every ref the
            // inline teardown used to miss.
            stopAll();
          });
          return;
        }

        // Output items can also surface function_call type — handle as fallback
        if (t === "response.output_item.done") {
          const m = msg as { item?: { type?: string; call_id?: string; name?: string; arguments?: string } };
          const item = m.item;
          if (item?.type === "function_call" && item.call_id && !fnArgsBuf[item.call_id]) {
            // Already handled via .done event above; this is a no-op safety net
          }
          return;
        }

        if (t === "error") {
          const m = msg as { error?: { message?: string; code?: string } };
          errorCountRef.current += 1;
          logEvent("error", { type: "openai_error", code: m.error?.code, message: m.error?.message });
          console.error("[OpenAI Realtime] error event", m.error);
        }
      };

      dc.onerror = () => {
        errorCountRef.current += 1;
        logEvent("error", { type: "datachannel_error" });
      };

      // 5. SDP offer/answer
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      // GA path is /v1/realtime/calls. The model is locked in via the ephemeral
      // token (server-side at mint time), so it doesn't need to be in the URL.
      const sdpRes = await fetch(`https://api.openai.com/v1/realtime/calls?model=${encodeURIComponent(model)}`, {
        method: "POST",
        body: offer.sdp,
        headers: {
          Authorization: `Bearer ${clientSecret}`,
          "Content-Type": "application/sdp",
        },
      });
      if (!sdpRes.ok) {
        const text = await sdpRes.text();
        throw new Error(`SDP exchange failed: ${sdpRes.status} ${text.slice(0, 200)}`);
      }
      const answerSdp = await sdpRes.text();
      await pc.setRemoteDescription({ type: "answer", sdp: answerSdp });
    } catch (err) {
      console.error("[OpenAI Voice] Setup failed:", err);
      errorCountRef.current += 1;
      logEvent("error", { type: "setup_failed", message: (err as Error).message });
      setError((err as Error).message || "Could not start voice session.");
      setState("error");
      activeRef.current = false;
    }
  }, [handleToolCall, sendEvent]);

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
          <p className="text-sm text-text-subtle">Connecting to GPT Realtime…</p>
          <button onClick={onSwitchProvider} className="text-xs text-text-subtle underline">
            Use Gemini instead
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
              GPT · {state === "speaking" ? "speaking" : "listening"}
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
              <p className="text-xs text-text-subtle mb-1">GPT</p>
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
