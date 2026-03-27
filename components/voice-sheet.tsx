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

interface GeminiResponse {
  type: "log_meal" | "query_response" | "clarification";
  message: string;
  meals?: ParsedMeal[];
  mealType?: string;
}

interface VoiceSheetProps {
  open: boolean;
  onClose: () => void;
}

type SheetState = "listening" | "processing" | "confirm" | "error" | "success";

export function VoiceSheet({ open, onClose }: VoiceSheetProps) {
  const [state, setState] = useState<SheetState>("listening");
  const [transcript, setTranscript] = useState("");
  const [pendingMeals, setPendingMeals] = useState<ParsedMeal[]>([]);
  const [pendingMealType, setPendingMealType] = useState<string>("Lunch");
  const [pendingMessage, setPendingMessage] = useState("");
  const [error, setError] = useState("");
  const [bars, setBars] = useState<number[]>(new Array(16).fill(0));

  // Use ref to always have current transcript available
  const transcriptRef = useRef("");
  const recognitionRef = useRef<any>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const animFrameRef = useRef<number>(0);

  const updateTranscript = (text: string) => {
    transcriptRef.current = text;
    setTranscript(text);
  };

  const stopMic = useCallback(() => {
    cancelAnimationFrame(animFrameRef.current);
    setBars(new Array(16).fill(0));
    if (recognitionRef.current) {
      try { recognitionRef.current.stop(); } catch {}
      recognitionRef.current = null;
    }
    if (audioContextRef.current) {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  const startListening = useCallback(async () => {
    setState("listening");
    updateTranscript("");
    setPendingMeals([]);
    setPendingMessage("");
    setError("");

    try {
      // Get mic
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true },
      });
      streamRef.current = stream;

      // Waveform visualization
      const audioContext = new AudioContext();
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

      // Speech recognition for live transcription
      const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      if (!SR) {
        setError("Speech recognition not supported in this browser. Try Chrome.");
        setState("error");
        return;
      }

      const recognition = new SR();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = "en-IN";

      let finalText = "";

      recognition.onresult = (event: any) => {
        let interim = "";
        for (let i = 0; i < event.results.length; i++) {
          if (event.results[i].isFinal) {
            finalText += event.results[i][0].transcript + " ";
          } else {
            interim += event.results[i][0].transcript;
          }
        }
        updateTranscript((finalText + interim).trim());
      };

      recognition.onerror = (event: any) => {
        if (event.error === "not-allowed") {
          setError("Microphone access denied.");
          setState("error");
        }
      };

      recognition.onend = () => {
        // Don't auto-restart — user controls via button
      };

      recognition.start();
      recognitionRef.current = recognition;
    } catch (err: any) {
      setError("Could not access microphone.");
      setState("error");
    }
  }, []);

  // Process transcript with Gemini
  const processTranscript = useCallback(async (text: string) => {
    if (!text.trim()) {
      setError("Didn't catch anything. Try again?");
      setState("error");
      return;
    }

    setState("processing");

    try {
      const res = await fetch("/api/voice/process", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: text.trim() }),
      });
      if (!res.ok) throw new Error("Processing failed");
      const data: GeminiResponse = await res.json();

      if (data.type === "log_meal" && data.meals && data.meals.length > 0) {
        setPendingMessage(data.message);
        setPendingMealType(data.mealType || "Lunch");
        setPendingMeals(data.meals);
        setState("confirm");
      } else if (data.type === "query_response") {
        setPendingMessage(data.message);
        setPendingMeals([]);
        setState("confirm");
      } else {
        // Clarification — show as error with retry
        setError(data.message || "Could you try describing that differently?");
        setState("error");
      }
    } catch {
      setError("Could not process your request. Try again?");
      setState("error");
    }
  }, []);

  // Handle "Done" button
  const handleDone = useCallback(() => {
    const text = transcriptRef.current;
    stopMic();
    processTranscript(text);
  }, [stopMic, processTranscript]);

  // Start when sheet opens
  useEffect(() => {
    if (open) {
      startListening();
    }
    return () => {
      stopMic();
    };
  }, [open]);

  const handleConfirm = async () => {
    if (pendingMeals.length === 0) {
      // Query response — just close
      stopMic();
      onClose();
      setState("listening");
      return;
    }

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
        stopMic();
        onClose();
        setState("listening");
      }, 1200);
    } catch {
      setError("Failed to log meal. Try again?");
      setState("error");
    }
  };

  const handleCancel = () => {
    stopMic();
    onClose();
    setState("listening");
  };

  const handleRetry = () => {
    stopMic();
    startListening();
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
              {/* Listening */}
              {state === "listening" && (
                <div className="flex flex-col items-center gap-4">
                  <div className="flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full bg-status-red animate-pulse" />
                    <p className="text-xs text-text-subtle uppercase tracking-widest">
                      Listening...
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

                  {/* Live transcript */}
                  {transcript ? (
                    <div className="w-full bg-surface rounded-2xl p-3">
                      <p className="text-xs text-text-subtle mb-1">You</p>
                      <p className="text-sm text-text-secondary">
                        {transcript}
                        <span className="animate-pulse text-text-subtle">|</span>
                      </p>
                    </div>
                  ) : (
                    <p className="text-sm text-text-subtle text-center">
                      Say what you ate, e.g. &ldquo;I had two eggs and toast for breakfast&rdquo;
                    </p>
                  )}

                  {/* Done button */}
                  <button
                    onClick={handleDone}
                    disabled={!transcript}
                    className="mt-2 w-full py-3 rounded-2xl bg-text-primary text-white text-sm font-medium active:scale-[0.98] transition-transform disabled:opacity-40"
                  >
                    Done — Send to Gemini
                  </button>
                </div>
              )}

              {/* Processing */}
              {state === "processing" && (
                <div className="flex flex-col items-center gap-4 py-4">
                  <div className="w-6 h-6 border-2 border-text-primary border-t-transparent rounded-full animate-spin" />
                  <p className="text-sm text-text-subtle">Analyzing with Gemini...</p>
                  {transcript && (
                    <div className="w-full bg-surface rounded-2xl p-3">
                      <p className="text-xs text-text-subtle mb-1">You said</p>
                      <p className="text-sm text-text-secondary">{transcript}</p>
                    </div>
                  )}
                </div>
              )}

              {/* Confirm */}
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
                      {pendingMeals.length > 0 ? "Log Meal" : "Done"}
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
