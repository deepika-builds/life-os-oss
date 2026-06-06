# Life-OS

A voice- and photo-driven personal health and nutrition tracker. Talk to it or
snap a photo of your plate, and Life-OS logs your meals, estimates nutrition,
and keeps track of your cycle, wellness, skincare, and fitness — all in one
private, self-hostable app.

Built with Next.js 16, React 19, and TypeScript, and shippable as an installable
PWA. The same codebase runs as a single-user self-hosted instance or as a
multi-tenant hosted service.

> **Status:** Preparing for open-source release. Personal identity is being
> migrated to per-user profiles, and a Supabase data adapter is being added
> alongside the existing Notion backend.

## Screenshots

> _Screenshots coming soon._
>
> <!-- TODO: add screenshots to docs/screenshots/ and embed them here -->

## Features

- **Voice food logging** — log meals by speaking. Voice flows run on OpenAI
  Realtime by default, with Google Gemini Live as an alternate provider.
- **Photo food logging** — snap a photo of your meal; Anthropic Claude vision
  identifies the food and estimates portions and nutrition.
- **Nutrition tracking** — calories, macros (protein/carbs/fat), and a full set
  of micronutrients (iron, zinc, magnesium, calcium, B12, vitamin D, folate,
  potassium, sodium, and more) with daily targets and remaining budgets.
- **Food library** — a reusable catalogue of foods with per-serving nutrition,
  so common meals log in one tap.
- **Cycle tracking** — period and cycle logging with phase calculation
  (menstrual, follicular, ovulation, luteal) and day-specific guidance for
  mood, nutrition, workouts, and wellness.
- **Wellness journal** — daily mood scores and tags, journaling with rotating
  prompts, meditation logging, and streak tracking.
- **Skincare routine** — AM/PM routine checklists, product logging, calendar
  view, and streaks.
- **Fitness** — steps, active/resting calories, workouts, activity rings, and
  VO2 max, with Apple Health sync via an iOS Shortcut.
- **Installable PWA** — runs as an app on mobile and desktop, offline-aware.

## Tech stack

| Area          | Technology                                              |
| ------------- | ------------------------------------------------------- |
| Framework     | Next.js 16 (App Router), React 19                       |
| Language      | TypeScript                                              |
| Styling       | Tailwind CSS                                            |
| PWA           | `@ducanh2912/next-pwa`                                   |
| Charts        | Recharts                                                |
| Animation     | Framer Motion                                           |
| Data (now)    | Notion (`@notionhq/client`)                             |
| Data (coming) | Supabase (`@supabase/supabase-js`, `@supabase/ssr`)     |
| Voice         | OpenAI Realtime, Google Gemini Live (`@google/genai`)   |
| Vision/AI     | Anthropic Claude (`@anthropic-ai/sdk`)                   |
| Rate limiting | Upstash Redis (`@upstash/ratelimit`, `@upstash/redis`)  |
| Payments      | Razorpay (hosted mode only)                             |
| Testing       | Vitest                                                  |

## Quickstart

Requirements: Node.js 20+ and npm.

```bash
# 1. Clone
git clone https://github.com/deepika-builds/life-os-oss.git
cd life-os

# 2. Configure environment
cp .env.example .env.local
# then edit .env.local and fill in the values you need (see the env table below)

# 3. Install dependencies
npm install

# 4. Run the dev server
npm run dev
```

The dev server runs the Next.js app and a small local Gemini voice proxy
(`server/gemini-proxy.js`) together. Open http://localhost:3000.

## Deployment modes

The same repository runs in two modes; the mode is chosen by which environment
variables you set.

- **Self-host (single-tenant).** Run it for yourself. Point it at your own
  Notion workspace (or, once available, a local SQLite / Supabase instance) and
  provide your own LLM API keys. No Supabase or Razorpay configuration is
  required.
- **Hosted (multi-tenant SaaS).** When Supabase and `RAZORPAY_*` environment
  variables are set, the app runs as a multi-tenant service with per-user
  accounts and billing.

## Environment variables

Copy `.env.example` to `.env.local` and fill in what you need. Full inline docs
live in `.env.example`; this is a summary.

| Variable                                                   | Required?            | Purpose                                                            |
| ---------------------------------------------------------- | -------------------- | ----------------------------------------------------------------- |
| `API_SECRET`                                               | Yes                  | Bearer token for non-browser API calls (e.g. the iOS Health Shortcut). |
| `NEXT_PUBLIC_USER_TZ`, `USER_TZ`                           | Yes                  | IANA timezone for date-string operations (default `Asia/Kolkata`). |
| `OPENAI_API_KEY`                                           | If using OpenAI voice | OpenAI Realtime voice and transcription.                          |
| `ANTHROPIC_API_KEY`                                        | If using vision/AI   | Meal analysis, food image vision, suggestions.                    |
| `GEMINI_API_KEY`                                           | If using Gemini voice | Gemini Live voice (alternate to OpenAI) and some text generation. |
| `NOTION_TOKEN` + 8 `NOTION_*_DB` IDs                       | If using Notion       | Notion data backend (see `docs/notion-setup.md`).                 |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Hosted mode | Supabase auth and data backend.                  |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`       | Optional             | Distributed rate limiting on serverless deployments.              |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Hosted mode | Subscription billing.                                     |

Secrets live only in environment variables, never in code. See [SECURITY.md](SECURITY.md).

## Project structure

```
app/                 Next.js App Router pages
  page.tsx           Dashboard
  log-food/          Food logging UI
  cycle/             Cycle tracker
  wellness/          Wellness journal
  skincare/          Skincare routine
  fitness/           Fitness
  health-profile/    Health profile
  api/               Route handlers
    nutrition/       Analyze, log, today, transcribe
    voice/           Realtime tokens, processing, suggestions
    foods/           Food library + search
    cycle/ wellness/ skincare/ fitness/ health-profile/  Feature APIs
    health/          Apple Health sync
    memory/          Per-user memory
components/          Shared React components (forms, rings, voice sheets, …)
lib/                 Data access + domain logic
  notion.ts          Notion adapter (food library, nutrition logs, health profile)
  cycle.ts wellness.ts skincare.ts fitness.ts  Feature data + calculations
  claude.ts search.ts  LLM-backed analysis
  storage/           StorageAdapter interface (backend seam)
  cache.ts date.ts constants.ts error-response.ts  Shared helpers
  types.ts           Shared domain types
server/              Local Gemini voice proxy (dev)
__tests__/           Vitest tests (lib + api)
docs/                Setup and integration guides
```

## Testing

Tests run with [Vitest](https://vitest.dev) under a fixed UTC timezone for
deterministic date handling.

```bash
npm test            # run once
npm run test:watch  # watch mode
npm run test:coverage
```

## Contributing

Contributions are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) for dev
setup, branch and PR conventions, and code style. Run `npm test` before opening
a PR.

## Hosted version

A managed, hosted version of Life-OS is coming soon — no setup required.

## License

[MIT](LICENSE) © 2026 Deepika Rao
