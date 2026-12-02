"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
  type ReactNode,
} from "react";
import { cn } from "cn";
import { BeeBody } from "@/components/app/bee";
import { PlatformMark } from "@/components/app/platform-mark";
import type { QueueItem } from "./answer-queue";
import {
  recordAnswerStep,
  saveKnownFact,
  sendAnswer,
  teachAnswer,
  teachFactAnswer,
  undoAnswer,
  checkReply,
  writeAnswer,
  type ReplyResult,
} from "./answer-actions";
import { saveChatAnswer } from "./chat-actions";
import { EDITOR_ASK, editorFor, endingWords, factsFrom, type AnswerEditor } from "./answer-editor";
import { BeeDivider } from "./bee-divider";
import { formatHours, openDaysFromText, weekOf, type OpenDay } from "./chat-hours";
import { Combs } from "./combs";
import { AddressCard, ContactCard } from "./fix-editors";
import { HoursCard } from "./hours-card";
import { AddPlatformButton, MoreAccounts, planHrefFor, type MoreChip } from "./more-accounts";
import { PRIMARY, QUIET } from "./setup-frame";
import { TrustBadge } from "./trust-badge";
import { WaggleHandles } from "./waggle-handles";

// Answering what's waiting as a chat with Worker Bee (boards "The answering chat with Worker Bee"
// and "Answering chat round 2", approved 2 Dec). It opens on "What I know": the business info
// Worker Bee answers from, as setup step 3 showed it ("Looks good, start", or fix a line in
// place). Then each message builds up: the customer's DM (inside Worker Bee's bubble, a quote),
// Worker Bee typing, its reply with Send / Edit / Skip. After Send, 8 seconds to Undo. When a fact
// is missing, the right editor shows in the chat (hours, address, contact, prices, Yes / No, own
// words): saved to the business info, then the reply. ✕ or the last one opens Done.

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

type KnowField = "hours" | "address" | "contact" | "price";
export interface KnowFactView {
  field: KnowField;
  label: string;
  entryId: string | null;
  value: string | null;
  from: string | null;
}

/** "What I know" was seen in this browser: the chat starts at the messages next time. */
const KNOW_SEEN_COOKIE = "waggle_know_seen";

/**
 * Messages skipped here lately (12 hours, this browser): a reload or a new tab doesn't replay
 * them (QA, 2 Dec). Ids only, read by the page on the server (SKIPPED_COOKIE in missed-view).
 */
const SKIPPED_COOKIE = "waggle_skipped";
const SKIPPED_MAX = 50;

function readSkipped(): string[] {
  try {
    const raw = document.cookie
      .split("; ")
      .find((c) => c.startsWith(`${SKIPPED_COOKIE}=`))
      ?.slice(SKIPPED_COOKIE.length + 1);
    return raw ? decodeURIComponent(raw).split(",").filter(Boolean) : [];
  } catch {
    return [];
  }
}
function rememberSkipped(id: string) {
  try {
    const ids = [...new Set([...readSkipped(), id])].slice(-SKIPPED_MAX);
    document.cookie = `${SKIPPED_COOKIE}=${encodeURIComponent(ids.join(","))}; path=/; max-age=43200; samesite=lax`;
  } catch {
    // Cookies blocked: a reload shows them again, nothing worse.
  }
}
function clearSkipped() {
  try {
    document.cookie = `${SKIPPED_COOKIE}=; path=/; max-age=0; samesite=lax`;
  } catch {
    // Nothing to clear.
  }
}
/**
 * The rhythm of a message building up (Febron, 2 Dec: slower): the DM, Worker Bee typing, then
 * the reply (ms after it starts).
 */
const BUILD = [0, 1000, 2400] as const;
/** The opening: Worker Bee typing, its hello, typing again, then what it knows. */
const OPENING = [0, 1100, 2300, 3700] as const;
/**
 * How long the chat's end shows before Done (ms): the balloon pops at 1.4 s, the confetti is done
 * by 3.8 s, then it holds 2 s (Febron, 2 Dec) before Done fades in. Reduced motion: 2 s.
 */
const WRAP_MS = 5800;

const REDUCE = "(prefers-reduced-motion: reduce)";
const subscribeMotion = (cb: () => void) => {
  const m = window.matchMedia(REDUCE);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};
function useReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeMotion,
    () => window.matchMedia(REDUCE).matches,
    () => false,
  );
}

/** Which step of a build-up shows (`times`: when each starts); a tap skips to the end. */
function useBuildUp(skipAll: boolean, times: readonly number[] = BUILD): [number, () => void] {
  const last = times.length - 1;
  const [stage, setStage] = useState(skipAll ? last : 0);
  useEffect(() => {
    if (skipAll) return;
    const timers = times.slice(1).map((ms, i) => setTimeout(() => setStage(i + 1), ms));
    return () => timers.forEach(clearTimeout);
  }, [skipAll, times]);
  return [skipAll ? last : stage, () => setStage(last)];
}

const PLATFORM_EDGE: Record<string, string> = {
  instagram: "#E1306C",
  facebook: "#1877F2",
  tiktok: "#17140F",
  linkedin: "#0A66C2",
  youtube: "#FF0000",
  googlebusiness: "#34A853",
};

function closesIn(iso: string | null, now: number): string | null {
  if (!iso) return null;
  const h = Math.max(0, Math.round((new Date(iso).getTime() - now) / 3_600_000));
  return h <= 1 ? "closes within the hour" : `closes in ${h} h`;
}

