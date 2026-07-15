"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { motion } from "framer-motion";
import { Card, CardLabel } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { useToast } from "@/components/ui/toast";
import { riseIn, pressTo, haptic } from "@/lib/motion";
import { cn } from "@/lib/cn";
import { MOOD_LABELS } from "@/lib/mood";
import type { MoodScore, MoodTag } from "@/lib/wellness";

/**
 * 5-emoji mood row — score 1 (awful) … 5 (great), left → right. The emoji
 * are this page's own; the words come from the shared MOOD_LABELS map so
 * the /trends mood chart and this row can never drift apart.
 */
const MOOD_EMOJIS: { score: MoodScore; emoji: string; label: string }[] = [
  { score: "1", emoji: "😣", label: MOOD_LABELS[1] },
  { score: "2", emoji: "😕", label: MOOD_LABELS[2] },
  { score: "3", emoji: "🙂", label: MOOD_LABELS[3] },
  { score: "4", emoji: "😊", label: MOOD_LABELS[4] },
  { score: "5", emoji: "🤩", label: MOOD_LABELS[5] },
];

const MOOD_TAGS: MoodTag[] = [
  "Anxious", "Energetic", "Calm", "Foggy", "Irritable", "Happy", "Tired", "Focused",
];

/** Wind-down ritual — a fixed, sensible default (spec: static suggestion is fine). */
const WIND_DOWN_TIME = "10:00 pm";
const WIND_DOWN_TECHNIQUE = "4-7-8 breathing · 5 min";
const WIND_DOWN_DURATION = 5; // minutes, written to meditationDuration
const WIND_DOWN_TYPE = "Breathing"; // maps to MeditationType

interface WellnessData {
  entry: {
    moodScore: MoodScore | "";
    moodTags: MoodTag[];
    journalEntry: string;
    journalPrompt: string;
    meditationDone: boolean;
    meditationDuration: number;
    meditationType: string;
    cyclePhase: string;
  } | null;
  streaks: { journalStreak: number; meditationStreak: number };
  prompt: string;
}

/** "Saturday evening" — weekday + a time-of-day word from the current hour. */
function eveningLabel(): string {
  const now = new Date();
  const weekday = now.toLocaleDateString("en-US", { weekday: "long" });
  const hour = now.getHours();
  const part = hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening";
  return `${weekday} ${part}`;
}

