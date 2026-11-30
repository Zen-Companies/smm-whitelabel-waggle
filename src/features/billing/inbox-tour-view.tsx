"use client";

import { CircleCheck } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { Avatar } from "@/components/app/avatar";
import { cn } from "cn";
import {
  offerHref,
  STEP3_MS,
  THANKS_MS,
  TOUR_SEEN_COOKIE,
  TOUR_START,
  TOUR_STEPS,
  tourReducer,
  withTourSeen,
  type TourState,
} from "./inbox-tour";
import {
  EXAMPLE_ANSWER,
  EXAMPLE_CONVERSATIONS,
  EXAMPLE_THANKS,
  type ExampleConversation,
  type ExampleId,
} from "./inbox-tour-examples";

// Quick tour in the Inbox before the card (board "Quick tour in the Inbox before the card",
// approved 1 Dec). The real Inbox layout (list | conversation) with four EXAMPLE conversations
// kept in this browser only: nothing here is saved, sent or mixed with real messages, and this
// view calls no server action (inbox-tour.test.ts checks it). Three steps, clicks only: Next,
// Send, Add to answers. On a computer a honey ring and a dark tooltip glide between the steps
// (about 500 ms, ease-out); on a phone a dark card sits at the bottom. After step 3, or Skip tour
// at any time, /plan opens (a full page load: the gate lives in the layout). Clicking the app's
// tabs meanwhile says "Start your free month to use this" in place (no toasts, design.md §4).
// Reduced motion: nothing glides (globals.css stops the transitions and `tour-in`).

const YEAR_S = 60 * 60 * 24 * 365;
const TIP_W = 280;

/** Remembers that this login has taken the tour (shown once per login). */
function rememberSeen(userId: string) {
  try {
    const now = document.cookie
      .split("; ")
      .find((c) => c.startsWith(`${TOUR_SEEN_COOKIE}=`))
      ?.slice(TOUR_SEEN_COOKIE.length + 1);
    const value = withTourSeen(now ? decodeURIComponent(now) : null, userId);
    document.cookie = `${TOUR_SEEN_COOKIE}=${encodeURIComponent(value)}; path=/; max-age=${YEAR_S}; samesite=lax`;
  } catch {
    // Blocked cookies: the tour just shows again next time.
  }
}

function ExampleTag() {
  return (
    <span className="bg-honey-tint text-honey-text shrink-0 rounded-full px-1.5 text-[11px] font-bold">
      Example
    </span>
  );
}

function preview(c: ExampleConversation, s: TourState): { text: string; done: boolean } {
  if (c.id === "sam" && s.sent) return { text: "✓ Answered", done: true };
  if (c.id === "alex" && s.saved) return { text: "✓ Added to your answers", done: true };
  return { text: c.text, done: false };
}

/** Customer bubbles on the left, the business's on the right (as the Inbox's thread). */
function Bubble({ mine, children }: { mine?: boolean; children: React.ReactNode }) {
  return (
    <li
      className={cn(
        "tour-in flex max-w-[80%] flex-col gap-1 md:max-w-[70%]",
        mine ? "items-end self-end" : "self-start",
      )}
    >
      <p
        className={
          mine
            ? "bg-ink rounded-xl rounded-br-[4px] px-3.5 py-2 [overflow-wrap:anywhere] whitespace-pre-wrap text-white"
            : "bg-subtle rounded-xl rounded-bl-[4px] px-3.5 py-2 [overflow-wrap:anywhere] whitespace-pre-wrap"
        }
      >
        {children}
      </p>
    </li>
  );
}

type Rect = { l: number; t: number; w: number; h: number };

