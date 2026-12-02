import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { verifyAdminIdToken } from "@/lib/webPushServer";
import {
  findConversationByPhoneNumber,
  normalizePhoneDigits,
  sendWhatsAppTemplateMessageDetailed,
  sendWhatsAppTextMessageDetailed,
} from "@/lib/whatsappAgent";
import {
  buildMemberWelcomeMessage,
  buildWhatsAppDeepLink,
  DEFAULT_CLASS_SCHEDULE,
  DEFAULT_PORTAL_URL,
} from "@/lib/welcomeMessage";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get("authorization") || "";
    const idToken = authHeader.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : "";

    if (!idToken) {
      return NextResponse.json(
        { ok: false, error: "Authentication token required." },
        { status: 401 }
      );
    }

    try {
      await verifyAdminIdToken(idToken, { requiredPermission: "manage_members" });
    } catch (authErr: any) {
      return NextResponse.json(
        { ok: false, error: authErr?.message || "Unauthorized." },
        { status: 403 }
      );
    }

    const body = await req.json();
    const {
      name = "",
      phone = "",
      email = "",
      username = "",
      memberCode = "",
      password = "",
      institution = "",
      classLevel = "",
      classSchedule = DEFAULT_CLASS_SCHEDULE,
      portalUrl = DEFAULT_PORTAL_URL,
      customMessage = "",
    } = body || {};

    const normalizedPhone = normalizePhoneDigits(String(phone || ""));
    if (!normalizedPhone || normalizedPhone.length < 8) {
      return NextResponse.json(
        { ok: false, error: "Valid recipient WhatsApp phone number is required." },
        { status: 400 }
      );
    }

    const cleanSchedule = String(classSchedule || "").trim() || DEFAULT_CLASS_SCHEDULE;
    const cleanPortalUrl = String(portalUrl || "").trim() || DEFAULT_PORTAL_URL;
    const cleanName = String(name || "").trim() || "Innovator";

    const messageText =
      typeof customMessage === "string" && customMessage.trim()
        ? customMessage.trim()
        : buildMemberWelcomeMessage({
            name: cleanName,
            email: String(email || ""),
            username: String(username || ""),
            memberCode: String(memberCode || ""),
            password: String(password || ""),
            classSchedule: cleanSchedule,
            portalUrl: cleanPortalUrl,
          });

    const fallbackWaMeUrl = buildWhatsAppDeepLink(normalizedPhone, messageText);

    // 1. Attempt free-form text dispatch via Meta Cloud API
    let sendResult = await sendWhatsAppTextMessageDetailed(normalizedPhone, messageText);

    // 2. If rejected (e.g. outside 24h window) and an approved template is configured, fallback to Meta template
    const configuredTemplate = (process.env.WHATSAPP_WELCOME_TEMPLATE_NAME || "").trim();
    if (!sendResult.ok && configuredTemplate) {
      const templateLang = (process.env.WHATSAPP_WELCOME_TEMPLATE_LANG || "en").trim();
      const loginId = String(email || username || memberCode || "registered email").trim();
      const templateResult = await sendWhatsAppTemplateMessageDetailed(
        normalizedPhone,
        configuredTemplate,
        templateLang,
        [cleanName, cleanSchedule, loginId, cleanPortalUrl]
      );
      if (templateResult.ok) {
        sendResult = templateResult;
      }
    }

    // 3. Non-fatal Supabase Omnichannel Hub logging so chat appears in /dashboard/messages
    try {
      const existingConv = await findConversationByPhoneNumber(normalizedPhone);
      let conversationId: string | null = existingConv?.id || null;
      const nowIso = new Date().toISOString();

      if (existingConv) {
        const updatePayload: Record<string, any> = {
          last_message_at: nowIso,
          updated_at: nowIso,
        };
        if (!existingConv.contact_name || existingConv.contact_name === existingConv.phone_number) {
          updatePayload.contact_name = cleanName;
        }
        if (institution && !existingConv.school_name) {
          updatePayload.school_name = String(institution).trim();
        }
        if (classLevel && !existingConv.class_grade) {
          updatePayload.class_grade = String(classLevel).trim();
        }
        await supabaseAdmin
          .from("whatsapp_conversations")
          .update(updatePayload)
          .eq("id", existingConv.id);
      } else {
        const { data: createdConv } = await supabaseAdmin
          .from("whatsapp_conversations")
          .insert({
            phone_number: normalizedPhone,
            contact_name: cleanName,
            platform: "whatsapp",
            contact_category: "student",
            ai_mode: "off",
            school_name: institution ? String(institution).trim() : null,
            class_grade: classLevel ? String(classLevel).trim() : null,
            status: "casual",
            last_message_at: nowIso,
          })
          .select("id")
          .single();

        conversationId = createdConv?.id || null;
      }

      if (sendResult.ok && conversationId) {
        await supabaseAdmin.from("whatsapp_messages").insert({
          conversation_id: conversationId,
          wam_id:
            sendResult.wamId && sendResult.wamId !== "sent"
              ? sendResult.wamId
              : null,
          sender_type: "agent_mahir",
          message_type: "text",
          body: messageText,
        });
      }
    } catch (supabaseErr) {
      console.warn(
        "[Welcome WhatsApp API] Non-fatal Supabase logging error:",
        supabaseErr
      );
    }

    return NextResponse.json({
      ok: true,
      dispatched: sendResult.ok,
      wamId: sendResult.wamId,
      normalizedPhone,
      messageText,
      fallbackWaMeUrl,
      usedTemplate: Boolean(sendResult.usedTemplate),
      errorCode: sendResult.errorCode || null,
      errorMessage: sendResult.errorMessage || null,
    });
  } catch (err: any) {
    console.error("[Welcome WhatsApp API] Unhandled error:", err);
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to dispatch WhatsApp welcome message." },
      { status: 500 }
    );
  }
}
