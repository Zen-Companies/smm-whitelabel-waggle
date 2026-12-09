"use server";

import { revalidatePath } from "next/cache";
import { getCurrentTenant } from "@/features/tenants";
import { writeAudit } from "@/lib/audit";
import { createServerSupabase, getCurrentUser } from "@/lib/supabase/server";
import { getServiceClient } from "@/lib/supabase/service";

// Settings → Tell me when: the morning-after email (first connect, 20 Nov) on or off. The
// person's own choice, saved with their own client (RLS: their rows only).

// The weekly check-up's Monday email (26 Nov) is turned on or off the same way ('weekly').

export type CheckInState = { error?: string; saved?: string };

async function saveOptOut(
  kind: "check_in" | "weekly" | "post_approval",
  action: string,
  formData: FormData,
): Promise<CheckInState> {
  const on = formData.get("checkIn") === "on";
  const user = await getCurrentUser();
  const supabase = await createServerSupabase();
  const { error } = on
    ? await supabase.from("email_opt_outs").delete().eq("user_id", user.id).eq("kind", kind)
    : await supabase
        .from("email_opt_outs")
        .upsert({ user_id: user.id, kind }, { onConflict: "user_id,kind", ignoreDuplicates: true });
  if (error) return { error: "Couldn't save. Please try again." };
  const tenant = await getCurrentTenant();
  await writeAudit(getServiceClient(), {
    tenantId: tenant.id,
    action,
    actor: user.id,
    details: { on },
  });
  revalidatePath("/settings/notifications");
  return { saved: on ? "Saved: on." : "Saved: off." };
}

export async function saveCheckInEmails(
  _prev: CheckInState,
  formData: FormData,
): Promise<CheckInState> {
  return saveOptOut("check_in", "check_in_emails_changed", formData);
}

export async function saveWeeklyEmails(
  _prev: CheckInState,
  formData: FormData,
): Promise<CheckInState> {
  return saveOptOut("weekly", "weekly_emails_changed", formData);
}

/** Posts Round 5, part 2: the email when a teammate's post waits for your OK. */
export async function saveApprovalEmails(
  _prev: CheckInState,
  formData: FormData,
): Promise<CheckInState> {
  return saveOptOut("post_approval", "approval_emails_changed", formData);
}
