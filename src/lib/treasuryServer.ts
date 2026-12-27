import { NextRequest } from "next/server";
import { addDoc, collection, doc, getDoc, serverTimestamp } from "firebase/firestore";
import { hasServerTreasuryAccess, supabaseAdmin } from "@/lib/supabase";
import { ensureAgentAdminAuth, getAgentDb } from "@/lib/executiveFirebase";
import { verifyFirebaseIdToken } from "@/lib/firebaseServerAuth";
import { sendPushToAllAdmins, verifyAdminIdToken } from "@/lib/webPushServer";
import type { TreasuryAccount, TreasuryCategory, TreasuryFiscalYear } from "@/lib/treasuryTypes";

export const RECEIPT_BUCKET = "treasury-receipts";
export const ROBOBEE_BKASH_NUMBER = "01902821018";

const FOUNDER_PERSONAL_EMAILS = new Set([
  "mahir.race@gmail.com",
  "race.mahir@gmail.com",
  "rest.mahir@gmail.com",
]);

const FOUNDER_PERSONAL_UIDS = new Set([
  "GthIHbqOqvbDpvmEwQVkAq5T6fA2",
  "C2OOIbUqumPNFx6GS42eD40380V2",
]);

export function isFounderIdentity(email?: string | null, uid?: string | null): boolean {
  const normEmail = String(email || "").toLowerCase().trim();
  if (normEmail === "robobee.agent@robobeeinnovators.org") return false;
  if (uid === "LFfKFwMtLlOME2g39Foevsiq4c93") return false;
  return (
    FOUNDER_PERSONAL_EMAILS.has(normEmail) ||
    (Boolean(uid) && FOUNDER_PERSONAL_UIDS.has(String(uid)))
  );
}

export class FounderForbiddenError extends Error {
  status = 403;
  constructor() {
    super("Confidential Founder Vault access is restricted strictly to the Founder.");
  }
}

export class TreasuryConfigError extends Error {
  status = 503;
  constructor() {
    super(
      "Server Treasury credentials are missing. Configure SUPABASE_SERVICE_ROLE_KEY or GEMINI_API_KEY in server environment variables."
    );
  }
}

export function assertSupabaseServiceRole(): void {
  if (!hasServerTreasuryAccess) {
    throw new TreasuryConfigError();
  }
}

export function getYearMonths(year: number): string[] {
  return Array.from({ length: 12 }, (_, idx) => `${year}-${String(idx + 1).padStart(2, "0")}`);
}

export async function getFiscalYearsState(): Promise<{
  fiscalYears: TreasuryFiscalYear[];
  activeYear: number;
}> {
  const { data, error } = await supabaseAdmin
    .from("treasury_fiscal_years")
    .select("*")
    .order("year", { ascending: false });

  if (error) throw error;

  let rows: TreasuryFiscalYear[] = (data || []).map((r) => ({
    ...r,
    year: Number(r.year),
    opening_balances_bdt:
      r.opening_balances_bdt && typeof r.opening_balances_bdt === "object"
        ? r.opening_balances_bdt
        : {},
  }));

  if (rows.length === 0) {
    const fallbackYear = new Date().getFullYear();
    const { data: created } = await supabaseAdmin
      .from("treasury_fiscal_years")
      .insert({
        year: fallbackYear,
        label: `FY ${fallbackYear}`,
        status: "open",
        is_active: true,
        carry_forward_balances: false,
        opening_balances_bdt: {},
        opened_by_name: "System",
      })
      .select("*")
      .single();
    if (created) {
      rows = [{ ...created, year: Number(created.year), opening_balances_bdt: {} }];
    }
  }

  const activeRow = rows.find((r) => r.is_active) || rows[0];
  return {
    fiscalYears: rows,
    activeYear: activeRow ? activeRow.year : new Date().getFullYear(),
  };
}

export interface AuthenticatedCaller {
  uid: string;
  email: string;
  name: string;
  role: string;
}

export function extractBearerToken(req: NextRequest): string {
  const header = req.headers.get("authorization") || "";
  return header.startsWith("Bearer ") ? header.slice(7).trim() : "";
}

export function getCurrentMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

export function getRecentMonths(count = 6): string[] {
  const now = new Date();
  const months: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  }
  return months;
}

export async function requireMemberAuth(req: NextRequest): Promise<AuthenticatedCaller> {
  const token = extractBearerToken(req);
  if (!token) throw new Error("Authentication token required.");
  const verified = await verifyFirebaseIdToken(token);

  let name = verified.email || "Member";
  let role = "member";
  try {
    await ensureAgentAdminAuth();
    const db = getAgentDb();
    const snap = await getDoc(doc(db, "users", verified.uid));
    if (snap.exists()) {
      const data = snap.data();
      name = String(data.name || data.displayName || verified.email || "Member");
      role = String(data.role || "member");
    }
  } catch {
    // Non-fatal fallback
  }

  return {
    uid: verified.uid,
    email: String(verified.email || "").toLowerCase().trim(),
    name,
    role,
  };
}

