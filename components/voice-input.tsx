"use client";

import { useState, useRef, useCallback, useEffect } from "react";

interface VoiceInputProps {
  onResult: (text: string) => void;
  disabled?: boolean;
}

export function VoiceInput({ onResult, disabled }: VoiceInputProps) {
  const [isRecording, setIsRecording] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [textValue, setTextValue] = useState("");
  const [mode, setMode] = useState<"voice" | "text">("voice");
  const [volume, setVolume] = useState(0); // 0-1 for pulse animation
  const [speechSupported, setSpeechSupported] = useState(true);

  const recognitionRef = useRef<any>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const animFrameRef = useRef<number>(0);

  useEffect(() => {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    setSpeechSupported(!!SR);
    if (!SR) setMode("text");
  }, []);

  // Monitor audio levels for pulse animation
  const startAudioMonitor = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const audioContext = new AudioContext();
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.8;

      const source = audioContext.createMediaStreamSource(stream);
      source.connect(analyser);

      audioContextRef.current = audioContext;
      analyserRef.current = analyser;

      const dataArray = new Uint8Array(analyser.frequencyBinCount);

      const updateVolume = () => {
        analyser.getByteFrequencyData(dataArray);
        const avg = dataArray.reduce((sum, v) => sum + v, 0) / dataArray.length;
        setVolume(Math.min(avg / 128, 1)); // normalize to 0-1
        animFrameRef.current = requestAnimationFrame(updateVolume);
      };
      updateVolume();
    } catch {
      // Mic access denied — fall back to text
      setMode("text");
    }
  }, []);

  const stopAudioMonitor = useCallback(() => {
    cancelAnimationFrame(animFrameRef.current);
    setVolume(0);
    if (audioContextRef.current) {
      audioContextRef.current.close();
      audioContextRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  const startRecording = useCallback(async () => {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      setMode("text");
      return;
    }

    // Start audio monitoring for visual feedback
    await startAudioMonitor();

    // Start speech recognition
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
      console.error("Speech error:", event.error);
      if (event.error === "not-allowed" || event.error === "service-not-available") {
        setMode("text");
      }
    };

    recognition.onend = () => {
      // Don't auto-restart — user controls via hold
    };

    try {
      recognition.start();
      recognitionRef.current = recognition;
      setIsRecording(true);
      setTranscript("");
    } catch {
      setMode("text");
    }
  }, [startAudioMonitor]);

  const stopRecording = useCallback(() => {
    if (recognitionRef.current) {
      try { recognitionRef.current.stop(); } catch {}
      recognitionRef.current = null;
    }
    stopAudioMonitor();
    setIsRecording(false);
  }, [stopAudioMonitor]);

  const submitTranscript = () => {
    if (transcript.trim()) {
      onResult(transcript.trim());
      setTranscript("");
    }
  };

  const handleTextSubmit = () => {
    if (textValue.trim()) {
      onResult(textValue.trim());
      setTextValue("");
    }
  };

  if (mode === "text") {
    return (
      <div className="flex flex-col gap-4">
        {!speechSupported && (
          <p className="text-xs text-text-subtle text-center">
            Voice not supported in this browser
          </p>
        )}
        <textarea
          value={textValue}
          onChange={(e) => setTextValue(e.target.value)}
          placeholder="Describe what you ate, e.g. '2 idli with sambar and coconut chutney'"
          rows={3}
          disabled={disabled}
          className="w-full bg-surface rounded-2xl p-4 text-sm resize-none focus:outline-none focus:ring-2 focus:ring-text-primary/20 placeholder:text-text-subtle"
        />
        <button
          onClick={handleTextSubmit}
          disabled={disabled || !textValue.trim()}
          className="w-full py-3 bg-text-primary text-white rounded-2xl text-sm font-medium disabled:opacity-50"
        >
          {disabled ? "Analyzing..." : "Analyze"}
        </button>
        {speechSupported && (
          <button onClick={() => setMode("voice")} className="text-xs text-text-subtle underline text-center">
            Switch to voice
          </button>
        )}
      </div>
    );
  }

  // Pulse scale based on volume (1.0 to 1.3)
  const pulseScale = isRecording ? 1 + volume * 0.3 : 1;
  // Opacity of outer ring based on volume
  const ringOpacity = isRecording ? 0.1 + volume * 0.3 : 0;

  return (
    <div className="flex flex-col items-center gap-5">
      {/* Hold-to-talk button with pulse */}
      <div className="relative flex items-center justify-center" style={{ width: 120, height: 120 }}>
        {/* Outer pulse ring */}
        <div
          className="absolute inset-0 rounded-full bg-text-primary transition-all duration-100"
          style={{
            transform: `scale(${pulseScale * 1.15})`,
            opacity: ringOpacity,
          }}
        />
        {/* Middle pulse ring */}
        <div
          className="absolute inset-0 rounded-full bg-text-primary transition-all duration-150"
          style={{
            transform: `scale(${pulseScale * 1.05})`,
            opacity: ringOpacity * 0.7,
          }}
        />
        {/* Main button */}
        <button
          onTouchStart={(e) => { e.preventDefault(); if (!disabled) startRecording(); }}
          onTouchEnd={(e) => { e.preventDefault(); stopRecording(); }}
          onMouseDown={() => { if (!disabled) startRecording(); }}
          onMouseUp={stopRecording}
          disabled={disabled}
          className={`relative z-10 w-24 h-24 rounded-full flex items-center justify-center transition-all duration-200 select-none ${
            isRecording
              ? "bg-text-primary text-white"
              : "bg-surface text-text-secondary active:scale-95"
          } ${disabled ? "opacity-50" : ""}`}
          style={isRecording ? { transform: `scale(${pulseScale})` } : undefined}
        >
          {isRecording ? (
            // Sound wave icon when recording
            <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
              <rect x="6" y="12" width="3" height="8" rx="1.5" fill="currentColor" opacity={0.5 + volume * 0.5}>
                <animate attributeName="height" values="8;16;8" dur="0.8s" repeatCount="indefinite" />
                <animate attributeName="y" values="12;8;12" dur="0.8s" repeatCount="indefinite" />
              </rect>
              <rect x="11.5" y="8" width="3" height="16" rx="1.5" fill="currentColor">
                <animate attributeName="height" values="16;8;16" dur="0.6s" repeatCount="indefinite" />
                <animate attributeName="y" values="8;12;8" dur="0.6s" repeatCount="indefinite" />
              </rect>
              <rect x="17" y="10" width="3" height="12" rx="1.5" fill="currentColor" opacity={0.6 + volume * 0.4}>
                <animate attributeName="height" values="12;18;12" dur="0.7s" repeatCount="indefinite" />
                <animate attributeName="y" values="10;7;10" dur="0.7s" repeatCount="indefinite" />
              </rect>
              <rect x="22.5" y="13" width="3" height="6" rx="1.5" fill="currentColor" opacity={0.4 + volume * 0.6}>
                <animate attributeName="height" values="6;14;6" dur="0.9s" repeatCount="indefinite" />
                <animate attributeName="y" values="13;9;13" dur="0.9s" repeatCount="indefinite" />
              </rect>
            </svg>
          ) : (
            // Mic icon when idle
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
              <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
              <line x1="12" x2="12" y1="19" y2="22" />
            </svg>
          )}
        </button>
      </div>

      <p className="text-xs text-text-subtle uppercase tracking-widest">
        {isRecording ? "Release to stop" : "Hold to speak"}
      </p>

      {/* Transcript */}
      {transcript && !isRecording && (
        <div className="w-full bg-surface rounded-2xl p-4">
          <p className="text-sm">{transcript}</p>
          <button
            onClick={submitTranscript}
            disabled={disabled}
            className="w-full mt-3 py-2.5 bg-text-primary text-white rounded-xl text-sm font-medium disabled:opacity-50 active:scale-[0.98] transition-transform"
          >
            {disabled ? "Analyzing..." : "Use this"}
          </button>
        </div>
      )}

      {/* Live transcript while recording */}
      {transcript && isRecording && (
        <div className="w-full bg-surface rounded-2xl p-4">
          <p className="text-sm text-text-secondary">{transcript}<span className="animate-pulse">|</span></p>
        </div>
      )}

      <button onClick={() => setMode("text")} className="text-xs text-text-subtle underline">
        Type instead
      </button>
    </div>
  );
}
