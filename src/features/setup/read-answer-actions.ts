"use server";

import * as Sentry from "@sentry/nextjs";
import { revalidatePath } from "next/cache";
import { loadCatchUpProgress } from "@/features/catch-up";
import { getTenantFor } from "@/features/tenants";
import { getServiceClient } from "@/lib/supabase/service";
import { answerInputSchema, type ReadAnswers } from "./quiet-path";
import { saveReadAnswer, settleReadAnswers } from "./read-answers";

// Quiet accounts, part 1 (board approved 4 Dec): Worker Bee's questions on the reading screen and
// Change on "Your page is quiet". The business is the one open in the session; only those who can
// set it up may answer (an action is reachable without its button).

export type ReadAnswerResult = { ok: true; answers: ReadAnswers } | { ok: false };

/** One tap: a chip (`value`) or Skip (`value: null`), saved at once. */
export async function saveReadAnswerAction(input: unknown): Promise<ReadAnswerResult> {
  const parsed = answerInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false };
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { ok: false };
  try {
    const answers = await saveReadAnswer(
      getServiceClient(),
      { tenantId: tenant.id, organizationId: tenant.organizationId, actor: tenant.userId },
      parsed.data,
    );
    // Change on the quiet screen: its words follow the new answer.
    if (parsed.data.question === "want") revalidatePath("/setup");
    return { ok: true, answers };
  } catch (err) {
    Sentry.captureException(err, {
      extra: { tenantId: tenant.id, question: parsed.data.question },
    });
    return { ok: false };
  }
}

/** The results show: "want most" not answered is saved as Waggle's guess from the account. */
export async function settleReadAnswersAction(): Promise<ReadAnswerResult> {
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { ok: false };
  const db = getServiceClient();
  try {
    const p = await loadCatchUpProgress(db, tenant.id);
    const answers = await settleReadAnswers(
      db,
      { tenantId: tenant.id, organizationId: tenant.organizationId, actor: "system" },
      {
        postsFound: p?.postsFound ?? null,
        messagesFound: p ? p.commentsFound + p.messagesFound : 0,
        followers: null,
      },
    );
    return { ok: true, answers };
  } catch (err) {
    Sentry.captureException(err, { extra: { tenantId: tenant.id, step: "settle_read_answers" } });
    return { ok: false };
  }
}
