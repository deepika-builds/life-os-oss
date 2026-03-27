"use client";

import { useState } from "react";
import { NavBar } from "@/components/layout/nav-bar";
import { PinLock } from "@/components/pin-lock";
import { VoiceSheet } from "@/components/voice-sheet";

export function AppShell({ children }: { children: React.ReactNode }) {
  const [voiceOpen, setVoiceOpen] = useState(false);

  return (
    <PinLock>
      {children}
      <NavBar onMicTap={() => setVoiceOpen(true)} />
      <VoiceSheet open={voiceOpen} onClose={() => setVoiceOpen(false)} />
    </PinLock>
  );
}
