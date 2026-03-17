"use client";

import { useState, useRef, useCallback } from "react";

interface VoiceInputProps {
  onResult: (text: string) => void;
  disabled?: boolean;
}

export function VoiceInput({ onResult, disabled }: VoiceInputProps) {
  const [isRecording, setIsRecording] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [textValue, setTextValue] = useState("");
  const [mode, setMode] = useState<"voice" | "text">("voice");
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const startRecording = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream, {
        mimeType: MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "audio/mp4",
      });
      chunksRef.current = [];

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      mediaRecorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: mediaRecorder.mimeType });

        // Convert to base64 and send to our API for transcription
        const reader = new FileReader();
        reader.onloadend = async () => {
          const base64 = (reader.result as string).split(",")[1];
          setTranscript("Transcribing...");
          try {
            const res = await fetch("/api/nutrition/transcribe", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                audio: base64,
                mimeType: mediaRecorder.mimeType,
              }),
            });
            const data = await res.json();
            if (data.text) {
              setTranscript(data.text);
            } else {
              setTranscript("Could not transcribe. Try typing instead.");
            }
          } catch {
            setTranscript("Transcription failed. Try typing instead.");
          }
        };
        reader.readAsDataURL(blob);
      };

      mediaRecorderRef.current = mediaRecorder;
      mediaRecorder.start();
      setIsRecording(true);
      setTranscript("");
    } catch (err) {
      console.error("Microphone access denied:", err);
      setMode("text");
    }
  }, []);

  const stopRecording = useCallback(() => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === "recording") {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
  }, []);

  const submitTranscript = () => {
    if (transcript && transcript !== "Transcribing..." && !transcript.startsWith("Could not") && !transcript.startsWith("Transcription failed")) {
      onResult(transcript);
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
        <button
          onClick={() => setMode("voice")}
          className="text-xs text-text-subtle underline text-center"
        >
          Switch to voice
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center gap-5">
      {/* Hold-to-talk button */}
      <button
        onTouchStart={(e) => { e.preventDefault(); startRecording(); }}
        onTouchEnd={(e) => { e.preventDefault(); stopRecording(); }}
        onMouseDown={startRecording}
        onMouseUp={stopRecording}
        disabled={disabled}
        className={`w-24 h-24 rounded-full flex items-center justify-center transition-all duration-200 select-none ${
          isRecording
            ? "bg-status-red scale-110 shadow-lg shadow-status-red/30"
            : "bg-surface active:scale-95"
        } ${disabled ? "opacity-50" : ""}`}
      >
        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
          <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
          <line x1="12" x2="12" y1="19" y2="22" />
        </svg>
      </button>

      <p className="text-xs text-text-subtle uppercase tracking-widest">
        {isRecording ? "Release to stop" : "Hold to speak"}
      </p>

      {/* Transcript */}
      {transcript && (
        <div className="w-full bg-surface rounded-2xl p-4">
          <p className="text-sm">{transcript}</p>
          {transcript !== "Transcribing..." && !transcript.startsWith("Could not") && !transcript.startsWith("Transcription failed") && (
            <button
              onClick={submitTranscript}
              disabled={disabled}
              className="w-full mt-3 py-2.5 bg-text-primary text-white rounded-xl text-sm font-medium disabled:opacity-50"
            >
              {disabled ? "Analyzing..." : "Use this"}
            </button>
          )}
        </div>
      )}

      <button
        onClick={() => setMode("text")}
        className="text-xs text-text-subtle underline"
      >
        Type instead
      </button>
    </div>
  );
}