/** Worker Bee: the bee on a honey hexagon, as on the plans and pop-ups. */
export function WorkerBeeAvatar({ size = 30 }: { size?: number }) {
  return (
    <span
      aria-hidden
      className="bg-honey inline-grid shrink-0 place-items-center"
      style={{
        width: size,
        height: Math.round(size * 1.08),
        clipPath: "polygon(50% 0,100% 25%,100% 75%,50% 100%,0 75%,0 25%)",
      }}
    >
      <svg width={Math.round(size * 0.62)} height={Math.round(size * 0.42)} viewBox="0 0 24 16">
        <BeeBody flutter={false} />
      </svg>
    </span>
  );
}

/** Worker Bee says: its bubble, then (optionally) a card or buttons under it. */
function Bee({ children, below }: { children?: ReactNode; below?: ReactNode }) {
  const says = children !== undefined && children !== null;
  return (
    // What Worker Bee says is where the window scrolls to (its question, not the editor under it).
    <div className="part-in flex items-start gap-2" data-chat-anchor={says || undefined}>
      <WorkerBeeAvatar />
      <div className="flex max-w-[min(470px,calc(100%-38px))] min-w-0 flex-1 flex-col gap-2">
        {children !== undefined && children !== null && (
          <div className="border-line bg-surface flex flex-col gap-2 self-start rounded-[14px_14px_14px_4px] border px-3 py-2 text-[13.5px] leading-snug break-words">
            {children}
          </div>
        )}
        {below}
      </div>
    </div>
  );
}

/** The owner's side. */
function Me({ children }: { children: ReactNode }) {
  return (
    <div className="part-in flex justify-end">
      <span className="bg-ink text-surface max-w-[380px] rounded-[14px_14px_4px_14px] px-3 py-2 text-[13.5px] font-semibold break-words">
        {children}
      </span>
    </div>
  );
}

function BeeTyping() {
  return (
    <div
      className="part-in flex items-center gap-2"
      role="status"
      aria-label="Worker Bee is writing"
    >
      <WorkerBeeAvatar />
      <span className="border-line bg-surface inline-flex gap-1 rounded-[14px] border px-3 py-2.5">
        {[0, 1, 2].map((i) => (
          <span key={i} className="page-loading-dot" style={{ animationDelay: `${i * 0.18}s` }}>
            <Combs on={1} of={1} size={9} />
          </span>
        ))}
      </span>
    </div>
  );
}

/** The customer's message inside Worker Bee's bubble: a small line, then their words as a quote. */
function Quote({ item, platform, now }: { item: QueueItem; platform: string; now: number }) {
  const closes = closesIn(item.closesAt, now);
  return (
    <>
      <span className="text-ink-3 flex flex-wrap items-center gap-1.5 text-[12px] leading-none">
        <PlatformMark platform={platform} size={14} />
        <b className="text-ink font-semibold">{item.author}</b>
        <span>· {item.kind === "dm" ? "DM" : "Comment"}</span>
        {closes && (
          <span className="border-honey-border bg-honey-tint text-honey-text rounded-full border px-1.5 py-0.5 text-[11px] font-semibold">
            {closes}
          </span>
        )}
      </span>
      <span
        className="bg-page text-ink rounded-r-lg border-l-[3px] px-2.5 py-1.5 text-[13.5px]"
        style={{ borderLeftColor: PLATFORM_EDGE[platform] ?? "var(--honey)" }}
      >
        {item.text || "(a photo or sticker)"}
      </span>
    </>
  );
}

/** Quiet ways out under an editor: "I'll save it…", then links. */
function Footnote({ links }: { links: { label: string; onClick: () => void }[] }) {
  return (
    <div className="flex flex-col gap-1.5 pl-[38px]">
      <span className="text-ink-3 text-[12px]">
        I’ll save it to your business info, so the next person who asks gets it too.
      </span>
      <span className="flex flex-wrap gap-4">
        {links.map((l) => (
          <button
            key={l.label}
            type="button"
            onClick={l.onClick}
            className="text-ink-2 hover:text-ink text-[13px] font-semibold underline decoration-[var(--line-strong)] underline-offset-2"
          >
            {l.label}
          </button>
        ))}
      </span>
    </div>
  );
}

const SECONDARY =
  "border-line bg-surface hover:border-honey inline-flex min-h-10 items-center justify-center rounded-xl border px-4 text-sm font-semibold";
const SMALL_PRIMARY =
  "bg-honey hover:bg-honey-hover inline-flex min-h-10 items-center justify-center rounded-xl px-5 text-sm font-semibold text-[#17140F] disabled:opacity-60";