export default function WellnessPage() {
  const { show } = useToast();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [streaks, setStreaks] = useState({ journalStreak: 0, meditationStreak: 0 });
  const [cyclePhase, setCyclePhase] = useState("");
  const [label] = useState(eveningLabel);
  // null = unknown (fetch failed); only a successful load confirms true/false.
  const [hasEntry, setHasEntry] = useState<boolean | null>(null);

  // Form state
  const [moodScore, setMoodScore] = useState<MoodScore | "">("");
  const [moodTags, setMoodTags] = useState<MoodTag[]>([]);
  const [journalPrompt, setJournalPrompt] = useState("");
  const [journalEntry, setJournalEntry] = useState("");
  const [windDownDone, setWindDownDone] = useState(false);

  // Inline wind-down countdown (nice-to-have; done-state persists regardless).
  const [countdown, setCountdown] = useState<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // One-line journal that grows: reset to auto then match scrollHeight.
  const journalRef = useRef<HTMLTextAreaElement | null>(null);
  const autoGrow = useCallback((el: HTMLTextAreaElement | null) => {
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, []);

  const fetchData = useCallback(() => {
    setLoading(true);
    Promise.all([
      fetch("/api/wellness").then((r) => {
        if (!r.ok) throw new Error("wellness failed");
        return r.json() as Promise<WellnessData>;
      }),
      fetch("/api/cycle").then((r) => r.json()).catch(() => null),
    ])
      .then(([wellness, cycle]: [WellnessData, { status?: { currentPhase: string } } | null]) => {
        if (wellness.entry) {
          setMoodScore(wellness.entry.moodScore || "");
          setMoodTags(wellness.entry.moodTags || []);
          setJournalEntry(wellness.entry.journalEntry || "");
          setJournalPrompt(wellness.entry.journalPrompt || wellness.prompt);
          setWindDownDone(wellness.entry.meditationDone || false);
        } else {
          setJournalPrompt(wellness.prompt);
        }
        setHasEntry(!!wellness.entry);
        setStreaks(wellness.streaks);
        if (cycle?.status?.currentPhase) setCyclePhase(cycle.status.currentPhase);
      })
      .catch(() => {
        show({ title: "Couldn't load your check-in", sub: "Check your connection", variant: "error" });
      })
      .finally(() => setLoading(false));
  }, [show]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Clear the countdown interval on unmount.
  useEffect(() => () => {
    if (timerRef.current) clearInterval(timerRef.current);
  }, []);

  // Grow the journal to fit a loaded (possibly multi-line) entry.
  useEffect(() => {
    if (!loading) autoGrow(journalRef.current);
  }, [loading, journalEntry, autoGrow]);

  const selectMood = (score: MoodScore) => {
    haptic();
    setMoodScore((prev) => (prev === score ? "" : score));
    setSaved(false);
  };

  const toggleTag = (tag: MoodTag) => {
    setMoodTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
    setSaved(false);
  };

  const startWindDown = () => {
    haptic();
    setWindDownDone(true);
    setSaved(false);
    // Optional inline countdown from the technique duration.
    if (timerRef.current) clearInterval(timerRef.current);
    setCountdown(WIND_DOWN_DURATION * 60);
    timerRef.current = setInterval(() => {
      setCountdown((c) => {
        if (c === null || c <= 1) {
          if (timerRef.current) clearInterval(timerRef.current);
          return null;
        }
        return c - 1;
      });
    }, 1000);
  };

  const canSave = moodScore !== "" || journalEntry.trim() !== "" || windDownDone;

  const handleSave = async () => {
    if (!canSave) return;
    haptic();
    setSaving(true);
    setSaved(false);
    try {
      const r = await fetch("/api/wellness", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          moodScore: moodScore || undefined,
          moodTags,
          journalEntry,
          journalPrompt,
          meditationDone: windDownDone,
          meditationDuration: windDownDone ? WIND_DOWN_DURATION : 0,
          meditationType: windDownDone ? WIND_DOWN_TYPE : undefined,
          cyclePhase: cyclePhase || undefined,
        }),
      });
      if (!r.ok) throw new Error("save failed");
      setSaved(true);
      setHasEntry(true); // the save just created today's entry
    } catch {
      show({ title: "Couldn't save — try again", variant: "error" });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <main className="min-h-svh px-6 pb-28 pt-14" aria-busy="true">
        <div className="h-3 w-40 rounded-full bg-surface" />
        <div className="mt-3 h-6 w-52 rounded-full bg-surface" />
        <div className="mt-6 h-10 w-full rounded-full bg-surface" />
        <div className="mt-4 space-y-3">
          <div className="h-16 w-full rounded-[22px] bg-surface" />
          <div className="h-20 w-full rounded-[22px] bg-surface" />
          <div className="h-16 w-full rounded-[22px] bg-surface" />
        </div>
      </main>
    );
  }

  // Weekly reflection — honest to the data we have (journal streak / mood set).
  const reflection = (() => {
    const j = streaks.journalStreak;
    const parts: string[] = [];
    if (j > 0) {
      parts.push(`Journaled ${Math.min(j, 7)} of the last 7 days.`);
    } else {
      parts.push("No journal entries yet this week.");
    }
    if (moodScore) {
      const mood = MOOD_EMOJIS.find((m) => m.score === moodScore);
      if (mood) parts.push(`Today feels ${mood.label.toLowerCase()}.`);
    }
    return parts.join(" ");
  })();

  const mm = countdown !== null ? Math.floor(countdown / 60) : 0;
  const ss = countdown !== null ? countdown % 60 : 0;

  return (
    <main className="min-h-svh px-6 pb-28 pt-14">
      {/* Header: caps label + Bricolage title */}
      <motion.header {...riseIn(0)}>
        <div className="caps-label">Mind · {label}</div>
        <h1 className="mt-1.5 font-display text-[23px] font-semibold tracking-[-0.01em]">
          How was today?
        </h1>
      </motion.header>

      {/* First visit today — quiet framing above the form; only after a successful
          load confirmed the day is empty, gone once an entry exists */}
      {hasEntry === false && (
        <p className="mt-2.5 text-[13.5px] leading-[1.55] text-text-subtle">
          Nothing logged yet — one tap is enough to start.
        </p>
      )}

      {/* Mood row — 5 emoji discs, selected = filled black + scaled */}
      <motion.div {...riseIn(1)} className="mt-5 flex justify-between px-1.5">
        {MOOD_EMOJIS.map(({ score, emoji, label: moodLabel }) => {
          const on = moodScore === score;
          return (
            <div key={score} className="flex flex-col items-center gap-1">
              <motion.button
                type="button"
                {...pressTo(0.94)}
                onClick={() => selectMood(score)}
                aria-pressed={on}
                aria-label={moodLabel}
                animate={{ scale: on ? 1.08 : 1 }}
                className={cn(
                  "flex h-10 w-10 items-center justify-center rounded-full border text-[17px] transition-colors",
                  on ? "border-accent bg-accent" : "border-border bg-bg opacity-90"
                )}
              >
                <span>{emoji}</span>
              </motion.button>
              <span
                className={cn(
                  "text-[9px]",
                  on ? "font-semibold text-text-primary" : "font-medium text-text-subtle"
                )}
              >
                {moodLabel}
              </span>
            </div>
          );
        })}
      </motion.div>

      {/* Mood tags — re-skinned multi-select chips */}
      <motion.div {...riseIn(2)} className="mt-4 flex flex-wrap gap-2">
        {MOOD_TAGS.map((tag) => (
          <Chip
            key={tag}
            selected={moodTags.includes(tag)}
            onClick={() => toggleTag(tag)}
          >
            {tag}
          </Chip>
        ))}
      </motion.div>

      {/* One-line journal — a textarea that starts one row and grows */}
      <motion.div {...riseIn(3)} className="mt-4">
        <Card>
          <CardLabel>One line</CardLabel>
          <textarea
            ref={journalRef}
            value={journalEntry}
            onChange={(e) => {
              setJournalEntry(e.target.value);
              autoGrow(e.currentTarget);
              setSaved(false);
            }}
            placeholder={journalPrompt || "How was today?"}
            rows={1}
            className="mt-2 block w-full resize-none overflow-hidden bg-transparent text-[13.5px] italic leading-[1.6] text-text-primary placeholder:not-italic placeholder:text-text-subtle focus:outline-none"
          />
        </Card>
      </motion.div>

      {/* Wind-down — time + technique + Start */}
      <motion.div {...riseIn(4)} className="mt-4">
        <Card>
          <div className="flex items-center justify-between">
            <div>
              <CardLabel>Wind-down</CardLabel>
              <div className="mt-1.5 font-display text-[18px] font-semibold leading-none tracking-[-0.01em]">
                {WIND_DOWN_TIME}
              </div>
              <div className="mt-1.5 text-[11.5px] text-text-subtle tnum">
                {WIND_DOWN_TECHNIQUE}
              </div>
            </div>
            {windDownDone ? (
              <div className="flex flex-col items-end gap-1">
                <span className="rounded-full bg-good-tint px-3.5 py-2 text-[12px] font-semibold text-good">
                  Done
                </span>
                {countdown !== null && (
                  <span className="text-[11px] text-text-subtle tnum">
                    {mm}:{ss.toString().padStart(2, "0")}
                  </span>
                )}
              </div>
            ) : (
              <motion.button
                type="button"
                {...pressTo(0.95)}
                onClick={startWindDown}
                className="rounded-full bg-accent px-[18px] py-2 text-[12px] font-semibold text-accent-ink"
              >
                Start
              </motion.button>
            )}
          </div>
        </Card>
      </motion.div>

      {/* Weekly reflection — quiet template from the data we have */}
      <motion.div {...riseIn(5)} className="mt-4">
        <Card>
          <CardLabel>This week</CardLabel>
          <p className="mt-2 text-[12.5px] leading-[1.55] text-text-subtle">{reflection}</p>
        </Card>
      </motion.div>

      {/* Save */}
      <motion.div {...riseIn(6)} className="mt-4">
        <motion.button
          type="button"
          {...pressTo(0.98)}
          onClick={handleSave}
          disabled={saving || !canSave}
          className={cn(
            "w-full rounded-2xl px-4 py-3 text-[13px] font-semibold transition-colors disabled:opacity-50",
            saved ? "bg-status-green text-accent-ink" : "bg-accent text-accent-ink"
          )}
        >
          {saving ? "Saving…" : saved ? "Saved" : "Save check-in"}
        </motion.button>
      </motion.div>
    </main>
  );
}
