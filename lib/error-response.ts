// Centralized error-response helper. Provider error messages can contain
// internal IDs, request IDs, account hints, or model details that we don't
// want to leak to clients. This helper returns a generic message in
// production and the raw detail only in non-production for easier debugging.
// In all cases, log the full detail via console.error so it lands in
// Vercel function logs.

export function safeMessage(error: unknown, fallback: string): string {
  if (process.env.NODE_ENV === "production") {
    return fallback;
  }
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  try {
    return JSON.stringify(error);
  } catch {
    return fallback;
  }
}
