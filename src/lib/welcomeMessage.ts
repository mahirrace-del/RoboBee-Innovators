export const DEFAULT_CLASS_SCHEDULE = "Friday at 4:00 PM";
export const DEFAULT_PORTAL_URL = "https://www.robobeeinnovators.org/portal";
export const WELCOME_SCHEDULE_STORAGE_KEY = "robobee_welcome_class_schedule";

export interface WelcomeMessageInput {
  name: string;
  email?: string;
  username?: string;
  memberCode?: string;
  password?: string;
  classSchedule?: string;
  portalUrl?: string;
}

export interface PasswordResetMessageInput {
  name: string;
  email: string;
  memberCode?: string;
  tempPassword?: string;
  mode: "temp_password" | "reset_email";
  portalUrl?: string;
}

/**
 * Generates a readable 11-character temporary password (e.g. RB-A7K9M2P4) using
 * unambiguous uppercase letters and digits.
 */
export function generateTemporaryPassword(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 8; i++) {
    code += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return `RB-${code}`;
}

/**
 * Client- & server-safe Bangladesh / international phone normalizer for wa.me links.
 */
export function normalizeWhatsAppDigits(phone: string): string {
  if (!phone) return "";
  let digits = String(phone).replace(/\D/g, "");
  if (digits.startsWith("00880")) {
    digits = digits.slice(2);
  }
  if (digits.startsWith("88001") && digits.length === 14) {
    digits = "880" + digits.slice(4);
  }
  if (digits.startsWith("01") && digits.length === 11) {
    digits = "88" + digits;
  }
  if (digits.startsWith("1") && digits.length === 10) {
    digits = "880" + digits;
  }
  return digits;
}

/**
 * Formats the official RoboBee Innovators WhatsApp acceptance & onboarding message.
 */
export function buildMemberWelcomeMessage(input: WelcomeMessageInput): string {
  const displayName = (input.name || "").trim() || "Innovator";
  const schedule = (input.classSchedule || "").trim() || DEFAULT_CLASS_SCHEDULE;
  const portalUrl = (input.portalUrl || "").trim() || DEFAULT_PORTAL_URL;
  const loginIdentifier = (input.email || input.username || "").trim();
  const memberCode = (input.memberCode || "").trim();
  const password = (input.password || "").trim();

  const lines: string[] = [
    `Hello ${displayName}! 🎉 Congratulations and welcome to the RoboBee Innovators family!`,
    "",
    "You have officially been accepted to the team. 🤖",
    "",
    `📅 Next Class Schedule: ${schedule}`,
    `🌐 Web Portal Login: ${portalUrl}`,
  ];

  if (memberCode) {
    lines.push(`🪪 Member ID: ${memberCode}`);
  }
  if (loginIdentifier) {
    lines.push(`👤 Login Email / ID: ${loginIdentifier}`);
  } else {
    lines.push("👤 Login ID: Use your registered email address");
  }

  if (password) {
    lines.push(`🔑 Password: ${password}`);
  } else {
    lines.push(
      "🔑 Password: Use the password you set during registration (or the admin-provided password if created offline)."
    );
  }

  lines.push(
    "",
    "If you have any further inquiries, feel free to message us right here!",
    "— RoboBee Innovators"
  );

  return lines.join("\n");
}

/**
 * Builds a pre-filled wa.me deep link for instant manual dispatch from your own WhatsApp.
 */
export function buildWhatsAppDeepLink(
  phoneOrDigits: string,
  messageText: string
): string {
  const digits = normalizeWhatsAppDigits(phoneOrDigits);
  if (!digits || digits.length < 8) return "";
  return `https://wa.me/${digits}?text=${encodeURIComponent(messageText)}`;
}

/**
 * Formats a ready-to-copy-and-paste instruction message when an Admin resets
 * a member's forgotten password (temporary password or Firebase reset email).
 */
export function buildPasswordResetMessage(input: PasswordResetMessageInput): string {
  const displayName = (input.name || "").trim() || "Innovator";
  const portalUrl = (input.portalUrl || "").trim() || DEFAULT_PORTAL_URL;
  const profileUrl = /\/portal\/?$/.test(portalUrl)
    ? portalUrl.replace(/\/portal\/?$/, "/dashboard/profile")
    : `${portalUrl.replace(/\/$/, "")}/dashboard/profile`;
  const loginEmail = (input.email || "").trim();
  const memberCode = (input.memberCode || "").trim();
  const tempPassword = (input.tempPassword || "").trim();

  if (input.mode === "reset_email") {
    const lines: string[] = [
      `Hello ${displayName}! Your RoboBee Innovators portal password reset link has been sent.`,
      "",
      `📧 Sent To Email: ${loginEmail}`,
      ...(memberCode ? [`🪪 Member ID: ${memberCode}`] : []),
      `🌐 Web Portal Login: ${portalUrl}`,
      "",
      "What to do next:",
      "1. Open your email inbox (check Spam/Junk too) and click the password reset link.",
      "2. Set your new password (minimum 6 characters).",
      `3. Sign in at ${portalUrl} using ${loginEmail} and your new password.`,
      `4. After logging in, open My Profile & Login Settings (${profileUrl}) if you want to update your profile info or password anytime.`,
      "",
      "— RoboBee Innovators",
    ];
    return lines.join("\n");
  }

  const lines: string[] = [
    `Hello ${displayName}! Your RoboBee Innovators portal password has been reset by an Admin.`,
    "",
    `🌐 Web Portal Login: ${portalUrl}`,
    ...(memberCode ? [`🪪 Member ID: ${memberCode}`] : []),
    `👤 Login Email: ${loginEmail}`,
    `🔑 Temporary Password: ${tempPassword}`,
    "",
    "What to do next:",
    `1. Go to ${portalUrl} and sign in with your Login Email and Temporary Password above.`,
    `2. Open "My Profile & Login Settings" (${profileUrl}) from your dashboard menu.`,
    `3. Under "Password & Login Security", enter this Temporary Password in "Current Password", type your own new password (min 6 characters), and click Save — your new password will take effect immediately.`,
    "4. You can also update any other profile information on the same page.",
    "",
    "⚠️ Please change your temporary password right after logging in to keep your account secure.",
    "— RoboBee Innovators",
  ];
  return lines.join("\n");
}
