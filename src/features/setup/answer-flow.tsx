"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { cn } from "cn";
import { PlatformMark } from "@/components/app/platform-mark";
import type { QueueItem } from "./answer-queue";
import {
  recordAnswerStep,
  sendAnswer,
  teachAnswer,
  writeAnswer,
  type ReplyResult,
} from "./answer-actions";
import { finishFromAnswers } from "./actions";
import { BeeDivider } from "./bee-divider";
import { MoreAccounts, type MoreChip } from "./more-accounts";
import { TrustBadge } from "./trust-badge";
import { WaggleHandles } from "./waggle-handles";
import { PRIMARY, QUIET } from "./setup-frame";

// Answering what's waiting, one at a time (board "The whole Free flow", approved 1 Dec): progress
// on top, Waggle's reply ready (Send, Edit, Skip this one), Waggle asks when it doesn't know, a
// reply that can't go out is marked and they move on. The end says what Waggle did, by name.

type Outcome = "sent" | "skipped" | "failed";
interface Done {
  item: QueueItem;
  outcome: Outcome;
  taught: boolean;
}

const BORDER = "border-line bg-surface rounded-2xl border";
const SECONDARY =
  "border-line bg-surface hover:border-honey inline-flex min-h-11 items-center justify-center rounded-xl border px-4 text-sm font-semibold";

function closesIn(iso: string | null, now: number): string | null {
  if (!iso) return null;
  const h = Math.max(0, Math.round((new Date(iso).getTime() - now) / 3_600_000));
  return h <= 1 ? "closes within the hour" : `closes in ${h} h`;
}

/** "Answered mika.reyes" lines: who Waggle answered, with what they asked (never invented). */
function didLine(d: Done): string {
  const who = d.item.author;
  if (d.outcome === "failed") return `Couldn't send to ${who}`;
  if (d.outcome === "skipped") return `Skipped ${who}`;
  return d.taught ? `Answered ${who} with what you taught Waggle` : `Answered ${who}`;
}

export function AnswerFlow({
  queue,
  platform,
  platformName,
  more,
  backHref,
  todayHref,
}: {
  queue: QueueItem[];
  /** The connected account's platform (its mark on each message). */
  platform: string;
  /** Its name ("Instagram"), for the pitch. */
  platformName: string;
  /** The places not connected yet (the + chips, all going to /plan on Free). */
  more: MoreChip[];
  /** ✕: back to What you missed. */
  backHref: string;
  todayHref: string;
}) {
  const total = queue.length;
  const [at, setAt] = useState(0);
  const [done, setDone] = useState<Done[]>([]);
  const [now] = useState(() => Date.now());
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void recordAnswerStep("answer_started", { waiting: total });
  }, [total]);

  const finish = (d: Done) => {
    const next = [...done, d];
    setDone(next);
    setAt((a) => a + 1);
    if (next.length === total) {
      void recordAnswerStep("answers_done", {
        sent: next.filter((x) => x.outcome === "sent").length,
        skipped: next.filter((x) => x.outcome === "skipped").length,
        failed: next.filter((x) => x.outcome === "failed").length,
      });
    }
  };

  if (total === 0 || at >= total) {
    return <AllHandled done={done} more={more} platformName={platformName} todayHref={todayHref} />;
  }
  const item = queue[at];
  return (
    <div className="mx-auto flex w-full max-w-[560px] flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <b className="text-[15px] font-semibold tabular-nums" aria-live="polite">
          {done.length} of {total} handled
        </b>
        <Link href={backHref} className={QUIET} aria-label="Back to What you missed">
          ✕
        </Link>
      </div>
      <div className="bg-line h-2 overflow-hidden rounded-full" aria-hidden>
        <span
          className="bg-honey block h-full rounded-full transition-[width] duration-300"
          style={{ width: `${Math.round((done.length / total) * 100)}%` }}
        />
      </div>
      <OneMessage key={item.itemId} item={item} platform={platform} now={now} onDone={finish} />
    </div>
  );
}

