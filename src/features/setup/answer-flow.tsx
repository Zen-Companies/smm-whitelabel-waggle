"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { cn } from "cn";
import { BeeDance } from "@/components/app/bee-setup";
import { PlatformMark } from "@/components/app/platform-mark";
import type { QueueItem } from "./answer-queue";
import {
  recordAnswerStep,
  sendAnswer,
  teachAnswer,
  undoAnswer,
  writeAnswer,
  type ReplyResult,
} from "./answer-actions";
import { EDITOR_ASK, editorFor, factsFrom, type AnswerEditor } from "./answer-editor";
import { BeeDivider } from "./bee-divider";
import { ChatHeader, Chips, Mine, Typing, Waggle, type Chip } from "./chat-parts";
import { AddressCard, ContactCard } from "./fix-editors";
import { HoursCard } from "./hours-card";
import { AddPlatformButton, MoreAccounts, planHrefFor, type MoreChip } from "./more-accounts";
import { PRIMARY, QUIET } from "./setup-frame";
import { TrustBadge } from "./trust-badge";
import { WaggleHandles } from "./waggle-handles";

// Answering what's waiting as a chat with Waggle (board "The Free flow, screen by screen", 6 and 7,
// approved 2 Dec): setup step 3's look (the bee's bubbles, the owner's answers, chips). Each
// message is a turn: what they asked, Waggle's reply, Send / Edit / Skip this one. After Send, 8
// seconds to Undo. When Waggle needs a fact, the right editor shows in the chat (hours, address,
// contact, prices, Yes / No, else a typing box): saved to the business info, then the reply. ✕
// or the last one opens Done: what was sent, what still waits, the next platform.

type Outcome = "sent" | "skipped" | "failed";
interface Done {
  item: QueueItem;
  outcome: Outcome;
  draftId: string | null;
  /** "Send" or what was typed (the owner's side of the turn). */
  said: string;
  error?: string;
  at: number;
}

function closesIn(iso: string | null, now: number): string | null {
  if (!iso) return null;
  const h = Math.max(0, Math.round((new Date(iso).getTime() - now) / 3_600_000));
  return h <= 1 ? "closes within the hour" : `closes in ${h} h`;
}

function Asked({ item, platform, now }: { item: QueueItem; platform: string; now: number }) {
  const closes = closesIn(item.closesAt, now);
  return (
    <span className="flex flex-col gap-1.5">
      <span className="text-ink-2 flex items-center gap-1.5 text-[12.5px]">
        <PlatformMark platform={platform} size={16} />
        <b className="text-ink font-semibold">{item.author}</b>
        <span>
          · {item.kind === "dm" ? "DM" : "Comment"}
          {closes ? ` · ${closes}` : ""}
        </span>
      </span>
      <span className="border-line bg-subtle rounded-xl border px-2.5 py-2 text-[14px]">
        {item.text || "(a photo or sticker)"}
      </span>
    </span>
  );
}

