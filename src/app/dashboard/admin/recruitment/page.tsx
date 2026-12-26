import { redirect } from "next/navigation";

export default function LegacyAdminRecruitmentRedirect() {
  redirect("/dashboard/members?tab=recruitment");
}
