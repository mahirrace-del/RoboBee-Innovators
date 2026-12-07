import { NextRequest, NextResponse } from "next/server";
import {
  addDoc,
  collection,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
} from "firebase/firestore";
import { ensureAgentAdminAuth, getAgentDb } from "@/lib/executiveFirebase";
import { verifyAdminIdToken } from "@/lib/webPushServer";
import {
  ensureMemberCode,
  hasFirebaseServiceAccount,
  sendFirebasePasswordResetEmail,
  updateFirebaseUserWithServiceAccount,
} from "@/lib/firebaseServerAuth";
import {
  buildPasswordResetMessage,
  buildWhatsAppDeepLink,
  DEFAULT_PORTAL_URL,
  generateTemporaryPassword,
} from "@/lib/welcomeMessage";

export const runtime = "nodejs";

const MASTER_ADMIN_EMAILS = [
  "mahir.race@gmail.com",
  "race.mahir@gmail.com",
  "rest.mahir@gmail.com",
];

const MASTER_ADMIN_UIDS = [
  "C2OOIbUqumPNFx6GS42eD40380V2",
  "LFfKFwMtLlOME2g39Foevsiq4c93",
];

function isServerMasterAdmin(email?: string | null, uid?: string | null): boolean {
  const normEmail = (email || "").toLowerCase().trim();
  return (
    MASTER_ADMIN_EMAILS.includes(normEmail) ||
    (Boolean(uid) && MASTER_ADMIN_UIDS.includes(uid!))
  );
}

function extractBearerToken(req: NextRequest): string {
  const authHeader = req.headers.get("authorization") || "";
  return authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
}

