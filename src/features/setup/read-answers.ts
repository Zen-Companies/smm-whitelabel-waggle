import "server-only";
import * as Sentry from "@sentry/nextjs";
import { writeAudit } from "@/lib/audit";
import { queueForOwners, queueQuietly } from "@/lib/crm";
import type { Json } from "@/lib/supabase/database.types";
import type { ServiceClient } from "@/lib/supabase/service";
import {
  choosePath,
  pathWaits,
  isReadPath,
  parseReadAnswers,
  withAnswer,
  withGuessedWant,
  type AccountSignals,
  type AnswerInput,
  type ReadAnswers,
  type ReadPath,
} from "./quiet-path";

// Quiet accounts, part 1 (board approved 4 Dec): Worker Bee's answers and the path after the read,
// saved on the business (tenants.read_answers, read_path) with the service role. Every change is
// audited (rule 11) and sent to HighLevel (read_answers); a CRM failure never stops the owner.

export interface ReadState {
  answers: ReadAnswers;
  path: ReadPath | null;
}

export async function loadReadState(db: ServiceClient, tenantId: string): Promise<ReadState> {
  const { data, error } = await db
    .from("tenants")
    .select("read_answers, read_path")
    .eq("id", tenantId)
    .single();
  if (error) throw new Error(`tenants read state lookup failed: ${error.message}`);
  return {
    answers: parseReadAnswers(data.read_answers),
    path: isReadPath(data.read_path) ? data.read_path : null,
  };
}

interface Who {
  tenantId: string;
  organizationId: string;
  /** The user who tapped, or "system". */
  actor: string;
}

/** One tap (a chip or Skip): saved at once, audited, sent to HighLevel. */
export async function saveReadAnswer(
  db: ServiceClient,
  who: Who,
  input: AnswerInput,
  now: Date = new Date(),
): Promise<ReadAnswers> {
  const state = await loadReadState(db, who.tenantId);
  const answers = withAnswer(state.answers, input, now);
  await writeAnswers(db, who.tenantId, answers);
  const saved = answers[input.question];
  await writeAudit(db, {
    tenantId: who.tenantId,
    action: "read_answer_saved",
    actor: who.actor,
    details: { question: input.question, value: input.value, state: saved?.state ?? null },
  });
  await sendToCrm(db, who, answers, state.path, `${input.question}:${input.value ?? "skipped"}`);
  return answers;
}

/**
 * The results show and "want most" wasn't answered: Waggle's guess from the account is saved as
 * guessed (once; never over an answer). Returns the answers as saved.
 */
export async function settleReadAnswers(
  db: ServiceClient,
  who: Who,
  account: AccountSignals,
  now: Date = new Date(),
): Promise<ReadAnswers> {
  const state = await loadReadState(db, who.tenantId);
  const answers = withGuessedWant(state.answers, account, now);
  if (!answers) return state.answers;
  await writeAnswers(db, who.tenantId, answers);
  await writeAudit(db, {
    tenantId: who.tenantId,
    action: "read_answer_guessed",
    actor: who.actor,
    details: {
      question: "want",
      value: answers.want?.value ?? null,
      postsFound: account.postsFound,
      messagesFound: account.messagesFound,
    },
  });
  await sendToCrm(db, who, answers, state.path, `want:guessed:${answers.want?.value ?? ""}`);
  return answers;
}

/**
 * The path after the read, saved once on the business so a reload lands on the same screen (the
 * data picks it, never the answers). Returns the saved one when there is one.
 */
export async function ensureReadPath(
  db: ServiceClient,
  who: Who,
  facts: {
    messages: number;
    postsFound: number | null;
    readOk: boolean;
    /** Onboarding fix 4: the messages aren't known yet (access off, or being read). */
    messagesUnknown?: boolean;
  },
  now: Date = new Date(),
): Promise<ReadPath | null> {
  const state = await loadReadState(db, who.tenantId);
  if (state.path) return state.path;
  // Never "quiet" on comments alone while the messages are unknown: nothing is saved yet (so the
  // results email, which goes only to a saved quiet or new path, waits too).
  if (pathWaits({ messages: facts.messages, messagesUnknown: !!facts.messagesUnknown })) {
    return null;
  }
  const { path } = choosePath({ ...facts, want: null });
  // Only the first one is kept (two tabs at once both land on it).
  const { data, error } = await db
    .from("tenants")
    .update({ read_path: path, read_path_at: now.toISOString() })
    .eq("id", who.tenantId)
    .is("read_path", null)
    .select("read_path");
  if (error) throw new Error(`tenants read_path update failed: ${error.message}`);
  if (!data?.length) {
    const again = await loadReadState(db, who.tenantId);
    return again.path ?? path;
  }
  await writeAudit(db, {
    tenantId: who.tenantId,
    action: "read_path_chosen",
    actor: who.actor,
    details: {
      path,
      messages: facts.messages,
      postsFound: facts.postsFound,
      readOk: facts.readOk,
    },
  });
  await sendToCrm(db, who, state.answers, path, `path:${path}`);
  return path;
}

async function writeAnswers(db: ServiceClient, tenantId: string, answers: ReadAnswers) {
  const { error } = await db
    .from("tenants")
    .update({ read_answers: answers as unknown as Json })
    .eq("id", tenantId);
  if (error) throw new Error(`tenants read_answers update failed: ${error.message}`);
}

/** read_answers to HighLevel: every answer as it stands, plain field values (never free text). */
async function sendToCrm(
  db: ServiceClient,
  who: Who,
  answers: ReadAnswers,
  path: ReadPath | null,
  what: string,
): Promise<void> {
  await queueQuietly(async () => {
    try {
      await queueForOwners(db, who.organizationId, {
        event: "read_answers",
        details: {
          want: answers.want?.value ?? "",
          want_state: answers.want?.state ?? "",
          often: answers.often?.value ?? "",
          reach: answers.reach?.value ?? "",
          path: path ?? "",
        },
        dedupeKey: `read_answers:${who.tenantId}:${what}`,
      });
    } catch (err) {
      Sentry.captureException(err, { extra: { tenantId: who.tenantId, step: "read_answers" } });
      throw err;
    }
  });
}