export function InboxTour({
  userId,
  pick,
  children,
}: {
  userId: string;
  /** The plan picked at sign-up, kept on the way to /plan. */
  pick: "solo" | "team";
  /** Above the example Inbox: invites to a team. */
  children?: React.ReactNode;
}) {
  const [s, dispatch] = useReducer(tourReducer, TOUR_START);
  // Phones show the list or one conversation (as the Inbox does): step 1 the list.
  const [browsing, setBrowsing] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [hint, setHint] = useState<string | null>(null);

  const stageRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const sendRef = useRef<HTMLButtonElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const sentRef = useRef<HTMLLIElement>(null);
  const savedRef = useRef<HTMLParagraphElement>(null);
  const [ring, setRing] = useState<Rect | null>(null);
  const [tip, setTip] = useState<{ l: number; t: number; above: boolean } | null>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const draftRef = useRef<HTMLDivElement>(null);

  const leave = useCallback(() => {
    rememberSeen(userId);
    window.location.assign(offerHref(pick));
  }, [userId, pick]);

  // Finished or skipped: straight to /plan (no end pop-up).
  useEffect(() => {
    if (s.done) leave();
  }, [s.done, leave]);

  // Step 2: Sent, then Sam answers, then step 3 opens Alex.
  useEffect(() => {
    if (!s.sent || s.thanked) return;
    const t = window.setTimeout(() => dispatch({ type: "thanked" }), THANKS_MS + STEP3_MS);
    return () => window.clearTimeout(t);
  }, [s.sent, s.thanked]);
  const [thanksShown, setThanksShown] = useState(false);
  useEffect(() => {
    if (!s.sent) return;
    const t = window.setTimeout(() => setThanksShown(true), THANKS_MS);
    return () => window.clearTimeout(t);
  }, [s.sent]);

  // The app's tabs during the tour: said in place, nothing opens.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("[data-precard-nav] a");
      if (!a) return;
      e.preventDefault();
      e.stopPropagation();
      setBlocked(true);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  // The ring and the tooltip follow the step's target (computer only).
  const measure = useCallback(() => {
    const stage = stageRef.current;
    const el =
      s.step === 1
        ? listRef.current
        : s.step === 2
          ? (sentRef.current ?? sendRef.current)
          : (savedRef.current ?? addRef.current);
    if (!stage || !el || !el.offsetParent) {
      setRing(null);
      setTip(null);
      return;
    }
    const sr = stage.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const pad = s.step === 1 ? 0 : 4;
    const rect = {
      l: r.left - sr.left - pad,
      t: r.top - sr.top - pad,
      w: r.width + pad * 2,
      h: r.height + pad * 2,
    };
    const maxL = Math.max(8, sr.width - TIP_W - 8);
    const clampL = (v: number) => Math.min(Math.max(8, v), maxL);
    let at: { l: number; t: number };
    if (s.step === 1) at = { l: rect.l + rect.w + 16, t: rect.t + 24 };
    else if (s.step === 2) at = { l: rect.l - 12 - TIP_W, t: rect.t + rect.h + 14 };
    else if (rect.l + rect.w + 12 + TIP_W <= sr.width)
      at = { l: rect.l + rect.w + 12, t: rect.t - 60 };
    else at = { l: rect.l, t: rect.t + rect.h + 14 };
    setRing(rect);
    // No room under the target (Send sits at the bottom): the tooltip goes above it.
    const tipH = tipRef.current?.offsetHeight || 170;
    // Above Waggle's reply, too, so the reply stays readable.
    const draft = s.step === 2 ? draftRef.current?.getBoundingClientRect() : undefined;
    const top = draft ? Math.min(rect.t, draft.top - sr.top) : rect.t;
    const above = at.t + tipH > sr.height - 8;
    if (above) at = { ...at, t: top - tipH - 14 };
    setTip({ l: clampL(at.l), t: Math.max(8, at.t), above });
  }, [s.step]);
  useLayoutEffect(() => {
    measure();
  }, [measure, s.open, s.sent, s.saved, thanksShown, blocked, browsing]);
  useEffect(() => {
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure]);

  const open = EXAMPLE_CONVERSATIONS.find((c) => c.id === s.open) ?? EXAMPLE_CONVERSATIONS[0];
  const showConversation = s.step > 1 || browsing;
  const copy = TOUR_STEPS[s.step];
  const waitingTap =
    s.step === 2 && !s.sent ? "Tap Send" : s.step === 3 && !s.saved ? "Tap it" : null;

  const openRow = (id: ExampleId) => {
    dispatch({ type: "open", id });
    setBrowsing(true);
    setHint(null);
  };

  const navRow = (dark: boolean, arrow: "↑" | "↓") => (
    <div className="flex items-center justify-between gap-3">
      <button
        type="button"
        onClick={() => dispatch({ type: "skip" })}
        className={cn(
          "min-h-10 text-[13.5px] font-semibold underline",
          dark ? "text-[#cfc7b6] hover:text-white" : "text-ink-2 hover:text-ink",
        )}
      >
        Skip tour
      </button>
      {waitingTap ? (
        <span className="text-honey text-[13.5px] font-semibold">
          {waitingTap} {arrow}
        </span>
      ) : s.step === 2 ? (
        <span className="text-[13.5px] text-[#cfc7b6]">Sent</span>
      ) : (
        <button
          type="button"
          onClick={() => dispatch({ type: "next" })}
          className="bg-honey hover:bg-honey-hover text-ink min-h-10 rounded-md px-4 text-sm font-semibold"
        >
          Next
        </button>
      )}
    </div>
  );

  return (
    <main
      data-fit-screen
      className="mx-auto flex w-full max-w-[1240px] flex-col gap-4 px-4 pt-6 pb-56 md:px-8 lg:min-h-0 lg:flex-1 lg:pb-6"
    >
      {children}

      {blocked && (
        <div
          role="status"
          className="tour-in border-honey-border bg-honey-tint flex flex-wrap items-center gap-3 rounded-[14px] border px-4 py-3"
        >
          <p className="min-w-[200px] flex-1 font-semibold">Start your free month to use this.</p>
          <button
            type="button"
            onClick={leave}
            className="bg-honey hover:bg-honey-hover text-ink min-h-10 rounded-md px-4 text-sm font-semibold"
          >
            Start my free month
          </button>
          <button
            type="button"
            onClick={() => setBlocked(false)}
            className="text-ink-2 hover:text-ink min-h-10 text-[13.5px] font-semibold underline"
          >
            Back to the tour
          </button>
        </div>
      )}

      <p className="bg-honey-tint border-honey-border text-honey-text rounded-[10px] border px-3 py-2 text-[12px] font-bold tracking-[0.02em]">
        <span className="sm:hidden">EXAMPLE INBOX · nothing connected yet</span>
        <span className="hidden sm:inline">
          EXAMPLE INBOX · this is how yours will look · nothing is connected yet
        </span>
      </p>

      <div
        ref={stageRef}
        className="relative grid gap-4 lg:min-h-[460px] lg:flex-1 lg:grid-cols-[minmax(280px,340px)_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)] xl:grid-cols-[minmax(300px,400px)_minmax(0,1fr)]"
      >
        {/* The list */}
        <div
          ref={listRef}
          className={cn(
            "card min-h-0 min-w-0 flex-col overflow-hidden",
            showConversation ? "hidden lg:flex" : "flex",
            s.step === 1 && "ring-honey ring-2 lg:ring-0",
          )}
        >
          <div className="border-line border-b px-3.5 pt-3.5">
            <div className="tabs border-b-0" aria-hidden>
              <button type="button" tabIndex={-1} data-active>
                For you <span>{EXAMPLE_CONVERSATIONS.length - (s.sent ? 1 : 0)}</span>
              </button>
              <button type="button" tabIndex={-1}>
                Answered <span>{s.sent ? 1 : 0}</span>
              </button>
              <button type="button" tabIndex={-1}>
                Hidden <span>0</span>
              </button>
            </div>
          </div>
          <ul
            className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-2"
            aria-label="Example conversations"
          >
            {EXAMPLE_CONVERSATIONS.map((c) => {
              const p = preview(c, s);
              const selected = c.id === s.open;
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => openRow(c.id)}
                    aria-current={selected ? "true" : undefined}
                    className={cn(
                      "flex w-full gap-3 rounded-[14px] px-3 py-3 text-left transition-colors duration-150",
                      selected
                        ? "bg-honey-tint ring-honey-border ring-1 ring-inset"
                        : "hover:bg-subtle/70",
                    )}
                  >
                    <Avatar
                      size={36}
                      platform={c.platform}
                      icon={c.kind === "review" ? "review" : "person"}
                    />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="flex items-center gap-1.5">
                        {!p.done && (c.id === "sam" || c.id === "alex") && (
                          <span className="bg-honey size-1.5 shrink-0 rounded-full" aria-hidden />
                        )}
                        <span className="truncate font-semibold">{c.name}</span>
                        <ExampleTag />
                        <span className="text-ink-3 ml-auto shrink-0 text-[13px] tabular-nums">
                          {c.at}
                        </span>
                      </span>
                      <span
                        className={cn(
                          "text-[14px]",
                          p.done ? "text-success font-medium" : "text-ink-2",
                        )}
                      >
                        {p.text}
                      </span>
                      <span className="text-ink-3 text-[12.5px]">{c.platformName}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        {/* The conversation */}
        <div
          className={cn(
            "card min-h-0 min-w-0 flex-col overflow-hidden",
            showConversation ? "flex" : "hidden lg:flex",
          )}
        >
          {browsing && s.step === 1 && (
            <button
              type="button"
              onClick={() => setBrowsing(false)}
              className="text-ink-2 self-start px-5 pt-3 text-sm lg:hidden"
            >
              ← All messages
            </button>
          )}
          <div className="border-line flex items-center gap-3 border-b px-5 py-3.5">
            <Avatar
              size={32}
              platform={open.platform}
              icon={open.kind === "review" ? "review" : "person"}
            />
            <b className="font-semibold">
              {open.name} · {open.platformName}
            </b>
            <ExampleTag />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {open.kind === "review" && (
              <p className="text-ink-2 px-5 pt-4 text-[13px] font-medium">
                <span aria-hidden>★★★★★ </span>5-star review
              </p>
            )}
            <ol className="bg-page/50 flex min-h-40 flex-col gap-3 px-5 py-5" aria-label="Messages">
              <Bubble>{open.text}</Bubble>
              {open.id === "sam" && s.sent && <Bubble mine>{open.reply}</Bubble>}
              {open.id === "sam" && s.sent && (
                <li
                  ref={sentRef}
                  className="tour-in border-success/30 bg-success-soft text-success self-end rounded-lg border px-2.5 py-1 text-[13px] font-semibold"
                >
                  ✓ Sent (example)
                </li>
              )}
              {open.id === "sam" && s.sent && (thanksShown || s.thanked) && (
                <Bubble>{EXAMPLE_THANKS}</Bubble>
              )}
            </ol>
          </div>
          <div className="border-line flex flex-col gap-3 border-t px-5 py-4">
            {open.id === "sam" && !s.sent && s.step > 1 && (
              <>
                <div
                  ref={draftRef}
                  className="tour-in border-honey bg-honey-tint flex flex-col gap-1 self-stretch rounded-xl border border-dashed px-4 py-3 md:max-w-[85%] md:self-end"
                >
                  <span className="text-honey-text text-xs font-bold tracking-[0.04em]">
                    WAGGLE&apos;S REPLY
                  </span>
                  <p className="text-[15px]">{open.reply}</p>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  {hint && <span className="text-ink-2 min-w-[200px] text-[13px]">{hint}</span>}
                  <button
                    type="button"
                    onClick={() =>
                      setHint("In the tour, tap Send. For real, Edit lets you change it first.")
                    }
                    className="border-line-strong bg-surface hover:bg-subtle text-ink inline-flex min-h-10 items-center rounded-md border px-3.5 text-sm"
                  >
                    Edit
                  </button>
                  <button
                    ref={sendRef}
                    type="button"
                    onClick={() => {
                      setHint(null);
                      if (s.step === 2) dispatch({ type: "send" });
                      else setHint("Tap Next on the tour first.");
                    }}
                    className={cn(
                      "bg-honey hover:bg-honey-hover text-ink inline-flex min-h-11 items-center rounded-md px-5 text-sm font-semibold",
                      s.step === 2 && "shadow-[0_0_0_3px_rgba(246,178,27,.4)] lg:shadow-none",
                    )}
                  >
                    Send
                  </button>
                </div>
              </>
            )}
            {open.id === "sam" && s.sent && (
              <p className="bg-subtle inline-flex items-center gap-2 rounded-xl px-4 py-3 text-sm">
                <CircleCheck className="text-success size-4" strokeWidth={1.75} aria-hidden />
                Answered (example). Nothing was sent: nothing is connected yet.
              </p>
            )}
            {open.id === "alex" && !s.saved && (
              <>
                <p className="border-danger/30 bg-danger-soft text-danger tour-in rounded-xl border px-4 py-3 text-[14px]">
                  Waggle doesn&apos;t know your prices yet, so it asks you instead of guessing.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    ref={addRef}
                    type="button"
                    onClick={() => {
                      setHint(null);
                      if (s.step === 3) dispatch({ type: "add" });
                      else setHint("The tour gets here in step 3.");
                    }}
                    className={cn(
                      "bg-honey hover:bg-honey-hover text-ink inline-flex min-h-11 items-center rounded-md px-5 text-sm font-semibold",
                      s.step === 3 && "shadow-[0_0_0_3px_rgba(246,178,27,.4)] lg:shadow-none",
                    )}
                  >
                    Add to answers
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setHint(
                        "In the tour, tap Add to answers. For real, you can answer Alex yourself.",
                      )
                    }
                    className="border-line-strong bg-surface hover:bg-subtle text-ink inline-flex min-h-10 items-center rounded-md border px-3.5 text-sm"
                  >
                    Reply myself
                  </button>
                  {hint && <span className="text-ink-2 min-w-[200px] text-[13px]">{hint}</span>}
                </div>
              </>
            )}
            {open.id === "alex" && s.saved && (
              <p
                ref={savedRef}
                role="status"
                className="tour-in border-success/30 bg-success-soft text-success rounded-xl border px-4 py-3 text-[14px]"
              >
                <b className="font-semibold">Saved ✓</b> &ldquo;{EXAMPLE_ANSWER}&rdquo; · Waggle
                uses it next time.
              </p>
            )}
            {(open.id === "jordan" || open.id === "riley") && (
              <p className="bg-subtle rounded-xl px-4 py-3 text-sm">
                An example. In your Inbox, Waggle writes the reply and you choose.
              </p>
            )}
          </div>
        </div>

        {/* Computer: the honey ring and the dark tooltip, gliding between the steps. */}
        {ring && (
          <div
            aria-hidden
            className="border-honey pointer-events-none absolute z-10 hidden rounded-[14px] border-2 shadow-[0_0_0_4px_rgba(246,178,27,.25)] transition-[left,top,width,height] duration-500 ease-out lg:block"
            style={{ left: ring.l, top: ring.t, width: ring.w, height: ring.h }}
          />
        )}
        {tip && (
          <div
            ref={tipRef}
            role="dialog"
            aria-label={`Tour, step ${s.step} of 3`}
            className="absolute z-20 hidden flex-col gap-2 rounded-[14px] bg-[#17140f] p-4 text-white shadow-[0_10px_24px_rgba(23,20,15,.3)] ring-1 ring-white/10 transition-[left,top] duration-500 ease-out lg:flex"
            style={{ left: tip.l, top: tip.t, width: TIP_W }}
          >
            <span className="text-honey text-[11px] font-bold tracking-[0.06em]">{copy.count}</span>
            <b className="font-semibold">{copy.title}</b>
            <span className="text-[13.5px] text-[#cfc7b6]">{copy.body}</span>
            {navRow(true, tip.above ? "↓" : "↑")}
          </div>
        )}
      </div>

      {/* Phone: the tour as a dark card at the bottom (over the tabs). */}
      <div
        role="dialog"
        aria-label={`Tour, step ${s.step} of 3`}
        className="fixed inset-x-0 bottom-0 z-50 flex flex-col gap-2 rounded-t-[18px] bg-[#17140f] px-4 pt-4 pb-[max(16px,env(safe-area-inset-bottom))] text-white shadow-[0_-10px_24px_rgba(23,20,15,.25)] lg:hidden"
      >
        <span className="text-honey text-[11px] font-bold tracking-[0.06em]">{copy.count}</span>
        <b className="font-semibold">{copy.title}</b>
        {navRow(true, "↑")}
      </div>
    </main>
  );
}
