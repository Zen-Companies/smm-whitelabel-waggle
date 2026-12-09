"use server";

import * as Sentry from "@sentry/nextjs";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ignorePerson, unignorePerson } from "@/features/inbox";
import { getTenantFor, NOT_ALLOWED } from "@/features/tenants";
import { getServiceClient } from "@/lib/supabase/service";

// Ignore a person (approved 9 Dec, board "Ignore a person"). Owners and Admins only (the same
// role as the brand's settings): one tap ignores (no confirm box, Undo instead, design.md §9),
// Undo or Stop ignoring brings them back. Written with the service role after the role check.

export type IgnoreResult = { ok: true } | { error: string };

const SOMETHING_WRONG = "Something went wrong. Please reload.";
const TRY_AGAIN = "Couldn't save. Please try again.";

function refresh() {
  revalidatePath("/inbox", "layout");
  revalidatePath("/today");
  revalidatePath("/settings/ignored");
}

/** "Ignore this person", from one of their messages. */
export async function ignorePersonAction(itemId: string): Promise<IgnoreResult> {
  if (!z.uuid().safeParse(itemId).success) return { error: SOMETHING_WRONG };
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { error: NOT_ALLOWED };
  try {
    const result = await ignorePerson(getServiceClient(), {
      tenantId: tenant.id,
      actor: tenant.userId,
      itemId,
    });
    if ("error" in result) return { error: SOMETHING_WRONG };
  } catch (error) {
    Sentry.captureException(error, { extra: { itemId, step: "ignore_person" } });
    return { error: TRY_AGAIN };
  }
  refresh();
  return { ok: true };
}

/**
 * Undo (the few seconds after Ignore), or Stop ignoring (in the conversation, or in Settings ›
 * Ignored people). Only Undo puts back what the Ignore hid.
 */
export async function unignorePersonAction(
  itemId: string,
  from: "undo" | "conversation" | "settings",
): Promise<IgnoreResult> {
  const parsed = z
    .object({ itemId: z.uuid(), from: z.enum(["undo", "conversation", "settings"]) })
    .safeParse({ itemId, from });
  if (!parsed.success) return { error: SOMETHING_WRONG };
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { error: NOT_ALLOWED };
  try {
    const result = await unignorePerson(getServiceClient(), {
      tenantId: tenant.id,
      actor: tenant.userId,
      itemId: parsed.data.itemId,
      from: parsed.data.from,
    });
    if ("error" in result) return { error: SOMETHING_WRONG };
  } catch (error) {
    Sentry.captureException(error, { extra: { itemId, step: "unignore_person" } });
    return { error: TRY_AGAIN };
  }
  refresh();
  return { ok: true };
}
