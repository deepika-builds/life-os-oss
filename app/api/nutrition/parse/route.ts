import { NextRequest, NextResponse } from "next/server";
import { parseFoodText, ParseRateLimitError } from "@/lib/parse-food-text";
import { safeMessage } from "@/lib/error-response";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const text = typeof body?.text === "string" ? body.text.trim() : "";
    if (!text) {
      return NextResponse.json({ error: "text is required" }, { status: 400 });
    }
    if (text.length > 500) {
      return NextResponse.json({ error: "text too long" }, { status: 400 });
    }
    const items = await parseFoodText(text);
    return NextResponse.json({ items });
  } catch (err) {
    if (err instanceof ParseRateLimitError) {
      return NextResponse.json(
        { error: "Try again in a moment" },
        { status: 429, headers: { "Retry-After": "15" } }
      );
    }
    console.error("parse route error:", err);
    return NextResponse.json(
      { error: safeMessage(err, "Failed to parse food text") },
      { status: 500 }
    );
  }
}