export function AnswerFlow({
  queue,
  platform,
  platformName,
  more,
  undoMs,
}: {
  queue: QueueItem[];
  /** The connected account's platform (its mark on each message). */
  platform: string;
  /** Its name ("Instagram"). */
  platformName: string;
  /** The places not connected yet (Free's + chips; empty on a paid plan). */
  more: MoreChip[];
  /** How long Undo stays (the approvals' undo window). */
  undoMs: number;
}) {
  const total = queue.length;
  const [pending, setPending] = useState<QueueItem[]>(queue);
  const [done, setDone] = useState<Done[]>([]);
  const [finished, setFinished] = useState(false);
  const [now] = useState(() => Date.now());
  const started = useRef(false);
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void recordAnswerStep("answer_started", { waiting: total });
  }, [total]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [done.length]);

  const finish = (d: Done) => {
    const next = [...done, d];
    setDone(next);
    setPending((p) => p.slice(1));
    if (pending.length === 1) {
      void recordAnswerStep("answers_done", {
        sent: next.filter((x) => x.outcome === "sent").length,
        skipped: next.filter((x) => x.outcome === "skipped").length,
        failed: next.filter((x) => x.outcome === "failed").length,
      });
    }
  };

  const undo = (d: Done) => {
    setDone((list) => list.filter((x) => x !== d));
    setPending((p) => [d.item, ...p]);
  };

  if (finished || pending.length === 0) {
    const sent = done.filter((d) => d.outcome === "sent").length;
    const failed = done.filter((d) => d.outcome === "failed").length;
    return (
      <DoneScreen
        total={total}
        sent={sent}
        left={total - sent - failed}
        platformName={platformName}
        more={more}
        onKeepAnswering={() => {
          const gone = new Set(
            done.filter((d) => d.outcome !== "skipped").map((d) => d.item.itemId),
          );
          setPending(queue.filter((q) => !gone.has(q.itemId)));
          setDone((list) => list.filter((d) => d.outcome !== "skipped"));
          setFinished(false);
        }}
      />
    );
  }
  const item = pending[0]!;
  const handled = done.length;
  const history = done.slice(-2);
  return (
    <div className="mx-auto flex w-full max-w-[560px] flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <b className="text-[15px] font-semibold tabular-nums" aria-live="polite">
          {handled} of {total} handled
        </b>
        <button
          type="button"
          className={QUIET}
          aria-label="Stop for now"
          onClick={() => setFinished(true)}
        >
          ✕
        </button>
      </div>
      <div className="bg-line h-2 overflow-hidden rounded-full" aria-hidden>
        <span
          className="bg-honey block h-full rounded-full transition-[width] duration-300"
          style={{ width: `${Math.round((handled / Math.max(total, 1)) * 100)}%` }}
        />
      </div>
      <div className="card flex flex-col overflow-hidden">
        <ChatHeader details={null} />
        <div className="flex flex-col gap-3 p-3 sm:p-4">
          {handled === 0 && (
            <Waggle>
              I wrote a reply for each one. Check it, then Send. Nothing goes out without your OK.
            </Waggle>
          )}
          {history.map((d) => (
            <PastTurn
              key={`${d.item.itemId}:${d.at}`}
              d={d}
              platform={platform}
              now={now}
              undoMs={undoMs}
              onUndo={() => undo(d)}
            />
          ))}
          <OneTurn key={item.itemId} item={item} platform={platform} now={now} onDone={finish} />
          <div ref={bottom} />
        </div>
      </div>
    </div>
  );
}

/** A message already handled: what they asked, the owner's tap, and Undo for 8 seconds. */
function PastTurn({
  d,
  platform,
  now,
  undoMs,
  onUndo,
}: {
  d: Done;
  platform: string;
  now: number;
  undoMs: number;
  onUndo: () => void;
}) {
  const [left, setLeft] = useState(() => Math.max(0, d.at + undoMs - Date.now()));
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  useEffect(() => {
    if (d.outcome !== "sent" || left <= 0) return;
    const t = setInterval(() => setLeft(Math.max(0, d.at + undoMs - Date.now())), 500);
    return () => clearInterval(t);
  }, [d, undoMs, left]);
  return (
    <>
      <Waggle>
        <Asked item={d.item} platform={platform} now={now} />
      </Waggle>
      <Mine>{d.said}</Mine>
      {d.outcome === "sent" && (
        <Waggle>
          Sent to {d.item.author.split(" ")[0]} ✓{" "}
          {left > 0 && d.draftId && (
            <button
              type="button"
              disabled={busy}
              className="font-semibold underline"
              onClick={() =>
                start(async () => {
                  const r = await undoAnswer({ itemId: d.item.itemId, draftId: d.draftId! });
                  if ("ok" in r) onUndo();
                  else setError(r.error);
                })
              }
            >
              {busy ? "Undoing…" : `Undo (${Math.ceil(left / 1000)} s)`}
            </button>
          )}
          {error && <span className="text-danger block text-[12.5px]">{error}</span>}
        </Waggle>
      )}
      {d.outcome === "failed" && (
        <Waggle>
          <span className="text-danger font-semibold">Couldn&apos;t send to {d.item.author}.</span>
        </Waggle>
      )}
    </>
  );
}

