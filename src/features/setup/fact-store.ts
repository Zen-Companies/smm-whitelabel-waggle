import "server-only";
import * as Sentry from "@sentry/nextjs";
import { redraftAfterAnswerChange } from "@/features/catch-up";
import { embedEntry } from "@/features/knowledge-base";
import { writeAudit } from "@/lib/audit";
import { markFactChecked } from "@/lib/facts";
import { getLlmClientOrNull } from "@/lib/llm";
import { getServiceClient } from "@/lib/supabase/service";
import { FIELD_TITLE, savedLine, type FactField } from "./chat-fields";

// A business fact the owner wrote (hours, address, area, contact, prices, or an answer), saved as
// business info: checked (the owner wrote it), audited, embedded, and the unsent drafts that used
// it written again. Setup's chat and the first post's "Where can people find you?" (quiet
// accounts, 4 Dec) both save here, so reply setup never asks again. The caller has checked the
// role and the value.

export async function storeBusinessFact(
  who: { tenantId: string; userId: string },
  input: {
    field: FactField;
    value: string;
    entryId: string | null;
    /** Where the owner wrote it, for the audit row. */
    from: "setup_chat" | "first_post";
  },
): Promise<{ error?: string; line?: string; id?: string; value?: string }> {
  const { field, value, entryId } = input;
  const db = getServiceClient();
  let id: string;
  if (entryId) {
    const { data, error } = await db
      .from("kb_entries")
      .update({ content: value })
      .eq("id", entryId)
      .eq("tenant_id", who.tenantId)
      .select("id");
    if (error || !data?.length) return { error: "Couldn’t save. Try again." };
    // Checked only once the owner's words are saved.
    await markFactChecked(db, {
      tenantId: who.tenantId,
      kbEntryId: entryId,
      userId: who.userId,
      via: "edited",
    });
    id = entryId;
  } else {
    if (field === "answer") return { error: "Tap the answer to change first." };
    const { data, error } = await db
      .from("kb_entries")
      .insert({ tenant_id: who.tenantId, title: FIELD_TITLE[field], content: value })
      .select("id")
      .single();
    if (error || !data) return { error: "Couldn’t save. Try again." };
    id = data.id;
    // The owner wrote it: checked (a no-op when the row starts checked).
    await markFactChecked(db, {
      tenantId: who.tenantId,
      kbEntryId: id,
      userId: who.userId,
      via: "edited",
    });
  }
  await writeAudit(db, {
    tenantId: who.tenantId,
    action: entryId ? "kb_entry_updated" : "kb_entry_created",
    actor: who.userId,
    details: { kbEntryId: id, from: input.from, field },
  });
  const llm = getLlmClientOrNull();
  try {
    if (llm) await embedEntry({ db, llm }, id);
  } catch (err) {
    // The job sweep embeds it later.
    Sentry.captureException(err, { extra: { kbEntryId: id } });
  }
  let redrafted = 0;
  try {
    redrafted = await redraftAfterAnswerChange(db, {
      tenantId: who.tenantId,
      kbEntryId: entryId,
      actor: who.userId,
    });
  } catch (err) {
    Sentry.captureException(err, { extra: { tenantId: who.tenantId, kbEntryId: id } });
  }
  return { line: savedLine({ field, value, redrafted }), id, value };
}
