"use client";

import { useState, lazy, Suspense } from "react";
import { NavBar } from "@/components/layout/nav-bar";
import { PinLock } from "@/components/pin-lock";

const VoiceSheet = lazy(() =>
  import("@/components/voice-sheet").then((m) => ({ default: m.VoiceSheet }))
);

export function AppShell({ children }: { children: React.ReactNode }) {
  const [voiceOpen, setVoiceOpen] = useState(false);

  return (
    <PinLock>
      {children}
      <NavBar onMicTap={() => setVoiceOpen(true)} />
      {voiceOpen && (
        <Suspense fallback={null}>
          <VoiceSheet open={voiceOpen} onClose={() => setVoiceOpen(false)} />
        </Suspense>
      )}
    </PinLock>
  );
}
