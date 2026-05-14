"use client";

import { useState, lazy, Suspense } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ProviderPicker } from "./provider-picker";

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

function readLastUsed(): Provider | null {
  if (typeof window === "undefined") return null;
  const v = window.localStorage.getItem(STORAGE_KEY);
  if (v === "gemini" || v === "openai") return v;
  return null;
}

export function VoiceSheet({ open, onClose, onMealLogged, selectedDate }: VoiceSheetProps) {
  const [provider, setProvider] = useState<Provider | null>(null);
  const [lastUsed, setLastUsed] = useState<Provider | null>(() => readLastUsed());
  const [prevOpen, setPrevOpen] = useState(open);

  // Reset provider when sheet closes so picker shows again next open
  if (prevOpen !== open) {
    setPrevOpen(open);
    if (!open) setProvider(null);
    if (open) setLastUsed(readLastUsed());
  }

  const pickProvider = (p: Provider) => {
    if (typeof window !== "undefined") window.localStorage.setItem(STORAGE_KEY, p);
    setLastUsed(p);
    setProvider(p);
  };

  const switchProvider = () => {
    setProvider(null);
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
            className="fixed bottom-0 left-0 right-0 bg-white rounded-t-3xl z-[61] max-h-[75vh] overflow-y-auto"
          >
            <div className="flex justify-center pt-3 pb-4">
              <div className="w-8 h-1 rounded-full bg-border" />
            </div>
            <div className="px-6 pb-8">
              {provider === null && (
                <ProviderPicker lastUsed={lastUsed} onPick={pickProvider} onCancel={onClose} />
              )}
              {provider === "gemini" && (
                <Suspense
                  fallback={
                    <div className="flex justify-center py-6">
                      <div className="w-6 h-6 border-2 border-text-primary border-t-transparent rounded-full animate-spin" />
                    </div>
                  }
                >
                  <VoiceSheetGemini
                    onClose={onClose}
                    onMealLogged={onMealLogged}
                    onSwitchProvider={switchProvider}
                    selectedDate={selectedDate}
                  />
                </Suspense>
              )}
              {provider === "openai" && (
                <Suspense
                  fallback={
                    <div className="flex justify-center py-6">
                      <div className="w-6 h-6 border-2 border-text-primary border-t-transparent rounded-full animate-spin" />
                    </div>
                  }
                >
                  <VoiceSheetOpenAI
                    onClose={onClose}
                    onMealLogged={onMealLogged}
                    onSwitchProvider={switchProvider}
                    selectedDate={selectedDate}
                  />
                </Suspense>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
