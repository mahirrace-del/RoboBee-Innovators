import { NextRequest, NextResponse } from "next/server";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from "firebase/firestore";
import { ensureAgentAdminAuth, getAgentDb } from "@/lib/executiveFirebase";
import { verifyAdminIdToken } from "@/lib/webPushServer";
import {
  decryptSecretPayload,
  ensureMemberCode,
  hasFirebaseServiceAccount,
  updateFirebaseUserWithServiceAccount,
  updateFirebaseUserWithUserToken,
  verifyUserPasswordWithFirebase,
} from "@/lib/firebaseServerAuth";
import { normalizeProfileValues } from "@/lib/profileChangeTypes";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get("authorization") || "";
    const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";

    if (!idToken) {
      return NextResponse.json({ ok: false, error: "Authentication token required." }, { status: 401 });
    }

    let adminCaller: { uid: string; email: string };
    try {
      adminCaller = await verifyAdminIdToken(idToken, { requiredPermission: "manage_members" });
    } catch (authErr: any) {
      return NextResponse.json(
        { ok: false, error: authErr?.message || "Administrator access required." },
        { status: 403 }
      );
    }

    const body = await req.json();
    const requestId = String(body?.requestId || "").trim();
    const action = body?.action === "approve" || body?.action === "reject" ? body.action : null;
    const adminNote = String(body?.adminNote || "").trim();

    if (!requestId || !action) {
      return NextResponse.json(
        { ok: false, error: "requestId and valid action ('approve' | 'reject') are required." },
        { status: 400 }
      );
    }

    await ensureAgentAdminAuth();
    const db = getAgentDb();

    const reqRef = doc(db, "profile_change_requests", requestId);
    const reqSnap = await getDoc(reqRef);
    if (!reqSnap.exists()) {
      return NextResponse.json({ ok: false, error: "Profile change request not found." }, { status: 404 });
    }

    const reqData = reqSnap.data();
    if (reqData.status !== "pending") {
      return NextResponse.json(
        { ok: false, error: `This request has already been marked as ${reqData.status}.` },
        { status: 409 }
      );
    }

    const targetUid = String(reqData.uid || "").trim();
    const secretRef = doc(db, "profile_change_secrets", requestId);
    const nowIso = new Date().toISOString();

    if (action === "reject") {
      await updateDoc(reqRef, {
        status: "rejected",
        reviewedAt: nowIso,
        reviewedBy: adminCaller.email,
        ...(adminNote ? { adminNote } : {}),
      });
      await deleteDoc(secretRef).catch(() => {});

      const notifyEmail = String(
        reqData.currentAuthEmail || reqData.currentEmail || ""
      )
        .trim()
        .toLowerCase();

      if (notifyEmail) {
        await addDoc(collection(db, "notifications"), {
          recipientEmail: notifyEmail,
          recipientName: reqData.memberName || null,
          userId: targetUid,
          title: "Profile Change Request Rejected",
          message: adminNote
            ? `Your profile change request was declined: ${adminNote}`
            : "Your recent profile change request was declined by an Administrator.",
          type: "profile_change_reviewed",
          link: "/dashboard/profile",
          read: false,
          createdAt: serverTimestamp(),
          senderEmail: adminCaller.email,
          senderName: "RoboBee Admin",
          metadata: { requestId, status: "rejected" },
        }).catch(() => {});
      }

      return NextResponse.json({ ok: true, status: "rejected" });
    }

    // Action === "approve"
    const userRef = doc(db, "users", targetUid);
    const userSnap = await getDoc(userRef);
    const userData: Record<string, any> = userSnap.exists() ? userSnap.data() : {};

    // Member ID is immutable
    const memberCode = ensureMemberCode(userData.memberCode || reqData.memberCode, targetUid);
    const requested = normalizeProfileValues(reqData.requestedValues);
    const oldPortalEmail = String(userData.email || reqData.currentEmail || "")
      .trim()
      .toLowerCase();
    const currentAuthEmail = String(
      userData.authEmail || reqData.currentAuthEmail || oldPortalEmail
    )
      .trim()
      .toLowerCase();

    const emailChangeRequested = Boolean(reqData.emailChangeRequested) && requested.email !== oldPortalEmail;
    const passwordChangeRequested = Boolean(reqData.passwordChangeRequested);

    if (emailChangeRequested) {
      const [snapEmail, snapAuthEmail] = await Promise.all([
        getDocs(query(collection(db, "users"), where("email", "==", requested.email))),
        getDocs(query(collection(db, "users"), where("authEmail", "==", requested.email))),
      ]);
      const conflict =
        snapEmail.docs.some((d) => d.id !== targetUid) ||
        snapAuthEmail.docs.some((d) => d.id !== targetUid);

      if (conflict) {
        return NextResponse.json(
          {
            ok: false,
            error: `Cannot approve: "${requested.email}" is already used by another member account.`,
          },
          { status: 409 }
        );
      }
    }

    let finalAuthEmail = currentAuthEmail;
    let authSyncMode = "none";
    let verificationEmailSent = false;

    if (emailChangeRequested || passwordChangeRequested) {
      let secretCurrentPassword = "";
      let secretNewPassword = "";

      const secretSnap = await getDoc(secretRef);
      if (secretSnap.exists()) {
        try {
          const decrypted = decryptSecretPayload(String(secretSnap.data()?.ciphertext || ""));
          secretCurrentPassword = decrypted.currentPassword || "";
          secretNewPassword = decrypted.newPassword || "";
        } catch (decErr: any) {
          return NextResponse.json(
            { ok: false, error: decErr?.message || "Could not decrypt stored credential request." },
            { status: 500 }
          );
        }
      }

      if (hasFirebaseServiceAccount()) {
        const saRes = await updateFirebaseUserWithServiceAccount({
          uid: targetUid,
          email: emailChangeRequested ? requested.email : undefined,
          password: passwordChangeRequested && secretNewPassword ? secretNewPassword : undefined,
          displayName: requested.name || undefined,
        });
        if (!saRes.ok) {
          return NextResponse.json(
            {
              ok: false,
              error: saRes.errorMessage || "Failed to update member credentials in Firebase Auth.",
            },
            { status: saRes.errorCode === "EMAIL_EXISTS" ? 409 : 400 }
          );
        }
        if (emailChangeRequested) {
          finalAuthEmail = requested.email;
        }
        authSyncMode = "service_account";
      } else {
        if (!secretCurrentPassword) {
          return NextResponse.json(
            {
              ok: false,
              error:
                "Missing member password verification token to apply credential changes. Ask the member to re-submit the request.",
            },
            { status: 400 }
          );
        }

        const signInCheck = await verifyUserPasswordWithFirebase(
          currentAuthEmail,
          secretCurrentPassword
        );
        if (!signInCheck.ok || !signInCheck.idToken) {
          return NextResponse.json(
            {
              ok: false,
              error:
                "The member's password changed after submitting this request. Ask the member to re-submit with their current password.",
            },
            { status: 400 }
          );
        }

        const tkRes = await updateFirebaseUserWithUserToken({
          idToken: signInCheck.idToken,
          email: emailChangeRequested ? requested.email : undefined,
          password: passwordChangeRequested && secretNewPassword ? secretNewPassword : undefined,
          displayName: requested.name || undefined,
        });

        if (!tkRes.ok) {
          return NextResponse.json(
            {
              ok: false,
              error: tkRes.errorMessage || "Failed to update Firebase Auth credentials.",
            },
            { status: tkRes.errorCode === "EMAIL_EXISTS" ? 409 : 400 }
          );
        }

        if (emailChangeRequested) {
          if (tkRes.emailUpdatedDirectly) {
            finalAuthEmail = requested.email;
            authSyncMode = "identity_toolkit_direct";
          } else {
            verificationEmailSent = tkRes.verificationEmailSent;
            authSyncMode = "portal_login_alias_and_verification_email";
          }
        } else {
          authSyncMode = "identity_toolkit_direct";
        }
      }
    }

    const previousEmails: string[] = Array.isArray(userData.previousEmails)
      ? [...userData.previousEmails]
      : [];
    if (emailChangeRequested && oldPortalEmail && !previousEmails.includes(oldPortalEmail)) {
      previousEmails.push(oldPortalEmail);
    }

    const updatedDept =
      requested.classLevel && requested.institution
        ? `${requested.classLevel} • ${requested.institution}`
        : requested.institution || requested.classLevel || userData.department || "";

    await setDoc(
      userRef,
      {
        memberCode,
        name: requested.name,
        username: requested.username,
        email: requested.email || oldPortalEmail,
        authEmail: finalAuthEmail,
        previousEmails,
        phone: requested.phone,
        gender: requested.gender,
        classLevel: requested.classLevel,
        institution: requested.institution,
        department: updatedDept,
        skills: requested.skills,
        bio: requested.bio,
        emailVerificationPending: emailChangeRequested
          ? Boolean(verificationEmailSent)
          : Boolean(userData.emailVerificationPending),
        ...(passwordChangeRequested
          ? { mustChangePassword: false, passwordChangedAt: nowIso }
          : {}),
        updatedAt: nowIso,
      },
      { merge: true }
    );

    // Non-fatal sync across recruitment, tasks, and checkouts
    try {
      const recRef = doc(db, "recruitment", targetUid);
      const recSnap = await getDoc(recRef);
      if (recSnap.exists()) {
        await updateDoc(recRef, {
          memberCode,
          name: requested.name,
          email: requested.email || oldPortalEmail,
          phone: requested.phone,
          gender: requested.gender,
          classLevel: requested.classLevel,
          institution: requested.institution,
          department: updatedDept,
        }).catch(() => {});
      }

      if (emailChangeRequested && oldPortalEmail && requested.email && oldPortalEmail !== requested.email) {
        const [taskSnap, checkoutSnap] = await Promise.all([
          getDocs(query(collection(db, "tasks"), where("assignedTo", "==", oldPortalEmail))),
          getDocs(query(collection(db, "checkouts"), where("checkedOutBy", "==", oldPortalEmail))),
        ]);

        await Promise.allSettled([
          ...taskSnap.docs.map((t) =>
            updateDoc(doc(db, "tasks", t.id), { assignedTo: requested.email })
          ),
          ...checkoutSnap.docs.map((c) =>
            updateDoc(doc(db, "checkouts", c.id), { checkedOutBy: requested.email })
          ),
        ]);
      }
    } catch (syncErr) {
      console.warn("[Profile Change Review] Non-fatal relational sync warning:", syncErr);
    }

    // Delete temporary secret payload immediately after approval
    await deleteDoc(secretRef).catch(() => {});

    await updateDoc(reqRef, {
      status: "approved",
      reviewedAt: nowIso,
      reviewedBy: adminCaller.email,
      ...(adminNote ? { adminNote } : {}),
      authSyncMode,
      verificationEmailSent,
    });

    // Notify member using their active Firebase Auth email (so Firestore notification rule matches)
    if (finalAuthEmail) {
      await addDoc(collection(db, "notifications"), {
        recipientEmail: finalAuthEmail,
        recipientName: requested.name || null,
        userId: targetUid,
        title: "Profile Changes Approved ✓",
        message: emailChangeRequested
          ? `Your profile update has been approved! Use "${requested.email}" to sign in from now on.${
              verificationEmailSent
                ? " A verification link was also sent to complete Firebase Auth sync."
                : ""
            }`
          : "Your requested profile changes have been approved and saved on the server.",
        type: "profile_change_reviewed",
        link: "/dashboard/profile",
        read: false,
        createdAt: serverTimestamp(),
        senderEmail: adminCaller.email,
        senderName: "RoboBee Admin",
        metadata: {
          requestId,
          status: "approved",
          emailChangeRequested,
          passwordChangeRequested,
          verificationEmailSent,
        },
      }).catch(() => {});
    }

    return NextResponse.json({
      ok: true,
      status: "approved",
      authSyncMode,
      verificationEmailSent,
      updatedEmail: requested.email || oldPortalEmail,
      memberCode,
    });
  } catch (err: any) {
    console.error("[Profile Change Review POST] Error:", err);
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to review profile change request." },
      { status: 500 }
    );
  }
}