function OneMessage({
  item,
  platform,
  now,
  onDone,
}: {
  item: QueueItem;
  platform: string;
  now: number;
  onDone: (d: Done) => void;
}) {
  const [reply, setReply] = useState(item.draft);
  const [needsYou, setNeedsYou] = useState(item.needsYou);
  const [writing, setWriting] = useState(item.notDrafted && !item.needsYou);
  const [editing, setEditing] = useState(false);
  const [body, setBody] = useState(item.draft?.body ?? "");
  const [facts, setFacts] = useState("");
  const [taught, setTaught] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [pending, start] = useTransition();

  const take = (r: ReplyResult) => {
    if ("reply" in r) {
      setReply(r.reply);
      setBody(r.reply.body);
      setNeedsYou(false);
      setWriting(false);
    } else if ("writing" in r) {
      setWriting(true);
    } else if ("needsYou" in r) {
      setNeedsYou(true);
      setWriting(false);
    } else {
      setError(r.error);
      setWriting(false);
    }
  };

  // Not written yet (pulled past the first 20): Waggle writes it as it's shown.
  useEffect(() => {
    if (!item.notDrafted || item.needsYou || item.draft) return;
    let live = true;
    void writeAnswer(item.itemId).then((r) => {
      if (live) take(r);
    });
    return () => {
      live = false;
    };
    // Once per message.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.itemId]);

  const send = () =>
    start(async () => {
      if (!reply) return;
      setError(null);
      const r = await sendAnswer({
        itemId: item.itemId,
        draftId: reply.draftId,
        body: editing && body.trim() !== reply.body.trim() ? body : undefined,
      });
      if ("ok" in r) onDone({ item, outcome: "sent", taught });
      else {
        setError(r.error);
        setFailed(true);
      }
    });

  const teach = () =>
    start(async () => {
      setError(null);
      const r = await teachAnswer({ itemId: item.itemId, facts });
      if (!("error" in r)) setTaught(true);
      take(r);
    });

  const closes = closesIn(item.closesAt, now);
  return (
    <div className="flex flex-col gap-3">
      <p className="text-ink-2 flex items-center gap-2 text-sm">
        <PlatformMark platform={platform} size={20} />
        <span>
          <b className="text-ink font-semibold">{item.author}</b> ·{" "}
          {item.kind === "dm" ? "DM" : "Comment"}
          {closes ? ` · ${closes}` : ""}
        </span>
      </p>
      <p className={cn(BORDER, "rounded-bl-sm p-3 text-[15px]")}>
        {item.text || "(a photo or sticker)"}
      </p>

      {failed ? (
        <div className="border-danger-border bg-danger-soft text-danger flex flex-col gap-2 rounded-2xl border p-4">
          <b className="font-semibold">Couldn&apos;t send to {item.author}.</b>
          <span className="text-sm">
            {error ?? "It was answered elsewhere, or its 24 hours ran out."}
          </span>
          <button
            type="button"
            className={cn(PRIMARY, "self-start")}
            onClick={() => onDone({ item, outcome: "failed", taught })}
          >
            Next one
          </button>
        </div>
      ) : needsYou ? (
        <div className="border-honey-border bg-honey-tint flex flex-col gap-2.5 rounded-2xl border p-4">
          <b className="font-semibold">Waggle doesn&apos;t know how to answer this yet.</b>
          <label htmlFor="teach-facts" className="text-ink-2 text-sm">
            Tell Waggle the answer. It&apos;s saved to your business info, so the next person who
            asks gets it too.
          </label>
          <textarea
            id="teach-facts"
            value={facts}
            onChange={(e) => setFacts(e.target.value)}
            rows={3}
            maxLength={2000}
            className="field"
            placeholder="e.g. Open Sundays 9am to 3pm"
          />
          {error && (
            <p role="alert" className="text-danger text-sm">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={PRIMARY}
              disabled={pending || !facts.trim()}
              onClick={teach}
            >
              {pending ? "Writing the reply…" : "Save and write the reply"}
            </button>
            <button
              type="button"
              className={QUIET}
              onClick={() => onDone({ item, outcome: "skipped", taught })}
            >
              Skip this one
            </button>
          </div>
        </div>
      ) : writing || !reply ? (
        <div className={cn(BORDER, "text-ink-2 flex flex-col gap-2 p-4 text-sm")}>
          <span aria-live="polite">Waggle is writing the reply…</span>
          <button
            type="button"
            className={cn(QUIET, "self-start")}
            onClick={() => onDone({ item, outcome: "skipped", taught })}
          >
            Skip this one
          </button>
        </div>
      ) : (
        <div className="border-honey-border bg-honey-tint flex flex-col gap-2.5 rounded-2xl border p-4">
          <span className="text-ink-2 text-xs font-semibold tracking-wide uppercase">
            Waggle&apos;s reply
          </span>
          {editing ? (
            <textarea
              aria-label="Your reply"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={4}
              maxLength={2000}
              className="field"
            />
          ) : (
            <p className="text-[15px]">{reply.body}</p>
          )}
          {error && (
            <p role="alert" className="text-danger text-sm">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={PRIMARY} disabled={pending} onClick={send}>
              {pending ? "Sending…" : "Send"}
            </button>
            {!editing && (
              <button type="button" className={SECONDARY} onClick={() => setEditing(true)}>
                Edit
              </button>
            )}
            <button
              type="button"
              className={QUIET}
              disabled={pending}
              onClick={() => onDone({ item, outcome: "skipped", taught })}
            >
              Skip this one
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function AllHandled({
  done,
  more,
  platformName,
  todayHref,
}: {
  done: Done[];
  more: MoreChip[];
  platformName: string;
  todayHref: string;
}) {
  const sent = done.filter((d) => d.outcome === "sent");
  const skipped = done.filter((d) => d.outcome === "skipped").length;
  const failed = done.filter((d) => d.outcome === "failed").length;
  const shown = done.filter((d) => d.outcome !== "skipped").slice(0, 4);
  const rest = sent.length + failed - shown.length;
  // The same look as /catch-up (Febron, 2 Dec): it still sells. What Waggle did on the left with
  // the buttons, the pitch and what Waggle does on the right, the bee's trail between; a phone
  // reads it top to bottom and ends on the buttons.
  return (
    <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] md:grid-rows-[auto_1fr] md:gap-x-8 md:gap-y-4">
      <div className="flex min-w-0 flex-col gap-4 md:col-start-1 md:row-start-1">
        <div className="bg-line h-2 overflow-hidden rounded-full" aria-hidden>
          <span className="bg-honey block h-full w-full rounded-full" />
        </div>
        {done.length === 0 ? (
          <div className="border-success/30 bg-success-soft text-success rounded-2xl border p-4 text-center">
            <b className="font-display text-lg font-semibold">✓ All caught up</b>
            <p className="text-sm">Nothing waiting right now.</p>
          </div>
        ) : (
          <>
            <h1 className="font-display text-[22px] leading-tight font-semibold md:text-[26px]">
              {sent.length === 0
                ? "All handled"
                : `Waggle answered ${sent.length === 1 ? "1 person" : `${sent.length} people`} for you`}
            </h1>
            <p className="text-ink-2 text-sm">
              That&apos;s Waggle: it writes, you check, it sends.{" "}
              {[
                `${sent.length} sent`,
                skipped ? `${skipped} skipped` : null,
                failed ? `${failed} couldn't send` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
            {shown.length > 0 && (
              <ul className="border-success/30 bg-success-soft flex flex-col rounded-2xl border px-4 py-1">
                {shown.map((d) => (
                  <li
                    key={d.item.itemId}
                    className="border-success/20 flex items-start gap-2 border-b py-2.5 last:border-b-0"
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "font-bold",
                        d.outcome === "sent" ? "text-success" : "text-danger",
                      )}
                    >
                      {d.outcome === "sent" ? "✓" : "!"}
                    </span>
                    <span className="flex min-w-0 flex-col text-sm">
                      <span className="font-semibold">{didLine(d)}</span>
                      <span className="text-ink-2 truncate">“{d.item.text}”</span>
                    </span>
                  </li>
                ))}
                {rest > 0 && <li className="text-ink-2 py-2.5 text-sm">+ {rest} more</li>}
              </ul>
            )}
          </>
        )}
      </div>
      <div className="md:col-start-2 md:row-span-2 md:row-start-1 md:flex">
        <BeeDivider />
      </div>
      <div className="flex min-w-0 flex-col gap-5 md:col-start-3 md:row-span-2 md:row-start-1 md:pt-1">
        <MoreAccounts platform={platformName} more={more} />
        <WaggleHandles />
      </div>
      <div className="flex flex-col gap-3 self-start md:col-start-1 md:row-start-2">
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          {more.length > 0 && (
            <Link
              href="/connect-more"
              className={cn(PRIMARY, "no-underline")}
              onClick={() => void recordAnswerStep("chip_tapped", { platform: "any" })}
            >
              Add another platform
            </Link>
          )}
          {/* Finishes setup (if this was the first visit) with the safe defaults, then Today. */}
          <form action={finishFromAnswers} className="contents">
            <input type="hidden" name="to" value={todayHref} />
            <button type="submit" className={cn(QUIET, "justify-center")}>
              Go to dashboard
            </button>
          </form>
        </div>
        <TrustBadge />
      </div>
    </div>
  );
}
