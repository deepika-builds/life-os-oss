# Meal reminders (web push) setup

Life-OS can nudge you with a web-push notification when a meal hasn't been
logged by a given hour ("Lunch not logged", "Dinner not logged"). This is
**opt-in per browser/device** (Profile → Reminders) and, in v1, only runs for
**self-host (Notion) deployments** — see the scope note below.

## 1. Generate a VAPID key pair

Web push requires a VAPID key pair to sign notifications. Generate one with:

```bash
npx web-push generate-vapid-keys
```

This prints a `Public Key` and a `Private Key`. Keep the private key secret.

## 2. Environment variables

Set these five variables (see `.env.example` for the full list with comments):

| Variable | Where | Notes |
|---|---|---|
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | client + server | Same value as `VAPID_PUBLIC_KEY` below. Inlined into the client bundle — safe to expose, it's a public key. |
| `VAPID_PUBLIC_KEY` | server only | Read by `lib/push-sender.ts` when sending. Same value as above. |
| `VAPID_PRIVATE_KEY` | server only | Never expose to the client. |
| `VAPID_SUBJECT` | server only | A `mailto:you@example.com` or `https://` URL identifying the sender, as required by the Web Push protocol. |
| `CRON_SECRET` | server only | Generate with `openssl rand -hex 32`. Authenticates calls to `/api/cron/nudges` — see below. |

Without `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` set,
`/api/cron/nudges` returns `503`. Without `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, the
Profile "Reminders" row shows a "Not configured" state instead of a toggle.

## 3. Storage: the Push Subscriptions database (Notion self-host)

Subscriptions (one per browser/device that opts in) are stored through the
storage adapter. For the Notion backend, create the database via the setup
script:

```bash
npx tsx scripts/setup-notion-databases.ts
```

...then set `NOTION_PUSH_SUBSCRIPTIONS_DB` to the new database's id in your
env. Until that's set, `getPushSubscriptions()` returns `[]` and
`savePushSubscription()` throws (the subscribe route maps that to a 503) — the
app degrades gracefully rather than crashing.

## 4. Scheduling: Vercel Cron (Vercel deployments)

`vercel.json` at the repo root defines two cron schedules against
`/api/cron/nudges` (see the file itself for the exact entries). Vercel's
**Hobby plan caps cron jobs at 2, each accurate to daily granularity (±1h)**,
which is why there are exactly two rather than one per fire window
(breakfast/lunch/dinner).

Both schedules are UTC (Vercel Cron doesn't support timezones) and were
computed for the app's default timezone, **Asia/Kolkata (UTC+5:30)**, to land
inside the `lib/nudges.ts` fire windows:

| Cron (UTC) | IST | Fire window it targets |
|---|---|---|
| `30 9 * * *` | 15:00 | `lunch-missing` fires at local hour ≥ 14 |
| `45 14 * * *` | 20:15 | `dinner-missing` fires at local hour ≥ 20, and QUIET_AFTER is 22 — the window is [20, 22), a full 2h wide so a late (±1h) Hobby cron execution still lands inside it |

If you run with a different `NEXT_PUBLIC_USER_TZ` / `USER_TZ`, recompute these
two UTC times so they still land inside `[14, 22)` and `[20, 22)` local time
respectively, and update `vercel.json` accordingly. `breakfast-missing` (fires
at local hour ≥ 11, only when the profile's `expectedMeals` ≥ 3) is a
secondary check inside the lunch cron's decision pass — see `lib/nudges.ts`
for the full priority/cap logic (max 2 nudges/day either way).

Vercel automatically sends `Authorization: Bearer $CRON_SECRET` when invoking
a scheduled function, as long as `CRON_SECRET` is set in the project's env —
the route verifies this header itself (see `app/api/cron/nudges/route.ts`),
so it's safe to also hit manually (e.g. for testing) with the same header.

## 5. Scheduling: self-host, non-Vercel (crontab)

Run the same route on a schedule with `curl` and a real crontab. Unlike
Vercel Cron, a system crontab runs in the **server's local time**, not UTC —
if you paste a schedule that was computed for UTC (like the Vercel one above)
onto a server whose OS timezone is, say, IST, `45 14 * * *` fires at 14:45
**IST** (lunch window) instead of 20:15 IST (dinner window), and the dinner
nudge silently never fires. Check the server's local timezone (`timedatectl`
or `date`) before copying any schedule in from this doc.

Example for a server whose OS timezone is **UTC**, targeting the same
`Asia/Kolkata` fire windows as the Vercel schedules above (30 9 UTC = 15:00
IST, 45 14 UTC = 20:15 IST):

```cron
30 9 * * *  curl -s -H "Authorization: Bearer $CRON_SECRET" https://<your-host>/api/cron/nudges
45 14 * * * curl -s -H "Authorization: Bearer $CRON_SECRET" https://<your-host>/api/cron/nudges
```

If the server's OS timezone is **IST** instead, use the IST-equivalent
times directly — `0 15 * * *` and `15 20 * * *` — since crontab is now
already interpreting entries in local (IST) time.

Since `middleware.ts` treats `/api/cron/*` as a self-authenticating API path
(the route enforces its own `CRON_SECRET` check on every request), this call
doesn't need the app's general `API_SECRET` bearer token — only `CRON_SECRET`.

## 6. Hosted (multi-tenant) mode — deferred

`/api/cron/nudges` returns `200 { "skipped": "hosted-mode" }` when the public
Supabase env is configured — `isHostedMode()` in `lib/deploy-mode.ts`, the
same predicate `middleware.ts` uses. Sending reminders to every hosted user
needs a service-role storage client iterating per-user (the same gap left
open by the Apple Health sync route) — that's deferred to a later hosted-mode
pass and intentionally out of scope for v1.

## 7. iOS install requirement

On iOS/iPadOS, web push notifications only work for a PWA that has been
**installed to the home screen** (Add to Home Screen) on **iOS 16.4+**, and
only while running as that installed app — Safari tabs cannot receive push.
If the device doesn't meet these conditions, the Profile "Reminders" row
explains this instead of offering a toggle (see
`components/profile/reminders-row.tsx`).
