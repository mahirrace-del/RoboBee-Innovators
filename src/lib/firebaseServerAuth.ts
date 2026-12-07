import crypto from "crypto";

const FIREBASE_API_KEY =
  process.env.NEXT_PUBLIC_FIREBASE_API_KEY || "AIzaSyBHM3w-jOVtKWcgjFNny5ucCn4pYLfOR_w";

const FIREBASE_PROJECT_ID =
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "smart-water-planting";

function getSecretKey(): Buffer {
  const seed =
    process.env.PROFILE_CRYPTO_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.FIREBASE_AGENT_PASSWORD ||
    "RoboBeeDefaultFallbackKey2026!";
  return crypto.createHash("sha256").update(seed).digest();
}

/**
 * Encrypts sensitive credential payloads (AES-256-GCM) before temporary Firestore storage.
 */
export function encryptSecretPayload(payload: Record<string, string>): string {
  const key = getSecretKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const json = JSON.stringify(payload);
  const encrypted = Buffer.concat([cipher.update(json, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString("base64")}.${authTag.toString("base64")}.${encrypted.toString("base64")}`;
}

/**
 * Decrypts AES-256-GCM credential payloads stored temporarily during pending review.
 */
export function decryptSecretPayload(encoded: string): Record<string, string> {
  if (!encoded || typeof encoded !== "string") {
    throw new Error("Encrypted credential payload is missing.");
  }
  const parts = encoded.split(".");
  if (parts.length !== 3) {
    throw new Error("Invalid encrypted credential payload format.");
  }
  const [ivB64, tagB64, dataB64] = parts;
  const iv = Buffer.from(ivB64, "base64");
  const authTag = Buffer.from(tagB64, "base64");
  const encrypted = Buffer.from(dataB64, "base64");
  const key = getSecretKey();
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
  return JSON.parse(decrypted);
}

/**
 * Verifies any Firebase Auth ID token via Google Identity Toolkit and returns UID + Auth email.
 */
export async function verifyFirebaseIdToken(
  idToken: string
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

  return {
    uid: String(account.localId),
    email: String(account.email || "").toLowerCase().trim(),
  };
}

/**
 * Verifies an email + password directly against Firebase Auth and returns an ID token on success.
 */
export async function verifyUserPasswordWithFirebase(
  email: string,
  password: string
): Promise<{ ok: boolean; idToken?: string; localId?: string; errorMessage?: string }> {
  const cleanEmail = (email || "").trim().toLowerCase();
  if (!cleanEmail || !password) {
    return { ok: false, errorMessage: "Email and password are required." };
  }

  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(FIREBASE_API_KEY)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: cleanEmail,
          password,
          returnSecureToken: true,
        }),
        cache: "no-store",
      }
    );

    const data = await res.json();
    if (!res.ok || !data?.idToken) {
      return {
        ok: false,
        errorMessage: data?.error?.message || "Invalid email or password.",
      };
    }

    return {
      ok: true,
      idToken: String(data.idToken),
      localId: data.localId ? String(data.localId) : undefined,
    };
  } catch (err: any) {
    return {
      ok: false,
      errorMessage: err?.message || "Failed to verify credentials with Firebase.",
    };
  }
}

interface ParsedServiceAccount {
  clientEmail: string;
  privateKey: string;
  projectId: string;
}

function getServiceAccountConfig(): ParsedServiceAccount | null {
  const rawJson = (process.env.FIREBASE_SERVICE_ACCOUNT_KEY || "").trim();
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson);
      if (parsed?.client_email && parsed?.private_key) {
        return {
          clientEmail: String(parsed.client_email),
          privateKey: String(parsed.private_key).replace(/\\n/g, "\n"),
          projectId: String(parsed.project_id || FIREBASE_PROJECT_ID),
        };
      }
    } catch {
      // Ignore malformed JSON and check individual env vars
    }
  }

  const clientEmail = (process.env.FIREBASE_CLIENT_EMAIL || "").trim();
  const privateKey = (process.env.FIREBASE_PRIVATE_KEY || "").replace(/\\n/g, "\n").trim();
  if (clientEmail && privateKey) {
    return {
      clientEmail,
      privateKey,
      projectId: FIREBASE_PROJECT_ID,
    };
  }

  return null;
}

export function hasFirebaseServiceAccount(): boolean {
  return Boolean(getServiceAccountConfig());
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function getGoogleIdentityAccessToken(sa: ParsedServiceAccount): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claimSet = base64UrlEncode(
    JSON.stringify({
      iss: sa.clientEmail,
      scope: "https://www.googleapis.com/auth/identitytoolkit",
      aud: "https://oauth2.googleapis.com/token",
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );
  const unsignedJwt = `${header}.${claimSet}`;
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(unsignedJwt);
  const signature = base64UrlEncode(signer.sign(sa.privateKey));
  const assertion = `${unsignedJwt}.${signature}`;

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }).toString(),
    cache: "no-store",
  });

  const tokenData = await tokenRes.json();
  if (!tokenRes.ok || !tokenData?.access_token) {
    throw new Error(
      tokenData?.error_description || tokenData?.error || "Failed to obtain Google OAuth token."
    );
  }
  return String(tokenData.access_token);
}

/**
 * Updates a Firebase Auth user directly on the server using Service Account privileges.
 */
export async function updateFirebaseUserWithServiceAccount(params: {
  uid: string;
  email?: string;
  password?: string;
  displayName?: string;
}): Promise<{ ok: boolean; errorCode?: string; errorMessage?: string }> {
  const sa = getServiceAccountConfig();
  if (!sa) {
    return {
      ok: false,
      errorCode: "NO_SERVICE_ACCOUNT",
      errorMessage: "Service account credentials are not configured.",
    };
  }

  try {
    const accessToken = await getGoogleIdentityAccessToken(sa);
    const bodyPayload: Record<string, unknown> = {
      localId: params.uid,
    };
    if (params.email) bodyPayload.email = params.email.trim().toLowerCase();
    if (params.password) bodyPayload.password = params.password;
    if (params.displayName) bodyPayload.displayName = params.displayName.trim();

    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(sa.projectId)}/accounts:update`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(bodyPayload),
        cache: "no-store",
      }
    );

    const data = await res.json();
    if (!res.ok) {
      return {
        ok: false,
        errorCode: data?.error?.message || String(res.status),
        errorMessage: data?.error?.message || "Failed to update Firebase Auth user via Service Account.",
      };
    }

    return { ok: true };
  } catch (err: any) {
    return {
      ok: false,
      errorCode: "SERVICE_ACCOUNT_ERROR",
      errorMessage: err?.message || "Service Account Auth update failed.",
    };
  }
}

