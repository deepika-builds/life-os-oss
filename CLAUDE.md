# Life-OS — Agent Guide

Life-OS is a voice- and photo-driven personal health and nutrition tracker.
Users log meals by speaking or by photographing a plate; the app estimates
nutrition and also tracks cycle, wellness, skincare, and fitness. It ships as an
installable PWA and is being prepared for an open-source (MIT) release.

The same codebase runs in two modes, selected by environment variables:

- **Self-host (single-tenant)** — Notion backend, your own LLM keys. No Supabase
  or Razorpay needed.
- **Hosted (multi-tenant SaaS)** — enabled when Supabase + `RAZORPAY_*` env is
  set; per-user accounts and billing.

## Stack

- Next.js 16 (App Router) + React 19 + TypeScript
- Tailwind CSS; PWA via `@ducanh2912/next-pwa`
- Charts: Recharts. Animation: Framer Motion.
- Data layer: Notion (`lib/notion.ts`) today; a Supabase adapter is being added.
- LLMs: OpenAI Realtime + Google Gemini Live (voice), Anthropic Claude
  (vision/analysis).
- Rate limiting: Upstash Redis (optional, for serverless).
- Tests: Vitest.

## Key directories

- `app/` — App Router pages (dashboard, `log-food/`, `cycle/`, `wellness/`,
  `skincare/`, `fitness/`, `health-profile/`).
- `app/api/` — route handlers (`nutrition/`, `voice/`, `foods/`, `cycle/`,
  `wellness/`, `skincare/`, `fitness/`, `health-profile/`, `health/`, `memory/`).
- `lib/` — data access + domain logic. `notion.ts` (food library, nutrition
  logs, health profile), `cycle.ts`, `wellness.ts`, `skincare.ts`, `fitness.ts`,
  `claude.ts`/`search.ts` (LLM analysis), `types.ts`, and the `storage/` seam.
- `components/` — shared React components (forms, rings, voice sheets, etc.).
- `server/` — local Gemini voice proxy used in dev.
- `__tests__/` — Vitest tests (`lib/` and `api/`).
- `docs/` — setup and integration guides. `docs/superpowers/` is internal and
  gitignored; not part of the public surface.

## Running

```bash
npm install        # .npmrc sets legacy-peer-deps=true (mem0ai vs anthropic sdk)
npm run dev        # Next.js dev server + local Gemini voice proxy
npm test           # Vitest, runs under TZ=UTC for deterministic dates
npm run build      # production build
npm run lint       # ESLint
```

## Data layer

All user data flows through the `lib/*` feature modules, which currently talk to
Notion. `lib/storage/index.ts` defines the `StorageAdapter` interface — the seam
that lets a Supabase (hosted) or SQLite (self-host) backend be dropped in without
changing callers. Route handlers stay thin; data and domain logic live in `lib/`.

## Conventions and shared helpers

Reuse these rather than reinventing them:

- `lib/error-response.ts` — `safeMessage(err, fallback)` returns a generic
  message in production so provider errors don't leak.
- `lib/date.ts` — `localDateString()` for timezone-aware date strings.
- `lib/cache.ts` — `cacheGet` / `cacheSet` / `cacheInvalidate`.

Secrets live only in environment variables (see `.env.example`), never in code.

## Note: personal identity migration

The app originally hard-coded a single user's profile and preferences. As part of
the OSS release, personal identity is being migrated to per-user profiles so the
app is generic and multi-tenant-ready. Avoid adding new hard-coded personal data.
