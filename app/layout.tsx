"use client";

import "./globals.css";
import { useState } from "react";
import { NavBar } from "@/components/layout/nav-bar";
import { PinLock } from "@/components/pin-lock";
import { VoiceSheet } from "@/components/voice-sheet";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const [voiceOpen, setVoiceOpen] = useState(false);

  return (
    <html lang="en">
      <head>
        <link rel="manifest" href="/manifest.json" />
        <meta name="theme-color" content="#FFFFFF" />
        <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />
        <title>Life OS</title>
        <meta name="description" content="Deepika's personal health & wellness dashboard" />
      </head>
      <body className="min-h-screen pb-20">
        <PinLock>
          {children}
          <NavBar onMicTap={() => setVoiceOpen(true)} />
          <VoiceSheet open={voiceOpen} onClose={() => setVoiceOpen(false)} />
        </PinLock>
      </body>
    </html>
  );
}
