"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/ui/toast";
import { useTheme } from "@/components/theme-provider";
import { Section, Group, SettingRow, ToggleRow, ChipRow, TextRow } from "@/components/profile/rows";
import { EditTile } from "@/components/profile/edit-tile";
import { RemindersRow } from "@/components/profile/reminders-row";
import { riseIn, haptic, HAPTICS_STORAGE_KEY, HAPTICS_OFF } from "@/lib/motion";
import { MOTION_STORAGE_KEY, setReduceMotion } from "@/lib/prefs";
import { formatWeight, formatHeight } from "@/lib/units";
import { formatCount, initials } from "@/lib/format";
import { deriveUserPrefs, dietSummary } from "@/lib/user-profile";
import type { HealthProfile } from "@/lib/types";
import type { ThemeSetting } from "@/lib/theme-core";

type Backend = "notion" | "supabase";
type Provider = "gemini" | "openai";

const DIET_PATTERNS = ["Omnivore", "Vegetarian", "Vegetarian + eggs", "Vegan", "Pescatarian"];
const VOICE_KEY = "voiceProvider";

/** "a, b, c" ⇄ ["a","b","c"] for the cuisines/avoid comma inputs. */
const splitList = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

export default function ProfilePage() {
  const router = useRouter();
  const { show } = useToast();
  const { setting, setSetting } = useTheme();

  const [profile, setProfile] = useState<HealthProfile | null>(null);
  const [backend, setBackend] = useState<Backend | null>(null);
  const [loading, setLoading] = useState(true);
  const [signingOut, setSigningOut] = useState(false);

  // Text drafts (committed on blur), seeded when the profile loads.
  const [nameDraft, setNameDraft] = useState("");
  const [cuisinesDraft, setCuisinesDraft] = useState("");
  const [avoidDraft, setAvoidDraft] = useState("");

  // Client prefs — read on mount (mount-gated so SSR/first paint don't mismatch).
  const [mounted, setMounted] = useState(false);
  const [hapticsOn, setHapticsOn] = useState(true);
  const [reduceMotionOn, setReduceMotionOn] = useState(false);
  const [voice, setVoice] = useState<Provider>("gemini");

  useEffect(() => {
    setMounted(true);
    try {
      setHapticsOn(localStorage.getItem(HAPTICS_STORAGE_KEY) !== HAPTICS_OFF);
      setReduceMotionOn(localStorage.getItem(MOTION_STORAGE_KEY) === "on");
      const v = localStorage.getItem(VOICE_KEY);
      if (v === "gemini" || v === "openai") setVoice(v);
    } catch {
      /* storage blocked — keep defaults */
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetch("/api/health-profile").then((r) => (r.ok ? (r.json() as Promise<HealthProfile>) : null)),
      fetch("/api/storage-mode").then((r) => (r.ok ? (r.json() as Promise<{ backend: Backend }>) : null)),
    ])
      .then(([p, mode]) => {
        if (cancelled) return;
        if (p) {
          setProfile(p);
          setNameDraft(p.name ?? "");
          setCuisinesDraft((p.cuisines ?? []).join(", "));
          setAvoidDraft((p.avoidFoods ?? []).join(", "));
        }
        if (mode) setBackend(mode.backend);
      })
      .catch(() => {
        if (!cancelled) show({ title: "Couldn't load your profile", variant: "error" });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [show]);

  /** Optimistic PATCH of profile fields with a subtle confirmation. */
  async function save(patch: Partial<HealthProfile>) {
    setProfile((p) => (p ? { ...p, ...patch } : p));
    try {
      const r = await fetch("/api/health-profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (!r.ok) throw new Error("save failed");
      show({ title: "Saved", durationMs: 1400 });
    } catch {
      show({ title: "Couldn't save — try again", variant: "error" });
      // Resync from the server so the UI doesn't drift from persisted state.
      fetch("/api/health-profile")
        .then((res) => (res.ok ? (res.json() as Promise<HealthProfile>) : null))
        .then((p) => p && setProfile(p))
        .catch(() => {});
    }
  }

  /**
   * Weight tile's onCommit. Unlike `save`, the server owns the write (POST
   * /api/weight upserts today's entry AND patches profile.weight) and
   * doesn't echo the updated profile back — so this always resyncs from
   * /api/health-profile after, success or failure, instead of `save`'s
   * trust-the-optimistic-patch-on-success shape. Confirmation reuses the
   * same toast mechanism as `save`; an unconfigured weight store still 200s
   * (profile keeps working) but gets its own copy naming the gap.
   */
  async function saveWeight(n: number) {
    setProfile((p) => (p ? { ...p, weight: n } : p));
    try {
      const r = await fetch("/api/weight", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ weightKg: n }),
      });
      if (!r.ok) throw new Error("save failed");
      const { configured } = (await r.json()) as { configured: boolean };
      show({
        title: configured ? "Saved" : "Weight saved — add the Weight Log database to track history",
        durationMs: 1400,
      });
    } catch {
      show({ title: "Couldn't save — try again", variant: "error" });
    } finally {
      fetch("/api/health-profile")
        .then((res) => (res.ok ? (res.json() as Promise<HealthProfile>) : null))
        .then((p) => p && setProfile(p))
        .catch(() => {});
    }
  }

  const toggleHaptics = (on: boolean) => {
    setHapticsOn(on);
    try {
      if (on) localStorage.removeItem(HAPTICS_STORAGE_KEY);
      else localStorage.setItem(HAPTICS_STORAGE_KEY, HAPTICS_OFF);
    } catch {
      /* ignore */
    }
    if (on) haptic();
  };

  const toggleReduceMotion = (on: boolean) => {
    setReduceMotionOn(on);
    setReduceMotion(on);
  };

  const pickVoice = (p: Provider) => {
    setVoice(p);
    try {
      localStorage.setItem(VOICE_KEY, p);
    } catch {
      /* ignore */
    }
    haptic();
  };

  const pickTheme = (s: ThemeSetting) => {
    haptic();
    setSetting(s);
  };

  async function signOut() {
    setSigningOut(true);
    haptic();
    try {
      await fetch("/api/auth/signout", { method: "POST" });
    } catch {
      /* navigate regardless — the client leaves the authed surface */
    }
    router.push("/login");
  }

  const units = profile?.units ?? "metric";
  const derived = deriveUserPrefs(profile);
  const coachDiet = dietSummary(derived);

  if (loading) {
    return (
      <main className="min-h-svh px-6 pb-28 pt-14" aria-busy="true" role="status">
        <span className="sr-only">Loading your profile</span>
        <div className="h-3 w-20 rounded bg-surface" />
        <div className="mt-4 h-7 w-32 rounded bg-surface" />
        <div className="mt-6 h-[84px] rounded-[20px] border border-border bg-surface/40" />
        <div className="mt-6 grid grid-cols-3 gap-2">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-16 rounded-2xl border border-border bg-surface/40" />
          ))}
        </div>
        <div className="mt-6 h-40 rounded-[20px] border border-border bg-surface/40" />
      </main>
    );
  }

  return (
    <main className="min-h-svh px-6 pb-28 pt-14">
      <motion.header {...riseIn(0)} className="flex items-center justify-between">
        <Link href="/" className="text-[13px] text-text-subtle">
          &larr; Today
        </Link>
      </motion.header>
      <motion.h1 {...riseIn(0)} className="mt-4 font-display text-[26px] font-bold tracking-[-0.02em]">
        Profile
      </motion.h1>

      {/* ── Identity ─────────────────────────────────────────── */}
      {profile ? (
        <>
          <Section label="Identity">
            <div className="flex items-center gap-3.5 rounded-[20px] border border-border p-4">
              <div className="flex h-[52px] w-[52px] flex-none items-center justify-center rounded-full bg-accent font-display text-[16px] font-bold text-accent-ink">
                {initials(profile.name) ?? (
                  <svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <circle cx="12" cy="8" r="3.5" />
                    <path d="M5.5 20a6.5 6.5 0 0 1 13 0" />
                  </svg>
                )}
              </div>
              <input
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                onBlur={() => {
                  const next = nameDraft.trim();
                  if (next !== (profile.name ?? "")) save({ name: next });
                }}
                placeholder="Your name"
                aria-label="Name"
                className="min-w-0 flex-1 bg-transparent font-display text-[18px] font-bold outline-none placeholder:text-text-subtle"
              />
            </div>
          </Section>

          {/* ── Vitals ─────────────────────────────────────────── */}
          <Section label="Vitals">
            <div className="grid grid-cols-3 gap-2">
              <EditTile
                label="Age"
                display={profile.age > 0 ? String(profile.age) : "—"}
                raw={profile.age}
                unit="yr"
                onCommit={(n) => save({ age: n })}
              />
              <EditTile
                label="Height"
                display={profile.height > 0 ? formatHeight(profile.height, units) : "—"}
                raw={profile.height}
                unit="cm"
                onCommit={(n) => save({ height: n })}
              />
              <EditTile
                label="Weight"
                display={profile.weight > 0 ? formatWeight(profile.weight, units) : "—"}
                raw={profile.weight}
                unit="kg"
                step={0.1}
                onCommit={(n) => saveWeight(n)}
              />
            </div>
          </Section>

          {/* ── Health ─────────────────────────────────────────── */}
          <Section label="Health">
            <Group>
              <ChipRow
                label="Dietary pattern"
                stack
                options={DIET_PATTERNS.map((d) => ({ value: d, label: d }))}
                value={profile.dietPattern}
                onChange={(d) => save({ dietPattern: d })}
              />
              <div className="grid grid-cols-2 gap-2 p-3">
                <EditTile
                  label="Calories"
                  display={profile.calorieTarget > 0 ? formatCount(profile.calorieTarget) : "—"}
                  raw={profile.calorieTarget}
                  unit="kcal"
                  step={10}
                  onCommit={(n) => save({ calorieTarget: n })}
                />
                <EditTile
                  label="Protein"
                  display={profile.proteinTarget > 0 ? String(profile.proteinTarget) : "—"}
                  raw={profile.proteinTarget}
                  unit="g"
                  onCommit={(n) => save({ proteinTarget: n })}
                />
                <EditTile
                  label="Step goal"
                  display={profile.stepGoal > 0 ? formatCount(profile.stepGoal) : "—"}
                  raw={profile.stepGoal}
                  unit="steps"
                  step={500}
                  onCommit={(n) => save({ stepGoal: n })}
                />
                <EditTile
                  label="Meals / day"
                  display={profile.expectedMeals > 0 ? String(profile.expectedMeals) : "—"}
                  raw={profile.expectedMeals}
                  unit="meals"
                  onCommit={(n) => save({ expectedMeals: n })}
                />
              </div>
              <TextRow
                label="Preferred cuisines"
                value={cuisinesDraft}
                placeholder="e.g. South Indian, Continental"
                onChange={setCuisinesDraft}
                onCommit={() => {
                  const list = splitList(cuisinesDraft);
                  if (list.join("|") !== (profile.cuisines ?? []).join("|")) save({ cuisines: list });
                }}
              />
              <TextRow
                label="Avoid foods"
                value={avoidDraft}
                placeholder="e.g. mushroom, okra"
                onChange={setAvoidDraft}
                onCommit={() => {
                  const list = splitList(avoidDraft);
                  if (list.join("|") !== (profile.avoidFoods ?? []).join("|")) save({ avoidFoods: list });
                }}
              />
            </Group>
            {coachDiet && (
              <p className="mt-2 px-1 text-[11.5px] text-text-subtle">
                Voice coach sees: {coachDiet}
              </p>
            )}
          </Section>
        </>
      ) : (
        <Section label="Profile">
          <div className="rounded-[20px] border border-border p-5 text-center">
            <p className="text-[13px] font-medium">No health profile yet</p>
            <p className="mt-1.5 text-[12px] text-text-subtle">
              Connect your Health Profile database to edit identity, vitals, and targets.
            </p>
          </div>
        </Section>
      )}

      {/* ── App ──────────────────────────────────────────────── */}
      <Section label="App">
        <Group>
          <ChipRow
            label="Voice model"
            options={[
              { value: "gemini", label: "Gemini" },
              { value: "openai", label: "OpenAI" },
            ]}
            value={mounted ? voice : undefined}
            disabled={!mounted}
            onChange={pickVoice}
          />
          {profile && (
            <ChipRow
              label="Units"
              options={[
                { value: "metric", label: "Metric" },
                { value: "imperial", label: "Imperial" },
              ]}
              value={units}
              onChange={(u) => save({ units: u })}
            />
          )}
          <ChipRow
            label="Appearance"
            options={[
              { value: "system", label: "System" },
              { value: "light", label: "Light" },
              { value: "dark", label: "Dark" },
            ]}
            value={mounted ? setting : undefined}
            disabled={!mounted}
            onChange={pickTheme}
          />
          <RemindersRow />
          <ToggleRow label="Haptics" on={mounted ? hapticsOn : true} disabled={!mounted} onChange={toggleHaptics} />
          <ToggleRow
            label="Reduce motion"
            sub="Snap numbers, skip celebrations"
            on={mounted ? reduceMotionOn : false}
            disabled={!mounted}
            onChange={toggleReduceMotion}
          />
        </Group>
      </Section>

      {/* ── Data ─────────────────────────────────────────────── */}
      <Section label="Data">
        <Group>
          <SettingRow
            label="Storage"
            value={backend === "supabase" ? "Hosted · Supabase" : "Self-hosted · Notion"}
          />
          <SettingRow
            label="Export my data"
            value="JSON"
            onClick={() => {
              haptic();
              window.location.href = "/api/export";
            }}
          />
          <SettingRow label={signingOut ? "Signing out…" : "Sign out"} danger disabled={signingOut} onClick={signOut} />
        </Group>
      </Section>
    </main>
  );
}
