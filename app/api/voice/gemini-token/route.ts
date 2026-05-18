import { NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { safeMessage } from "@/lib/error-response";

// Mints an ephemeral auth token for Gemini Live so the browser can connect
// directly to wss://generativelanguage.googleapis.com/... without a proxy
// and without exposing the long-lived GEMINI_API_KEY.

export async function POST() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ error: "GEMINI_API_KEY not configured" }, { status: 500 });
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { apiVersion: "v1alpha" },
    });

    const now = Date.now();
    // Browser must start the session within 1 minute of token mint;
    // session itself can run up to 30 minutes.
    const token = await ai.authTokens.create({
      config: {
        uses: 1,
        newSessionExpireTime: new Date(now + 60 * 1000).toISOString(),
        expireTime: new Date(now + 30 * 60 * 1000).toISOString(),
      },
    });

    return NextResponse.json({ token: token.name });
  } catch (error) {
    console.error("Gemini token mint error:", error);
    return NextResponse.json(
      { error: safeMessage(error, "Failed to mint Gemini token") },
      { status: 500 }
    );
  }
}