/**
 * Updates Firebase Auth user password and/or email using a fresh Identity Toolkit idToken.
 * Handles Firebase Email Enumeration Protection cleanly by sending VERIFY_AND_CHANGE_EMAIL if direct email change is blocked.
 */
export async function updateFirebaseUserWithUserToken(params: {
  idToken: string;
  email?: string;
  password?: string;
  displayName?: string;
}): Promise<{
  ok: boolean;
  emailUpdatedDirectly: boolean;
  verificationEmailSent: boolean;
  errorCode?: string;
  errorMessage?: string;
}> {
  let activeIdToken = params.idToken;
  let emailUpdatedDirectly = false;
  let verificationEmailSent = false;

  try {
    // Step 1: Apply password and/or displayName first so we capture any rotated idToken
    if (params.password || params.displayName) {
      const updatePayload: Record<string, unknown> = {
        idToken: activeIdToken,
        returnSecureToken: true,
      };
      if (params.password) updatePayload.password = params.password;
      if (params.displayName) updatePayload.displayName = params.displayName.trim();

      const pwRes = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:update?key=${encodeURIComponent(FIREBASE_API_KEY)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(updatePayload),
          cache: "no-store",
        }
      );

      const pwData = await pwRes.json();
      if (!pwRes.ok) {
        return {
          ok: false,
          emailUpdatedDirectly: false,
          verificationEmailSent: false,
          errorCode: pwData?.error?.message || String(pwRes.status),
          errorMessage: pwData?.error?.message || "Failed to update password in Firebase Auth.",
        };
      }
      if (pwData?.idToken) {
        activeIdToken = String(pwData.idToken);
      }
    }

    // Step 2: Apply email update if requested
    if (params.email) {
      const cleanNewEmail = params.email.trim().toLowerCase();
      const emailRes = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:update?key=${encodeURIComponent(FIREBASE_API_KEY)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            idToken: activeIdToken,
            email: cleanNewEmail,
            returnSecureToken: true,
          }),
          cache: "no-store",
        }
      );

      const emailData = await emailRes.json();
      if (emailRes.ok) {
        emailUpdatedDirectly = true;
      } else {
        const errMsg = String(emailData?.error?.message || "");
        if (errMsg.includes("OPERATION_NOT_ALLOWED")) {
          // Firebase project has Email Enumeration Protection / require-verify enabled: send official verification email
          const oobRes = await fetch(
            `https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${encodeURIComponent(FIREBASE_API_KEY)}`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                requestType: "VERIFY_AND_CHANGE_EMAIL",
                idToken: activeIdToken,
                newEmail: cleanNewEmail,
              }),
              cache: "no-store",
            }
          );

          const oobData = await oobRes.json();
          if (!oobRes.ok) {
            const oobErr = String(oobData?.error?.message || "");
            return {
              ok: false,
              emailUpdatedDirectly: false,
              verificationEmailSent: false,
              errorCode: oobErr || errMsg,
              errorMessage:
                oobErr === "EMAIL_EXISTS"
                  ? "This email address is already used by another account."
                  : oobErr || errMsg || "Failed to send email verification link.",
            };
          }

          verificationEmailSent = true;
        } else {
          return {
            ok: false,
            emailUpdatedDirectly: false,
            verificationEmailSent: false,
            errorCode: errMsg || String(emailRes.status),
            errorMessage:
              errMsg === "EMAIL_EXISTS"
                ? "This email address is already used by another account."
                : errMsg || "Failed to update login email in Firebase Auth.",
          };
        }
      }
    }

    return {
      ok: true,
      emailUpdatedDirectly,
      verificationEmailSent,
    };
  } catch (err: any) {
    return {
      ok: false,
      emailUpdatedDirectly: false,
      verificationEmailSent: false,
      errorCode: "IDENTITY_TOOLKIT_ERROR",
      errorMessage: err?.message || "Failed to update Firebase Auth credentials.",
    };
  }
}

