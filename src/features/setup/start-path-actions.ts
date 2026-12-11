"use server";

import * as Sentry from "@sentry/nextjs";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { writeAudit } from "@/lib/audit";
import { reopensOnboarding } from "@/lib/setup/onboarding";
import { getTenantFor } from "@/features/tenants";
import { getServiceClient } from "@/lib/supabase/service";
import { startPathSchema } from "./start-path";

// Combined onboarding, part 1 (approved 5 Dec): the owner's pick after the read, "Get on top of my
// DMs" or "Get more engagement", saved on the business (tenants.start_path) and audited. 5a's
// "Get more messages" changes it to engagement. Only those who can set the business up may pick.

const inputSchema = z.object({
  path: startPathSchema,
  /** Where it was tapped: the result card, 5a, or the choice after "already read" (7 Dec). */
  from: z.enum(["choice", "nothing", "read_before"]),
  /** What the card marked SUGGESTED (for the log). */
  suggested: startPathSchema.nullable(),
});

export async function pickStartPathAction(input: unknown): Promise<{ ok: boolean }> {
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) return { ok: false };
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { ok: false };
  const db = getServiceClient();
  try {
    const { data: before, error: readError } = await db
      .from("tenants")
      .select("onboarding_done_how, setup_done_at")
      .eq("id", tenant.id)
      .single();
    if (readError) throw new Error(`tenants onboarding lookup failed: ${readError.message}`);
    // Back on the choice after leaving for the app (onboarding audit, 10 Dec): onboarding again.
    // Never once setup is finished (staging QA, 10 Dec): there's nothing left to lead them through.
    const reopen = reopensOnboarding(before.onboarding_done_how, !!before.setup_done_at);
    const { error } = await db
      .from("tenants")
      .update({
        start_path: parsed.data.path,
        start_path_at: new Date().toISOString(),
        ...(reopen ? { onboarding_done_at: null, onboarding_done_how: null } : {}),
      })
      .eq("id", tenant.id);
    if (error) throw new Error(`tenants start_path update failed: ${error.message}`);
    if (reopen) {
      await writeAudit(db, {
        tenantId: tenant.id,
        action: "onboarding_reopened",
        actor: tenant.userId,
        details: { from: parsed.data.from, path: parsed.data.path },
      });
    }
    await writeAudit(db, {
      tenantId: tenant.id,
      action: "start_path_picked",
      actor: tenant.userId,
      details: {
        path: parsed.data.path,
        from: parsed.data.from,
        suggested: parsed.data.suggested,
      },
    });
    revalidatePath("/setup");
    return { ok: true };
  } catch (err) {
    Sentry.captureException(err, { extra: { tenantId: tenant.id, step: "start_path" } });
    return { ok: false };
  }
}

/**
 * "← Back" on the engagement path's first screen (HIG pass, 7 Dec): back to the choice (DMs or
 * engagement) instead of Connect. Clears the saved pick; the scan's numbers stay.
 */
export async function clearStartPathAction(): Promise<{ ok: boolean }> {
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { ok: false };
  const db = getServiceClient();
  try {
    const { error } = await db
      .from("tenants")
      .update({ start_path: null, start_path_at: null })
      .eq("id", tenant.id);
    if (error) throw new Error(`tenants start_path clear failed: ${error.message}`);
    await writeAudit(db, {
      tenantId: tenant.id,
      action: "start_path_cleared",
      actor: tenant.userId,
      details: {},
    });
    revalidatePath("/setup");
    return { ok: true };
  } catch (err) {
    Sentry.captureException(err, { extra: { tenantId: tenant.id, step: "start_path_clear" } });
    return { ok: false };
  }
}