export async function requireAdminOrPerm(
  req: NextRequest,
  requiredPermission: string | string[] = "manage_finance"
): Promise<AuthenticatedCaller> {
  const token = extractBearerToken(req);
  if (!token) throw new Error("Authentication token required.");

  const perms = Array.isArray(requiredPermission) ? requiredPermission : [requiredPermission];
  let caller: { uid: string; email: string } | null = null;
  let lastErr: Error | null = null;

  for (const perm of perms) {
    try {
      caller = await verifyAdminIdToken(token, { requiredPermission: perm });
      break;
    } catch (err: any) {
      lastErr = err;
    }
  }
  if (!caller) {
    throw lastErr || new Error("Administrator access required.");
  }

  let name = caller.email || "Admin";
  let role = "admin";
  try {
    await ensureAgentAdminAuth();
    const db = getAgentDb();
    const snap = await getDoc(doc(db, "users", caller.uid));
    if (snap.exists()) {
      const data = snap.data();
      name = String(data.name || data.displayName || caller.email || "Admin");
      role = String(data.role || "admin");
    }
  } catch {
    // Non-fatal
  }

  return { uid: caller.uid, email: caller.email, name, role };
}

export async function requireFounderOnly(req: NextRequest): Promise<AuthenticatedCaller> {
  const token = extractBearerToken(req);
  if (!token) throw new Error("Authentication token required.");
  const verified = await verifyFirebaseIdToken(token);
  if (!isFounderIdentity(verified.email, verified.uid)) {
    throw new FounderForbiddenError();
  }
  return {
    uid: verified.uid,
    email: verified.email,
    name: "Mostakim Rahman Mahir",
    role: "founder",
  };
}

/**
 * Validates and uploads a base64 image data URL into private Supabase Storage.
 * Returns the storage path inside `treasury-receipts`.
 */
export async function uploadReceiptDataUrl(
  dataUrl: string,
  folder: "ledger" | "submissions" | "claims" | "competitions"
): Promise<string> {
  const match = dataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,(.+)$/i);
  if (!match) {
    throw new Error("Receipt must be a valid JPEG, PNG, or WebP image.");
  }
  const mime = match[1].toLowerCase() === "image/jpg" ? "image/jpeg" : match[1].toLowerCase();
  const base64 = match[2];
  const buffer = Buffer.from(base64, "base64");

  if (buffer.length > 3 * 1024 * 1024) {
    throw new Error("Receipt image must be smaller than 3 MB.");
  }

  const ext = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
  const path = `${folder}/${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.${ext}`;

  const { error } = await supabaseAdmin.storage.from(RECEIPT_BUCKET).upload(path, buffer, {
    contentType: mime,
    upsert: false,
  });

  if (error) {
    throw new Error(`Failed to upload receipt image: ${error.message}`);
  }
  return path;
}

/**
 * Batch signs storage paths (1-hour expiry) for private receipt viewing.
 */
export async function signReceiptUrls(paths: Array<string | null | undefined>): Promise<Record<string, string>> {
  const unique = Array.from(new Set(paths.filter((p): p is string => Boolean(p && p.trim()))));
  if (unique.length === 0) return {};

  const { data, error } = await supabaseAdmin.storage
    .from(RECEIPT_BUCKET)
    .createSignedUrls(unique, 3600);

  const map: Record<string, string> = {};
  if (!error && Array.isArray(data)) {
    data.forEach((entry) => {
      if (entry?.path && entry?.signedUrl) {
        map[entry.path] = entry.signedUrl;
      }
    });
  }
  return map;
}

export async function logAudit(params: {
  entityType: string;
  entityId: string;
  memberUid?: string | null;
  action: string;
  actorUid: string;
  actorName?: string | null;
  beforeJson?: any;
  afterJson?: any;
  reason?: string | null;
  isFounderConfidential?: boolean;
}): Promise<void> {
  await supabaseAdmin.from("audit_logs").insert({
    entity_type: params.entityType,
    entity_id: params.entityId,
    member_uid: params.memberUid || null,
    action: params.action,
    actor_uid: params.actorUid,
    actor_name: params.actorName || null,
    before_json: params.beforeJson ?? null,
    after_json: params.afterJson ?? null,
    reason: params.reason || null,
    is_founder_confidential: Boolean(params.isFounderConfidential),
  });
}

export async function notifyUser(params: {
  userId: string;
  recipientEmail?: string | null;
  recipientName?: string | null;
  title: string;
  message: string;
  type: string;
  link: string;
  senderEmail?: string | null;
  senderName?: string | null;
  metadata?: Record<string, any>;
}): Promise<void> {
  try {
    await ensureAgentAdminAuth();
    const db = getAgentDb();

    let targetEmail = (params.recipientEmail || "").toLowerCase().trim();
    if (!targetEmail && params.userId) {
      const userSnap = await getDoc(doc(db, "users", params.userId));
      if (userSnap.exists()) {
        const d = userSnap.data();
        targetEmail = String(d.authEmail || d.email || "").toLowerCase().trim();
      }
    }

    await addDoc(collection(db, "notifications"), {
      userId: params.userId,
      recipientEmail: targetEmail || params.userId,
      recipientName: params.recipientName || null,
      title: params.title,
      message: params.message,
      type: params.type,
      link: params.link,
      read: false,
      createdAt: serverTimestamp(),
      senderEmail: params.senderEmail || null,
      senderName: params.senderName || "RoboBee Operations",
      metadata: params.metadata || {},
    });
  } catch (err) {
    console.warn("[treasuryServer] notifyUser warning:", err);
  }
}

