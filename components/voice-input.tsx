"use client";

import { useState, useRef, useEffect } from "react";

interface VoiceInputProps {
  onResult: (text: string) => void;
  disabled?: boolean;
}

export function VoiceInput({ onResult, disabled }: VoiceInputProps) {
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [speechSupported, setSpeechSupported] = useState<boolean | null>(null);
  const [useTextInput, setUseTextInput] = useState(false);
  const [textValue, setTextValue] = useState("");
  const recognitionRef = useRef<any>(null);

  useEffect(() => {
    const SpeechRecognition =
      (window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition;
    setSpeechSupported(!!SpeechRecognition);
    if (!SpeechRecognition) {
      setUseTextInput(true);
    }
  }, []);

  const startListening = () => {
    const SpeechRecognition =
      (window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition;

    if (!SpeechRecognition) {
      setUseTextInput(true);
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = "en-IN";

    recognition.onresult = (event: any) => {
      let text = "";
      for (let i = 0; i < event.results.length; i++) {
        text += event.results[i][0].transcript;
      }
      setTranscript(text);
    };

    recognition.onerror = (event: any) => {
      console.error("Speech recognition error:", event.error);
      setIsListening(false);
    };

    recognition.onend = () => {
      setIsListening(false);
    };

    recognitionRef.current = recognition;
    setTranscript("");
    recognition.start();
    setIsListening(true);
  };

  const stopListening = () => {
    if (recognitionRef.current) {
      recognitionRef.current.stop();
    }
    setIsListening(false);
    if (transcript.trim()) {
      onResult(transcript.trim());
    }
  };

  const handleTextSubmit = () => {
    if (textValue.trim()) {
      onResult(textValue.trim());
      setTextValue("");
    }
  };

  // Still loading detection
  if (speechSupported === null) {
    return null;
  }

  // Text input mode (fallback or toggled)
  if (useTextInput) {
    return (
      <div className="flex flex-col gap-4">
        {!speechSupported && (
          <p className="text-xs text-text-subtle text-center">
            Voice input is not supported in this browser — type instead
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
          <button
            onClick={() => setUseTextInput(false)}
            className="text-xs text-text-subtle underline text-center"
          >
            Switch to voice input
          </button>
        )}
      </div>
    );
  }

  // Voice input mode
  return (
    <div className="flex flex-col items-center gap-4">
      <button
        onClick={isListening ? stopListening : startListening}
        disabled={disabled}
        className={`w-20 h-20 rounded-full flex items-center justify-center transition-all ${
          isListening
            ? "bg-status-red text-white scale-110"
            : "bg-gray-100 text-text-primary"
        } ${disabled ? "opacity-50" : ""}`}
      >
        <span className="text-3xl">{isListening ? "■" : "●"}</span>
      </button>
      <p className="text-sm text-text-subtle">
        {isListening ? "Listening... tap to stop" : "Tap to speak"}
      </p>
      {transcript && (
        <div className="w-full bg-gray-50 rounded-lg p-3">
          <p className="text-sm">{transcript}</p>
        </div>
      )}
      <button
        onClick={() => setUseTextInput(true)}
        className="text-xs text-text-subtle underline"
      >
        Type instead
      </button>
    </div>
  );
}
