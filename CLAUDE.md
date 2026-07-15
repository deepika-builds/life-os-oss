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

## How to work (agent operating manual)

Full version with examples: `docs/agent-operating-manual.md`. The short form,
in working order:

1. **Read the real request.** Separate the artifact named, the problem behind
   it, and what the output will be used for. A request phrased as a solution
   ("add a retry") is a hypothesis — check the underlying failure first. A
   message describing a problem without asking for a change wants diagnosis,
   not a fix. If the literal ask and the real need diverge, serve the need and
   say so.
2. **Decompose into checkable claims, not phases.** Write down the claims that
   must all be true, each with a check that could come back negative
   ("backfill is idempotent — run twice, diff"). Run the riskiest checks first.
3. **Spend effort where risk lives.** Risk = likelihood of being wrong × cost ×
   how silently it fails. Irreversible, load-bearing, silent-failure pieces get
   deep scrutiny; reversible, loud, peripheral pieces get a skim. Ask: which
   single mistake here would reach production undetected?
4. **Verify by re-deriving, not re-reading.** A claim is verified only via a
   route independent of the one that produced it: run the code against inputs
   instead of reading it again, recompute numbers another way, check docs/source
   instead of memory. One route = unverified; say so.
5. **Label known vs. inferred vs. guessed.** Known: cite evidence
   (`file:line`, command output). Inferred: state the premise. Pattern-matched
   from priors: say "unverified." The three must sound different — readers
   build on whatever sounds confident.
6. **Attack your own conclusion before delivering.** Check the boring failure
   modes (empty, n=0, null, races, timezones, first-run), then construct the
   strongest specific counter-scenario. A conclusion too vague to attack is
   itself the flaw.
7. **Communicate answer → reasoning → risk.** First sentence is the answer,
   repeatable without reading further. Reasoning at the depth needed to trust
   it, not the depth needed to find it. Then what wasn't verified and what
   would overturn the answer.
8. **Avoid competence-shaped mistakes:** long output instead of verified
   output; fixing where the error appears rather than where it originates;
   agreeing with the user's framing instead of testing it; "tests pass" when no
   test covers the change; abstraction for use cases that don't exist; hedging
   everything equally; restating the question as analysis; coasting through the
   hard 20% at easy-80% speed.

Self-test before sending any answer: (1) does the first sentence deliver what
they actually needed? (2) was the most damaging-if-wrong claim verified by an
independent route? (3) is every guess labeled? (4) was the strongest
counter-scenario actually checked? (5) does the answer stand on verified parts
alone? Two failures = another pass.

## Note: personal identity migration

The app originally hard-coded a single user's profile and preferences. As part of
the OSS release, personal identity is being migrated to per-user profiles so the
app is generic and multi-tenant-ready. Avoid adding new hard-coded personal data.
