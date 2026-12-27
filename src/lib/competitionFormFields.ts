export type CompetitionFieldType = "text" | "tel" | "email" | "select" | "textarea" | "date";

export interface BuiltInCompetitionField {
  key: string;
  label: string;
  type: CompetitionFieldType;
  placeholder?: string;
  options?: string[];
  group: "identity" | "contact" | "guardian" | "competition";
  helpText?: string;
}

export interface CustomCompetitionField {
  id: string;
  label: string;
  type: "text" | "textarea" | "select";
  options?: string[];
  placeholder?: string;
  required: boolean;
}

export const COMPETITION_FORM_FIELDS: BuiltInCompetitionField[] = [
  {
    key: "fullName",
    label: "Full Name",
    type: "text",
    placeholder: "Enter full name (as per Birth Certificate / ID)",
    group: "identity",
  },
  {
    key: "dateOfBirth",
    label: "Date of Birth",
    type: "date",
    group: "identity",
  },
  {
    key: "studentIdNo",
    label: "Student ID / Birth Certificate No.",
    type: "text",
    placeholder: "e.g. School ID or Birth Reg. No.",
    group: "identity",
  },
  {
    key: "gender",
    label: "Gender",
    type: "select",
    options: ["Male", "Female"],
    group: "identity",
  },
  {
    key: "institution",
    label: "Institution Name",
    type: "text",
    placeholder: "School / College / University name",
    group: "identity",
  },
  {
    key: "studentClass",
    label: "Class / Grade",
    type: "text",
    placeholder: "e.g. Class 8, Class 10, 1st Year",
    group: "identity",
  },
  {
    key: "contactNumber",
    label: "Contact / Mobile Number",
    type: "tel",
    placeholder: "e.g. 017XXXXXXXX",
    group: "contact",
  },
  {
    key: "email",
    label: "Email Address",
    type: "email",
    placeholder: "e.g. student@example.com",
    group: "contact",
  },
  {
    key: "tShirtSize",
    label: "T-Shirt Size",
    type: "select",
    options: ["XS", "S", "M", "L", "XL", "XXL"],
    group: "identity",
  },
  {
    key: "fullAddress",
    label: "Full Address",
    type: "textarea",
    placeholder: "House, Road, Area, City / District",
    group: "contact",
  },
  {
    key: "guardianName",
    label: "Guardian Name",
    type: "text",
    placeholder: "Father / Mother / Guardian full name",
    group: "guardian",
  },
  {
    key: "guardianPhone",
    label: "Guardian Phone Number",
    type: "tel",
    placeholder: "e.g. 017XXXXXXXX",
    group: "guardian",
  },
  {
    key: "teamName",
    label: "Team Name",
    type: "text",
    placeholder: "e.g. RoboBee Alpha",
    group: "competition",
  },
  {
    key: "projectTitle",
    label: "Project Name / Title",
    type: "text",
    placeholder: "For Project Display / Showcase",
    group: "competition",
  },
  {
    key: "projectDetails",
    label: "Project Details / Abstract",
    type: "textarea",
    placeholder: "Brief overview of the project (max 250 words)",
    group: "competition",
  },
];

export const BASIC_FORM_FIELD_KEYS = ["fullName", "contactNumber", "institution"];

export const FULL_MEMBER_FORM_FIELD_KEYS = [
  "fullName",
  "gender",
  "institution",
  "studentClass",
  "contactNumber",
  "email",
  "tShirtSize",
  "fullAddress",
  "guardianName",
  "guardianPhone",
];

export const SCIENCE_FEST_FORM_FIELD_KEYS = [
  ...FULL_MEMBER_FORM_FIELD_KEYS,
  "teamName",
  "projectTitle",
  "projectDetails",
];

export function getCompetitionRequiredFields(
  comp: { requiredFormFields?: string[] } | null | undefined
): string[] {
  if (Array.isArray(comp?.requiredFormFields)) {
    return comp.requiredFormFields;
  }
  return BASIC_FORM_FIELD_KEYS;
}

export function getCompetitionCustomFields(
  comp: { customFormFields?: CustomCompetitionField[] } | null | undefined
): CustomCompetitionField[] {
  return Array.isArray(comp?.customFormFields) ? comp.customFormFields : [];
}

export function getFieldLabel(
  key: string,
  customFieldLabels?: Record<string, string>,
  customFormFields?: CustomCompetitionField[]
): string {
  const builtIn = COMPETITION_FORM_FIELDS.find((f) => f.key === key);
  if (builtIn) return builtIn.label;
  if (customFieldLabels?.[key]) return customFieldLabels[key];
  const custom = customFormFields?.find((f) => f.id === key);
  if (custom) return custom.label;
  return key;
}

export function getInitialMemberFormValues(
  user: { displayName?: string | null; email?: string | null } | null,
  userData: Record<string, unknown> | null,
  fieldKeys: string[],
  customFields: CustomCompetitionField[]
): Record<string, string> {
  const str = (val: unknown) => (typeof val === "string" ? val : "");
  const prefillMap: Record<string, string> = {
    fullName: str(userData?.name) || str(user?.displayName),
    email: str(userData?.email) || str(user?.email),
    contactNumber:
      str(userData?.phone) ||
      str(userData?.whatsapp) ||
      str(userData?.contactNumber),
    institution: str(userData?.institution) || str(userData?.school),
    studentClass:
      str(userData?.class) ||
      str(userData?.studentClass) ||
      str(userData?.grade),
    gender: str(userData?.gender),
    tShirtSize: str(userData?.tShirtSize),
    fullAddress: str(userData?.address) || str(userData?.fullAddress),
    guardianName: str(userData?.guardianName),
    guardianPhone: str(userData?.guardianPhone),
  };

  const values: Record<string, string> = {};
  for (const key of fieldKeys) {
    values[key] = prefillMap[key] || "";
  }
  for (const cf of customFields) {
    values[cf.id] = "";
  }
  return values;
}
