import { NextResponse } from "next/server";

// Mints an ephemeral client_secret for OpenAI Realtime API (GA, May 2026).
// Browser uses this to open a WebRTC peer connection directly to OpenAI
// without ever seeing the long-lived OPENAI_API_KEY.
//
// Endpoint: POST /v1/realtime/client_secrets (GA path; older /v1/realtime/sessions
// only works for the legacy gpt-realtime model).

const REALTIME_MODEL = process.env.OPENAI_REALTIME_MODEL || "gpt-realtime-2";
const VOICE = process.env.OPENAI_REALTIME_VOICE || "marin";

export async function POST() {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "OPENAI_API_KEY not configured" },
      { status: 500 }
    );
  }

  try {
    const res = await fetch("https://api.openai.com/v1/realtime/client_secrets", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        session: {
          type: "realtime",
          model: REALTIME_MODEL,
          audio: {
            output: { voice: VOICE },
          },
        },
      }),
    });

    if (!res.ok) {
      const text = await res.text();
      console.error("OpenAI session mint failed:", res.status, text);
      return NextResponse.json(
        { error: `OpenAI returned ${res.status}: ${text.slice(0, 300)}` },
        { status: 502 }
      );
    }

    const data = await res.json();
    // GA shape: { value, expires_at, session: {...} }
    // Legacy shape: { client_secret: { value, expires_at } }
    const clientSecret = data.value ?? data.client_secret?.value ?? data.client_secret;
    const expiresAt = data.expires_at ?? data.client_secret?.expires_at ?? null;

    return NextResponse.json({
      clientSecret,
      expiresAt,
      model: REALTIME_MODEL,
      voice: VOICE,
    });
  } catch (error) {
    console.error("OpenAI token endpoint error:", error);
    return NextResponse.json({ error: "Failed to mint session" }, { status: 500 });
  }
}
