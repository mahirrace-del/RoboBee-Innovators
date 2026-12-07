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
import { sendPushToAllAdmins, verifyAdminIdToken } from "@/lib/webPushServer";
import {
  decryptSecretPayload,
  encryptSecretPayload,
  ensureMemberCode,
  hasFirebaseServiceAccount,
  updateFirebaseUserWithServiceAccount,
  updateFirebaseUserWithUserToken,
  verifyFirebaseIdToken,
  verifyUserPasswordWithFirebase,
} from "@/lib/firebaseServerAuth";
import {
  computeProfileDiffs,
  EDITABLE_PROFILE_FIELDS,
  normalizeProfileValues,
  ProfileChangeValues,
} from "@/lib/profileChangeTypes";

export const runtime = "nodejs";

function extractBearerToken(req: NextRequest): string {
  const authHeader = req.headers.get("authorization") || "";
  return authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
}

function isValidEmailFormat(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

async function isEmailTakenByOtherUser(
  db: ReturnType<typeof getAgentDb>,
  candidateEmail: string,
  ownUid: string
): Promise<boolean> {
  const clean = candidateEmail.trim().toLowerCase();
  if (!clean) return false;

  const [snapEmail, snapAuthEmail] = await Promise.all([
    getDocs(query(collection(db, "users"), where("email", "==", clean))),
    getDocs(query(collection(db, "users"), where("authEmail", "==", clean))),
  ]);

  const conflictInEmail = snapEmail.docs.some((d) => d.id !== ownUid);
  const conflictInAuth = snapAuthEmail.docs.some((d) => d.id !== ownUid);
  return conflictInEmail || conflictInAuth;
}

export async function GET(req: NextRequest) {
  try {
    const idToken = extractBearerToken(req);
    if (!idToken) {
      return NextResponse.json({ ok: false, error: "Authentication token required." }, { status: 401 });
    }

    const caller = await verifyFirebaseIdToken(idToken);
    const scope = req.nextUrl.searchParams.get("scope") || "mine";

    await ensureAgentAdminAuth();
    const db = getAgentDb();

    if (scope === "all") {
      try {
        await verifyAdminIdToken(idToken, { requiredPermission: "manage_members" });
      } catch (authErr: any) {
        return NextResponse.json(
          { ok: false, error: authErr?.message || "Administrator access required." },
          { status: 403 }
        );
      }

      const snap = await getDocs(collection(db, "profile_change_requests"));
      const requests = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a: any, b: any) => {
          const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
          const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
          return tb - ta;
        });

      return NextResponse.json({ ok: true, requests });
    }

    const mineSnap = await getDocs(
      query(collection(db, "profile_change_requests"), where("uid", "==", caller.uid))
    );
    const requests = mineSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a: any, b: any) => {
        const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        return tb - ta;
      });

    return NextResponse.json({ ok: true, requests });
  } catch (err: any) {
    console.error("[Profile Change Requests GET] Error:", err);
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to load profile change requests." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const idToken = extractBearerToken(req);
    if (!idToken) {
      return NextResponse.json({ ok: false, error: "Authentication token required." }, { status: 401 });
    }

    const caller = await verifyFirebaseIdToken(idToken);
    const body = await req.json();

    await ensureAgentAdminAuth();
    const db = getAgentDb();

    const userRef = doc(db, "users", caller.uid);
    const userSnap = await getDoc(userRef);
    const userData: Record<string, any> = userSnap.exists() ? userSnap.data() : {};

    // Member ID is strictly immutable: never accept a replacement from request body
    const memberCode = ensureMemberCode(userData.memberCode, caller.uid);
    const currentPortalEmail = String(userData.email || caller.email || "")
      .trim()
      .toLowerCase();
    const currentAuthEmail = String(userData.authEmail || caller.email || currentPortalEmail)
      .trim()
      .toLowerCase();

    const currentValues: ProfileChangeValues = normalizeProfileValues({
      name: userData.name || "",
      username: userData.username || "",
      email: currentPortalEmail,
      phone: userData.phone || "",
      gender: userData.gender || "",
      classLevel: userData.classLevel || "",
      institution: userData.institution || userData.department || "",
      skills: userData.skills || "",
      bio: userData.bio || "",
    });

    // Whitelist ONLY editable profile fields
    const requestedValues: ProfileChangeValues = { ...currentValues };
    for (const field of EDITABLE_PROFILE_FIELDS) {
      if (body && Object.prototype.hasOwnProperty.call(body, field) && body[field] !== undefined) {
        const val = String(body[field] ?? "").trim();
        requestedValues[field] = field === "email" ? val.toLowerCase() : val;
      }
    }

    const newPassword = typeof body?.newPassword === "string" ? body.newPassword : "";
    const currentPassword = typeof body?.currentPassword === "string" ? body.currentPassword : "";

    const diffs = computeProfileDiffs(currentValues, requestedValues);
    const changedFields = diffs.map((d) => d.field);
    const emailChangeRequested = changedFields.includes("email");
    const passwordChangeRequested = newPassword.length > 0;

    if (changedFields.length === 0 && !passwordChangeRequested) {
      return NextResponse.json(
        { ok: false, error: "No profile or password changes detected." },
        { status: 400 }
      );
    }

    if (emailChangeRequested) {
      if (!isValidEmailFormat(requestedValues.email)) {
        return NextResponse.json(
          { ok: false, error: "Please enter a valid email address." },
          { status: 400 }
        );
      }
      const taken = await isEmailTakenByOtherUser(db, requestedValues.email, caller.uid);
      if (taken) {
        return NextResponse.json(
          { ok: false, error: "This email address is already linked to another member account." },
          { status: 409 }
        );
      }
    }

    if (passwordChangeRequested && newPassword.length < 6) {
      return NextResponse.json(
        { ok: false, error: "New password must be at least 6 characters long." },
        { status: 400 }
      );
    }

    // Determine whether caller is verified Admin requesting direct immediate save
    let isVerifiedAdmin = false;
    if (body?.applyImmediately === true) {
      try {
        await verifyAdminIdToken(idToken);
        isVerifiedAdmin = true;
      } catch {
        isVerifiedAdmin = false;
      }
    }

    const requiresCredentialCheck = emailChangeRequested || passwordChangeRequested;
    let verifiedSignInToken = "";

    if (requiresCredentialCheck) {
      if (!currentPassword) {
        if (!(isVerifiedAdmin && hasFirebaseServiceAccount())) {
          return NextResponse.json(
            {
              ok: false,
              error: "Current password is required to change your login email or password.",
            },
            { status: 400 }
          );
        }
      } else {
        const pwCheck = await verifyUserPasswordWithFirebase(currentAuthEmail, currentPassword);
        if (!pwCheck.ok || !pwCheck.idToken) {
          return NextResponse.json(
            { ok: false, error: "Current password is incorrect. Please check and try again." },
            { status: 400 }
          );
        }
        verifiedSignInToken = pwCheck.idToken;
      }
    }

    const nowIso = new Date().toISOString();
    const updatedDept =
      requestedValues.classLevel && requestedValues.institution
        ? `${requestedValues.classLevel} • ${requestedValues.institution}`
        : requestedValues.institution || requestedValues.classLevel || userData.department || "";

    // Direct immediate update path ONLY for verified Admins updating their own profile
    if (isVerifiedAdmin && body?.applyImmediately === true) {
      let finalAuthEmail = currentAuthEmail;
      let verificationEmailSent = false;
      let authSyncMode = "none";

      if (requiresCredentialCheck) {
        if (hasFirebaseServiceAccount()) {
          const saRes = await updateFirebaseUserWithServiceAccount({
            uid: caller.uid,
            email: emailChangeRequested ? requestedValues.email : undefined,
            password: passwordChangeRequested ? newPassword : undefined,
            displayName: requestedValues.name,
          });
          if (!saRes.ok) {
            return NextResponse.json(
              { ok: false, error: saRes.errorMessage || "Failed to update Firebase Auth credentials." },
              { status: 400 }
            );
          }
          if (emailChangeRequested) finalAuthEmail = requestedValues.email;
          authSyncMode = "service_account";
        } else {
          const tkRes = await updateFirebaseUserWithUserToken({
            idToken: verifiedSignInToken,
            email: emailChangeRequested ? requestedValues.email : undefined,
            password: passwordChangeRequested ? newPassword : undefined,
            displayName: requestedValues.name,
          });
          if (!tkRes.ok) {
            return NextResponse.json(
              { ok: false, error: tkRes.errorMessage || "Failed to update Firebase Auth credentials." },
              { status: 400 }
            );
          }
          if (emailChangeRequested) {
            if (tkRes.emailUpdatedDirectly) {
              finalAuthEmail = requestedValues.email;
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

      const prevEmails: string[] = Array.isArray(userData.previousEmails)
        ? [...userData.previousEmails]
        : [];
      if (emailChangeRequested && currentPortalEmail && !prevEmails.includes(currentPortalEmail)) {
        prevEmails.push(currentPortalEmail);
      }

      await setDoc(
        userRef,
        {
          memberCode,
          name: requestedValues.name,
          username: requestedValues.username,
          email: requestedValues.email,
          authEmail: finalAuthEmail,
          previousEmails: prevEmails,
          phone: requestedValues.phone,
          gender: requestedValues.gender,
          classLevel: requestedValues.classLevel,
          institution: requestedValues.institution,
          department: updatedDept,
          skills: requestedValues.skills,
          bio: requestedValues.bio,
          emailVerificationPending: Boolean(emailChangeRequested && verificationEmailSent),
          updatedAt: nowIso,
        },
        { merge: true }
      );

      return NextResponse.json({
        ok: true,
        appliedImmediately: true,
        authSyncMode,
        verificationEmailSent,
        changedFields,
      });
    }

    let passwordUpdatedImmediately = false;
    let remainingPasswordChangeRequested = passwordChangeRequested;

    // If the member is currently on an admin-issued temporary password, let them replace it immediately
    if (passwordChangeRequested && Boolean(userData.mustChangePassword)) {
      if (hasFirebaseServiceAccount()) {
        const saRes = await updateFirebaseUserWithServiceAccount({
          uid: caller.uid,
          password: newPassword,
        });
        if (!saRes.ok) {
          return NextResponse.json(
            { ok: false, error: saRes.errorMessage || "Failed to update password in Firebase Auth." },
            { status: 400 }
          );
        }
      } else {
        const tkRes = await updateFirebaseUserWithUserToken({
          idToken: verifiedSignInToken,
          password: newPassword,
        });
        if (!tkRes.ok) {
          return NextResponse.json(
            { ok: false, error: tkRes.errorMessage || "Failed to update password in Firebase Auth." },
            { status: 400 }
          );
        }
      }

      await setDoc(
        userRef,
        {
          mustChangePassword: false,
          passwordChangedAt: nowIso,
          updatedAt: nowIso,
        },
        { merge: true }
      );

      passwordUpdatedImmediately = true;
      remainingPasswordChangeRequested = false;

      if (changedFields.length === 0) {
        return NextResponse.json({
          ok: true,
          appliedImmediately: true,
          passwordUpdatedImmediately: true,
          changedFields: [],
        });
      }
    }

    // Standard Member approval-queue flow: cancel any prior pending requests for this member first
    const existingPendingSnap = await getDocs(
      query(
        collection(db, "profile_change_requests"),
        where("uid", "==", caller.uid),
        where("status", "==", "pending")
      )
    );

    await Promise.allSettled(
      existingPendingSnap.docs.map(async (d) => {
        await updateDoc(doc(db, "profile_change_requests", d.id), {
          status: "cancelled",
          reviewedAt: nowIso,
          adminNote: "Superseded by a newer profile change request.",
        });
        await deleteDoc(doc(db, "profile_change_secrets", d.id)).catch(() => {});
      })
    );

    const requestRef = doc(collection(db, "profile_change_requests"));
    const requestId = requestRef.id;

    await setDoc(requestRef, {
      uid: caller.uid,
      memberCode,
      currentEmail: currentPortalEmail,
      currentAuthEmail,
      memberName: currentValues.name || requestedValues.name || "Member",
      currentValues,
      requestedValues,
      changedFields,
      emailChangeRequested,
      passwordChangeRequested: remainingPasswordChangeRequested,
      status: "pending",
      createdAt: nowIso,
    });

    if (emailChangeRequested || remainingPasswordChangeRequested) {
      const secretPayload: Record<string, string> = {
        currentPassword: passwordUpdatedImmediately ? newPassword : currentPassword,
      };
      if (remainingPasswordChangeRequested) {
        secretPayload.newPassword = newPassword;
      }
      await setDoc(doc(db, "profile_change_secrets", requestId), {
        uid: caller.uid,
        ciphertext: encryptSecretPayload(secretPayload),
        createdAt: nowIso,
      });
    }

    // Ensure Member ID is persisted on user doc if missing (never overwriting an existing one)
    if (!userData.memberCode) {
      await setDoc(userRef, { memberCode }, { merge: true }).catch(() => {});
    }

    const changeSummaryParts = [
      ...changedFields.map((f) => f),
      ...(remainingPasswordChangeRequested ? ["password"] : []),
    ];
    const changeSummary = changeSummaryParts.join(", ");

    // Non-fatal Admin in-app notification + Mobile/PWA Push Alert
    await Promise.allSettled([
      addDoc(collection(db, "notifications"), {
        recipientEmail: "mahir.race@gmail.com",
        recipientName: "Mostakim Rahman Mahir",
        title: `Profile Change Request: ${currentValues.name || requestedValues.name || memberCode}`,
        message: `${currentValues.name || memberCode} (${memberCode}) requested approval to update: ${changeSummary}.`,
        type: "profile_change_request",
        link: "/dashboard/members?tab=profile_requests",
        read: false,
        createdAt: serverTimestamp(),
        senderEmail: currentAuthEmail,
        senderName: currentValues.name || memberCode,
        metadata: {
          requestId,
          uid: caller.uid,
          memberCode,
          changedFields,
          emailChangeRequested,
          passwordChangeRequested: remainingPasswordChangeRequested,
        },
      }),
      sendPushToAllAdmins({
        title: `Profile Change Request: ${currentValues.name || memberCode}`,
        body: `Requested updates (${changeSummary}) awaiting your approval.`,
        url: "/dashboard/members?tab=profile_requests",
        tag: `robobee-profile-req-${requestId}`,
      }),
    ]);

    return NextResponse.json({
      ok: true,
      requestId,
      memberCode,
      changedFields,
      emailChangeRequested,
      passwordChangeRequested: remainingPasswordChangeRequested,
      passwordUpdatedImmediately,
    });
  } catch (err: any) {
    console.error("[Profile Change Requests POST] Error:", err);
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to submit profile change request." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const idToken = extractBearerToken(req);
    if (!idToken) {
      return NextResponse.json({ ok: false, error: "Authentication token required." }, { status: 401 });
    }

    const caller = await verifyFirebaseIdToken(idToken);
    const requestId = req.nextUrl.searchParams.get("id") || "";
    if (!requestId) {
      return NextResponse.json({ ok: false, error: "Request id is required." }, { status: 400 });
    }

    await ensureAgentAdminAuth();
    const db = getAgentDb();

    const reqRef = doc(db, "profile_change_requests", requestId);
    const reqSnap = await getDoc(reqRef);
    if (!reqSnap.exists()) {
      return NextResponse.json({ ok: false, error: "Request not found." }, { status: 404 });
    }

    const reqData = reqSnap.data();
    if (reqData.uid === caller.uid && reqData.status === "pending") {
      await updateDoc(reqRef, {
        status: "cancelled",
        reviewedAt: new Date().toISOString(),
        adminNote: "Cancelled by member.",
      });
      await deleteDoc(doc(db, "profile_change_secrets", requestId)).catch(() => {});
      return NextResponse.json({ ok: true, cancelled: true });
    }

    try {
      await verifyAdminIdToken(idToken, { requiredPermission: "manage_members" });
    } catch {
      return NextResponse.json(
        { ok: false, error: "You do not have permission to delete this request." },
        { status: 403 }
      );
    }

    await deleteDoc(reqRef);
    await deleteDoc(doc(db, "profile_change_secrets", requestId)).catch(() => {});
    return NextResponse.json({ ok: true, deleted: true });
  } catch (err: any) {
    console.error("[Profile Change Requests DELETE] Error:", err);
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to remove profile change request." },
      { status: 500 }
    );
  }
}
