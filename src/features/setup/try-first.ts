// What Your day with Waggle (17 Dec) keeps from Try it first (15 and 16 Dec): the short conversation,
// the owner-check answer, the heavy-use flag and when the card on Connect shows. Pure: no I/O.

import { z } from "zod";

/** When the facts don't cover a question (owner, 17 Dec: no "owner" or "team" in it). */
export const CHECK_WITH_OWNER = "Good question! We'll check and get back to you.";

/** One turn's longest length. */
const TURN_MAX = 600;

/** A fact picked from the owner's words, before it's checked against them (try-first-facts.ts). */
export interface DemoFact {
  title: string;
  content: string;
  kind: "price" | "hours" | "address" | "contact" | "answer";
}

/** More practice AI calls than this from one business in a day is flagged to staff (no block). */
export const ABUSE_ANSWERS_PER_DAY = 30;

export function isHeavyUse(answersToday: number): boolean {
  return answersToday > ABUSE_ANSWERS_PER_DAY;
}

/** Pure: the card "Not ready to connect? See your day with Waggle" shows only before any account is connected. */
export function showsTryFirst(connected: readonly string[]): boolean {
  return connected.length === 0;
}

// A short conversation (board RTryChat, option A, approved 16 Dec): after an answer the owner
// keeps replying as the customer, up to TRY_TURNS questions in one thread, then a closing line.

/** Customer questions per conversation. */
export const TRY_TURNS = 3;

/** Shown after the last answer. */
export const CHAT_CLOSING = "That’s how Waggle answers your customers, only from what you told it.";

export type ChatTurn = { from: "customer" | "business"; text: string };

/** Pure: how many questions the "customer" asked in this thread. */
export function customerTurns(thread: readonly ChatTurn[]): number {
  return thread.filter((t) => t.from === "customer").length;
}

/** Pure: whether the owner can still reply (fewer than TRY_TURNS questions answered). */
export function canReply(thread: readonly ChatTurn[]): boolean {
  return customerTurns(thread) < TRY_TURNS;
}

/** Pure: quick replies are the starting questions not asked yet, so no extra AI call. */
export function quickReplies(questions: readonly string[], thread: readonly ChatTurn[]): string[] {
  const asked = new Set(
    thread.filter((t) => t.from === "customer").map((t) => t.text.trim().toLowerCase()),
  );
  return questions.filter((q) => !asked.has(q.trim().toLowerCase()));
}

/**
 * The earlier turns sent with a reply, checked on the server: context for the reply engine (like a
 * real DM thread), never facts. At most the turns before the last question, so the cap holds there
 * too.
 */
export const threadSchema = z
  .array(
    z.object({
      from: z.enum(["customer", "business"]),
      text: z.string().trim().min(1).max(TURN_MAX),
    }),
  )
  .max((TRY_TURNS - 1) * 2)
  .refine((t) => customerTurns(t) < TRY_TURNS);
