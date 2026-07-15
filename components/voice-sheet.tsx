"use client";

import { useState, useEffect, lazy, Suspense } from "react";
import { Sheet } from "@/components/ui/sheet";

type Provider = "gemini" | "openai";

const VoiceSheetGemini = lazy(() =>
  import("./voice-sheet-gemini").then((m) => ({ default: m.VoiceSheetGemini }))
);
const VoiceSheetOpenAI = lazy(() =>
  import("./voice-sheet-openai").then((m) => ({ default: m.VoiceSheetOpenAI }))
);

interface VoiceSheetProps {
  open: boolean;
  onClose: () => void;
  onMealLogged?: () => void;
  selectedDate?: string;
}

const STORAGE_KEY = "voiceProvider";

function readProvider(): Provider {
  if (typeof window === "undefined") return "gemini";
  const v = window.localStorage.getItem(STORAGE_KEY);
  return v === "openai" ? "openai" : "gemini";
}

function Spinner() {
  return (
    <div className="flex justify-center py-6">
      <div className="w-6 h-6 border-2 border-text-primary border-t-transparent rounded-full animate-spin" />
    </div>
  );
}

type MicState = "checking" | "ok" | "denied" | "unavailable";

export function VoiceSheet({ open, onClose, onMealLogged, selectedDate }: VoiceSheetProps) {
  // No picker: connect straight to the saved provider (Profile → Voice model
  // sets the same key). In-session "use X instead" toggles and persists.
  const [provider, setProvider] = useState<Provider>(() => readProvider());
  const [prevOpen, setPrevOpen] = useState(open);
  // Mic preflight: providers own their connection code (no-touch zone), so the
  // permission check lives here — a denied mic must never fail silently.
  const [mic, setMic] = useState<MicState>("checking");
  const [micAttempt, setMicAttempt] = useState(0);

  if (prevOpen !== open) {
    setPrevOpen(open);
    if (open) {
      setProvider(readProvider());
      setMic("checking");
    }
  }

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const preflight = async () => {
      // getUserMedia needs a secure context (localhost or https) — plain-http
      // LAN dev leaves mediaDevices undefined.
      if (!navigator.mediaDevices?.getUserMedia) {
        if (!cancelled) setMic("unavailable");
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((t) => t.stop());
        if (!cancelled) setMic("ok");
      } catch {
        if (!cancelled) setMic("denied");
      }
    };
    void Promise.resolve().then(preflight);
    return () => {
      cancelled = true;
    };
  }, [open, micAttempt]);

  const switchProvider = () => {
    setProvider((p) => {
      const next: Provider = p === "gemini" ? "openai" : "gemini";
      window.localStorage.setItem(STORAGE_KEY, next);
      return next;
    });
  };

  return (
    <Sheet open={open} onClose={onClose} label="Voice companion">
      <div className="px-6 pb-8 pt-2">
        <div aria-live="polite">
          {open && mic === "checking" && (
            <div className="py-2 text-center">
              <Spinner />
              <p className="mt-1 text-[12.5px] text-text-subtle">Checking your mic…</p>
            </div>
          )}

          {open && mic === "denied" && (
            <div className="py-4 text-center">
              <p className="font-display text-[16px] font-bold">Mic access is off</p>
              <p className="mx-auto mt-2 max-w-[260px] text-[13px] leading-[1.55] text-text-subtle">
                Allow microphone access for this site in your browser settings,
                then try again.
              </p>
              <button
                type="button"
                onClick={() => {
                  setMic("checking");
                  setMicAttempt((n) => n + 1);
                }}
                className="mt-4 rounded-full border border-border px-5 py-2.5 text-[13px] font-semibold"
              >
                Try again
              </button>
            </div>
          )}

          {open && mic === "unavailable" && (
            <div className="py-4 text-center">
              <p className="font-display text-[16px] font-bold">Mic unavailable</p>
              <p className="mx-auto mt-2 max-w-[260px] text-[13px] leading-[1.55] text-text-subtle">
                This browser can&apos;t record audio here — voice needs HTTPS (or
                localhost).
              </p>
            </div>
          )}
        </div>

        {open && mic === "ok" && provider === "gemini" && (
          <Suspense fallback={<Spinner />}>
            <VoiceSheetGemini
              onClose={onClose}
              onMealLogged={onMealLogged}
              onSwitchProvider={switchProvider}
              selectedDate={selectedDate}
            />
          </Suspense>
        )}
        {open && mic === "ok" && provider === "openai" && (
          <Suspense fallback={<Spinner />}>
            <VoiceSheetOpenAI
              onClose={onClose}
              onMealLogged={onMealLogged}
              onSwitchProvider={switchProvider}
              selectedDate={selectedDate}
            />
          </Suspense>
        )}
      </div>
    </Sheet>
  );
}
