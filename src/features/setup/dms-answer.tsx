"use client";

import Link from "next/link";
import { useEffect, useEffectEvent, useRef, useState, useTransition } from "react";
import { Check, X } from "lucide-react";
import { cn } from "cn";
import { BeeBody } from "@/components/app/bee";
import { PlatformMark } from "@/components/app/platform-mark";
import type { QueueItem } from "./answer-queue";
import {
  checkReply,
  recordAnswerStep,
  sendAnswer,
  teachAnswer,
  teachFactAnswer,
  undoAnswer,
  writeAgainAnswer,
  writeAnswer,
  type ReplyResult,
} from "./answer-actions";
import { openDaysFromText } from "./chat-hours";
import {
  answeredLine,
  readyOf,
  closesIn,
  defaultTicked,
  doneCopy,
  factAsk,
  kindAgo,
  nextWhy,
  sendLabel,
} from "./dms-path";
import { Confetti, OnboardingSteps } from "./onboarding-steps";
import { ExitLink } from "./exit-link";
import { ConnectSubmit } from "./connect-pending";
// Straight to the server action module, not the accounts barrel (it re-exports server-only code).
import { connectAccount } from "@/features/accounts/actions";
import { CONNECTED_PATH } from "./dms-path";
import {
  LANE3_SECOND,
  LANE3_THIRD,
  SEND_ONE,
  waitedTitle,
  waitingFinding,
} from "./engagement-path";
import { PRIMARY, QUIET, SECONDARY } from "./setup-frame";

// Combined onboarding, part 2 (approved 5 Dec, board RCombinedFlow1): Walter's 6 "Answer them",
// 6a "Edit reply", 6b "Sending" and 7 "Replies sent", one screen after another in place.
// Every send is the normal approval (sendAnswer → decideDraft: the status machine, the
// idempotency key and policy() at send time) held for the 8-second undo (undoAnswer). Replies are
// written by the draft pipeline only (writeAnswer / writeAgainAnswer); a reply that needs a fact
// Waggle doesn't have shows Worker Bee's one-fact ask, saved as business info, then rewritten.

/** Cards shown at once; "Show more" adds this many (each undrafted one is written when shown). */
const PAGE = 5;
const POLL_MS = 4000;
const POLL_TRIES = 45;

export interface KnownFact {
  field: "hours" | "address" | "contact" | "price";
  entryId: string | null;
  value: string | null;
}

interface CardState {
  draft: { draftId: string; body: string } | null;
  /** The owner's own words from Edit (sent instead of Waggle's). */
  edited: string | null;
  writing: boolean;
  needsYou: boolean;
  error: string | null;
}

type Screen =
  | { at: "list" }
  | {
      at: "sending";
      sent: { item: QueueItem; draftId: string; body: string }[];
      failed: number;
      startedAt: number;
    }
  | { at: "done"; sent: { item: QueueItem; body: string }[] };

