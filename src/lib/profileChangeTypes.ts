export const EDITABLE_PROFILE_FIELDS = [
  "name",
  "username",
  "email",
  "phone",
  "gender",
  "bloodGroup",
  "classLevel",
  "institution",
  "skills",
  "bio",
] as const;

export type EditableProfileField = (typeof EDITABLE_PROFILE_FIELDS)[number];

export const IMMUTABLE_FIELDS = [
  "memberCode",
  "uid",
  "role",
  "permissions",
  "allowedCourses",
  "unlockAllClasses",
  "unlockedClassIds",
] as const;

export interface ProfileChangeValues {
  name: string;
  username: string;
  email: string;
  phone: string;
  gender: string;
  bloodGroup: string;
  classLevel: string;
  institution: string;
  skills: string;
  bio: string;
}

export interface ProfileFieldDiff {
  field: EditableProfileField;
  label: string;
  before: string;
  after: string;
}

export type ProfileChangeStatus = "pending" | "approved" | "rejected" | "cancelled";

export interface ProfileChangeRequestDoc {
  id: string;
  uid: string;
  memberCode: string;
  currentEmail: string;
  currentAuthEmail: string;
  memberName: string;
  currentValues: ProfileChangeValues;
  requestedValues: ProfileChangeValues;
  changedFields: EditableProfileField[];
  emailChangeRequested: boolean;
  passwordChangeRequested: boolean;
  status: ProfileChangeStatus;
  createdAt: string;
  reviewedAt?: string;
  reviewedBy?: string;
  adminNote?: string;
  authSyncMode?: string;
  verificationEmailSent?: boolean;
}

export const PROFILE_FIELD_LABELS: Record<EditableProfileField, string> = {
  name: "Full Name",
  username: "Username",
  email: "Login Email Address",
  phone: "Phone Number",
  gender: "Gender",
  bloodGroup: "Blood Group",
  classLevel: "Class / Academic Level",
  institution: "School / Institution",
  skills: "Skills & Interests",
  bio: "Bio",
};

/**
 * Extracts and normalizes only allowlisted editable profile fields.
 */
export function normalizeProfileValues(
  raw: Record<string, any> | null | undefined
): ProfileChangeValues {
  const obj = raw || {};
  return {
    name: String(obj.name ?? "").trim(),
    username: String(obj.username ?? "").trim(),
    email: String(obj.email ?? "").trim().toLowerCase(),
    phone: String(obj.phone ?? "").trim(),
    gender: String(obj.gender ?? "").trim(),
    bloodGroup: String(obj.bloodGroup ?? "").trim().toUpperCase(),
    classLevel: String(obj.classLevel ?? "").trim(),
    institution: String(obj.institution ?? "").trim(),
    skills: String(obj.skills ?? "").trim(),
    bio: String(obj.bio ?? "").trim(),
  };
}

/**
 * Computes field-level Before -> After differences across editable fields.
 */
export function computeProfileDiffs(
  current: Partial<ProfileChangeValues>,
  requested: Partial<ProfileChangeValues>
): ProfileFieldDiff[] {
  const normCurr = normalizeProfileValues(current);
  const normReq = normalizeProfileValues(requested);
  const diffs: ProfileFieldDiff[] = [];

  for (const field of EDITABLE_PROFILE_FIELDS) {
    if (normCurr[field] !== normReq[field]) {
      diffs.push({
        field,
        label: PROFILE_FIELD_LABELS[field],
        before: normCurr[field],
        after: normReq[field],
      });
    }
  }

  return diffs;
}
