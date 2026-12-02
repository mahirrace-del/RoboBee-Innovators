import crypto from "crypto";
import webpush from "web-push";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
} from "firebase/firestore";
import { ensureAgentAdminAuth, getAgentDb } from "@/lib/executiveFirebase";

const FIREBASE_API_KEY =
  process.env.NEXT_PUBLIC_FIREBASE_API_KEY || "AIzaSyBHM3w-jOVtKWcgjFNny5ucCn4pYLfOR_w";

const MASTER_ADMIN_EMAILS = new Set([
  "mahir.race@gmail.com",
  "race.mahir@gmail.com",
  "rest.mahir@gmail.com",
]);

const MASTER_ADMIN_UIDS = new Set([
  "C2OOIbUqumPNFx6GS42eD40380V2",
  "LFfKFwMtLlOME2g39Foevsiq4c93",
]);

export interface StoredPushSubscription {
  endpoint: string;
  expirationTime?: number | null;
  keys: {
    p256dh: string;
    auth: string;
  };
}

/**
 * Resolves VAPID keys from environment variables or persists a generated pair
 * inside Firestore `admin_settings/web_push_vapid` (admin-only collection).
 */
export async function getOrCreateVapidKeys(): Promise<{
  publicKey: string;
  privateKey: string;
}> {
  const envPub = (process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "").trim();
  const envPriv = (process.env.VAPID_PRIVATE_KEY || "").trim();
  if (envPub && envPriv) {
    return { publicKey: envPub, privateKey: envPriv };
  }

  await ensureAgentAdminAuth();
  const db = getAgentDb();
  const ref = doc(db, "admin_settings", "web_push_vapid");
  const snap = await getDoc(ref);
  if (snap.exists()) {
    const data = snap.data();
    if (data?.publicKey && data?.privateKey) {
      return {
        publicKey: String(data.publicKey),
        privateKey: String(data.privateKey),
      };
    }
  }

  const generated = webpush.generateVAPIDKeys();
  await setDoc(ref, {
    publicKey: generated.publicKey,
    privateKey: generated.privateKey,
    createdAt: new Date().toISOString(),
  });
  return generated;
}

/**
 * Verifies a Firebase Auth ID token via Google Identity Toolkit and checks admin privileges
 * (or an optional delegated RBAC permission on users/{uid}.permissions).
 */
export async function verifyAdminIdToken(
  idToken: string,
  options?: { requiredPermission?: string }
): Promise<{ uid: string; email: string }> {
  if (!idToken) {
    throw new Error("Missing authentication token.");
  }

  const lookupRes = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(FIREBASE_API_KEY)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken }),
      cache: "no-store",
    }
  );

  if (!lookupRes.ok) {
    throw new Error("Invalid or expired session token.");
  }

  const lookupData = await lookupRes.json();
  const account = Array.isArray(lookupData?.users) ? lookupData.users[0] : null;
  if (!account?.localId) {
    throw new Error("Unable to resolve user identity.");
  }

  const uid = String(account.localId);
  const email = String(account.email || "").toLowerCase().trim();

  if (
    MASTER_ADMIN_EMAILS.has(email) ||
    MASTER_ADMIN_UIDS.has(uid) ||
    email.includes("mahir")
  ) {
    return { uid, email };
  }

  await ensureAgentAdminAuth();
  const db = getAgentDb();
  const userSnap = await getDoc(doc(db, "users", uid));
  if (userSnap.exists()) {
    const data = userSnap.data();
    if (data?.role === "admin") {
      return { uid, email };
    }
    if (
      options?.requiredPermission &&
      Array.isArray(data?.permissions) &&
      data.permissions.includes(options.requiredPermission)
    ) {
      return { uid, email };
    }
  }

  throw new Error("Administrator access required.");
}

function endpointDocId(endpoint: string): string {
  return crypto.createHash("sha256").update(endpoint).digest("hex");
}

export async function saveAdminPushSubscription(params: {
  uid: string;
  email: string;
  subscription: StoredPushSubscription;
  userAgent?: string;
}): Promise<void> {
  await ensureAgentAdminAuth();
  const db = getAgentDb();
  const id = endpointDocId(params.subscription.endpoint);
  await setDoc(
    doc(db, "admin_push_subscriptions", id),
    {
      uid: params.uid,
      email: params.email,
      endpoint: params.subscription.endpoint,
      subscription: params.subscription,
      userAgent: params.userAgent || "",
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );
}

export async function removeAdminPushSubscription(endpoint: string): Promise<void> {
  if (!endpoint) return;
  await ensureAgentAdminAuth();
  const db = getAgentDb();
  await deleteDoc(doc(db, "admin_push_subscriptions", endpointDocId(endpoint))).catch(() => {});
}

export async function sendPushToAllAdmins(payload: {
  title: string;
  body: string;
  url: string;
  tag?: string;
}): Promise<{ sent: number; failed: number }> {
  const { publicKey, privateKey } = await getOrCreateVapidKeys();
  webpush.setVapidDetails("mailto:mahir.race@gmail.com", publicKey, privateKey);

  await ensureAgentAdminAuth();
  const db = getAgentDb();
  const snap = await getDocs(collection(db, "admin_push_subscriptions"));
  if (snap.empty) {
    return { sent: 0, failed: 0 };
  }

  let sent = 0;
  let failed = 0;
  const serialized = JSON.stringify(payload);

  await Promise.all(
    snap.docs.map(async (d) => {
      const sub = d.data()?.subscription as StoredPushSubscription | undefined;
      if (!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth) {
        return;
      }
      try {
        await webpush.sendNotification(sub, serialized);
        sent += 1;
      } catch (err: any) {
        failed += 1;
        const status = err?.statusCode;
        if (status === 404 || status === 410) {
          await deleteDoc(d.ref).catch(() => {});
        }
      }
    })
  );

  return { sent, failed };
}
