import { NextResponse } from "next/server";
import { getOrCreateVapidKeys } from "@/lib/webPushServer";

export const runtime = "nodejs";

export async function GET() {
  try {
    const { publicKey } = await getOrCreateVapidKeys();
    return NextResponse.json({ publicKey });
  } catch (err: any) {
    console.error("[Push PublicKey] Error:", err);
    return NextResponse.json(
      { error: err?.message || "Failed to load push public key." },
      { status: 500 }
    );
  }
}
