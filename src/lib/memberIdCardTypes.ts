import { getUserRoleBadge } from "@/lib/permissions";

export interface MemberIdCardSavedOverrides {
  memberId?: string;
  name?: string;
  role?: string;
  discipline?: string;
  validFrom?: string;
  credentialCode?: string;
  bloodGroup?: string;
  division?: string;
  authorization?: string;
  phone?: string;
  email?: string;
  address?: string;
  badgeTag?: string;
  photoDataUrl?: string;
  photoZoom?: number;
  photoOffsetY?: number;
  updatedAt?: string;
  updatedBy?: string;
}

export interface MemberIdCardData {
  uid: string;
  memberId: string;
  name: string;
  role: string;
  discipline: string;
  validFrom: string;
  credentialCode: string;
  bloodGroup: string;
  division: string;
  authorization: string;
  phone: string;
  email: string;
  address: string;
  badgeTag: string;
  photoDataUrl: string;
  photoZoom: number;
  photoOffsetY: number;
}

const FOUNDER_EMAILS = new Set([
  "mahir.race@gmail.com",
  "race.mahir@gmail.com",
  "rest.mahir@gmail.com",
]);

function extractYearFromTimestamp(val: unknown): string {
  if (!val) return "";
  if (typeof val === "string") {
    const match = val.match(/\b(20\d{2})\b/);
    if (match) return match[1];
    const parsed = new Date(val);
    if (!Number.isNaN(parsed.getTime())) return String(parsed.getFullYear());
  }
  if (typeof val === "object" && val !== null && "toDate" in val && typeof (val as { toDate?: unknown }).toDate === "function") {
    const d = (val as { toDate: () => unknown }).toDate();
    if (d instanceof Date && !Number.isNaN(d.getTime())) return String(d.getFullYear());
  }
  if (typeof val === "object" && val !== null && "seconds" in val) {
    const sec = Number((val as { seconds?: unknown }).seconds);
    if (Number.isFinite(sec) && sec > 0) return String(new Date(sec * 1000).getFullYear());
  }
  return "";
}

export function formatBdPhoneForCard(raw: unknown): string {
  const s = String(raw || "").trim();
  if (!s) return "+880 1902-821018";
  const digits = s.replace(/\D/g, "");
  if (digits.startsWith("880") && digits.length === 13) {
    return `+880 ${digits.slice(3, 7)}-${digits.slice(7)}`;
  }
  if (digits.startsWith("01") && digits.length === 11) {
    return `+880 ${digits.slice(1, 5)}-${digits.slice(5)}`;
  }
  return s;
}

export function buildCredentialCode(validFrom: string, memberId: string): string {
  const yearMatch = String(validFrom || "").match(/(20\d{2})/);
  const year = yearMatch ? yearMatch[1] : "2025";
  const seq = String(memberId || "RB-001").split("-").pop() || "001";
  return `${year}:${seq}`;
}

/**
 * Combines canonical Firestore profile fields with any saved `user.idCard` customizations.
 * Uses start-date-only `validFrom` (no end year) as required.
 */
