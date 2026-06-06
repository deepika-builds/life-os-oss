# Contributing to Life-OS

Thanks for your interest in contributing! This guide covers local setup, our
branch and PR conventions, and code style.

## Development setup

Requirements: Node.js 20+ and npm.

```bash
git clone https://github.com/deepika-builds/life-os-oss.git
cd life-os
cp .env.example .env.local   # fill in the keys you need
npm install
npm run dev
```

The dev server (`npm run dev`) starts both the Next.js app and the local Gemini
voice proxy (`server/gemini-proxy.js`). Open http://localhost:3000.

### Why `legacy-peer-deps`

This repo ships an `.npmrc` with `legacy-peer-deps=true`. This is intentional:
`mem0ai` declares a peer dependency that conflicts with the version of the
Anthropic SDK we use, and strict peer resolution would otherwise fail `npm
install`. **Do not remove this setting** unless the underlying conflict is
resolved — just run `npm install` (or `npm ci` in CI) as normal.

### Internal docs are out of scope

`docs/superpowers/` is internal/agent tooling and is gitignored. It is **not**
part of the public surface of this project — please don't reference it in code,
docs, or PRs, and don't add files that depend on it.

## Branching and pull requests

- Branch off `main`. Use a short, descriptive branch name with a type prefix,
  e.g. `feat/voice-retry`, `fix/cycle-phase-rounding`, `docs/readme-env-table`.
- Keep PRs focused — one logical change per PR.
- Write [Conventional Commit](https://www.conventionalcommits.org/) style
  messages (`feat:`, `fix:`, `docs:`, `chore:`, `perf:`, `refactor:`, `test:`).
  The existing git history follows this convention.
- Fill in the pull request template. Describe what changed and why, and link any
  related issue.

## Before you open a PR

Run the full check suite locally:

```bash
npm run lint    # ESLint
npm test        # Vitest (runs under TZ=UTC)
npm run build   # ensure a production build succeeds
```

CI runs `npm ci` + `npm test` on Node 20 for every push and PR. PRs should be
green before review.

## Code style

- **TypeScript everywhere.** Prefer explicit types on exported functions and
  shared data structures (see `lib/types.ts`).
- **Match the neighbours.** Read adjacent files before adding new ones and
  follow the existing patterns and file layout.
- **Reuse the shared helpers** rather than reinventing them:
  - `lib/error-response.ts` — `safeMessage(err, fallback)` returns a generic
    message in production so provider errors don't leak.
  - `lib/date.ts` — `localDateString()` for timezone-aware date strings.
  - `lib/cache.ts` — `cacheGet` / `cacheSet` / `cacheInvalidate`.
- **Data access goes through `lib/`.** Keep route handlers thin; put data and
  domain logic in the relevant `lib/*` module. New backends should implement the
  `StorageAdapter` seam in `lib/storage/`.
- **Never commit secrets.** All credentials live in environment variables; see
  `.env.example` and [SECURITY.md](SECURITY.md).
- Run `npm run lint` and fix warnings before pushing.

## Reporting bugs and requesting features

Use the issue templates under `.github/ISSUE_TEMPLATE/`. For security issues, do
**not** open a public issue — follow [SECURITY.md](SECURITY.md) instead.
