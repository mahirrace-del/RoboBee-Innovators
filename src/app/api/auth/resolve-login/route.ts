import { NextRequest, NextResponse } from "next/server";
import { collection, getDocs, query, where } from "firebase/firestore";
import { ensureAgentAdminAuth, getAgentDb } from "@/lib/executiveFirebase";
import { verifyUserPasswordWithFirebase } from "@/lib/firebaseServerAuth";

export const runtime = "nodejs";

/**
 * Resolves a member's updated portal login email to their underlying Firebase Auth email,
 * returning authEmail ONLY after verifying the supplied password succeeds against Firebase Auth.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const cleanEmail = String(body?.email || "").trim().toLowerCase();
    const password = typeof body?.password === "string" ? body.password : "";

    if (!cleanEmail || !password) {
      return NextResponse.json(
        { ok: false, error: "Invalid email or password." },
        { status: 400 }
      );
    }

    await ensureAgentAdminAuth();
    const db = getAgentDb();

    const snap = await getDocs(
      query(collection(db, "users"), where("email", "==", cleanEmail))
    );

    if (snap.empty) {
      return NextResponse.json(
        { ok: false, error: "Invalid email or password." },
        { status: 401 }
      );
    }

    for (const userDoc of snap.docs) {
      const data = userDoc.data();
      const candidateAuthEmail = String(data?.authEmail || "").trim().toLowerCase();
      if (!candidateAuthEmail || candidateAuthEmail === cleanEmail) continue;

      const verified = await verifyUserPasswordWithFirebase(candidateAuthEmail, password);
      if (verified.ok) {
        return NextResponse.json({
          ok: true,
          authEmail: candidateAuthEmail,
        });
      }
    }

    return NextResponse.json(
      { ok: false, error: "Invalid email or password." },
      { status: 401 }
    );
  } catch (err) {
    console.error("[Resolve Login API] Error:", err);
    return NextResponse.json(
      { ok: false, error: "Authentication check failed." },
      { status: 500 }
    );
  }
}
