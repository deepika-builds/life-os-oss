"use client";

import { useState, useCallback, lazy, Suspense } from "react";
import { useRouter } from "next/navigation";
import { NavBar } from "@/components/layout/nav-bar";
import { PinLock } from "@/components/pin-lock";

const VoiceSheet = lazy(() =>
  import("@/components/voice-sheet").then((m) => ({ default: m.VoiceSheet }))
);

export function AppShell({ children }: { children: React.ReactNode }) {
  const [voiceOpen, setVoiceOpen] = useState(false);
  const router = useRouter();

  const handleMealLogged = useCallback(() => {
    router.refresh();
    // Also dispatch a custom event so the home page can refetch
    window.dispatchEvent(new Event("meal-logged"));
  }, [router]);

  return (
    <PinLock>
      {children}
      <NavBar onMicTap={() => setVoiceOpen(true)} />
      {voiceOpen && (
        <Suspense fallback={null}>
          <VoiceSheet
            open={voiceOpen}
            onClose={() => setVoiceOpen(false)}
            onMealLogged={handleMealLogged}
          />
        </Suspense>
      )}
    </PinLock>
  );
}