export function deriveMemberIdCardData(userDoc: Record<string, unknown>): MemberIdCardData {
  const uid = String(userDoc.uid || userDoc.id || "").trim();
  const saved: MemberIdCardSavedOverrides =
    userDoc.idCard && typeof userDoc.idCard === "object" ? userDoc.idCard : {};

  const email = String(saved.email || userDoc.email || "").trim().toLowerCase();
  const isFounder =
    FOUNDER_EMAILS.has(email) ||
    uid === "GthIHbqOqvbDpvmEwQVkAq5T6fA2" ||
    uid === "C2OOIbUqumPNFx6GS42eD40380V2";

  const roleBadge = getUserRoleBadge(userDoc);
  const rawMemberCode = String(userDoc.memberCode || "").trim();
  const fallbackId = isFounder
    ? "RB-001"
    : rawMemberCode || `RB-${uid.slice(0, 6).toUpperCase() || "MEMBER"}`;
  const memberId = String(saved.memberId || fallbackId).trim().toUpperCase();

  const defaultName =
    String(userDoc.name || userDoc.displayName || "").trim() ||
    (isFounder ? "Mostakim Rahman Mahir" : email.split("@")[0] || "RoboBee Member");

  const defaultRole =
    String(userDoc.roleTitle || "").trim() ||
    (isFounder
      ? "Founder & Head of Engineering"
      : roleBadge.label && roleBadge.label !== "Pending"
      ? roleBadge.label
      : "Robotics Member");

  const defaultDiscipline =
    String(userDoc.skills || "").trim() ||
    String(userDoc.classLevel || "").trim() ||
    (isFounder ? "Embedded Systems · Competitive Robotics" : "Robotics · Embedded Systems");

  const derivedYear =
    extractYearFromTimestamp(userDoc.approvedAt) ||
    extractYearFromTimestamp(userDoc.joinedAt) ||
    extractYearFromTimestamp(userDoc.createdAt) ||
    (isFounder ? "2025" : String(new Date().getFullYear()));

  const validFrom = String(saved.validFrom || (isFounder ? "2025" : derivedYear)).trim();
  const credentialCode = String(
    saved.credentialCode || buildCredentialCode(validFrom, memberId)
  ).trim();

  const defaultDivision =
    String(userDoc.department || "").trim() ||
    (isFounder ? "Robotics & Maker Lab" : "Maker Lab & Academy");

  const defaultAuthorization = isFounder
    ? "Founder · Lead Mentor"
    : userDoc.role === "admin"
    ? "Administrator · Mentor"
    : roleBadge.label || "Active Member";

  const photoDataUrl = String(
    saved.photoDataUrl || userDoc.idPhotoUrl || userDoc.photoDataUrl || ""
  ).trim();

  return {
    uid,
    memberId,
    name: String(saved.name || defaultName).trim(),
    role: String(saved.role || defaultRole).trim(),
    discipline: String(saved.discipline || defaultDiscipline).trim(),
    validFrom,
    credentialCode,
    bloodGroup: String(saved.bloodGroup ?? userDoc.bloodGroup ?? "").trim().toUpperCase(),
    division: String(saved.division || defaultDivision).trim(),
    authorization: String(saved.authorization || defaultAuthorization).trim(),
    phone: formatBdPhoneForCard(saved.phone || userDoc.phone),
    email: String(saved.email || userDoc.email || "robobee.innovators@gmail.com").trim(),
    address: String(
      saved.address || "Flat 2, 75 North Chashara, Narayanganj"
    ).trim(),
    badgeTag: String(saved.badgeTag || "OFFICIAL MEMBER PASS").trim(),
    photoDataUrl,
    photoZoom: typeof saved.photoZoom === "number" && Number.isFinite(saved.photoZoom) ? saved.photoZoom : 1,
    photoOffsetY:
      typeof saved.photoOffsetY === "number" && Number.isFinite(saved.photoOffsetY) ? saved.photoOffsetY : 20,
  };
}

export function buildMemberVCardString(card: MemberIdCardData): string {
  const parts = card.name.trim().split(/\s+/);
  const last = parts.length > 1 ? parts[parts.length - 1] : card.name.trim();
  const first = parts.length > 1 ? parts.slice(0, -1).join(" ") : "";
  const telDigits = card.phone.replace(/[^\d+]/g, "");
  const lines = [
    "BEGIN:VCARD",
    "VERSION:3.0",
    `N:${last};${first};;;`,
    `FN:${card.name}`,
    "ORG:RoboBee Innovators (Penny Bee Solutions)",
    `TITLE:${card.role}`,
    `TEL;TYPE=CELL,VOICE:${telDigits || "+8801902821018"}`,
  ];
  if (card.email) lines.push(`EMAIL:${card.email}`);
  lines.push("URL:https://robobeeinnovators.com");
  lines.push(`ADR;TYPE=WORK:;;${card.address};;;;`);
  lines.push(`NOTE:Member ID ${card.memberId} | Valid From ${card.validFrom}${card.bloodGroup ? ` | Blood Group ${card.bloodGroup}` : ""}`);
  lines.push("END:VCARD");
  return lines.join("\r\n") + "\r\n";
}