export async function GET(req: NextRequest) {
  try {
    const idToken = extractBearerToken(req);
    if (!idToken) {
      return NextResponse.json(
        { ok: false, error: "Authentication token required." },
        { status: 401 }
      );
    }

    try {
      await verifyAdminIdToken(idToken, { requiredPermission: "manage_members" });
    } catch (authErr: unknown) {
      const msg = authErr instanceof Error ? authErr.message : "Administrator access required.";
      return NextResponse.json({ ok: false, error: msg }, { status: 403 });
    }

    return NextResponse.json({
      ok: true,
      serviceAccountConfigured: hasFirebaseServiceAccount(),
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to inspect password reset readiness.";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const idToken = extractBearerToken(req);
    if (!idToken) {
      return NextResponse.json(
        { ok: false, error: "Authentication token required." },
        { status: 401 }
      );
    }

    let adminCaller: { uid: string; email: string };
    try {
      adminCaller = await verifyAdminIdToken(idToken, {
        requiredPermission: "manage_members",
      });
    } catch (authErr: unknown) {
      const msg = authErr instanceof Error ? authErr.message : "Administrator access required.";
      return NextResponse.json({ ok: false, error: msg }, { status: 403 });
    }

    const body = await req.json();
    const targetUid = String(body?.targetUid || "").trim();
    const mode: "temp_password" | "reset_email" =
      body?.mode === "reset_email" ? "reset_email" : "temp_password";
    const requestedTempPassword =
      typeof body?.tempPassword === "string" ? body.tempPassword.trim() : "";
    const portalUrl = String(body?.portalUrl || "").trim() || DEFAULT_PORTAL_URL;

    if (!targetUid) {
      return NextResponse.json(
        { ok: false, error: "targetUid is required." },
        { status: 400 }
      );
    }

    if (targetUid === adminCaller.uid) {
      return NextResponse.json(
        {
          ok: false,
          error: "Use My Profile & Login Settings to change your own password.",
        },
        { status: 400 }
      );
    }

    await ensureAgentAdminAuth();
    const db = getAgentDb();

    const userRef = doc(db, "users", targetUid);
    const userSnap = await getDoc(userRef);
    if (!userSnap.exists()) {
      return NextResponse.json(
        { ok: false, error: "Member account not found." },
        { status: 404 }
      );
    }

    const userData = userSnap.data() as Record<string, unknown>;
    const portalEmail = String(userData.email || "").trim().toLowerCase();
    const authEmail = String(userData.authEmail || portalEmail).trim().toLowerCase();

    const targetIsMaster =
      isServerMasterAdmin(portalEmail, targetUid) ||
      isServerMasterAdmin(authEmail, targetUid);
    const callerIsMaster = isServerMasterAdmin(adminCaller.email, adminCaller.uid);

    if (targetIsMaster && !callerIsMaster) {
      return NextResponse.json(
        {
          ok: false,
          error: "Only a Team Leader can reset another Master Admin account.",
        },
        { status: 403 }
      );
    }

    if (!portalEmail && !authEmail) {
      return NextResponse.json(
        { ok: false, error: "This member account has no login email configured." },
        { status: 400 }
      );
    }

    const memberCode = ensureMemberCode(
      typeof userData.memberCode === "string" ? userData.memberCode : "",
      targetUid
    );
    const memberName = String(userData.name || "Member").trim();
    const phone = String(userData.phone || "").trim();
    const loginEmail = portalEmail || authEmail;
    const nowIso = new Date().toISOString();

    if (mode === "temp_password") {
      if (requestedTempPassword && requestedTempPassword.length < 6) {
        return NextResponse.json(
          {
            ok: false,
            error: "Temporary password must be at least 6 characters long.",
          },
          { status: 400 }
        );
      }

      const finalTempPassword = requestedTempPassword || generateTemporaryPassword();

      if (!hasFirebaseServiceAccount()) {
        return NextResponse.json(
          {
            ok: false,
            errorCode: "NO_SERVICE_ACCOUNT",
            serviceAccountConfigured: false,
            error:
              "Direct temporary password reset requires FIREBASE_SERVICE_ACCOUNT_KEY (or FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY) in your server/Vercel environment variables. Add that Firebase Service Account key to enable temporary passwords, or click 'Send Reset Email Link' below right now.",
          },
          { status: 503 }
        );
      }

      const saRes = await updateFirebaseUserWithServiceAccount({
        uid: targetUid,
        password: finalTempPassword,
      });

      if (!saRes.ok) {
        return NextResponse.json(
          {
            ok: false,
            errorCode: saRes.errorCode,
            error:
              saRes.errorMessage ||
              "Failed to update member password in Firebase Auth.",
          },
          { status: 400 }
        );
      }

      await setDoc(
        userRef,
        {
          memberCode,
          mustChangePassword: true,
          tempPasswordIssuedAt: nowIso,
          tempPasswordIssuedBy: adminCaller.email,
          updatedAt: nowIso,
        },
        { merge: true }
      );

      const notifyRecipient = authEmail || portalEmail;
      if (notifyRecipient) {
        await addDoc(collection(db, "notifications"), {
          recipientEmail: notifyRecipient,
          recipientName: memberName || null,
          userId: targetUid,
          title: "Temporary Password Issued",
          message:
            "An Administrator reset your login password. Please open My Profile & Login Settings to set your own new password.",
          type: "password_reset_temp",
          link: "/dashboard/profile",
          read: false,
          createdAt: serverTimestamp(),
          senderEmail: adminCaller.email,
          senderName: "RoboBee Admin",
          metadata: {
            targetUid,
            memberCode,
            issuedAt: nowIso,
          },
        }).catch(() => {});
      }

      const instructionMessage = buildPasswordResetMessage({
        mode: "temp_password",
        name: memberName,
        email: loginEmail,
        memberCode,
        tempPassword: finalTempPassword,
        portalUrl,
      });
      const waMeUrl = phone ? buildWhatsAppDeepLink(phone, instructionMessage) : "";

      return NextResponse.json({
        ok: true,
        mode: "temp_password",
        serviceAccountConfigured: true,
        targetUid,
        memberName,
        memberCode,
        loginEmail,
        phone,
        tempPassword: finalTempPassword,
        instructionMessage,
        waMeUrl,
      });
    }

    // Fallback / email mode: official Firebase password reset link
    const resetRes = await sendFirebasePasswordResetEmail(authEmail || portalEmail);
    if (!resetRes.ok) {
      return NextResponse.json(
        {
          ok: false,
          errorCode: resetRes.errorCode,
          error:
            resetRes.errorMessage ||
            "Failed to send Firebase password reset email.",
        },
        { status: 400 }
      );
    }

    await setDoc(
      userRef,
      {
        memberCode,
        passwordResetEmailSentAt: nowIso,
        passwordResetEmailSentBy: adminCaller.email,
        updatedAt: nowIso,
      },
      { merge: true }
    );

    const instructionMessage = buildPasswordResetMessage({
      mode: "reset_email",
      name: memberName,
      email: loginEmail,
      memberCode,
      portalUrl,
    });
    const waMeUrl = phone ? buildWhatsAppDeepLink(phone, instructionMessage) : "";

    return NextResponse.json({
      ok: true,
      mode: "reset_email",
      serviceAccountConfigured: hasFirebaseServiceAccount(),
      targetUid,
      memberName,
      memberCode,
      loginEmail,
      phone,
      instructionMessage,
      waMeUrl,
    });
  } catch (err: unknown) {
    console.error("[Admin Reset Member Password] Error:", err);
    const msg =
      err instanceof Error ? err.message : "Failed to reset member password.";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
