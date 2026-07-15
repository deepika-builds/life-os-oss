// ── Deployment-mode predicate ────────────────────────────────────────────────
//
// Single source of truth for "is this deployment running in hosted
// (multi-tenant Supabase) mode?". middleware.ts and the cron route previously
// answered this question with two different signals (URL+anon-key vs URL
// alone), which invited drift; both now call this.
//
// Hosted mode requires BOTH public Supabase vars: the anon key is what the
// middleware/session layer actually authenticates with, so a URL without a
// key can't run hosted auth. Note the storage seam (lib/storage/index.ts's
// activeBackend / lib/storage/request.ts) keys off the URL alone — a
// deployment with the URL set but the anon key missing is simply
// misconfigured, and fails loudly at getStorage() rather than silently
// running as self-host with a half-configured Supabase.

export function isHostedMode(): boolean {
  return (
    !!process.env.NEXT_PUBLIC_SUPABASE_URL &&
    !!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
}
