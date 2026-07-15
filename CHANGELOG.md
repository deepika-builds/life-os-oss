# Changelog

## redesign v2 — 2026-07-15

A full product overhaul, synced from the private development line as one
release. Highlights:

### Design & app shell
- New design language: CSS-variable tokens with first-class dark mode,
  Bricolage display type, one-spring motion contract, reduced-motion
  support throughout.
- Floating pill navigation; Today rebuilt around a 2×2 domain grid
  (Food / Move / Mind / Skin) with day-close ticks and a celebration.
- Instant logging with undo, optimistic rows, an offline queue with
  replay, and SWR-style day caching (revisited dates render instantly).
- PWA note: service worker emission requires `next build --webpack`
  (Turbopack builds silently omit sw.js).

### Food
- 3-tier food data layer: personal library → bundled food index
  (built at setup, no data committed) → LLM estimate as an always-present
  escape hatch.
- Barcode scanning (Open Food Facts) + nutrition-label photo reading
  through one Scan flow; BarcodeDetector with ZXing fallback.
- Saved meals (combos): save any logged meal group, one-tap relog.
- Copy from yesterday with honest labels, single-source meal-type
  resolution (fixes a mislabel bug).
- Food detail sheet: calories row (consumed / target / left-or-over) and
  color-coded macro progress bars; micronutrient grid.
- Meal-suggestion engine extracted to a shared module with dead-zone
  fallback for low remaining calories; suggestions surfaced in the log
  sheet; library dedupe-on-write plus a dry-run dedupe script.

### Cycle
- Backdatable period start/end; full cycle history with a month calendar,
  editable past cycles, and neighbor-aware recompute on edit/delete.
- Symptom logging with per-day date stamps going forward; honest
  frequency + timing patterns (IQR windows) as data accumulates.
- Auto-close guard: starting a new period closes a forgotten open one at
  your typical bleed length (noted as an estimate); absurd period-end
  dates are rejected with a pointer to history editing.

### Mind, Move, Skin
- Mood over time chart with real period-day bands (no modeled phases);
  mood emoji now carry text labels.
- Weight log with trend chart, goal reference line, and backdating.
- Skin progress photos: the app's first blob storage seam — Notion
  file-upload orchestration for self-host, Supabase Storage with signed
  URLs for hosted; capture, timeline, two-photo compare, staleness nudge.
- Fitness week view with 7-slot bars and workout remove/undo.

### Cross-domain
- Weekly recap: a "Your week" digest across all domains plus cycle
  context and weight delta — Sunday card on Today plus a Trends entry.
  Averages count only logged days; empty domains say so instead of
  showing zeros.
- /trends page (nutrition, weight, mood) with sparse-coverage caveats.

### Accounts & infrastructure
- Identity migration: no hardcoded personal profile anywhere — per-user
  profiles with generic defaults (name, diet pattern, cuisines, units,
  avoid-list) across all three backends.
- Profile & settings screen: vitals, targets, units, appearance, haptics,
  reduced motion, JSON export, sign-out.
- Voice: provider-agnostic tool schema (Gemini Live / OpenAI Realtime),
  mic preflight, review-card confirmation with undo for voice logging.
- Optional reminders (web push + cron nudges) — self-host setup guide
  included, off by default.
- Supabase migrations 0003–0008 (profile fields, push subscriptions,
  weight, saved meals, symptom log, skin photos + private storage bucket
  with per-user RLS).
- Rate-limit categories incl. photo uploads; pre-parse body-size guard;
  user-scoped response caching.
- Test suite: 820 tests (Vitest, TZ=UTC).
