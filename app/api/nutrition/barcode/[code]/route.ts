import { NextRequest, NextResponse } from "next/server";
import { fetchProductByBarcode } from "@/lib/off";
import { safeMessage } from "@/lib/error-response";

const CODE_RE = /^\d{8,14}$/; // EAN-8 … GTIN-14

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ code: string }> }
) {
  try {
    const { code } = await params;
    if (!CODE_RE.test(code)) {
      return NextResponse.json({ error: "Invalid barcode" }, { status: 400 });
    }
    const item = await fetchProductByBarcode(code);
    if (!item) {
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    }
    return NextResponse.json({ item });
  } catch (err) {
    console.error("Barcode route error:", err);
    return NextResponse.json(
      { error: safeMessage(err, "Barcode lookup failed") },
      { status: 500 }
    );
  }
}
