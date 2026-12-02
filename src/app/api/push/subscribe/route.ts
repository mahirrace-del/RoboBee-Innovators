import { NextRequest, NextResponse } from "next/server";
import {
  removeAdminPushSubscription,
  saveAdminPushSubscription,
  StoredPushSubscription,
  verifyAdminIdToken,
} from "@/lib/webPushServer";

export const runtime = "nodejs";

function extractBearerToken(req: NextRequest): string {
  const authHeader = req.headers.get("authorization") || "";
  return authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
}

export async function POST(req: NextRequest) {
  try {
    const token = extractBearerToken(req);
    const admin = await verifyAdminIdToken(token);
    const body = await req.json();
    const subscription = body?.subscription as StoredPushSubscription | undefined;

    if (!subscription?.endpoint || !subscription?.keys?.p256dh || !subscription?.keys?.auth) {
      return NextResponse.json({ error: "Invalid push subscription object." }, { status: 400 });
    }

    await saveAdminPushSubscription({
      uid: admin.uid,
      email: admin.email,
      subscription,
      userAgent: req.headers.get("user-agent") || "",
    });

    return NextResponse.json({ success: true });
  } catch (err: any) {
    const msg = err?.message || "Failed to register push subscription.";
    const status = msg.includes("Admin") || msg.includes("token") || msg.includes("Missing") ? 403 : 500;
    return NextResponse.json({ error: msg }, { status });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const token = extractBearerToken(req);
    await verifyAdminIdToken(token);
    const body = await req.json().catch(() => ({}));
    if (body?.endpoint) {
      await removeAdminPushSubscription(String(body.endpoint));
    }
    return NextResponse.json({ success: true });
  } catch (err: any) {
    const msg = err?.message || "Failed to remove push subscription.";
    return NextResponse.json({ error: msg }, { status: 403 });
  }
}