function OneTurn({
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
  const [writing, setWriting] = useState(item.notDrafted && !item.needsYou && !item.draft);
  const [editing, setEditing] = useState(false);
  const [body, setBody] = useState(item.draft?.body ?? "");
  const [editor, setEditor] = useState<AnswerEditor>(() => editorFor(item.text));
  const [taughtLine, setTaughtLine] = useState<string | null>(null);
  const [stillNeeds, setStillNeeds] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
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
  const write = () => {
    setError(null);
    setWriting(true);
    void writeAnswer(item.itemId).then(take);
  };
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

  const skip = () =>
    onDone({ item, outcome: "skipped", draftId: null, said: "Skip this one", at: Date.now() });

  const send = () =>
    start(async () => {
      if (!reply) return;
      setError(null);
      const edited = editing && body.trim() !== reply.body.trim();
      const r = await sendAnswer({
        itemId: item.itemId,
        draftId: reply.draftId,
        body: edited ? body : undefined,
      });
      if ("ok" in r) {
        onDone({
          item,
          outcome: "sent",
          draftId: reply.draftId,
          said: edited ? "Send my version" : "Send",
          at: Date.now(),
        });
      } else setFailed(r.error);
    });

  const teach = (facts: string, said: string) =>
    start(async () => {
      setError(null);
      setStillNeeds(false);
      const r = await teachAnswer({ itemId: item.itemId, facts });
      if ("error" in r) {
        setError(r.error);
        return;
      }
      setTaughtLine(said);
      if ("needsYou" in r) {
        setStillNeeds(true);
        setEditor("text");
      }
      take(r);
    });

  const typeInstead: Chip[] =
    editor === "text"
      ? []
      : [{ key: "type", label: "Type it instead", onClick: () => setEditor("text") }];
  const skipChip: Chip = { key: "skip", label: "Skip this one", onClick: skip };

  return (
    <>
      <Waggle>
        <Asked item={item} platform={platform} now={now} />
      </Waggle>

      {taughtLine && <Mine>{taughtLine}</Mine>}

      {failed !== null ? (
        <>
          <Waggle>
            <span className="text-danger font-semibold">Couldn&apos;t send to {item.author}.</span>
            <br />
            {failed || "It was answered elsewhere, or its 24 hours ran out."}
          </Waggle>
          <Chips
            chips={[
              {
                key: "next",
                label: "Next one",
                main: true,
                onClick: () =>
                  onDone({
                    item,
                    outcome: "failed",
                    draftId: null,
                    said: "Send",
                    error: failed,
                    at: Date.now(),
                  }),
              },
            ]}
          />
        </>
      ) : needsYou ? (
        <>
          <Waggle>
            {stillNeeds
              ? "Saved, but I still can’t write it from that. Add a bit more, or skip it."
              : EDITOR_ASK[editor]}
          </Waggle>
          <Waggle
            card={
              editor === "hours" ? (
                <HoursCard
                  days={[]}
                  busy={pending}
                  onSave={(days) => teach(factsFrom("hours", { days }), "✓ Hours saved")}
                />
              ) : editor === "address" ? (
                <AddressCard
                  value=""
                  hint=""
                  busy={pending}
                  onSave={(v) => teach(factsFrom("address", { text: v }), `✓ Address: ${v}`)}
                />
              ) : editor === "contact" ? (
                <ContactCard
                  value=""
                  hint=""
                  busy={pending}
                  onSave={(v) => teach(factsFrom("contact", { text: v }), `✓ Contact: ${v}`)}
                />
              ) : editor === "price" ? (
                <PriceCard
                  busy={pending}
                  onSave={(rows) => teach(factsFrom("price", { rows }), "✓ Prices saved")}
                />
              ) : editor === "yesno" ? undefined : (
                <TextCard
                  busy={pending}
                  onSave={(text) => teach(factsFrom("text", { text }), text)}
                />
              )
            }
          />
          {editor === "yesno" && (
            <Chips
              disabled={pending}
              chips={[
                {
                  key: "yes",
                  label: "Yes",
                  main: true,
                  onClick: () => teach(factsFrom("yesno", { yes: true }), "Yes"),
                },
                {
                  key: "no",
                  label: "No",
                  onClick: () => teach(factsFrom("yesno", { yes: false }), "No"),
                },
              ]}
            />
          )}
          {pending && <Typing />}
          {error && (
            <Waggle>
              <span className="text-danger">{error}</span>
            </Waggle>
          )}
          <Chips chips={[...typeInstead, skipChip]} disabled={pending} />
          <p className="text-ink-3 pl-9 text-[12px]">
            Saved to your business info, so the next person who asks gets it too.
          </p>
        </>
      ) : writing || !reply ? (
        <>
          {error ? (
            <Waggle>I couldn&apos;t write this one. Try again, or skip it.</Waggle>
          ) : (
            <Typing />
          )}
          <Chips
            chips={[
              ...(error ? [{ key: "again", label: "Try again", main: true, onClick: write }] : []),
              skipChip,
            ]}
          />
        </>
      ) : (
        <>
          <Waggle
            card={
              editing ? (
                <textarea
                  aria-label="Your reply"
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  rows={4}
                  maxLength={2000}
                  autoFocus
                  className="field"
                />
              ) : (
                <span className="border-honey-border bg-honey-tint rounded-xl border px-3 py-2 text-[14px]">
                  {reply.body}
                </span>
              )
            }
          >
            {taughtLine
              ? "Got it, saved to your business info. My reply:"
              : "Here’s what I’d send:"}
          </Waggle>
          {error && (
            <Waggle>
              <span className="text-danger">{error}</span>
            </Waggle>
          )}
          <Chips
            disabled={pending}
            chips={[
              { key: "send", label: pending ? "Sending…" : "Send", main: true, onClick: send },
              editing
                ? {
                    key: "cancel",
                    label: "Cancel",
                    onClick: () => {
                      setEditing(false);
                      setBody(reply.body);
                    },
                  }
                : { key: "edit", label: "Edit", onClick: () => setEditing(true) },
              skipChip,
            ]}
          />
        </>
      )}
    </>
  );
}

const fieldInput =
  "bg-subtle focus:ring-honey min-w-0 flex-1 rounded-lg px-2 py-1.5 text-[13.5px] outline-none focus:ring-2";

/** Item + price rows (the catch-up chat's price editor). */
function PriceCard({
  busy,
  onSave,
}: {
  busy: boolean;
  onSave: (rows: { item: string; price: string }[]) => void;
}) {
  const [rows, setRows] = useState([{ item: "", price: "" }]);
  const set = (i: number, k: "item" | "price", v: string) =>
    setRows((r) => r.map((x, n) => (n === i ? { ...x, [k]: v } : x)));
  const ready = rows.some((r) => r.item.trim() && r.price.trim());
  return (
    <div className="card flex flex-col gap-2 p-2.5">
      {rows.map((r, i) => (
        <div key={i} className="flex gap-2">
          <input
            aria-label="Item"
            placeholder="Item, e.g. Dozen cupcakes"
            value={r.item}
            maxLength={80}
            autoFocus={i === 0}
            onChange={(e) => set(i, "item", e.target.value)}
            className={fieldInput}
          />
          <input
            aria-label="Price"
            placeholder="$30"
            value={r.price}
            maxLength={30}
            onChange={(e) => set(i, "price", e.target.value)}
            className={cn(fieldInput, "max-w-[96px] flex-none")}
          />
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className={PRIMARY}
          disabled={busy || !ready}
          onClick={() => onSave(rows)}
        >
          {busy ? "Saving…" : "Save prices"}
        </button>
        {rows.length < 5 && (
          <button
            type="button"
            className={QUIET}
            onClick={() => setRows((r) => [...r, { item: "", price: "" }])}
          >
            + Add a row
          </button>
        )}
      </div>
    </div>
  );
}

/** The typing box: anything else Waggle needs, in the owner's words. */
function TextCard({ busy, onSave }: { busy: boolean; onSave: (text: string) => void }) {
  const [text, setText] = useState("");
  return (
    <div className="card flex flex-col gap-2 p-2.5">
      <textarea
        aria-label="Your answer"
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={3}
        maxLength={2000}
        autoFocus
        className="field"
        placeholder="e.g. Open Sundays 9am to 3pm"
      />
      <button
        type="button"
        className={cn(PRIMARY, "self-start")}
        disabled={busy || !text.trim()}
        onClick={() => onSave(text)}
      >
        {busy ? "Writing the reply…" : "Save and write the reply"}
      </button>
    </div>
  );
}

/**
 * Done (board "The Free flow", 7, approved 2 Dec): how many were sent, how many still wait, a
 * short checklist with the next platform open, the bee's dance once; "Add TikTok next" picks the
 * next platform for them, "Keep answering" goes back. No dashboard for Free.
 */
function DoneScreen({
  total,
  sent,
  left,
  platformName,
  more,
  onKeepAnswering,
}: {
  total: number;
  sent: number;
  left: number;
  platformName: string;
  more: MoreChip[];
  onKeepAnswering: () => void;
}) {
  const next = more[0] ?? null;
  const title =
    total === 0
      ? "All caught up"
      : sent > 0
        ? `${sent} ${sent === 1 ? "reply" : "replies"} sent`
        : `${left} still waiting`;
  const sub =
    total === 0
      ? "Nothing waiting right now."
      : sent > 0
        ? left > 0
          ? `Nice. ${left} more ${left === 1 ? "is" : "are"} still waiting.`
          : `Nice. Nothing else is waiting on ${platformName}.`
        : "Waggle wrote replies for them. Send one when you’re ready.";
  const KEEP =
    "border-line bg-surface hover:border-honey inline-flex min-h-11 items-center justify-center rounded-xl border px-4 text-sm font-semibold";
  return (
    <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] md:grid-rows-[auto_1fr] md:gap-x-8 md:gap-y-4">
      <div className="flex min-w-0 flex-col gap-3 md:col-start-1 md:row-start-1">
        {sent > 0 && (
          <span className="motion-reduce:hidden">
            <BeeDance times={1} scale={0.4} />
          </span>
        )}
        <div className="flex flex-col gap-1">
          <h1 className="font-display text-[24px] leading-tight font-semibold md:text-[28px]">
            {title}
          </h1>
          <p className="text-ink-2 text-[15px]">{sub}</p>
        </div>
        <ul className="border-line bg-surface flex flex-col rounded-2xl border px-4 py-1 text-sm">
          <Check on>Account created</Check>
          <Check on>{platformName} connected</Check>
          {sent > 0 ? (
            <Check on>
              {sent} {sent === 1 ? "reply" : "replies"} sent
            </Check>
          ) : (
            total > 0 && <Check on={false}>Answer your first message</Check>
          )}
          {next && <Check on={false}>Add your next platform</Check>}
        </ul>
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
          {sent === 0 && left > 0 && (
            <button type="button" className={PRIMARY} onClick={onKeepAnswering}>
              Keep answering
            </button>
          )}
          {next ? (
            <AddPlatformButton
              more={more}
              primary={!(sent === 0 && left > 0)}
              label={`Add ${next.label} next`}
              href={planHrefFor(next.platform)}
            />
          ) : (
            <Link href="/inbox" className={cn(PRIMARY, "no-underline")}>
              Go to my Inbox
            </Link>
          )}
          {sent > 0 && left > 0 && (
            <button type="button" className={KEEP} onClick={onKeepAnswering}>
              Keep answering
            </button>
          )}
        </div>
        {next && left === 0 && more.length > 1 && (
          <Link href="/connect-more" className="text-ink-2 self-center text-sm font-medium">
            Pick another platform
          </Link>
        )}
        <TrustBadge />
      </div>
    </div>
  );
}

function Check({ on, children }: { on: boolean; children: React.ReactNode }) {
  return (
    <li className="border-line flex items-center gap-2.5 border-b py-2.5 last:border-b-0">
      <span
        aria-hidden
        className={cn(
          "inline-grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-bold",
          on ? "bg-success text-white" : "border-line-strong border",
        )}
      >
        {on ? "✓" : ""}
      </span>
      <span className={on ? "" : "text-ink-2"}>{children}</span>
    </li>
  );
}