export function AnswerFlow({
  queue,
  platform,
  platformName,
  more,
  undoMs,
  business,
  facts: startFacts,
  knowSeen,
  sentBefore,
  skippedIds = [],
  fresh = false,
  onFree = true,
}: {
  /** On Free: Done offers Worker Bee on Solo (the plan page's Worker Bee wording, 2 Dec). */
  onFree?: boolean;
  /** Skipped in this browser lately (a reload lands on Done when nothing else is left). */
  skippedIds?: string[];
  /** Opened from "Keep going" / "Answer these N now": every waiting message, skipped ones too. */
  fresh?: boolean;
  queue: QueueItem[];
  /** The connected account's platform (its mark on each message). */
  platform: string;
  /** Its name ("Instagram"). */
  platformName: string;
  /** The places not connected yet (Free's + chips; empty on a paid plan). */
  more: MoreChip[];
  /** How long Undo stays (the approvals' undo window). */
  undoMs: number;
  /** "Sam's Barbers · barbershop". */
  business: BusinessView;
  /** What Worker Bee knows (hours, address, contact, prices). */
  facts: KnowFactView[];
  /** "What I know" was confirmed in this browser before. */
  knowSeen: boolean;
  /** Replies sent before this visit (the Done checklist counts them too). */
  sentBefore: number;
}) {
  const total = queue.length;
  // QA (2 Dec): what was skipped here lately stays skipped on a reload or a new tab (so it opens
  // on Done when nothing else is left); "Keep going" from What's waiting starts fresh.
  const skippedBefore = fresh ? new Set<string>() : new Set(skippedIds);
  const [pending, setPending] = useState<QueueItem[]>(() =>
    queue.filter((q) => !skippedBefore.has(q.itemId)),
  );
  const [done, setDone] = useState<Done[]>(() =>
    queue
      .filter((q) => skippedBefore.has(q.itemId))
      .map((item) => ({ item, outcome: "skipped", draftId: null, said: "Skip", at: 0 })),
  );
  const router = useRouter();
  const shown = useRef(0);
  useEffect(() => {
    if (fresh) {
      clearSkipped();
      // A reload after this keeps what gets skipped now: drop ?again=1 from the address.
      window.history.replaceState(window.history.state, "", "/catch-up/reply");
    }
    // Shown again after a visit elsewhere (Next keeps a visited page alive): start over from the
    // server, never the finished chat as it was (QA, 2 Dec: "Keep going" opened Done).
    shown.current += 1;
    if (shown.current > 1) router.refresh();
    // Once per showing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [finished, setFinished] = useState(false);
  /** The last one was just handled: the chat's thanks and burst play before Done. */
  const [wrapping, setWrapping] = useState(false);
  const [knowing, setKnowing] = useState(!knowSeen && total > 0);
  const [reopened, setReopened] = useState(false);
  const [facts, setFacts] = useState(startFacts);
  const [now] = useState(() => Date.now());
  const reduced = useReducedMotion();
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void recordAnswerStep("answer_started", { waiting: total, platform });
  }, [total, platform]);

  // Follow the newest part (Febron, 2 Dec): whenever the thread grows (an editor opening, Worker
  // Bee typing, a reply arriving), the chat window scrolls so the START of what just appeared
  // is at its top (all of it in view when it fits), never past it to the very end. Only the
  // window scrolls, never the page, and never back up.
  const chatBody = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = chatBody.current;
    const box = scroller.current;
    if (!el || !box || typeof ResizeObserver === "undefined") return;
    let last = el.offsetHeight;
    const ro = new ResizeObserver(() => {
      const h = el.offsetHeight;
      if (h > last) {
        // Worker Bee's newest line ("When are you open?") at the top of the window, the editor
        // under it scrolled to by the owner (Febron, 2 Dec).
        const anchors = el.querySelectorAll<HTMLElement>("[data-chat-anchor]");
        const a = anchors[anchors.length - 1];
        const at = a
          ? box.scrollTop + a.getBoundingClientRect().top - box.getBoundingClientRect().top - 12
          : last - 32;
        const top = Math.min(Math.max(0, at), box.scrollHeight - box.clientHeight);
        if (top > box.scrollTop) box.scrollTo({ top, behavior: reduced ? "auto" : "smooth" });
      }
      last = h;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [reduced, finished]);

  const finish = (d: Done) => {
    const next = [...done, d];
    setDone(next);
    setPending((p) => p.slice(1));
    if (pending.length === 1) {
      void recordAnswerStep("answers_done", {
        platform,
        sent: next.filter((x) => x.outcome === "sent").length,
        skipped: next.filter((x) => x.outcome === "skipped").length,
        failed: next.filter((x) => x.outcome === "failed").length,
      });
      // The last one (Febron, 2 Dec): the chat ends on Worker Bee's thanks and the balloon,
      // then it holds 2 s and Done fades in (no sudden switch). Reduced motion: 2 s, still. All
      // skipped: the balloon still pops ("Done for now").
      setWrapping(true);
      setTimeout(() => setWrapping(false), reduced ? 2000 : WRAP_MS);
    }
  };

  const undo = (d: Done) => {
    setDone((list) => list.filter((x) => x !== d));
    setPending((p) => [d.item, ...p]);
  };

  const start = () => {
    try {
      document.cookie = `${KNOW_SEEN_COOKIE}=1; path=/; max-age=31536000; samesite=lax`;
    } catch {
      // Cookies blocked: "What I know" shows again next time.
    }
    setKnowing(false);
  };

  if (finished || (pending.length === 0 && !wrapping)) {
    const sent = done.filter((d) => d.outcome === "sent").length;
    const failed = done.filter((d) => d.outcome === "failed").length;
    return (
      <DoneScreen
        total={total}
        sent={sent}
        sentBefore={sentBefore}
        left={total - sent - failed}
        platformName={platformName}
        more={more}
        onFree={onFree}
        onKeepAnswering={() => {
          clearSkipped();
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
  const item = pending[0] ?? null;
  const handled = done.length;
  // Skipped before this showing (from the cookie) aren't replayed as turns.
  const history = done.filter((d) => d.at > 0).slice(-2);
  const ending = endingWords(
    done.filter((d) => d.outcome === "sent").length,
    done.filter((d) => d.outcome === "skipped").length,
  );
  return (
    <div className="mx-auto flex w-full max-w-[560px] flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <b className="text-[15px] font-semibold tabular-nums" aria-live="polite">
          {knowing ? "Before we start" : `${handled} of ${total} handled`}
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
      {/* A chat window that fits the screen (Febron, 2 Dec): the page never grows; only the
          thread scrolls inside it, its newest part kept in view. */}
      <div className="card flex h-[calc(100dvh-190px)] min-h-[420px] flex-col overflow-hidden md:h-[calc(100dvh-240px)]">
        <ChatTop
          onKnow={
            knowing
              ? null
              : () => {
                  setReopened(true);
                  setKnowing(true);
                }
          }
        />
        <div ref={scroller} className="flex-1 overflow-y-auto overscroll-contain">
          <div ref={chatBody} className="flex flex-col gap-3 p-3 sm:p-4">
            {knowing ? (
              <KnowTurn
                waiting={total}
                business={business}
                facts={facts}
                onSaved={(f) => setFacts((list) => list.map((x) => (x.field === f.field ? f : x)))}
                onStart={start}
                // Opened again from the header: no opening to play.
                instant={reduced || reopened}
              />
            ) : (
              <>
                {history.map((d) => (
                  <PastTurn
                    key={`${d.item.itemId}:${d.at}`}
                    d={d}
                    undoMs={undoMs}
                    onUndo={() => undo(d)}
                  />
                ))}
                {item ? (
                  <OneTurn
                    key={item.itemId}
                    item={item}
                    platform={platform}
                    now={now}
                    facts={facts}
                    instant={reduced}
                    onFact={(f) =>
                      setFacts((list) => list.map((x) => (x.field === f.field ? f : x)))
                    }
                    onDone={finish}
                  />
                ) : (
                  <>
                    <Bee>{ending.bee}</Bee>
                    {ending.celebrate && <BalloonPop head={ending.head} sub={ending.sub} />}
                  </>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** The chat window's top: Worker Bee, and "What I know" to check the facts again. */
function ChatTop({ onKnow }: { onKnow: (() => void) | null }) {
  return (
    <div className="border-line bg-surface flex shrink-0 items-center gap-2.5 border-b px-3.5 py-3">
      <WorkerBeeAvatar size={32} />
      <span className="text-[13px] leading-tight">
        <b className="font-semibold">Worker Bee</b>
        <br />
        <span className="text-ink-3 text-[12px]">Waggle’s assistant · drafts, you OK</span>
      </span>
      {onKnow && (
        <button
          type="button"
          onClick={onKnow}
          className="text-ink-2 hover:text-ink ml-auto text-[12.5px] font-semibold underline decoration-[var(--line-strong)] underline-offset-2"
        >
          What I know
        </button>
      )}
    </div>
  );
}

/**
 * "What I know" (as setup step 3): the facts Worker Bee answers from, each with where it came
 * from, missing ones marked; "Looks good, start", or tap a line to fix it in place.
 */
function KnowTurn({
  waiting,
  business,
  facts,
  onSaved,
  onStart,
  instant,
}: {
  waiting: number;
  business: BusinessView;
  facts: KnowFactView[];
  onSaved: (f: KnowFactView) => void;
  onStart: () => void;
  /** Reduced motion: everything at once. */
  instant: boolean;
}) {
  const [stage, skip] = useBuildUp(instant, OPENING);
  const [open, setOpen] = useState<KnowField | "business" | null>(null);
  const [biz, setBiz] = useState(business);
  const saveName = (name: string) =>
    start(async () => {
      setError(null);
      const r = await saveChatAnswer({ step: "name", name });
      if (r.error) {
        setError(r.error);
        return;
      }
      setBiz((b) => ({ ...b, name: name.trim(), from: null }));
      setSaid((s) => [...s, `✓ Business: ${name.trim()}`]);
      setOpen(null);
    });
  const [said, setSaid] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const save = (
    f: KnowFactView,
    input: { value?: string; days?: OpenDay[] },
    line: (saved: string) => string,
  ) =>
    start(async () => {
      setError(null);
      const r = await saveKnownFact({ field: f.field, entryId: f.entryId, ...input });
      if (r.error) {
        setError(r.error);
        return;
      }
      // What was saved (never the server's "Updated." line), so the editor opens on it next time.
      const value = r.value ?? savedValue(input) ?? f.value ?? "";
      onSaved({ ...f, entryId: r.id ?? f.entryId, value, from: null });
      setSaid((s) => [...s, line(value)]);
      setOpen(null);
    });
  const editing = facts.find((f) => f.field === open) ?? null;
  // The opening plays (a tap skips it): typing, the hello, typing, then what it knows.
  const hello =
    stage >= 1 ? (
      <Bee>
        I’m Worker Bee. {waiting === 1 ? "1 person is" : `${waiting} people are`} waiting, and I
        wrote a reply for each.
      </Bee>
    ) : null;
  if (stage < 3) {
    return (
      <div className="flex flex-col gap-3" onClick={skip}>
        {hello}
        {stage !== 1 && <BeeTyping />}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      {hello}
      <Bee>I answer only from what I know about your business, so check this first:</Bee>
      <Bee
        below={
          <ul className="border-line bg-surface flex flex-col rounded-xl border px-3 py-1">
            {/* Editable like the rest (Febron, 2 Dec); blank when nothing was read from the
                account, never a made-up "Your business". */}
            <li className="border-line border-b">
              <button
                type="button"
                onClick={() => setOpen("business")}
                className="hover:bg-subtle -mx-1 flex w-[calc(100%+0.5rem)] items-start gap-3 rounded-md px-1 py-2 text-left text-[13px]"
              >
                <span className="text-ink-3 w-[68px] shrink-0 text-[12px] font-semibold">
                  Business
                </span>
                <span className="min-w-0 flex-1">
                  {biz.name ? (
                    <span>
                      {biz.name}
                      {biz.kind && <span className="text-ink-3"> · {biz.kind}</span>}
                    </span>
                  ) : (
                    <span className="text-danger font-semibold">Not found</span>
                  )}
                  {biz.from && <span className="text-ink-3 block text-[11.5px]">{biz.from}</span>}
                </span>
                <span aria-hidden className="text-ink-3">
                  {biz.name ? "✎" : "＋"}
                </span>
                <span className="sr-only">
                  {biz.name ? "Change the business name" : "Add the business name"}
                </span>
              </button>
            </li>
            {facts.map((f) => (
              <li key={f.field} className="border-line border-b last:border-b-0">
                <button
                  type="button"
                  onClick={() => setOpen(f.field)}
                  className="hover:bg-subtle -mx-1 flex w-[calc(100%+0.5rem)] items-start gap-3 rounded-md px-1 py-2 text-left text-[13px]"
                >
                  <span className="text-ink-3 w-[68px] shrink-0 text-[12px] font-semibold">
                    {f.label}
                  </span>
                  <span className="min-w-0 flex-1">
                    {f.value ? (
                      <span className="whitespace-pre-line">{f.value}</span>
                    ) : (
                      <span className="text-danger font-semibold">Not found</span>
                    )}
                    {f.from && <span className="text-ink-3 block text-[11.5px]">{f.from}</span>}
                  </span>
                  <span aria-hidden className="text-ink-3">
                    {f.value ? "✎" : "＋"}
                  </span>
                  <span className="sr-only">
                    {f.value ? `Change ${f.label}` : `Add ${f.label}`}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        }
      />
      {said.map((s, i) => (
        <Me key={i}>{s}</Me>
      ))}
      {open === "business" ? (
        <>
          <Bee>What’s your business called?</Bee>
          <Bee
            below={
              <NameCard
                value={biz.name ?? ""}
                busy={busy}
                onSave={saveName}
                onCancel={() => setOpen(null)}
              />
            }
          />
          {error && (
            <Bee>
              <span className="text-danger">{error}</span>
            </Bee>
          )}
        </>
      ) : editing ? (
        <>
          <Bee>{KNOW_ASK[editing.field]}</Bee>
          <Bee
            below={
              <FactEditor
                fact={editing}
                busy={busy}
                onCancel={() => setOpen(null)}
                onSave={(input) =>
                  save(editing, input, (v) => `✓ ${editing.label}: ${v.split("\n")[0]}`)
                }
              />
            }
          />
          {error && (
            <Bee>
              <span className="text-danger">{error}</span>
            </Bee>
          )}
        </>
      ) : (
        <>
          {said.length > 0 && <Bee>Got it. Anything else?</Bee>}
          <div className="part-in flex flex-wrap gap-2 pl-[38px]">
            <button type="button" className={SMALL_PRIMARY} onClick={onStart}>
              Looks good, start
            </button>
          </div>
          <span className="text-ink-3 pl-[38px] text-[12px]">
            Tap a line to change it. Saved to your business info.
          </span>
        </>
      )}
    </div>
  );
}

/** Pure: the same "random" every time (no hydration mismatch), from a seed. */
function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

type Piece = {
  dx: number;
  dy: number;
  sway: number;
  rot: number;
  shape: "rect" | "rib" | "hex" | "dot" | "bee";
  color: string;
};

const CONFETTI_COLORS = [
  "var(--honey)",
  "var(--honey)",
  "#FFD36B",
  "var(--ink)",
  "#FFFFFF",
  "#2E7D4F",
  "#E1306C",
  "#1877F2",
];

/** The balloon's confetti: 44 pieces, three of them tiny bees. */
const CONFETTI: Piece[] = (() => {
  const r = seeded(7);
  const shapes = ["rect", "rect", "rib", "hex", "dot"] as const;
  const out: Piece[] = Array.from({ length: 44 }, () => {
    const a = r() * Math.PI * 2;
    const dist = 90 + r() * 110;
    return {
      dx: Math.round(Math.cos(a) * dist),
      dy: Math.round(Math.sin(a) * dist),
      sway: Math.round(r() * 60 - 30),
      rot: Math.round((r() < 0.5 ? -1 : 1) * (360 + r() * 540)),
      shape: shapes[Math.floor(r() * shapes.length)]!,
      color: CONFETTI_COLORS[Math.floor(r() * CONFETTI_COLORS.length)]!,
    };
  });
  for (const i of [5, 19, 33]) out[i] = { ...out[i]!, shape: "bee" };
  return out;
})();

const HEX_CLIP = "polygon(50% 0,100% 25%,100% 75%,50% 100%,0 75%,0 25%)";

function ConfettiPiece({ p }: { p: Piece }) {
  if (p.shape === "bee") {
    return (
      <svg width="22" height="15" viewBox="0 0 24 16" className="block">
        <BeeBody flutter={false} />
      </svg>
    );
  }
  const size = {
    rect: { width: 8, height: 12, borderRadius: 1 },
    rib: { width: 4, height: 16, borderRadius: 2 },
    dot: { width: 7, height: 7, borderRadius: 999 },
    hex: { width: 11, height: 12, clipPath: HEX_CLIP },
  }[p.shape];
  return (
    <i
      className="block"
      style={{
        ...size,
        background: p.color,
        outline: p.color === "#FFFFFF" ? "1px solid var(--line-strong)" : undefined,
      }}
    />
  );
}

/**
 * The chat's end (board "The chat's ending", option D with a string, approved 2 Dec): a honey
 * balloon floats up, wobbles and pops into confetti; "All caught up!" pops in the middle. Once.
 */
function BalloonPop({ head, sub }: { head: string; sub: string }) {
  return (
    <div className="wb-stage">
      <span aria-hidden className="wb-ballw">
        <span className="wb-ball" />
        <span className="wb-knot" />
        <svg className="wb-string" width="16" height="70" viewBox="0 0 16 70">
          <path
            d="M8 0 C 14 10, 2 18, 8 28 S 14 46, 8 56 S 4 66, 8 70"
            stroke="var(--ink-3)"
            strokeWidth="1.6"
            fill="none"
            strokeLinecap="round"
          />
        </svg>
      </span>
      {CONFETTI.map((p, i) => (
        <span
          key={i}
          aria-hidden
          className="wb-pp"
          style={
            {
              "--dx": `${p.dx}px`,
              "--dy": `${p.dy}px`,
              "--sway": `${p.sway}px`,
            } as React.CSSProperties
          }
        >
          <span className="wb-spin" style={{ "--rot": `${p.rot}deg` } as React.CSSProperties}>
            <ConfettiPiece p={p} />
          </span>
        </span>
      ))}
      <div className="wb-head" role="status">
        <b className="font-display block text-[28px] leading-tight font-black">{head}</b>
        <span className="text-ink-2 text-[13px] font-semibold">{sub}</span>
      </div>
    </div>
  );
}

/** The business's name in "What I know" (null: nothing read from the account yet). */
export interface BusinessView {
  name: string | null;
  kind: string | null;
  from: string | null;
}

/** The name editor: one field in the editors' look, Save name and a quiet Cancel. */
function NameCard({
  value,
  busy,
  onSave,
  onCancel,
}: {
  value: string;
  busy: boolean;
  onSave: (name: string) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(value);
  return (
    <div className="flex flex-col gap-2">
      <label className="card flex min-h-12 items-center gap-3 px-3.5 py-1.5">
        <span className="text-ink-2 w-[72px] shrink-0 text-sm">Name</span>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={80}
          autoFocus
          placeholder="Sam’s Barbers"
          className="placeholder:text-ink-3 min-w-0 flex-1 bg-transparent py-1.5 text-[14px] outline-none"
        />
      </label>
      <span className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className={PRIMARY}
          disabled={busy || !name.trim()}
          onClick={() => onSave(name)}
        >
          {busy ? "Saving…" : "Save name"}
        </button>
        <button type="button" className={QUIET} disabled={busy} onClick={onCancel}>
          Cancel
        </button>
      </span>
    </div>
  );
}

/** Pure: the fact's new value from an editor (hours as their one line), or null. */
export function savedValue(input: { value?: string; days?: OpenDay[] }): string | null {
  if (input.days) return formatHours(weekOf(input.days));
  const v = input.value?.trim();
  return v ? v : null;
}

const KNOW_ASK: Record<KnowField, string> = {
  hours: "When are you open?",
  address: "Where can customers find you?",
  contact: "How can customers reach you?",
  price: "What do you charge?",
};

/** The editor for one fact (setup step 3's), prefilled with what's saved. */
function FactEditor({
  fact,
  busy,
  onSave,
  onCancel,
}: {
  fact: KnowFactView;
  busy: boolean;
  onSave: (input: { value?: string; days?: OpenDay[] }) => void;
  onCancel?: () => void;
}) {
  if (fact.field === "hours") {
    return (
      <HoursCard
        days={openDaysFromText(fact.value)}
        busy={busy}
        onSave={(days) => onSave({ days })}
        onCancel={onCancel}
      />
    );
  }
  if (fact.field === "address") {
    return (
      <AddressCard
        value={fact.value ?? ""}
        hint=""
        busy={busy}
        onSave={(v) => onSave({ value: v })}
        onCancel={onCancel}
      />
    );
  }
  if (fact.field === "contact") {
    return (
      <ContactCard
        value={fact.value ?? ""}
        hint=""
        busy={busy}
        onSave={(v) => onSave({ value: v })}
        onCancel={onCancel}
      />
    );
  }
  return (
    <PriceCard
      busy={busy}
      onSave={(rows) => {
        const added = rows
          .map((r) => ({ item: r.item.trim(), price: r.price.trim() }))
          .filter((r) => r.item && r.price)
          .map((r) => `${r.item}: ${r.price}`);
        onSave({ value: [fact.value, ...added].filter(Boolean).join("\n") });
      }}
    />
  );
}

/** A message already handled: one faded line, the owner's "Sent ✓", Undo for 8 seconds. */
function PastTurn({ d, undoMs, onUndo }: { d: Done; undoMs: number; onUndo: () => void }) {
  const [left, setLeft] = useState(() => Math.max(0, d.at + undoMs - Date.now()));
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  useEffect(() => {
    if (d.outcome !== "sent" || left <= 0) return;
    const t = setInterval(() => setLeft(Math.max(0, d.at + undoMs - Date.now())), 500);
    return () => clearInterval(t);
  }, [d, undoMs, left]);
  const label =
    d.outcome === "sent" ? "Sent ✓" : d.outcome === "failed" ? "Couldn’t send" : "Skipped";
  return (
    <div className="flex items-center gap-2 opacity-70">
      <span className="text-ink-3 min-w-0 flex-1 truncate pl-[38px] text-[12.5px]">
        <b className="text-ink-2 font-semibold">{d.item.author}</b>: {d.item.text}
      </span>
      {d.outcome === "sent" && left > 0 && d.draftId && (
        <button
          type="button"
          disabled={busy}
          className="border-line bg-surface shrink-0 rounded-full border px-2.5 py-0.5 text-[12px] font-semibold"
          onClick={() =>
            start(async () => {
              const r = await undoAnswer({ itemId: d.item.itemId, draftId: d.draftId! });
              if ("ok" in r) onUndo();
              else setError(r.error);
            })
          }
        >
          {busy ? "Undoing…" : `Undo · ${Math.ceil(left / 1000)} s`}
        </button>
      )}
      <span
        className={cn(
          "shrink-0 rounded-[12px_12px_4px_12px] px-2.5 py-1 text-[12px] font-semibold",
          d.outcome === "failed" ? "bg-danger-soft text-danger" : "bg-ink text-surface",
        )}
      >
        {label}
      </span>
      {error && <span className="text-danger text-[12px]">{error}</span>}
    </div>
  );
}

const FACT_EDITORS = ["hours", "address", "contact", "price"] as const;
const isFactEditor = (e: AnswerEditor): e is (typeof FACT_EDITORS)[number] =>
  (FACT_EDITORS as readonly string[]).includes(e);

function OneTurn({
  item,
  platform,
  now,
  facts,
  instant,
  onFact,
  onDone,
}: {
  item: QueueItem;
  platform: string;
  now: number;
  facts: KnowFactView[];
  instant: boolean;
  onFact: (f: KnowFactView) => void;
  onDone: (d: Done) => void;
}) {
  const [stage, skip] = useBuildUp(instant);
  const [reply, setReply] = useState(item.draft);
  const [needsYou, setNeedsYou] = useState(item.needsYou);
  const [writing, setWriting] = useState(
    item.writing || (item.notDrafted && !item.needsYou && !item.draft),
  );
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

  // Not written yet (pulled past the first 20): Worker Bee writes it as it's shown.
  const write = () => {
    setError(null);
    setWriting(true);
    // Asks where the reply is: writes it if it was never asked for, else waits for the job.
    void checkReply(item.itemId).then(take);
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

  // Still being written (a slow model went past the chat's wait, or the reply is with the
  // background job): ask again every few seconds, for up to about 3 minutes (QA, 2 Dec).
  useEffect(() => {
    if (!writing || error) return;
    let tries = 0;
    let live = true;
    const t = setInterval(() => {
      tries += 1;
      if (tries > 45) {
        clearInterval(t);
        setError("slow");
        return;
      }
      void checkReply(item.itemId).then((r) => {
        if (live && !("writing" in r)) take(r);
      });
    }, 4000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [writing, error, item.itemId]);

  const skipIt = () => {
    rememberSkipped(item.itemId);
    onDone({ item, outcome: "skipped", draftId: null, said: "Skip", at: Date.now() });
  };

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

  const settle = (r: ReplyResult, said: string) => {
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
  };

  const teach = (facts: string, said: string) =>
    start(async () => {
      setError(null);
      setStillNeeds(false);
      settle(await teachAnswer({ itemId: item.itemId, facts }), said);
    });

  const teachFact = (
    field: (typeof FACT_EDITORS)[number],
    input: { value?: string; days?: OpenDay[] },
    said: string,
  ) =>
    start(async () => {
      setError(null);
      setStillNeeds(false);
      const fact = facts.find((f) => f.field === field);
      const r = await teachFactAnswer({
        itemId: item.itemId,
        field,
        entryId: fact?.entryId ?? null,
        ...input,
      });
      if (!("error" in r) && fact)
        onFact({
          ...fact,
          entryId: r.saved?.id ?? fact.entryId,
          value: r.saved?.value ?? savedValue(input) ?? fact.value,
          from: null,
        });
      settle(r, said);
    });

  const ownWords = { label: "Answer in my own words", onClick: () => setEditor("text") };
  const skipLink = { label: "Skip", onClick: skipIt };
  const factOf = (field: (typeof FACT_EDITORS)[number]): KnowFactView =>
    facts.find((f) => f.field === field) ?? {
      field,
      label: field,
      entryId: null,
      value: null,
      from: null,
    };

  return (
    // A tap anywhere skips the build-up to the end.
    <div className="flex flex-col gap-3" onClick={stage < 2 ? skip : undefined}>
      <Bee>
        <Quote item={item} platform={platform} now={now} />
      </Bee>

      {stage === 1 && <BeeTyping />}

      {stage >= 2 && (
        <>
          {taughtLine && <Me>{taughtLine}</Me>}

          {failed !== null ? (
            <>
              <Bee>
                <span className="text-danger font-semibold">
                  Couldn&apos;t send to {item.author}.
                </span>
                <span>{failed || "It was answered elsewhere, or its 24 hours ran out."}</span>
              </Bee>
              <div className="flex gap-2 pl-[38px]">
                <button
                  type="button"
                  className={SMALL_PRIMARY}
                  onClick={() =>
                    onDone({
                      item,
                      outcome: "failed",
                      draftId: null,
                      said: "Send",
                      error: failed,
                      at: Date.now(),
                    })
                  }
                >
                  Next one
                </button>
              </div>
            </>
          ) : needsYou ? (
            <>
              <Bee>
                {stillNeeds ? (
                  "Saved, but I still can’t write it from that. Add a bit more, or skip it."
                ) : editor === "yesno" ? (
                  <span>
                    I don’t know this one yet.{" "}
                    <b className="font-semibold">{item.text.trim() || "Is that right?"}</b>
                  </span>
                ) : (
                  EDITOR_ASK[editor]
                )}
              </Bee>
              {editor === "yesno" ? (
                <div className="flex gap-2 pl-[38px]">
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => teach(factsFrom("yesno", { yes: true }), "Yes")}
                    className="border-success/50 bg-success-soft text-success min-h-11 flex-1 rounded-xl border-[1.5px] text-[15px] font-bold disabled:opacity-60"
                  >
                    Yes
                  </button>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => teach(factsFrom("yesno", { yes: false }), "No")}
                    className="border-line bg-surface min-h-11 flex-1 rounded-xl border-[1.5px] text-[15px] font-bold disabled:opacity-60"
                  >
                    No
                  </button>
                </div>
              ) : (
                <div className="pl-[38px]">
                  {isFactEditor(editor) ? (
                    <FactEditor
                      fact={factOf(editor)}
                      busy={pending}
                      onSave={(input) =>
                        teachFact(
                          editor,
                          input,
                          `✓ ${KNOW_SAVED[editor]}${input.value ? `: ${input.value.split("\n").slice(-1)[0]}` : ""}`,
                        )
                      }
                    />
                  ) : (
                    <TextCard
                      busy={pending}
                      onSave={(text) => teach(factsFrom("text", { text }), text)}
                    />
                  )}
                </div>
              )}
              {pending && <BeeTyping />}
              {error && (
                <Bee>
                  <span className="text-danger">{error}</span>
                </Bee>
              )}
              <Footnote links={editor === "text" ? [skipLink] : [ownWords, skipLink]} />
            </>
          ) : writing || !reply ? (
            <>
              {error ? (
                <Bee>I couldn&apos;t write this one. Try again, or skip it.</Bee>
              ) : (
                <BeeTyping />
              )}
              <div className="flex items-center gap-3 pl-[38px]">
                {error && (
                  <button type="button" className={SMALL_PRIMARY} onClick={write}>
                    Try again
                  </button>
                )}
                <button type="button" onClick={skipIt} className={QUIET}>
                  Skip
                </button>
              </div>
            </>
          ) : (
            <>
              <Bee
                below={
                  editing ? (
                    <textarea
                      aria-label="Your reply"
                      value={body}
                      onChange={(e) => setBody(e.target.value)}
                      rows={4}
                      maxLength={2000}
                      autoFocus
                      className="field text-[14px]"
                    />
                  ) : undefined
                }
              >
                <span>{taughtLine ? "Saved ✓ Here’s my reply:" : "Here’s what I’d send:"}</span>
                {!editing && (
                  <span className="border-honey-border bg-honey-tint rounded-lg border px-2.5 py-1.5 text-[13.5px]">
                    {reply.body}
                  </span>
                )}
              </Bee>
              {error && (
                <Bee>
                  <span className="text-danger">{error}</span>
                </Bee>
              )}
              <div className="flex items-center gap-2 pl-[38px]">
                <button type="button" className={SMALL_PRIMARY} disabled={pending} onClick={send}>
                  {pending ? "Sending…" : "Send"}
                </button>
                {editing ? (
                  <button
                    type="button"
                    className={SECONDARY}
                    onClick={() => {
                      setEditing(false);
                      setBody(reply.body);
                    }}
                  >
                    Cancel
                  </button>
                ) : (
                  <button type="button" className={SECONDARY} onClick={() => setEditing(true)}>
                    Edit
                  </button>
                )}
                <button type="button" disabled={pending} onClick={skipIt} className={QUIET}>
                  Skip
                </button>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

const KNOW_SAVED: Record<(typeof FACT_EDITORS)[number], string> = {
  hours: "Hours saved",
  address: "Address",
  contact: "Contact",
  price: "Prices saved",
};

/** The chat while the messages load (no blank page): Worker Bee typing, shapes where they go. */
export function ChatLoading() {
  return (
    <div className="mx-auto flex w-full max-w-[560px] flex-col gap-3" aria-busy="true">
      <div className="flex items-center justify-between gap-3">
        <b className="text-ink-3 text-[15px] font-semibold">Getting your messages…</b>
      </div>
      <div className="bg-line h-2 rounded-full" aria-hidden />
      <div className="card flex h-[calc(100dvh-190px)] min-h-[420px] flex-col overflow-hidden md:h-[calc(100dvh-240px)]">
        <ChatTop onKnow={null} />
        <div className="flex flex-col gap-3 p-3 sm:p-4">
          <BeeTyping />
          <span className="bg-subtle ml-[38px] h-3 w-3/4 animate-pulse rounded-md" />
          <span className="bg-subtle ml-[38px] h-3 w-1/2 animate-pulse rounded-md" />
          <span className="bg-subtle ml-[38px] h-14 animate-pulse rounded-xl" />
        </div>
      </div>
    </div>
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
  sentBefore,
  onFree,
}: {
  onFree: boolean;
  total: number;
  sent: number;
  left: number;
  platformName: string;
  more: MoreChip[];
  onKeepAnswering: () => void;
  /** Replies sent before this visit to the chat. */
  sentBefore: number;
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
    <div className="part-in grid gap-5 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] md:grid-rows-[auto_1fr] md:gap-x-8 md:gap-y-4">
      <div className="flex min-w-0 flex-col gap-3 md:col-start-1 md:row-start-1">
        {/* The celebration plays in the chat just before (QA, 2 Dec): no dance loop here. */}
        <div className="flex flex-col gap-1">
          <h1 className="font-display text-[24px] leading-tight font-semibold md:text-[28px]">
            {title}
          </h1>
          <p className="text-ink-2 text-[15px]">{sub}</p>
        </div>
        <ul className="border-line bg-surface flex flex-col rounded-2xl border px-4 py-1 text-sm">
          <Check on>Account created</Check>
          <Check on>{platformName} connected</Check>
          {/* Every reply ever sent counts (QA, 2 Dec): skipping all in a later visit never
              un-ticks the first answer. */}
          {sentBefore + sent > 0 ? (
            <Check on>
              {sentBefore + sent} {sentBefore + sent === 1 ? "reply" : "replies"} sent
            </Check>
          ) : (
            <Check on={false}>Answer your first message</Check>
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
        {/* Wording B's way in (approved 2 Dec): the plan page leading with Worker Bee. */}
        {onFree && (
          <Link
            href="/connect-more?why=ai"
            className="text-ink-2 hover:text-ink self-center text-center text-[13px] font-medium"
          >
            Want Worker Bee to send replies by itself? <span className="underline">See Solo</span>
          </Link>
        )}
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
