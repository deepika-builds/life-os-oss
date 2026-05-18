import { NextRequest, NextResponse } from "next/server";
import { promises as fs } from "fs";
import path from "path";
import { localDateString } from "@/lib/date";

// Append-only JSONL log of voice session events for cross-provider evaluation.
// One file per day per provider: data/voice-eval/2026-05-09-gemini.jsonl

interface EvalEvent {
  provider: "gemini" | "openai";
  event: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  payload?: any;
  ts?: string;
}

const LOG_DIR = path.join(process.cwd(), "data", "voice-eval");

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as EvalEvent;
    if (!body.provider || !body.event) {
      return NextResponse.json({ error: "provider and event required" }, { status: 400 });
    }

    await fs.mkdir(LOG_DIR, { recursive: true });
    const today = localDateString();
    const file = path.join(LOG_DIR, `${today}-${body.provider}.jsonl`);

    const line =
      JSON.stringify({
        ts: body.ts ?? new Date().toISOString(),
        provider: body.provider,
        event: body.event,
        payload: body.payload ?? null,
      }) + "\n";

    await fs.appendFile(file, line, "utf8");
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Eval log error:", error);
    return NextResponse.json({ error: "Failed to log event" }, { status: 500 });
  }
}
