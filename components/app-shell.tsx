"use client";

import { useState, useCallback, useEffect, lazy, Suspense } from "react";
import { useRouter, usePathname } from "next/navigation";
import { FloatingNav } from "@/components/ui/floating-nav";
import { useToast } from "@/components/ui/toast";
import { localDateString } from "@/lib/date";
import { replayQueue } from "@/lib/offline-queue";

// Routes that render outside the signed-in app chrome (nav + sheets).
const CHROME_HIDDEN_ROUTES = ["/login", "/pricing"];
export function isChromeHidden(pathname: string): boolean {
  return CHROME_HIDDEN_ROUTES.some((r) => pathname === r || pathname.startsWith(`${r}/`));
}

const VoiceSheet = lazy(() =>
  import("@/components/voice-sheet").then((m) => ({ default: m.VoiceSheet }))
);

const LogSheet = lazy(() =>
  import("@/components/log-sheet").then((m) => ({ default: m.LogSheet }))
);

export function AppShell({ children }: { children: React.ReactNode }) {
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  // Stays mounted after the first open: the photo flow analyzes in the
  // background with the sheet closed, and undo toasts outlive the sheet.
  const [logMounted, setLogMounted] = useState(false);
  const [selectedDate, setSelectedDate] = useState(() => localDateString());
  const router = useRouter();
  const pathname = usePathname();
  const hidden = isChromeHidden(pathname);
  const { show } = useToast();

  const handleMealLogged = useCallback(() => {
    router.refresh();
    // Also dispatch a custom event so the home page can refetch
    window.dispatchEvent(new Event("meal-logged"));
  }, [router]);

  useEffect(() => {
    const handler = (e: Event) => setSelectedDate((e as CustomEvent<string>).detail);
    window.addEventListener("date-changed", handler);
    return () => window.removeEventListener("date-changed", handler);
  }, []);

  // The Today meals-header ＋ opens the LogSheet via this event, mirroring the
  // nav ＋ (so both entry points share one sheet-open path).
  useEffect(() => {
    const handler = () => {
      setLogMounted(true);
      setLogOpen(true);
    };
    window.addEventListener("open-log-sheet", handler);
    return () => window.removeEventListener("open-log-sheet", handler);
  }, []);

  // Drain the offline write queue whenever connectivity is plausibly back:
  // on mount (covers a reload that landed back online), on the browser's
  // 'online' event, and when the tab regains visibility (covers a phone
  // waking up already connected, which doesn't always fire 'online').
  useEffect(() => {
    const runReplay = () => {
      void replayQueue().then(({ replayed, dropped, replayedTempIds, droppedTempIds }) => {
        // Replayed rows defer to server truth (deferred drop, below); dropped
        // rows roll back IMMEDIATELY — the server rejected the write, the meal
        // will never exist, so there is nothing to wait for. The existing
        // ok:false settle path already drops overlay rows on the spot.
        if (droppedTempIds.length > 0) {
          window.dispatchEvent(
            new CustomEvent("meal-log-settled", { detail: { tempIds: droppedTempIds, ok: false } })
          );
        }
        // Revalidate whenever the replay touched the queue at all — including
        // an all-dropped pass (replayed=0, dropped>0). Dropped `queue:*` rows
        // only get parked in the day-summary hook's deferred-drop set; that
        // set is only cleared by the load a `meal-logged` dispatch triggers,
        // so without this an all-dropped replay would leave ghost rows
        // rendered forever.
        if (replayed > 0 || dropped > 0) {
          // Order matters: `meal-log-replayed` (synchronous listener adds the
          // ids to the hook's deferred-drop set) must land BEFORE the
          // `meal-logged` revalidate fires, so the load that brings the real
          // server rows also clears the optimistic ghosts in the same render.
          if (replayedTempIds.length > 0) {
            window.dispatchEvent(
              new CustomEvent("meal-log-replayed", { detail: { tempIds: replayedTempIds } })
            );
          }
          window.dispatchEvent(new Event("meal-logged"));
        }
        if (replayed > 0) {
          show({ title: `Synced ${replayed} offline log${replayed === 1 ? "" : "s"}`, durationMs: 4000 });
        }
        if (dropped > 0) {
          show({ title: `Couldn't sync ${dropped} item${dropped === 1 ? "" : "s"}`, durationMs: 4000, variant: "error" });
        }
      });
    };
    runReplay();
    const onVisible = () => {
      if (document.visibilityState === "visible") runReplay();
    };
    window.addEventListener("online", runReplay);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("online", runReplay);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [show]);

  return (
    <>
      {children}
      {!hidden && (
        <FloatingNav
          onMicTap={() => setVoiceOpen(true)}
          onPlusTap={() => {
            setLogMounted(true);
            setLogOpen(true);
          }}
        />
      )}
      {!hidden && logMounted && (
        <Suspense fallback={null}>
          <LogSheet open={logOpen} onClose={() => setLogOpen(false)} date={selectedDate} />
        </Suspense>
      )}
      {!hidden && voiceOpen && (
        <Suspense fallback={null}>
          <VoiceSheet
            open={voiceOpen}
            onClose={() => setVoiceOpen(false)}
            onMealLogged={handleMealLogged}
            selectedDate={selectedDate}
          />
        </Suspense>
      )}
    </>
  );
}
