// ── Per-request storage resolver ─────────────────────────────────────────────
//
// Route handlers (and server components) call getRequestStorage() to obtain the
// StorageAdapter for the current request, without caring which backend is
// active:
//
//   • Hosted (NEXT_PUBLIC_SUPABASE_URL set): builds a request-scoped Supabase
//     client from the signed-in user's cookies (RLS scopes every query to that
//     user) and returns the Supabase adapter.
//   • Self-host (no Supabase env): returns the Notion adapter, which delegates
//     to the existing lib/notion.ts functions — behaviour-identical to the
//     pre-rewiring code.
//
// The Supabase server client is imported dynamically so the self-host path never
// pulls in @supabase/ssr / next/headers.

import { getStorage, type StorageAdapter } from "./index";

export async function getRequestStorage(): Promise<StorageAdapter> {
  if (process.env.NEXT_PUBLIC_SUPABASE_URL) {
    const { createServerSupabase } = await import("@/lib/supabase/server");
    const supabase = await createServerSupabase();
    return getStorage(supabase);
  }
  return getStorage();
}
