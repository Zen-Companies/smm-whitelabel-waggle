import { normalizeQuestion, type RealQuestion } from "./anonymise";
import { FIELD_LABEL, type BusinessField } from "./model";

// What the owner's AI sees from get_setup_status and what Waggle's live setup page shows
// (approved 30 Nov): what's done, what's missing, the next step, and the customers' real
// questions with which are answered. Pure, tested.

/** The fields setup needs before the rest (address and hours matter most to customers). */
export const NEEDED_FIELDS: readonly BusinessField[] = ["name", "type", "address", "hours"];

export type ReadState = "not_connected" | "reading" | "ready";

export interface StatusFacts {
  /** Fields known, live or waiting to be checked. */
  fields: Partial<Record<BusinessField, boolean>>;
  offers: number;
  prices: number;
  voice: boolean;
  /** The real questions from the last 30 days (anonymised), most asked first. */
  questions: readonly RealQuestion[];
  /** Questions of every answer Waggle has: business info titles and answers waiting to be checked. */
  answeredTitles: readonly string[];
  read: ReadState;
  /** Items written in setup still waiting for the owner. */
  toCheck: number;
  reviewUrl: string;
}

export interface SetupStatus {
  done: string[];
  missing: string[];
  next_step: string;
  questions: { question: string; asked: number; answered: boolean }[];
  answered: number;
  total: number;
}

/** Pure: which real questions have an answer (same question, case and punctuation aside). */
export function answeredQuestions(
  questions: readonly RealQuestion[],
  titles: readonly string[],
): { question: string; asked: number; answered: boolean }[] {
  const have = new Set(titles.map(normalizeQuestion));
  return questions.map((q) => ({ ...q, answered: have.has(normalizeQuestion(q.question)) }));
}

export function setupStatus(f: StatusFacts): SetupStatus {
  const questions = answeredQuestions(f.questions, f.answeredTitles);
  const answered = questions.filter((q) => q.answered).length;
  const done: string[] = [];
  const missing: string[] = [];

  const fieldsMissing = NEEDED_FIELDS.filter((k) => !f.fields[k]);
  for (const k of NEEDED_FIELDS) (f.fields[k] ? done : missing).push(FIELD_LABEL[k]);
  if (f.offers > 0) {
    done.push(`What you offer (${f.offers} items, ${f.prices} with prices)`);
  } else {
    missing.push("What you offer");
  }
  (f.voice ? done : missing).push("Your voice");
  if (questions.length) {
    (answered === questions.length ? done : missing).push(
      `Answers to customers' real questions (${answered} of ${questions.length})`,
    );
  }

  let next: string;
  if (fieldsMissing.length || f.offers === 0) {
    const what = [...fieldsMissing.map((k) => FIELD_LABEL[k].toLowerCase())];
    if (f.offers === 0) what.push("what they offer (with prices only where the owner gave them)");
    next = `Call save_business_info with ${what.join(", ")}. Ask the owner anything you don't know; never guess a price.`;
  } else if (!f.voice) {
    next =
      "Call save_voice: describe how the owner writes to customers and give 3 to 5 example replies in their style.";
  } else if (answered < questions.length) {
    next = `Answer the customers' real questions that aren't answered yet with add_answer, using the question exactly as listed and only facts the owner told you or confirmed. Ask the owner when you don't know.`;
  } else if (f.read === "reading") {
    next =
      "Waggle is still reading the last 30 days of messages. Call get_setup_status again in a few minutes for the questions customers really asked.";
  } else if (f.read === "not_connected" && questions.length === 0) {
    next = `Basics are done. When the owner connects Instagram or Facebook in Waggle, the real customer questions show here. For now, tell the owner to check everything in Waggle: ${f.reviewUrl}`;
  } else {
    next = `Done. Tell the owner to check everything in Waggle before it's used: ${f.reviewUrl}`;
  }
  return { done, missing, next_step: next, questions, answered, total: questions.length };
}

export interface LiveView {
  business: { known: BusinessField[]; label: string };
  offers: { count: number; prices: number };
  questions: { answered: number; total: number; read: ReadState };
  voice: boolean;
  toCheck: number;
}

/** Pure: the live page's four lines. */
export function liveView(f: StatusFacts): LiveView {
  const questions = answeredQuestions(f.questions, f.answeredTitles);
  const known = (Object.keys(FIELD_LABEL) as BusinessField[]).filter((k) => f.fields[k]);
  return {
    business: { known, label: known.map((k) => FIELD_LABEL[k].toLowerCase()).join(", ") },
    offers: { count: f.offers, prices: f.prices },
    questions: {
      answered: questions.filter((q) => q.answered).length,
      total: questions.length,
      read: f.read,
    },
    voice: f.voice,
    toCheck: f.toCheck,
  };
}
