import { NextRequest, NextResponse } from "next/server";
import { hasSupabaseServiceRoleKey } from "@/lib/supabase";
import {
  logAudit,
  notifyUser,
  requireAdminOrPerm,
} from "@/lib/treasuryServer";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const caller = await requireAdminOrPerm(req, ["manage_members", "manage_finance"]);
    const body = await req.json();

    const memberUid = String(body?.memberUid || "").trim();
    const title = String(body?.title || "").trim();
    const message = String(body?.message || "").trim();
    const type = String(body?.type || "general_broadcast").trim();
    const link = String(body?.link || "/dashboard").trim();

    if (!memberUid || !title || !message) {
      return NextResponse.json(
        { ok: false, error: "memberUid, title, and message are required." },
        { status: 400 }
      );
    }

    await notifyUser({
      userId: memberUid,
      recipientEmail: body?.recipientEmail || null,
      recipientName: body?.recipientName || null,
      title,
      message,
      type,
      link,
      senderEmail: caller.email,
      senderName: caller.name,
    });

    if (hasSupabaseServiceRoleKey) {
      await logAudit({
        entityType: "notification",
        entityId: memberUid,
        memberUid,
        action: `notification_sent_${type}`,
        actorUid: caller.uid,
        actorName: caller.name,
        afterJson: { title, message, link },
      }).catch(() => {});
    }

    return NextResponse.json({ ok: true });
  } catch (err: any) {
    const status = /token|access/i.test(err?.message || "") ? 403 : 500;
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to send notification." },
      { status }
    );
  }
}
