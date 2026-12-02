import { NextRequest, NextResponse } from "next/server";
import { doc, getDoc } from "firebase/firestore";
import { ensureAgentAdminAuth, getAgentDb } from "@/lib/executiveFirebase";
import { sendPushToAllAdmins } from "@/lib/webPushServer";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const applicantUid = String(body?.applicantUid || "").trim();
    const name = String(body?.name || "New Applicant").trim();
    const classLevel = String(body?.classLevel || "").trim();
    const institution = String(body?.institution || "").trim();

    if (!applicantUid) {
      return NextResponse.json({ error: "Missing applicant reference." }, { status: 400 });
    }

    await ensureAgentAdminAuth();
    const db = getAgentDb();

    // Verify a matching pending application/user exists in Firestore before pushing
    const [recSnap, userSnap] = await Promise.all([
      getDoc(doc(db, "recruitment", applicantUid)),
      getDoc(doc(db, "users", applicantUid)),
    ]);

    if (!recSnap.exists() && !userSnap.exists()) {
      return NextResponse.json({ error: "Unverified application." }, { status: 404 });
    }

    const detailParts = [classLevel, institution].filter(Boolean);
    const summary = detailParts.length > 0 ? ` (${detailParts.join(", ")})` : "";

    const result = await sendPushToAllAdmins({
      title: "New Membership Application",
      body: `${name}${summary} submitted a membership application.`,
      url: "/dashboard/members?tab=recruitment",
      tag: `recruit-${applicantUid}`,
    });

    return NextResponse.json({ success: true, ...result });
  } catch (err: any) {
    console.error("[Push Notify Recruitment] Error:", err);
    return NextResponse.json(
      { error: err?.message || "Failed to send mobile push notification." },
      { status: 500 }
    );
  }
}
