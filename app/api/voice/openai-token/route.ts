import { NextResponse } from "next/server";

// Mints an ephemeral client_secret for OpenAI Realtime API.
// Browser uses this to open a WebRTC peer connection directly to OpenAI
// without ever seeing the long-lived OPENAI_API_KEY.

// gpt-realtime is the proven-stable GA model on /v1/realtime/sessions.
// gpt-realtime-2 (May 2026) requires the newer /v1/realtime/client_secrets path —
// switch when ready.
const REALTIME_MODEL = process.env.OPENAI_REALTIME_MODEL || "gpt-realtime";
const VOICE = process.env.OPENAI_REALTIME_VOICE || "cedar";

export async function POST() {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "OPENAI_API_KEY not configured" },
      { status: 500 }
    );
  }

  try {
    const res = await fetch("https://api.openai.com/v1/realtime/sessions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: REALTIME_MODEL,
        voice: VOICE,
      }),
    });

    if (!res.ok) {
      const text = await res.text();
      console.error("OpenAI session mint failed:", res.status, text);
      return NextResponse.json(
        { error: `OpenAI returned ${res.status}: ${text.slice(0, 200)}` },
        { status: 502 }
      );
    }

    const data = await res.json();
    return NextResponse.json({
      clientSecret: data.client_secret?.value ?? data.client_secret,
      expiresAt: data.client_secret?.expires_at ?? null,
      model: REALTIME_MODEL,
      voice: VOICE,
    });
  } catch (error) {
    console.error("OpenAI token endpoint error:", error);
    return NextResponse.json({ error: "Failed to mint session" }, { status: 500 });
  }
}