/**
 * Ensures an account always has an immutable Member ID (never changes an existing memberCode).
 */
export function ensureMemberCode(existingCode: string | undefined | null, uid: string): string {
  const clean = String(existingCode || "").trim();
  if (clean) return clean;
  return `RB-${uid.slice(0, 6).toUpperCase()}`;
}

/**
 * Triggers Firebase's official PASSWORD_RESET email for the specified user email.
 */
export async function sendFirebasePasswordResetEmail(
  email: string
): Promise<{ ok: boolean; errorCode?: string; errorMessage?: string }> {
  const cleanEmail = (email || "").trim().toLowerCase();
  if (!cleanEmail) {
    return {
      ok: false,
      errorCode: "INVALID_EMAIL",
      errorMessage: "A valid email address is required.",
    };
  }

  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${encodeURIComponent(FIREBASE_API_KEY)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestType: "PASSWORD_RESET",
          email: cleanEmail,
        }),
        cache: "no-store",
      }
    );

    const data = await res.json();
    if (!res.ok) {
      const code = String(data?.error?.message || String(res.status));
      return {
        ok: false,
        errorCode: code,
        errorMessage:
          code === "EMAIL_NOT_FOUND"
            ? "No Firebase Auth account exists for this email address."
            : code || "Failed to send Firebase password reset email.",
      };
    }

    return { ok: true };
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Failed to request Firebase password reset email.";
    return {
      ok: false,
      errorCode: "IDENTITY_TOOLKIT_ERROR",
      errorMessage: message,
    };
  }
}
