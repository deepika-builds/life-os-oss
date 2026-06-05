import { NextRequest, NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { transcribeSchema } from "@/lib/schemas/voice";

const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

export async function POST(request: NextRequest) {
  try {
    const json = await request.json().catch(() => null);
    const parsed = transcribeSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }
    const { audio, mimeType } = parsed.data;

    if (!audio) {
      return NextResponse.json({ error: "No audio provided" }, { status: 400 });
    }

    // Use Claude to transcribe the audio
    // Claude supports audio input as base64 in messages
    const mediaType = mimeType?.includes("webm")
      ? "audio/webm"
      : mimeType?.includes("mp4")
        ? "audio/mp4"
        : "audio/wav";

    const response = await anthropic.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 500,
      messages: [
        {
          role: "user",
          content: [
            {
              type: "text",
              text: "Transcribe this audio recording exactly. The person is describing food they ate — it may include Indian dish names, quantities, and ingredients. Return ONLY the transcription text, nothing else. If the audio is unclear, transcribe what you can hear.",
            },
            {
              type: "document",
              source: {
                type: "base64",
                media_type: mediaType as any,
                data: audio,
              },
            },
          ],
        },
      ],
    });

    const content = response.content[0];
    if (content.type === "text") {
      return NextResponse.json({ text: content.text.trim() });
    }

    return NextResponse.json({ text: null, error: "No transcription" });
  } catch (error: any) {
    console.error("Transcription error:", error?.message || error);
    return NextResponse.json(
      { text: null, error: "Transcription failed" },
      { status: 500 }
    );
  }
}
