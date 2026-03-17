"use client";

import { useState, useEffect } from "react";
import type { MoodScore, MoodTag } from "@/lib/wellness";

const MOOD_EMOJIS: { score: MoodScore; emoji: string; label: string }[] = [
  { score: "1", emoji: "😣", label: "Awful" },
  { score: "2", emoji: "😔", label: "Bad" },
  { score: "3", emoji: "😐", label: "Okay" },
  { score: "4", emoji: "🙂", label: "Good" },
  { score: "5", emoji: "😊", label: "Great" },
];

const MOOD_TAGS: MoodTag[] = [
  "Anxious", "Energetic", "Calm", "Foggy", "Irritable", "Happy", "Tired", "Focused",
];

const DURATIONS = [5, 10, 15, 20, 30];

interface WellnessData {
  entry: {
    moodScore: MoodScore | "";
    moodTags: MoodTag[];
    journalEntry: string;
    journalPrompt: string;
    meditationDone: boolean;
    meditationDuration: number;
    cyclePhase: string;
  } | null;
  streaks: { journalStreak: number; meditationStreak: number };
  prompt: string;
}

export default function WellnessPage() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [streaks, setStreaks] = useState({ journalStreak: 0, meditationStreak: 0 });
  const [cyclePhase, setCyclePhase] = useState("");

  // Form state
  const [moodScore, setMoodScore] = useState<MoodScore | "">("");
  const [moodTags, setMoodTags] = useState<MoodTag[]>([]);
  const [journalPrompt, setJournalPrompt] = useState("");
  const [journalEntry, setJournalEntry] = useState("");
  const [meditationDone, setMeditationDone] = useState(false);
  const [meditationDuration, setMeditationDuration] = useState(10);

  useEffect(() => {
    Promise.all([
      fetch("/api/wellness").then((r) => r.json()),
      fetch("/api/cycle").then((r) => r.json()).catch(() => null),
    ])
      .then(([wellnessData, cycleData]: [WellnessData, { status?: { currentPhase: string } } | null]) => {
        if (wellnessData.entry) {
          setMoodScore(wellnessData.entry.moodScore || "");
          setMoodTags(wellnessData.entry.moodTags || []);
          setJournalEntry(wellnessData.entry.journalEntry || "");
          setJournalPrompt(wellnessData.entry.journalPrompt || wellnessData.prompt);
          setMeditationDone(wellnessData.entry.meditationDone || false);
          setMeditationDuration(wellnessData.entry.meditationDuration || 10);
        } else {
          setJournalPrompt(wellnessData.prompt);
        }
        setStreaks(wellnessData.streaks);

        if (cycleData?.status?.currentPhase) {
          setCyclePhase(cycleData.status.currentPhase);
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const toggleTag = (tag: MoodTag) => {
    setMoodTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
    setSaved(false);
  };

  const handleSave = async () => {
    setSaving(true);
    setSaved(false);
    try {
      await fetch("/api/wellness", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          moodScore: moodScore || undefined,
          moodTags,
          journalEntry,
          journalPrompt,
          meditationDone,
          meditationDuration: meditationDone ? meditationDuration : 0,
          cyclePhase: cyclePhase || undefined,
        }),
      });
      setSaved(true);
    } catch {
      // silently fail
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <main className="px-5 pb-28">
        <header className="px-6 pt-14 pb-2">
          <p className="text-text-subtle text-xs uppercase tracking-widest">Wellness</p>
          <h1 className="font-display text-3xl font-bold mt-1 tracking-tight">Check In</h1>
        </header>
        <div className="flex items-center justify-center h-64">
          <div className="w-6 h-6 border-2 border-text-primary border-t-transparent rounded-full animate-spin" />
        </div>
      </main>
    );
  }

  return (
    <main className="px-5 pb-28">
      <header className="px-6 pt-14 pb-2">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-text-subtle text-xs uppercase tracking-widest">Wellness</p>
            <h1 className="font-display text-3xl font-bold mt-1 tracking-tight">Check In</h1>
          </div>
          {cyclePhase && (
            <span className="px-3 py-1 rounded-full text-xs font-semibold bg-surface text-text-secondary">
              {cyclePhase}
            </span>
          )}
        </div>
      </header>

      <div className="space-y-4 mt-4">
        {/* Streaks */}
        <div className="flex gap-3">
          <div className="flex-1 bg-surface rounded-2xl p-4 text-center">
            <p className="text-text-subtle text-[10px] uppercase tracking-widest">Journal Streak</p>
            <p className="font-display text-2xl font-bold mt-1">{streaks.journalStreak}</p>
            <p className="text-text-subtle text-xs">days</p>
          </div>
          <div className="flex-1 bg-surface rounded-2xl p-4 text-center">
            <p className="text-text-subtle text-[10px] uppercase tracking-widest">Meditation Streak</p>
            <p className="font-display text-2xl font-bold mt-1">{streaks.meditationStreak}</p>
            <p className="text-text-subtle text-xs">days</p>
          </div>
        </div>

        {/* Mood Check-in */}
        <div className="bg-surface rounded-2xl p-5">
          <h2 className="text-xs text-text-subtle uppercase tracking-widest mb-4">How are you feeling?</h2>
          <div className="flex justify-between">
            {MOOD_EMOJIS.map(({ score, emoji, label }) => (
              <button
                key={score}
                onClick={() => { setMoodScore(score); setSaved(false); }}
                className={`flex flex-col items-center gap-1 p-2 rounded-xl transition-all ${
                  moodScore === score
                    ? "bg-white shadow-sm scale-110"
                    : "opacity-60 hover:opacity-100"
                }`}
              >
                <span className="text-2xl">{emoji}</span>
                <span className="text-[10px] text-text-subtle">{label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Mood Tags */}
        <div className="bg-surface rounded-2xl p-5">
          <h2 className="text-xs text-text-subtle uppercase tracking-widest mb-3">What describes your mood?</h2>
          <div className="flex flex-wrap gap-2">
            {MOOD_TAGS.map((tag) => (
              <button
                key={tag}
                onClick={() => toggleTag(tag)}
                className={`px-3 py-1.5 rounded-full text-sm transition-all ${
                  moodTags.includes(tag)
                    ? "bg-text-primary text-white"
                    : "bg-white text-text-secondary"
                }`}
              >
                {tag}
              </button>
            ))}
          </div>
        </div>

        {/* Journal */}
        <div className="bg-surface rounded-2xl p-5">
          <h2 className="text-xs text-text-subtle uppercase tracking-widest mb-2">Journal</h2>
          <p className="text-sm text-text-secondary font-medium mb-3 italic">{journalPrompt}</p>
          <textarea
            value={journalEntry}
            onChange={(e) => { setJournalEntry(e.target.value); setSaved(false); }}
            placeholder="Write freely..."
            rows={4}
            className="w-full bg-white rounded-xl p-3 text-sm text-text-primary placeholder:text-text-subtle/50 resize-none focus:outline-none focus:ring-1 focus:ring-border"
          />
        </div>

        {/* Meditation */}
        <div className="bg-surface rounded-2xl p-5">
          <h2 className="text-xs text-text-subtle uppercase tracking-widest mb-3">Meditation</h2>
          <div className="flex items-center justify-between mb-3">
            <span className="text-sm text-text-secondary">Completed today?</span>
            <button
              onClick={() => { setMeditationDone(!meditationDone); setSaved(false); }}
              className={`w-12 h-7 rounded-full transition-all relative ${
                meditationDone ? "bg-status-green" : "bg-border"
              }`}
            >
              <div
                className={`w-5 h-5 bg-white rounded-full absolute top-1 transition-all shadow-sm ${
                  meditationDone ? "left-6" : "left-1"
                }`}
              />
            </button>
          </div>
          {meditationDone && (
            <div>
              <p className="text-xs text-text-subtle mb-2">Duration</p>
              <div className="flex gap-2">
                {DURATIONS.map((d) => (
                  <button
                    key={d}
                    onClick={() => { setMeditationDuration(d); setSaved(false); }}
                    className={`flex-1 py-2 rounded-xl text-sm font-medium transition-all ${
                      meditationDuration === d
                        ? "bg-text-primary text-white"
                        : "bg-white text-text-secondary"
                    }`}
                  >
                    {d}m
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Save Button */}
        <button
          onClick={handleSave}
          disabled={saving}
          className={`w-full py-4 rounded-2xl font-semibold text-sm transition-all active:scale-[0.98] ${
            saved
              ? "bg-status-green text-white"
              : "bg-text-primary text-white disabled:opacity-50"
          }`}
        >
          {saving ? "Saving..." : saved ? "Saved" : "Save Check-in"}
        </button>
      </div>
    </main>
  );
}
