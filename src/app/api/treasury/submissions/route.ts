import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import {
  assertSupabaseServiceRole,
  requireAdminOrPerm,
  signReceiptUrls,
  TreasuryConfigError,
} from "@/lib/treasuryServer";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    await requireAdminOrPerm(req, ["manage_finance", "manage_members"]);
    assertSupabaseServiceRole();

    const statusFilter = req.nextUrl.searchParams.get("status") || "all";

    let q = supabaseAdmin
      .from("payment_submissions")
      .select("*")
      .order("created_at", { ascending: false });

    if (["pending", "verified", "rejected"].includes(statusFilter)) {
      q = q.eq("status", statusFilter);
    }

    const [subsRes, profilesRes, invoicesRes] = await Promise.all([
      q,
      supabaseAdmin.from("member_fee_profiles").select("member_uid, member_name, member_email, member_code"),
      supabaseAdmin.from("member_invoices").select("*"),
    ]);

    if (subsRes.error) throw subsRes.error;

    const profMap = new Map((profilesRes.data || []).map((p) => [p.member_uid, p]));
    const invMap = new Map((invoicesRes.data || []).map((i) => [i.id, i]));

    const rows = subsRes.data || [];
    const signedUrls = await signReceiptUrls(rows.map((r) => r.receipt_path));

    const submissions = rows.map((s) => {
      const prof = profMap.get(s.member_uid);
      return {
        ...s,
        amount_bdt: Number(s.amount_bdt || 0),
        member_name: prof?.member_name || "Member",
        member_email: prof?.member_email || "",
        member_code: prof?.member_code || "",
        invoices: (s.invoice_ids || [])
          .map((id: string) => invMap.get(id))
          .filter(Boolean)
          .map((i: any) => ({
            ...i,
            amount_due_bdt: Number(i.amount_due_bdt || 0),
            amount_paid_bdt: Number(i.amount_paid_bdt || 0),
          })),
        receipt_signed_url: s.receipt_path ? signedUrls[s.receipt_path] || null : null,
      };
    });

    return NextResponse.json({ ok: true, submissions });
  } catch (err: any) {
    const status = err instanceof TreasuryConfigError ? 503 : /token|access/i.test(err?.message || "") ? 403 : 500;
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to load payment submissions." },
      { status }
    );
  }
}
