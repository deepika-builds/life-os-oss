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

type SheetState = "listening" | "processing" | "response" | "error" | "success";

export function VoiceSheet({ open, onClose }: VoiceSheetProps) {
  const [state, setState] = useState<SheetState>("listening");
  const [transcript, setTranscript] = useState("");
  const [geminiResponse, setGeminiResponse] = useState<GeminiResponse | null>(null);
  const [error, setError] = useState("");
  const [bars, setBars] = useState<number[]>(new Array(16).fill(0));

  const recognitionRef = useRef<any>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const animFrameRef = useRef<number>(0);

  const startAudioMonitor = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const audioContext = new AudioContext();
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.75;

      const source = audioContext.createMediaStreamSource(stream);
      source.connect(analyser);

      audioContextRef.current = audioContext;
      analyserRef.current = analyser;

      const dataArray = new Uint8Array(analyser.frequencyBinCount);

      const update = () => {
        analyser.getByteFrequencyData(dataArray);
        const newBars: number[] = [];
        for (let i = 0; i < 16; i++) {
          const idx = Math.floor((i / 16) * dataArray.length);
          newBars.push(dataArray[idx] / 255);
        }
        setBars(newBars);
        animFrameRef.current = requestAnimationFrame(update);
      };
      update();
    } catch {
      // Mic denied
    }
  }, []);

  const stopAudioMonitor = useCallback(() => {
    cancelAnimationFrame(animFrameRef.current);
    setBars(new Array(16).fill(0));
    if (audioContextRef.current) {
      audioContextRef.current.close();
      audioContextRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  const processWithGemini = useCallback(async (text: string) => {
    setState("processing");
    try {
      const res = await fetch("/api/voice/process", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      if (!res.ok) throw new Error("Processing failed");
      const data: GeminiResponse = await res.json();
      setGeminiResponse(data);
      setState("response");
    } catch {
      setError("Could not process your request. Try again?");
      setState("error");
    }
  }, []);

  const startListening = useCallback(async () => {
    setState("listening");
    setTranscript("");
    setGeminiResponse(null);
    setError("");

    await startAudioMonitor();

    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      setError("Speech recognition not supported in this browser.");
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
      setTranscript((finalText + interim).trim());
    };

    recognition.onerror = (event: any) => {
      if (event.error === "not-allowed") {
        setError("Microphone access denied.");
        setState("error");
      }
    };

    let silenceTimer: NodeJS.Timeout;
    recognition.onspeechend = () => {
      silenceTimer = setTimeout(() => {
        recognition.stop();
      }, 2000);
    };
    recognition.onspeechstart = () => {
      clearTimeout(silenceTimer);
    };

    recognition.onend = () => {
      stopAudioMonitor();
      if (finalText.trim()) {
        processWithGemini(finalText.trim());
      }
    };

    try {
      recognition.start();
      recognitionRef.current = recognition;
    } catch {
      setError("Could not start speech recognition.");
      setState("error");
    }
  }, [startAudioMonitor, stopAudioMonitor, processWithGemini]);

  useEffect(() => {
    if (open) {
      startListening();
    }
    return () => {
      if (recognitionRef.current) {
        try { recognitionRef.current.stop(); } catch {}
        recognitionRef.current = null;
      }
      stopAudioMonitor();
    };
  }, [open]);

  const handleConfirm = async () => {
    if (!geminiResponse?.meals || geminiResponse.meals.length === 0) return;
    setState("processing");

    try {
      const res = await fetch("/api/nutrition/log", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: geminiResponse.meals.map((m) => m.name).join(" + "),
          mealType: geminiResponse.mealType || "Lunch",
          items: geminiResponse.meals.map((m) => ({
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
        onClose();
        setState("listening");
      }, 1200);
    } catch {
      setError("Failed to log meal. Try again?");
      setState("error");
    }
  };

  const handleRetry = () => {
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
            onClick={onClose}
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
              {state === "listening" && (
                <div className="flex flex-col items-center gap-4">
                  <p className="text-xs text-text-subtle uppercase tracking-widest">
                    Listening...
                  </p>
                  <div className="flex items-center justify-center gap-[3px] h-12">
                    {bars.map((v, i) => (
                      <div
                        key={i}
                        className="w-[3px] rounded-full bg-text-primary transition-all duration-75"
                        style={{ height: `${Math.max(4, v * 48)}px` }}
                      />
                    ))}
                  </div>
                  {transcript && (
                    <p className="text-sm text-text-secondary text-center mt-2">
                      {transcript}
                      <span className="animate-pulse">|</span>
                    </p>
                  )}
                  {!transcript && (
                    <p className="text-sm text-text-subtle text-center mt-2">
                      Say what you ate, e.g. &ldquo;I had two eggs and toast for breakfast&rdquo;
                    </p>
                  )}
                </div>
              )}

              {state === "processing" && (
                <div className="flex flex-col items-center gap-4 py-4">
                  <div className="w-6 h-6 border-2 border-text-primary border-t-transparent rounded-full animate-spin" />
                  <p className="text-sm text-text-subtle">Processing...</p>
                  {transcript && (
                    <p className="text-sm text-text-secondary text-center">{transcript}</p>
                  )}
                </div>
              )}

              {state === "response" && geminiResponse && (
                <div className="flex flex-col gap-4">
                  <p className="text-sm text-text-subtle text-center">{transcript}</p>
                  <div className="bg-surface rounded-2xl p-4">
                    <p className="text-xs text-text-subtle mb-1">Gemini</p>
                    <p className="text-sm text-text-primary">{geminiResponse.message}</p>
                    {geminiResponse.meals && geminiResponse.meals.length > 0 && (
                      <div className="mt-3 space-y-2">
                        {geminiResponse.meals.map((meal, i) => (
                          <div key={i} className="flex justify-between text-xs">
                            <span className="text-text-secondary">{meal.name}</span>
                            <span className="text-text-subtle tabular-nums">
                              {meal.calories} cal · {meal.protein}g P
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  {geminiResponse.type === "log_meal" && (
                    <div className="flex gap-3">
                      <button
                        onClick={() => { onClose(); setState("listening"); }}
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
                  )}
                  {geminiResponse.type === "query_response" && (
                    <button
                      onClick={() => { onClose(); setState("listening"); }}
                      className="w-full py-3 rounded-2xl bg-text-primary text-white text-sm font-medium"
                    >
                      Done
                    </button>
                  )}
                </div>
              )}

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