export function DmsAnswer({
  queue,
  platform,
  onFree,
  undoMs,
  facts: initialFacts,
  limitNote,
  next,
  others,
  from = "dms",
  firstPostLive = false,
}: {
  queue: QueueItem[];
  /** The name of the platform connected first ("Facebook"). */
  platform: string;
  onFree: boolean;
  undoMs: number;
  facts: KnownFact[];
  /** The reply limit or AI budget, said in place; null: fine. */
  limitNote: string | null;
  /** The platform to add next ("instagram"), with its name. */
  next: { platform: string; label: string } | null;
  /** Other places to add, for the logo buttons on 7. */
  others: { platform: string; label: string }[];
  /**
   * Part 3: "engagement" is Walter's B1–B3 on lane 3 (the waiting message(s) after or before the
   * first post): "1 message has waited 3 days", B2 Sending, B3 "Reply sent · 2 fixes done today".
   */
  from?: "dms" | "engagement";
  /** Lane 3: the first post is live (B3's checklist). */
  firstPostLive?: boolean;
}) {
  const lane3 = from === "engagement";
  const [cards, setCards] = useState<Record<string, CardState>>(() =>
    Object.fromEntries(
      queue.map((q) => [
        q.itemId,
        {
          draft: q.draft,
          edited: null,
          writing: q.writing || (q.notDrafted && !q.needsYou && !q.draft),
          needsYou: q.needsYou && !q.draft,
          error: null,
        },
      ]),
    ),
  );
  const [ticked, setTicked] = useState<Set<string>>(
    () => new Set(defaultTicked(queue.map((q) => ({ itemId: q.itemId, hasDraft: !!q.draft })))),
  );
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [shown, setShown] = useState(PAGE);
  const [screen, setScreen] = useState<Screen>({ at: "list" });
  const [sentTotal, setSentTotal] = useState(0);
  const [editing, setEditing] = useState<QueueItem | null>(null);
  const [facts, setFacts] = useState(initialFacts);
  const [busy, start] = useTransition();
  const [sendError, setSendError] = useState<string | null>(null);

  const open = queue.filter((q) => !gone.has(q.itemId));
  const visible = open.slice(0, shown);
  const [openAsk, setOpenAsk] = useState<string | null>(null);
  const asking = visible.filter(
    (q) => cards[q.itemId]?.needsYou && !cards[q.itemId]?.draft && !cards[q.itemId]?.writing,
  );
  const openAskId = asking.some((q) => q.itemId === openAsk)
    ? openAsk
    : (asking[0]?.itemId ?? null);
  // Lane 3's B1 title, from what's still open here.
  const [now] = useState(() => new Date());
  const waiting = waitingFinding(
    open.map((q) => ({ receivedAt: q.receivedAt, text: "", hasDraft: !!cards[q.itemId]?.draft })),
    now,
  );
  const pick = open.filter((q) => ticked.has(q.itemId) && cards[q.itemId]?.draft);
  // "1 of 4 ready", out of what was waiting when the screen opened.
  const [total] = useState(queue.length);
  const progress =
    open.length > 0
      ? readyOf(sentTotal + open.filter((q) => cards[q.itemId]?.draft).length, total)
      : null;

  const patch = (id: string, p: Partial<CardState>) =>
    setCards((c) => ({ ...c, [id]: { ...c[id]!, ...p } }));

  const take = (id: string, r: ReplyResult) => {
    if ("reply" in r) {
      patch(id, { draft: r.reply, writing: false, needsYou: false, error: null, edited: null });
      setTicked((t) => new Set(t).add(id));
    } else if ("writing" in r) patch(id, { writing: true, error: null });
    else if ("needsYou" in r) patch(id, { needsYou: true, writing: false });
    else patch(id, { error: r.error, writing: false });
  };

  useEffect(() => {
    void recordAnswerStep("answer_started", { waiting: queue.length, from: `${from}_path` });
  }, [queue.length, from]);

  const toggle = (id: string) =>
    setTicked((t) => {
      const n = new Set(t);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const send = () =>
    start(async () => {
      setSendError(null);
      const batch = pick.map((q) => {
        const c = cards[q.itemId]!;
        return {
          item: q,
          draftId: c.draft!.draftId,
          body: c.edited ?? c.draft!.body,
          edited: c.edited,
        };
      });
      // Side by side, so each one's 8 seconds start together (each is its own approval).
      const results = await Promise.all(
        batch.map((b) =>
          sendAnswer({
            itemId: b.item.itemId,
            draftId: b.draftId,
            body: b.edited ?? undefined,
          }).catch(() => ({ error: "Couldn’t send. Try again." })),
        ),
      );
      const sent = batch.filter((_, i) => "ok" in results[i]!);
      const failed = batch.length - sent.length;
      // Sent or gone (answered elsewhere, its 24 hours ran out): off the list either way.
      setGone((g) => new Set([...g, ...batch.map((b) => b.item.itemId)]));
      if (!sent.length) {
        setSendError(
          failed === 1
            ? "That one couldn’t be sent: it was answered elsewhere, or its 24 hours ran out."
            : "Those couldn’t be sent: they were answered elsewhere, or their 24 hours ran out.",
        );
        return;
      }
      setSentTotal((n) => n + sent.length);
      setScreen({
        at: "sending",
        sent: sent.map((b) => ({ item: b.item, draftId: b.draftId, body: b.body })),
        failed,
        startedAt: Date.now(),
      });
    });

  if (screen.at === "sending") {
    return (
      <Sending
        key={screen.startedAt}
        screen={screen}
        platform={platform}
        undoMs={undoMs}
        onUndone={(back) => {
          // Undone: those go back on the list, ticked, as they were.
          setGone((g) => {
            const n = new Set(g);
            for (const b of back) n.delete(b.item.itemId);
            return n;
          });
          setTicked((t) => new Set([...t, ...back.map((b) => b.item.itemId)]));
          setSentTotal((n) => n - back.length);
          if (back.length === screen.sent.length) setScreen({ at: "list" });
        }}
        lane3={lane3}
        onContinue={() => {
          void recordAnswerStep("answers_done", { sent: sentTotal, from: `${from}_path` });
          setScreen({
            at: "done",
            sent: screen.sent
              .filter((b) => gone.has(b.item.itemId))
              .map((b) => ({ item: b.item, body: b.body })),
          });
        }}
      />
    );
  }

  if (screen.at === "done" && lane3) {
    return (
      <Fixed
        sent={screen.sent}
        left={open.length}
        platform={platform}
        firstPostLive={firstPostLive}
        onKeep={() => setScreen({ at: "list" })}
      />
    );
  }

  if (screen.at === "done") {
    return (
      <Done
        sent={sentTotal}
        left={open.length}
        platform={platform}
        next={next}
        others={others}
        noCard={onFree}
        onKeep={() => setScreen({ at: "list" })}
      />
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-[608px] flex-1 flex-col gap-4">
      <OnboardingSteps
        current={3}
        second={lane3 ? LANE3_SECOND : undefined}
        third={lane3 ? LANE3_THIRD : "Answer them"}
      />
      {lane3 ? (
        <div className="flex flex-col gap-1">
          <span className="font-display text-honey-text text-[12.5px] font-bold tracking-[0.1em] uppercase">
            Next fix · your DMs
          </span>
          <h1 className="font-display text-[24px] leading-tight font-semibold md:text-[28px]">
            {waiting ? waitedTitle(waiting) : "Nothing waiting now"}
          </h1>
          {open.length > 0 && (
            <p className="text-ink-2 text-[14px]">
              {open.length === 1
                ? "Waggle wrote a reply. Check it, then send."
                : "Waggle wrote a reply for each. Check them, then send."}
            </p>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-1">
          <span className="font-display text-honey-text text-[12.5px] font-bold tracking-[0.1em] uppercase">
            {open.length} waiting · {platform}
          </span>
          <h1 className="font-display text-[24px] leading-tight font-semibold md:text-[28px]">
            {open.length ? "Waggle wrote a reply for each" : "Nothing waiting now"}
          </h1>
          {open.length > 0 && (
            <p className="text-ink-2 text-[14px]">
              Tick the ones to send. Tap Edit to change the words.
            </p>
          )}
        </div>
      )}
      {limitNote && (
        <p
          role="status"
          className="border-honey-border bg-honey-tint rounded-xl border px-3.5 py-2.5 text-[13.5px]"
        >
          {limitNote}
        </p>
      )}

      <ul className="flex flex-col gap-3">
        {visible.map((q) => (
          // HIG pass (7 Dec): one question open at a time (the first that needs a fact, or the
          // one the owner opened); once it's answered the next opens.
          <ReplyCard
            key={q.itemId}
            item={q}
            state={cards[q.itemId]!}
            ticked={ticked.has(q.itemId)}
            facts={facts}
            onToggle={() => toggle(q.itemId)}
            onEdit={() => setEditing(q)}
            onResult={(r) => take(q.itemId, r)}
            onWriting={() => patch(q.itemId, { writing: true, error: null })}
            onFact={(f) => setFacts((list) => list.map((x) => (x.field === f.field ? f : x)))}
            askOpen={q.itemId === openAskId}
            onOpenAsk={() => setOpenAsk(q.itemId)}
          />
        ))}
      </ul>
      {open.length > visible.length && (
        <button
          type="button"
          onClick={() => setShown((n) => n + PAGE)}
          className={cn(QUIET, "justify-center self-center")}
        >
          {open.length - visible.length} more below · Show more
        </button>
      )}
      {!open.length && (
        <p className="text-ink-2 text-sm">
          Every message has an answer. New ones land in your Inbox with a reply ready.
        </p>
      )}
      {lane3 && open.length > 0 && open.length <= shown && (
        <p className="border-success/25 bg-success-soft text-success m-0 flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-[13.5px]">
          <Check className="size-4 shrink-0" strokeWidth={3} aria-hidden />
          {open.length === 1
            ? "That’s the only one. Everything else is answered."
            : "That’s all of them. Everything else is answered."}
        </p>
      )}

      <div className="border-line bg-page sticky bottom-0 z-10 -mx-4 mt-auto flex flex-col items-stretch gap-1.5 border-t px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))] sm:static sm:mx-0 sm:border-t-0 sm:px-0 sm:pb-0">
        {sendError && (
          <p role="alert" className="text-danger text-sm">
            {sendError}
          </p>
        )}
        {/* Owner, 7 Dec (HIG: one main action). A reply ready → honey "Send N replies" (it
            switches the moment a fact turns into a reply, already ticked). None ready → the open
            card's "Tell Waggle" is the main action and this is a quiet "Continue without
            sending", so nobody is stuck. */}
        {progress && (
          <p className="text-ink-2 text-center text-[12.5px] font-semibold">{progress}</p>
        )}
        {open.some((q) => cards[q.itemId]?.draft) ? (
          <button
            type="button"
            className={PRIMARY}
            disabled={busy || pick.length === 0}
            onClick={send}
          >
            {busy ? "Sending…" : lane3 && pick.length === 1 ? SEND_ONE : sendLabel(pick.length)}
          </button>
        ) : (
          <button
            type="button"
            className={SECONDARY}
            onClick={() => setScreen({ at: "done", sent: [] })}
          >
            {open.length > 0 ? "Continue without sending" : "Continue"}
          </button>
        )}
        <p className="text-ink-3 text-center text-[12.5px]">
          {onFree ? "On Free, Waggle writes and you tap send. " : ""}You can undo for{" "}
          {Math.round(undoMs / 1000)} seconds.
        </p>
      </div>

      {editing && (
        <EditSheet
          item={editing}
          body={cards[editing.itemId]?.edited ?? cards[editing.itemId]?.draft?.body ?? ""}
          onClose={() => setEditing(null)}
          onSave={(text) => {
            const c = cards[editing.itemId];
            const same = c?.draft && text.trim() === c.draft.body.trim();
            patch(editing.itemId, { edited: same ? null : text.trim() });
            setTicked((t) => new Set(t).add(editing.itemId));
            setEditing(null);
          }}
          onRewritten={(r) => take(editing.itemId, r)}
        />
      )}
    </div>
  );
}

function ReplyCard({
  item,
  state,
  ticked,
  facts,
  onToggle,
  onEdit,
  onResult,
  onWriting,
  onFact,
  askOpen,
  onOpenAsk,
}: {
  item: QueueItem;
  state: CardState;
  ticked: boolean;
  facts: KnownFact[];
  onToggle: () => void;
  onEdit: () => void;
  onResult: (r: ReplyResult) => void;
  onWriting: () => void;
  onFact: (f: KnownFact) => void;
  askOpen: boolean;
  onOpenAsk: () => void;
}) {
  const [now] = useState(() => new Date());
  // Not written yet (past the read's first 20): written now, through the draft pipeline.
  useEffect(() => {
    if (!item.notDrafted || item.needsYou || item.draft) return;
    let live = true;
    void writeAnswer(item.itemId).then((r) => {
      if (live) onResult(r);
    });
    return () => {
      live = false;
    };
    // Once per message.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.itemId]);

  // Still being written (the background job has it): look again every few seconds, ~3 minutes.
  useEffect(() => {
    if (!state.writing || state.error) return;
    let tries = 0;
    let live = true;
    const t = setInterval(() => {
      tries += 1;
      if (tries > POLL_TRIES) {
        clearInterval(t);
        onResult({ error: "Waggle couldn’t write this one. Try again later." });
        return;
      }
      void checkReply(item.itemId).then((r) => {
        if (live && !("writing" in r)) onResult(r);
      });
    }, POLL_MS);
    return () => {
      live = false;
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.writing, state.error, item.itemId]);

  const body = state.edited ?? state.draft?.body ?? null;
  return (
    <li
      className={cn(
        "bg-surface flex flex-col overflow-hidden rounded-2xl border",
        ticked && state.draft ? "border-honey-border" : "border-line",
      )}
    >
      <div className="bg-subtle flex flex-col gap-1 px-3.5 py-2.5">
        <span className="text-ink-2 inline-flex items-center gap-1.5 text-[12.5px]">
          <PlatformMark platform={item.platform} size={16} />
          <b className="text-ink font-semibold">{item.author}</b> ·{" "}
          {kindAgo(item.kind, item.receivedAt, now)}
          {item.kind === "dm" && closesIn(item.closesAt, now) && (
            <span className="text-honey-text font-semibold">
              {" · "}
              {closesIn(item.closesAt, now)}
            </span>
          )}
        </span>
        <p className="text-[14px]">&ldquo;{item.text.trim() || "(a photo or a sticker)"}&rdquo;</p>
      </div>
      <div className="flex flex-col gap-2 px-3.5 py-3">
        {state.draft && body ? (
          <div className="flex items-start gap-3">
            <button
              type="button"
              role="checkbox"
              aria-checked={ticked}
              aria-label={ticked ? "Selected, tap to skip" : "Not selected, tap to send"}
              onClick={onToggle}
              className={cn(
                // 24px box, 44px tap area (HIG pass, 7 Dec).
                "relative mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-md border-[1.5px] after:absolute after:-inset-[10px] after:content-['']",
                ticked ? "bg-ink border-ink text-surface" : "border-line-strong bg-surface",
              )}
            >
              {ticked && <Check className="size-4" strokeWidth={3} aria-hidden />}
            </button>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="text-ink-3 text-[12px] font-semibold">
                {state.edited ? "Your reply" : "Waggle’s reply"}
              </span>
              <p className="text-[14px]">{body}</p>
            </div>
            <button
              type="button"
              onClick={onEdit}
              className="border-line bg-surface hover:border-honey inline-flex min-h-11 shrink-0 items-center rounded-xl border px-4 text-[13px] font-semibold"
            >
              Edit
            </button>
          </div>
        ) : state.needsYou && !state.writing ? (
          <FactAsk
            item={item}
            facts={facts}
            onResult={onResult}
            onWriting={onWriting}
            onFact={onFact}
            open={askOpen}
            onOpen={onOpenAsk}
          />
        ) : state.error ? (
          <p className="text-ink-2 text-[13.5px]">{state.error}</p>
        ) : (
          <p className="text-ink-3 text-[13.5px]" aria-live="polite">
            Waggle is writing this one…
          </p>
        )}
      </div>
    </li>
  );
}

/**
 * Worker Bee asks one missing fact (decision 7, 5 Dec), the way the first post does: one line,
 * saved as business info (hours, address, contact, prices through the setup chat's store; anything
 * else as an answer to this question), then the reply is written again from it.
 */
function FactAsk({
  item,
  facts,
  onResult,
  onWriting,
  onFact,
  open,
  onOpen,
}: {
  item: QueueItem;
  facts: KnownFact[];
  onResult: (r: ReplyResult) => void;
  onWriting: () => void;
  onFact: (f: KnownFact) => void;
  /** HIG pass (7 Dec): only one question's field is open at a time. */
  open: boolean;
  onOpen: () => void;
}) {
  const ask = factAsk(item.text);
  const [value, setValue] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const save = () =>
    start(async () => {
      const v = value.trim();
      if (!v) return;
      setNote(null);
      const known = facts.find((f) => f.field === ask.field) ?? null;
      let r: ReplyResult & { saved?: { id: string; value: string } };
      if (ask.field === "answer") {
        r = await teachAnswer({ itemId: item.itemId, facts: v });
      } else if (ask.field === "hours") {
        const days = openDaysFromText(v);
        r = days.length
          ? await teachFactAnswer({
              itemId: item.itemId,
              field: "hours",
              entryId: known?.entryId ?? null,
              days,
            })
          : await teachAnswer({ itemId: item.itemId, facts: `Hours: ${v}` });
      } else {
        r = await teachFactAnswer({
          itemId: item.itemId,
          field: ask.field,
          entryId: known?.entryId ?? null,
          // A new price is added to the saved list, never over it.
          value: ask.field === "price" ? [known?.value, v].filter(Boolean).join("\n") : v,
        });
      }
      if (known && r.saved) onFact({ ...known, entryId: r.saved.id, value: r.saved.value });
      if ("needsYou" in r) {
        setNote("Saved. Waggle still can’t write this one from that. Add a bit more.");
        return;
      }
      if ("error" in r) {
        setNote(r.error);
        return;
      }
      if ("writing" in r) onWriting();
      else onResult(r);
    });
  return (
    <div className="flex flex-col gap-2">
      <p className="flex items-start gap-2 text-[13.5px]">
        <span
          aria-hidden
          className="bg-honey-tint border-honey-border inline-flex size-7 shrink-0 items-center justify-center rounded-full border"
        >
          <svg width="18" height="12" viewBox="0 0 24 16">
            <BeeBody flutter={false} />
          </svg>
        </span>
        <span>
          <b className="font-semibold">Waggle needs one fact</b> and won’t guess. {ask.ask}
        </span>
      </p>
      {!open ? (
        <button type="button" onClick={onOpen} className={cn(SECONDARY, "self-start")}>
          Tell Waggle
        </button>
      ) : (
        <form
          // HIG pass (7 Dec): on a phone the field has its own full-width line (16px text, the hint
          // readable) with the button under it; side by side from sm: up.
          className="flex flex-col gap-2 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          {/* Two lines on a phone so the whole hint shows; Enter saves, Shift+Enter a new line. */}
          <textarea
            className="field min-w-0 flex-1 resize-none py-2.5 sm:h-11 sm:py-2"
            rows={2}
            aria-label={ask.ask}
            placeholder={ask.placeholder}
            value={value}
            maxLength={300}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                save();
              }
            }}
          />
          <button
            type="submit"
            className={cn(PRIMARY, "self-end sm:self-auto")}
            disabled={pending || !value.trim()}
          >
            {pending ? "Saving…" : "Tell Waggle"}
          </button>
        </form>
      )}
      {note && <p className="text-ink-2 text-[13px]">{note}</p>}
    </div>
  );
}

/** Walter's 6a: the owner's own words, plus Write again (the draft pipeline). */
function EditSheet({
  item,
  body,
  onClose,
  onSave,
  onRewritten,
}: {
  item: QueueItem;
  body: string;
  onClose: () => void;
  onSave: (text: string) => void;
  onRewritten: (r: ReplyResult) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState(body);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [now] = useState(() => new Date());
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const again = () =>
    start(async () => {
      setError(null);
      const r = await writeAgainAnswer(item.itemId);
      if ("reply" in r) {
        setText(r.reply.body);
        onRewritten(r);
      } else if ("writing" in r) {
        setError("Waggle is writing it again. It shows on the card in a moment.");
        onRewritten(r);
      } else if ("error" in r) setError(r.error);
      else setError("Waggle needs a fact for this one. Close this and tell Waggle on the card.");
    });
  return (
    <dialog
      ref={ref}
      aria-labelledby="edit-reply-title"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) ref.current?.close();
      }}
      className="bg-surface text-ink m-0 mt-auto w-full max-w-none rounded-t-[22px] p-0 backdrop:bg-[rgba(23,20,15,0.4)] sm:m-auto sm:max-w-[520px] sm:rounded-[18px]"
    >
      <div className="flex flex-col gap-3 p-5 pb-[max(20px,env(safe-area-inset-bottom))]">
        <span aria-hidden className="bg-line-strong mx-auto h-1 w-10 rounded-full sm:hidden" />
        <div className="flex items-center justify-between">
          <h2 id="edit-reply-title" className="font-display text-[19px] font-semibold">
            Edit reply
          </h2>
          <button
            type="button"
            aria-label="Close"
            onClick={() => ref.current?.close()}
            className="text-ink-2 hover:text-ink inline-flex size-11 items-center justify-center"
          >
            <X className="size-5" aria-hidden />
          </button>
        </div>
        <div className="bg-subtle flex flex-col gap-1 rounded-xl px-3 py-2.5">
          <span className="text-ink-2 inline-flex items-center gap-1.5 text-[12.5px]">
            <PlatformMark platform={item.platform} size={16} />
            <b className="text-ink font-semibold">{item.author}</b> ·{" "}
            {kindAgo(item.kind, item.receivedAt, now)}
          </span>
          <p className="text-[14px]">&ldquo;{item.text.trim()}&rdquo;</p>
        </div>
        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] font-semibold">Your reply</span>
          <textarea
            className="field text-[14px]"
            rows={4}
            maxLength={2000}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        <div className="flex flex-col gap-1.5">
          <span className="text-ink-3 text-[12.5px]">Change the words with one tap</span>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={pending}
              onClick={again}
              className="border-line-strong bg-surface hover:border-honey inline-flex min-h-11 items-center rounded-full border px-4 text-[13px] font-semibold disabled:opacity-60"
            >
              {pending ? "Writing…" : "Write again"}
            </button>
          </div>
          {error && <p className="text-ink-2 text-[13px]">{error}</p>}
        </div>
        <div className="flex gap-2 pt-1">
          <button
            type="button"
            onClick={() => ref.current?.close()}
            className="border-line bg-surface hover:border-honey min-h-11 flex-1 rounded-xl border text-sm font-semibold"
          >
            Cancel
          </button>
          <button
            type="button"
            className={cn(PRIMARY, "flex-[2]")}
            disabled={!text.trim()}
            onClick={() => onSave(text)}
          >
            Save reply
          </button>
        </div>
      </div>
    </dialog>
  );
}

/** Walter's 6b: the replies with Sending, and the real 8-second Undo. */
function Sending({
  screen,
  platform,
  undoMs,
  onUndone,
  onContinue,
  lane3 = false,
}: {
  screen: Extract<Screen, { at: "sending" }>;
  platform: string;
  lane3?: boolean;
  undoMs: number;
  onUndone: (back: Extract<Screen, { at: "sending" }>["sent"]) => void;
  onContinue: () => void;
}) {
  const [left, setLeft] = useState(() => Math.max(0, undoMs - (Date.now() - screen.startedAt)));
  const [undone, setUndone] = useState<Set<string>>(new Set());
  const [note, setNote] = useState<string | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => {
    if (left <= 0) return;
    const t = setInterval(
      () => setLeft(Math.max(0, undoMs - (Date.now() - screen.startedAt))),
      200,
    );
    return () => clearInterval(t);
  }, [left, undoMs, screen.startedAt]);
  const live = screen.sent.filter((s) => !undone.has(s.item.itemId));
  const n = live.length;
  // Owner, 7 Dec: once the undo time is over, on to "Replies sent" by itself (a moment on
  // "On its way" first); Continue only skips the wait.
  const moveOn = useEffectEvent(() => onContinue());
  useEffect(() => {
    if (left > 0 || n === 0 || pending) return;
    const t = setTimeout(moveOn, 900);
    return () => clearTimeout(t);
  }, [left, n, pending]);
  const undo = () =>
    start(async () => {
      setNote(null);
      const results = await Promise.all(
        live.map((s) =>
          undoAnswer({ itemId: s.item.itemId, draftId: s.draftId }).catch(() => ({ error: "x" })),
        ),
      );
      const back = live.filter((_, i) => "ok" in results[i]!);
      if (back.length < live.length) {
        const missed = live.length - back.length;
        setNote(`${missed === 1 ? "1 reply" : `${missed} replies`} had already gone out.`);
      }
      setUndone((u) => new Set([...u, ...back.map((b) => b.item.itemId)]));
      onUndone(back);
    });
  return (
    <div className="mx-auto flex w-full max-w-[608px] flex-1 flex-col gap-4">
      <OnboardingSteps
        current={3}
        second={lane3 ? LANE3_SECOND : undefined}
        third={lane3 ? LANE3_THIRD : "Answer them"}
      />
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-[24px] leading-tight font-semibold md:text-[28px]">
          {left > 0 ? "Sending" : "Sent"} {n === 1 ? "1 reply" : `${n} replies`}
        </h1>
        <p className="text-ink-2 text-[14px]">
          {n === 1 ? "It goes" : "They go"} out from your {platform}, in your words.
        </p>
      </div>
      <ul className="flex flex-col gap-2.5">
        {live.map((s) => (
          <li
            key={s.item.itemId}
            className="border-line bg-surface flex flex-col gap-1 rounded-2xl border p-3.5"
          >
            <span className="text-ink-3 text-[12.5px]">
              To {s.item.author} · {s.item.kind === "dm" ? "Message" : "Comment"}
            </span>
            <p className="text-[14px]">{s.body}</p>
            <span className="text-ink-2 inline-flex items-center gap-1.5 text-[12.5px] font-semibold">
              {left > 0 ? (
                <>
                  <span
                    aria-hidden
                    className="border-line border-t-honey inline-block size-3.5 animate-spin rounded-full border-2 motion-reduce:animate-none"
                  />
                  Sending
                </>
              ) : (
                <>
                  <Check className="text-success size-3.5" strokeWidth={3} aria-hidden /> On its way
                </>
              )}
            </span>
          </li>
        ))}
      </ul>
      {screen.failed > 0 && (
        <p className="text-ink-2 text-[13px]">
          {screen.failed === 1 ? "1 reply" : `${screen.failed} replies`} couldn’t be sent: answered
          elsewhere, or the 24 hours ran out.
        </p>
      )}
      {note && <p className="text-ink-2 text-[13px]">{note}</p>}
      {left > 0 && n > 0 && (
        <>
          <p className="text-ink-2 text-[13.5px]">
            Changed your mind? Undo stops {n === 1 ? "it" : n === 2 ? "both" : "them"} before{" "}
            {n === 1 ? "it reaches" : "they reach"} your customers.
          </p>
        </>
      )}
      {/* HIG pass (7 Dec): one pinned bar on a phone (the dark Undo box floated over it): while
          the undo runs, "N replies sending" with Undo and the time left as a thin honey line,
          then Continue, full width on a phone. On a computer it ends the page. */}
      <div className="border-line bg-page sticky bottom-0 z-10 -mx-4 mt-auto flex flex-col gap-2 border-t px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))] sm:static sm:mx-0 sm:border-t-0 sm:px-0 sm:pb-0">
        {left > 0 && n > 0 && (
          <div role="status" className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-3">
              <span className="text-[14px] font-semibold">
                {n === 1 ? "1 reply sending" : `${n} replies sending`}
              </span>
              <button type="button" onClick={undo} disabled={pending} className={SECONDARY}>
                {pending ? "Undoing…" : "Undo"}
              </button>
            </div>
            <span className="bg-line block h-1 overflow-hidden rounded-full">
              <span
                className="bg-honey block h-full transition-[width] duration-200 ease-linear"
                style={{ width: `${(left / undoMs) * 100}%` }}
              />
            </span>
          </div>
        )}
        <button
          type="button"
          className={cn(PRIMARY, "w-full sm:w-auto sm:self-end")}
          onClick={onContinue}
          disabled={pending || n === 0}
        >
          Continue
        </button>
      </div>
    </div>
  );
}

/** Walter's 7: what was sent, the setup checklist, the next fixes and the next account. */
/**
 * Onboarding P8 (owner, 11 Dec): with a card, adding a platform goes straight to connecting it
 * (its sign-in, then the waggle dance); without one, the plan offer first, as before.
 */
function AddPlace({
  p,
  noCard,
  label,
  className,
  children,
}: {
  p: { platform: string; label: string } | null;
  noCard: boolean;
  label?: string;
  className: string;
  children: React.ReactNode;
}) {
  if (!noCard && p) {
    return (
      <form action={connectAccount} className="contents">
        <input type="hidden" name="platform" value={p.platform} />
        <input type="hidden" name="back" value={CONNECTED_PATH} />
        <ConnectSubmit platform={p.label} className={cn(className, "cursor-pointer")}>
          {label ? <span className="sr-only">{label}</span> : null}
          {children}
        </ConnectSubmit>
      </form>
    );
  }
  const href = !noCard
    ? "/settings/accounts"
    : p
      ? `/connect-more?from=dms&connect=${encodeURIComponent(p.platform)}`
      : "/connect-more?from=dms";
  return (
    <Link href={href} aria-label={label} className={className}>
      {children}
    </Link>
  );
}

function Done({
  sent,
  left,
  platform,
  next,
  others,
  noCard,
  onKeep,
}: {
  sent: number;
  left: number;
  platform: string;
  /** Onboarding P8: with a card, "Add {Platform} next" connects it straight away. */
  noCard: boolean;
  next: { platform: string; label: string } | null;
  others: { platform: string; label: string }[];
  onKeep: () => void;
}) {
  const copy = doneCopy(sent, left);
  return (
    <div className="mx-auto flex w-full max-w-[608px] flex-1 flex-col gap-4">
      <div className="relative flex flex-col items-center gap-2 pt-2 text-center">
        {/* Walter's screen 7: confetti over the header, once (none with reduced motion). */}
        {sent > 0 && <Confetti />}
        <span className="bg-success-soft inline-flex size-16 items-center justify-center rounded-full">
          <span className="bg-success text-surface inline-flex size-11 items-center justify-center rounded-full">
            <Check className="size-6" strokeWidth={3} aria-hidden />
          </span>
        </span>
        <h1 className="font-display text-[26px] leading-tight font-semibold">{copy.title}</h1>
        {copy.more && (
          <p className="text-ink-2 text-[14.5px]">
            Nice. <b className="text-ink font-semibold">{copy.more}</b>{" "}
            <button
              type="button"
              onClick={onKeep}
              className="text-ink decoration-line-strong hover:decoration-ink -my-3 cursor-pointer py-3 font-semibold underline underline-offset-2"
            >
              Keep answering
            </button>
          </p>
        )}
      </div>
      {/* HIG pass (7 Dec): one grouped list (hairlines between rows) instead of six boxes in
          three styles; rows that open something end in a chevron; nothing that isn't a button
          looks like one. */}
      <ul
        aria-label="Your setup"
        className="border-line bg-surface divide-line divide-y overflow-hidden rounded-2xl border"
      >
        <Row done>Account created</Row>
        <Row done>{platform} connected</Row>
        {sent > 0 && <Row done>{answeredLine(sent)}</Row>}
        {/* Onboarding P7 (owner, 11 Dec): one next step. "Write a post" and "Teach" are gone
            (the Teach row only bounced back here). */}
        <Row current>Add your next account</Row>
      </ul>
      {next && (
        <div className="border-honey-border bg-honey-tint flex items-start gap-3 rounded-2xl border p-4">
          <PlatformMark platform={next.platform} size={28} />
          <span className="flex flex-col gap-0.5">
            <b className="text-[14.5px] font-semibold">{next.label} is the usual next one</b>
            <span className="text-ink-2 text-[13.5px]">{nextWhy(platform)}</span>
          </span>
        </div>
      )}
      {/* HIG pass (7 Dec): "or pick another" sits on the page; the pinned bar on a phone holds
          only the main action (it was ~150px and hid the tip above). */}
      {others.length > 0 && (
        <div className="flex flex-wrap items-center justify-center gap-2">
          <span className="text-ink-3 text-[12.5px]">or pick another</span>
          {others.slice(0, 4).map((o) => (
            <AddPlace
              key={o.platform}
              p={o}
              noCard={noCard}
              label={`Add ${o.label}`}
              className="border-line bg-surface hover:border-honey inline-flex size-11 items-center justify-center rounded-xl border"
            >
              <PlatformMark platform={o.platform} size={22} />
            </AddPlace>
          ))}
        </div>
      )}
      <div className="border-line bg-page sticky bottom-0 z-10 -mx-4 mt-auto flex flex-col items-stretch gap-2 border-t px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))] sm:static sm:mx-0 sm:border-t-0 sm:px-0 sm:pb-0">
        <AddPlace p={next} noCard={noCard} className={cn(PRIMARY, "gap-2 no-underline")}>
          {next && <PlatformMark platform={next.platform} size={20} />}
          {next ? `Add ${next.label} next` : "Add your next account"}
        </AddPlace>
        {/* Onboarding P7: a quiet way out (without a card, onboarding's plan screen first). */}
        <ExitLink
          how="finish_later"
          to="/today"
          className={cn(QUIET, "justify-center self-center")}
        >
          Finish later
        </ExitLink>
      </div>
    </div>
  );
}

function Row({
  done = false,
  current = false,
  children,
}: {
  done?: boolean;
  current?: boolean;
  children: React.ReactNode;
}) {
  return (
    <li
      className={cn(
        "flex min-h-11 items-center gap-3 px-3.5 py-3 text-[14px]",
        current ? "font-semibold" : done ? "text-ink-2" : "",
      )}
    >
      {done ? (
        <span className="bg-success text-surface inline-flex size-5 shrink-0 items-center justify-center rounded-full">
          <Check className="size-3.5" strokeWidth={3} aria-hidden />
        </span>
      ) : (
        <span aria-hidden className="border-honey size-5 shrink-0 rounded-full border-2" />
      )}
      {children}
    </li>
  );
}

/**
 * Walter's B3 on lane 3 (part 3): "Reply sent", what went out, and the two fixes done today (the
 * first post, nothing waiting), then Plan my next posts (Q5). Only what's true is ticked.
 */
function Fixed({
  sent,
  left,
  platform,
  firstPostLive,
  onKeep,
}: {
  sent: { item: QueueItem; body: string }[];
  left: number;
  platform: string;
  firstPostLive: boolean;
  onKeep: () => void;
}) {
  const n = sent.length;
  const fixes = (firstPostLive ? 1 : 0) + (left === 0 ? 1 : 0);
  return (
    <div className="mx-auto flex w-full max-w-[608px] flex-1 flex-col gap-4">
      <OnboardingSteps current={3} second={LANE3_SECOND} third={LANE3_THIRD} />
      <div className="flex flex-col items-center gap-2 pt-2 text-center">
        <span className="bg-success-soft inline-flex size-16 items-center justify-center rounded-full">
          <span className="bg-success text-surface inline-flex size-11 items-center justify-center rounded-full">
            <Check className="size-6" strokeWidth={3} aria-hidden />
          </span>
        </span>
        <h1 className="font-display text-[26px] leading-tight font-semibold">
          {n === 0 ? "Nothing waiting now" : n === 1 ? "Reply sent" : `${n} replies sent`}
        </h1>
        <p className="text-ink-2 text-[14.5px]">
          {n > 0 &&
            `${n === 1 ? "Your customer has it" : "Your customers have them"} on ${platform}.`}
          {left > 0 && (
            <>
              {" "}
              {left} more {left === 1 ? "is" : "are"} still waiting.{" "}
              <button
                type="button"
                onClick={onKeep}
                className="text-ink decoration-line-strong hover:decoration-ink -my-3 cursor-pointer py-3 font-semibold underline underline-offset-2"
              >
                Keep answering
              </button>
            </>
          )}
        </p>
      </div>
      {sent.slice(0, 3).map((s) => (
        <div
          key={s.item.itemId}
          className="border-line bg-subtle flex flex-col gap-1 rounded-2xl border p-3.5"
        >
          <span className="text-ink-3 text-[12.5px]">
            {s.item.author} · &ldquo;{s.item.text.trim() || "(a photo or a sticker)"}&rdquo;
          </span>
          <p className="m-0 text-[14px]">{s.body}</p>
        </div>
      ))}
      <section className="border-honey-border bg-honey-tint flex flex-col gap-2 rounded-[18px] border p-4">
        {fixes > 0 && (
          <h2 className="font-display text-[17px] font-semibold">
            {fixes === 2 ? "2 fixes done today" : "1 fix done today"}
          </h2>
        )}
        {firstPostLive && (
          <span className="inline-flex items-center gap-2 text-[14px]">
            <Check className="text-success size-4" strokeWidth={3} aria-hidden />
            Your first post is live
          </span>
        )}
        {left === 0 && (
          <span className="inline-flex items-center gap-2 text-[14px]">
            <Check className="text-success size-4" strokeWidth={3} aria-hidden />
            No messages waiting
          </span>
        )}
        <p className="m-0 text-[14px]">
          {firstPostLive
            ? "Next: plan a few more posts. More posts bring more messages, and Waggle has a reply ready for each."
            : "Next: your first post. More posts bring more messages, and Waggle has a reply ready for each."}
        </p>
      </section>
      <div className="border-line bg-page sticky bottom-0 z-10 -mx-4 mt-auto flex flex-col border-t px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))] sm:static sm:mx-0 sm:border-t-0 sm:px-0 sm:pb-0">
        <Link
          href={firstPostLive ? "/setup/next-posts" : "/setup/first-post"}
          className={cn(PRIMARY, "w-full no-underline sm:w-auto sm:self-end")}
        >
          {firstPostLive ? "Plan my next posts" : "Write my first post"}
        </Link>
      </div>
    </div>
  );
}