export async function notifyAdmins(params: {
  title: string;
  message: string;
  type: string;
  link: string;
  senderEmail?: string | null;
  senderName?: string | null;
  metadata?: Record<string, any>;
  sendPush?: boolean;
}): Promise<void> {
  try {
    await ensureAgentAdminAuth();
    const db = getAgentDb();
    await addDoc(collection(db, "notifications"), {
      recipientEmail: "race.mahir@gmail.com",
      recipientName: "Admin",
      title: params.title,
      message: params.message,
      type: params.type,
      link: params.link,
      read: false,
      createdAt: serverTimestamp(),
      senderEmail: params.senderEmail || null,
      senderName: params.senderName || "RoboBee Portal",
      metadata: params.metadata || {},
    });
    if (params.sendPush) {
      await sendPushToAllAdmins({
        title: params.title,
        body: params.message,
        url: params.link,
        tag: params.type,
      }).catch(() => {});
    }
  } catch (err) {
    console.warn("[treasuryServer] notifyAdmins warning:", err);
  }
}

/**
 * Ensures a member_fee_profiles row exists in Supabase for the given Firebase user.
 */
export async function ensureMemberFeeProfile(
  uid: string,
  userData: {
    name?: string;
    email?: string;
    memberCode?: string;
    role?: string;
    joinedAt?: string;
    createdAt?: string;
    accessPaused?: boolean;
    billingStartMonth?: string;
  }
) {
  const explicitStartMonth =
    userData.billingStartMonth && /^\d{4}-\d{2}$/.test(userData.billingStartMonth)
      ? userData.billingStartMonth
      : null;

  const { data: existing } = await supabaseAdmin
    .from("member_fee_profiles")
    .select("*")
    .eq("member_uid", uid)
    .maybeSingle();

  if (existing) {
    // Keep display metadata fresh without overriding billing config (unless billingStartMonth explicitly passed)
    const needsSync =
      (userData.name && userData.name !== existing.member_name) ||
      (userData.email && userData.email !== existing.member_email) ||
      (userData.memberCode && userData.memberCode !== existing.member_code) ||
      (explicitStartMonth && explicitStartMonth !== existing.billing_start_month);
    if (needsSync) {
      const { data: updated } = await supabaseAdmin
        .from("member_fee_profiles")
        .update({
          member_name: userData.name || existing.member_name,
          member_email: userData.email || existing.member_email,
          member_code: userData.memberCode || existing.member_code,
          ...(explicitStartMonth ? { billing_start_month: explicitStartMonth } : {}),
          updated_at: new Date().toISOString(),
        })
        .eq("member_uid", uid)
        .select("*")
        .single();
      return updated || existing;
    }
    return existing;
  }

  const isExempt = userData.role === "admin";
  const currentMonth = getCurrentMonthKey();
  const { data: created, error } = await supabaseAdmin
    .from("member_fee_profiles")
    .insert({
      member_uid: uid,
      member_code: userData.memberCode || null,
      member_name: userData.name || userData.email || "Member",
      member_email: userData.email || null,
      billing_status: isExempt ? "exempt" : "standard",
      enrollment_fee_bdt: isExempt ? 0 : 1000,
      monthly_fee_bdt: isExempt ? 0 : 1000,
      billing_start_month: explicitStartMonth || currentMonth,
      access_paused: Boolean(userData.accessPaused),
      updated_by_uid: "system",
    })
    .select("*")
    .single();

  if (error) {
    throw error;
  }
  return created;
}

export async function getAccountsAndCategories(): Promise<{
  accounts: TreasuryAccount[];
  categories: TreasuryCategory[];
}> {
  const [accRes, catRes] = await Promise.all([
    supabaseAdmin.from("treasury_accounts").select("*").eq("is_active", true).order("sort_order"),
    supabaseAdmin.from("treasury_categories").select("*").eq("is_active", true).order("sort_order"),
  ]);
  if (accRes.error) throw accRes.error;
  if (catRes.error) throw catRes.error;
  return {
    accounts: (accRes.data || []).map((a) => ({
      ...a,
      opening_balance_bdt: Number(a.opening_balance_bdt || 0),
    })),
    categories: catRes.data || [],
  };
}

export function resolveAccountForMethod(
  accounts: TreasuryAccount[],
  method: string
): TreasuryAccount | undefined {
  const lower = method.toLowerCase();
  if (lower.includes("bkash")) {
    return accounts.find((a) => a.account_type === "mobile_money") || accounts[0];
  }
  if (lower.includes("bank")) {
    return accounts.find((a) => a.account_type === "bank") || accounts[0];
  }
  return accounts.find((a) => a.account_type === "cash") || accounts[0];
}
