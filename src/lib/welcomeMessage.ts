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
