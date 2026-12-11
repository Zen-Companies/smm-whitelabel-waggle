"use client";

import { ArrowRight, Check, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { BeeBody } from "@/components/app/bee";
import { Chip } from "@/components/app/chip";
import { Button } from "@/components/ui/button";
import { AddMenuPhotoButton } from "@/features/knowledge-base/client";
import { canDm, REPLY_ONLY } from "./comment-dm";
import { BUILD_KINDS, GOALS, type EditorKind, type InboxSuggestion } from "./cards";
import {
  accountsQuestion,
  CHAT_TEXT_MAX,
  CHAT_TURNS_MAX,
  chatLine,
  conflictQuestion,
  dmText,
  draftName,
  draftSentence,
  eligibleAccounts,
  FACT_INFO,
  factQuestion,
  KIND_FACT,
  MENU_PHOTO_MESSAGE,
  pickedLine,
  PUBLIC_REPLY,
  replyOnlyNote,
  replyOnlyText,
  setForYou,
  tryLine,
  withoutLink,
  type ChangeRow,
  type ChatAccount,
  type ChatAsk,
  type ChatDraft,
  type ChatKind,
  type ChatTurn,
  type LinkFact,
} from "./chat";
import {
  saveChatChanges,
  saveChatDraft,
  saveChatLink,
  sendToWaggle,
  startChangeInChat,
  startGoalDraft,
  tryChatComment,
  turnOnChatDraft,
} from "./chat-actions";

// Teach Waggle → Automations, part 2: the chat with Waggle (Walter's B1, B2 and B4). The
// conversation lives in this page only (decision 2: no history is saved). Waggle's words are
// ours (chat.ts); the owner's words only reach the AI through sendToWaggle.

/** The bee in a honey circle: Waggle. */
export function WaggleAvatar() {
  return (
    <span
      aria-hidden
      className="bg-honey-tint border-honey-border inline-grid size-9 shrink-0 place-items-center rounded-full border"
    >
      <svg width={23} height={15} viewBox="0 0 24 16">
        <BeeBody flutter={false} />
      </svg>
    </span>
  );
}

type Block =
  | { type: "accounts" }
  | { type: "fact"; fact: LinkFact }
  | { type: "conflict"; fact: LinkFact; saved: { value: string; entryId: string }; typed: string }
  | { type: "draft" }
  | { type: "change"; rows: ChangeRow[]; undo: ChatDraft }
  | { type: "live"; name: string }
  | { type: "prices" }
  | { type: "cant"; closest: ChatKind }
  | { type: "handoff"; editor: "flow" | "sequence" | "link" }
  | { type: "what" };

type Entry =
  | { id: number; who: "owner"; text: string; honey?: boolean }
  | { id: number; who: "waggle"; line: string; block?: Block; done?: string | null }
  /** "✓ You picked Instagram and Facebook", "✓ Saved to Business info too". */
  | { id: number; who: "note"; text: string };

/** An entry before it gets its id. */
type NewEntry = Entry extends infer E ? (E extends Entry ? Omit<E, "id"> : never) : never;

/** What the chat is working on: a new draft, or Change in chat of a saved automation. */
type Mode = { kind: "new" } | { kind: "existing"; id: string; on: boolean };

export interface ChatProps {
  firstName: string | null;
  suggestions: InboxSuggestion[];
  canEdit: boolean;
  /** Decision 3: the monthly AI cap is reached (typing rests; goal cards still work). */
  capped: boolean;
  accounts: ChatAccount[];
  /** The business type's one-answer kind ("book", "menu"…): what Comment a word sends. */
  oneAnswer: string;
  /** Change in chat: the automation to start from (a new nonce opens a fresh chat). */
  changeFrom: { id: string; on: boolean; nonce: number } | null;
  /** Part 3 (decision 6b): the menu photo in Business info (public URL), or null. */
  menuPhoto: string | null;
  onOpen: (t: { editor: EditorKind }) => void;
  onBuild: () => void;
  onSeeMine: () => void;
}

const KIND_TITLE: Record<ChatKind, string> = {
  comment_dm: "Comment a word, get a DM",
  story_mention: "Thank story mentions",
  chat_flow: "Chat flow",
  sequence: "Sequence",
  link_qr: "Link or QR code",
};

const HANDOFF_BUTTON = {
  flow: "Set up a chat flow",
  sequence: "Set up a sequence",
  link: "Set up a link or QR code",
} as const;

/** A goal card: the same height, padding and alignment for every goal (HIG pass, 11 Dec). */
const GOAL_CARD =
  "border-line bg-surface hover:bg-subtle text-ink flex min-h-14 w-full items-center gap-3 rounded-xl border px-4 py-2 text-left text-sm no-underline transition-colors duration-150 aria-disabled:pointer-events-none aria-disabled:opacity-60 disabled:opacity-60";

const row =
  "border-line bg-surface hover:bg-subtle flex min-h-11 w-full items-center gap-2 rounded-xl border px-3 py-2 text-left text-sm disabled:opacity-60";

export function AutomationsChat(p: ChatProps) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [draft, setDraftState] = useState<ChatDraft | null>(null);
  const draftRef = useRef<ChatDraft | null>(null);
  const setDraft = (d: ChatDraft | null) => {
    draftRef.current = d;
    setDraftState(d);
  };
  const [ids, setIdsState] = useState<Record<string, string>>({});
  const idsRef = useRef<Record<string, string>>({});
  const setIds = (next: Record<string, string>) => {
    idsRef.current = next;
    setIdsState(next);
  };
  const [mode, setModeState] = useState<Mode>({ kind: "new" });
  const modeRef = useRef<Mode>({ kind: "new" });
  const setMode = (m: Mode) => {
    modeRef.current = m;
    setModeState(m);
  };
  const [queue, setQueue] = useState<ChatAsk[]>([]);
  // Whether the draft card is in the thread (a ref: read after awaits).
  const shownRef = useRef(false);
  const setShown = (v: boolean) => {
    shownRef.current = v;
  };
  const [live, setLiveState] = useState(false);
  const liveRef = useRef(false);
  const setLive = (v: boolean) => {
    liveRef.current = v;
    setLiveState(v);
  };
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [turns, setTurns] = useState(0);
  const [capped, setCapped] = useState(p.capped);
  // A menu photo added in this chat shows before the page reloads its data.
  const [addedPhoto, setAddedPhoto] = useState<string | null>(null);
  const menuPhoto = addedPhoto ?? p.menuPhoto;
  const nextId = useRef(1);
  const box = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);

  const add = (...e: NewEntry[]) =>
    setEntries((list) => [...list, ...e.map((x) => ({ ...x, id: nextId.current++ }) as Entry)]);
  /** Marks a question answered (its block turns into a line). */
  const answer = (id: number, done: string | null) =>
    setEntries((list) => list.map((x) => (x.id === id && x.who === "waggle" ? { ...x, done } : x)));

  useEffect(() => {
    if (entries.length) end.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [entries.length]);

  const reset = () => {
    setEntries([]);
    setDraft(null);
    setIds({});
    setMode({ kind: "new" });
    setQueue([]);
    setShown(false);
    setLive(false);
    setDirty(false);
    setError(null);
    setTurns(0);
  };

  // Change in chat (decision 2): a fresh chat that starts from the automation's card.
  const changeKey = p.changeFrom?.nonce;
  useEffect(() => {
    const from = p.changeFrom;
    if (!from) return;
    let gone = false;
    void (async () => {
      reset();
      setBusy(true);
      const res = await startChangeInChat({ id: from.id }).catch(() => ({
        error: "That couldn't be loaded right now. Try again in a moment.",
        draft: undefined,
      }));
      if (gone) return;
      setBusy(false);
      if (!res.draft) {
        setError(res.error ?? null);
        return;
      }
      setDraft(res.draft);
      setIds({ [res.draft.accountIds[0]!]: from.id });
      setMode({ kind: "existing", id: from.id, on: from.on });
      setShown(true);
      add({
        who: "waggle",
        line: `Here's “${res.draft.name}”. Tell me what to change, or use the buttons.`,
        block: { type: "draft" },
      });
    })();
    return () => {
      gone = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new nonce starts a new chat
  }, [changeKey]);

  /** A new draft's (or a changed one's) next step: the next question, else the card. */
  const proceed = async (rest: ChatAsk[], d: ChatDraft, say: string | null) => {
    setQueue(rest);
    const [ask] = rest;
    if (ask) {
      if (ask.kind === "accounts") {
        add({ who: "waggle", line: accountsQuestion(d), block: { type: "accounts" } });
      } else if (ask.kind === "fact") {
        add({
          who: "waggle",
          line: factQuestion(ask.fact),
          block: { type: "fact", fact: ask.fact },
        });
      } else if (ask.kind === "conflict") {
        add({
          who: "waggle",
          line: conflictQuestion(ask.fact, ask.saved.value, ask.typed),
          block: { type: "conflict", fact: ask.fact, saved: ask.saved, typed: ask.typed },
        });
      } else {
        // The owner typed a link Business info doesn't have: saved at once.
        const res = await saveChatLink({ fact: ask.fact, value: ask.value, entryId: null }).catch(
          () => ({ error: "Couldn't save. Try again.", line: undefined }),
        );
        if (res.line) add({ who: "note", text: res.line });
        else add({ who: "waggle", line: res.error ?? "Couldn't save. Try again." });
        await proceed(rest.slice(1), d, say);
      }
      return;
    }
    await finish(d, say);
  };

  /** All asked: the draft is saved switched off (so Try a comment works), then the card. */
  const finish = async (d: ChatDraft, say: string | null) => {
    const existing = modeRef.current.kind === "existing";
    const named = { ...d, name: existing ? d.name : draftName(d) };
    setDraft(named);
    if (existing) {
      setDirty(true);
    } else {
      setSyncing(true);
      const res = await saveChatDraft({ draft: named, ids: idsRef.current }).catch(() => ({
        error: "That couldn't be saved right now. Try again in a moment.",
        ids: undefined,
      }));
      setSyncing(false);
      if (!res.ids) {
        setError(res.error ?? null);
        return;
      }
      setError(null);
      setIds(res.ids);
    }
    if (!shownRef.current) {
      setShown(true);
      add({
        who: "waggle",
        line: say ?? chatLine({ kind: "draft", draft: d, ask: [], say }),
        block: { type: "draft" },
      });
    }
  };

  /** Applies a turn from the server (or a goal card). */
  const take = async (turn: ChatTurn) => {
    switch (turn.kind) {
      case "draft": {
        // A new request while a draft is on screen starts a new draft.
        if (shownRef.current && !liveRef.current && modeRef.current.kind === "new") setIds({});
        setShown(false);
        setLive(false);
        setMode({ kind: "new" });
        setDraft(turn.draft);
        if (turn.say && turn.ask.length) add({ who: "waggle", line: turn.say });
        await proceed(turn.ask, turn.draft, turn.say);
        return;
      }
      case "change": {
        const before = draftRef.current;
        add({
          who: "waggle",
          line: turn.say ?? chatLine(turn),
          block: { type: "change", rows: turn.rows, undo: before ?? turn.draft },
        });
        setDraft(turn.draft);
        if (liveRef.current) setLive(false);
        await proceed(turn.ask, turn.draft, null);
        return;
      }
      case "prices":
        add({ who: "waggle", line: turn.say ?? chatLine(turn), block: { type: "prices" } });
        return;
      case "cant_build":
        add({
          who: "waggle",
          line: turn.say ?? chatLine(turn),
          block: { type: "cant", closest: turn.closest },
        });
        return;
      case "handoff":
        add({
          who: "waggle",
          line: turn.say ?? chatLine(turn),
          block: { type: "handoff", editor: turn.editor },
        });
        return;
      case "what":
        add({ who: "waggle", line: turn.say ?? chatLine(turn), block: { type: "what" } });
        return;
      case "capped":
        setCapped(true);
        add({ who: "waggle", line: chatLine(turn) });
        return;
      case "clarify":
      case "off_topic":
        add({ who: "waggle", line: turn.say ?? chatLine(turn) });
        return;
      default:
        add({ who: "waggle", line: chatLine(turn) });
    }
  };

  const send = async (said: string) => {
    const t = said.trim();
    if (!t || busy) return;
    setText("");
    setTurns((n) => n + 1);
    add({ who: "owner", text: t });
    setBusy(true);
    try {
      const editing = modeRef.current.kind === "existing" || (shownRef.current && !liveRef.current);
      const turn = await sendToWaggle({ text: t, current: editing ? draftRef.current : null });
      await take(turn);
    } catch {
      add({ who: "waggle", line: chatLine({ kind: "error" }) });
    } finally {
      setBusy(false);
    }
  };

  /** A goal card or an Inbox suggestion: a draft with no AI (decision 3). */
  const goal = async (said: string, sends: LinkFact | null, words?: string[]) => {
    if (busy) return;
    reset();
    add({ who: "owner", text: said });
    setBusy(true);
    try {
      await take(await startGoalDraft({ sends, words }));
    } catch {
      add({ who: "waggle", line: chatLine({ kind: "error" }) });
    } finally {
      setBusy(false);
    }
  };
  const commentGoal = (said: string) => goal(said, KIND_FACT[p.oneAnswer] ?? "website");

  /** A change made with a button (no AI): shown as "Done. I updated the draft:" with Undo. */
  const changeBy = async (next: ChatDraft, rows: ChangeRow[], said?: string) => {
    const before = draftRef.current;
    if (!before) return;
    if (said) add({ who: "owner", text: said });
    add({
      who: "waggle",
      line: "Done. I updated the draft:",
      block: { type: "change", rows, undo: before },
    });
    await apply(next);
  };
  /** Saves a changed draft (a new one in Zernio, switched off; a saved one waits for Save changes). */
  const apply = async (next: ChatDraft) => {
    setDraft(next);
    if (modeRef.current.kind === "existing") {
      setDirty(true);
      return;
    }
    setLive(false);
    setSyncing(true);
    const res = await saveChatDraft({ draft: next, ids: idsRef.current }).catch(() => ({
      error: "That couldn't be saved right now. Try again in a moment.",
      ids: undefined,
    }));
    setSyncing(false);
    if (res.ids) {
      setIds(res.ids);
      setError(null);
    } else setError(res.error ?? null);
  };

  const turnOn = async () => {
    const d = draftRef.current;
    if (!d || busy) return;
    setBusy(true);
    setError(null);
    const m = modeRef.current;
    const res =
      m.kind === "existing"
        ? await saveChatChanges({ draft: d, id: m.id }).catch(() => ({
            error: "That couldn't be saved right now. Try again in a moment.",
          }))
        : await turnOnChatDraft({ ids: Object.values(idsRef.current) }).catch(() => ({
            error: "That couldn't be saved right now. Try again in a moment.",
          }));
    setBusy(false);
    if (res.error) {
      setError(res.error);
      return;
    }
    if (m.kind === "existing") {
      setDirty(false);
      add(
        { who: "owner", text: "Save changes", honey: true },
        { who: "waggle", line: "Saved. It works with the changes from now on." },
      );
      return;
    }
    setLive(true);
    add(
      { who: "owner", text: "Turn on", honey: true },
      { who: "waggle", line: "", block: { type: "live", name: d.name } },
    );
  };

  const typing = p.canEdit && !capped && turns < CHAT_TURNS_MAX;
  const started = entries.length > 0 || busy;

  return (
    <section className="card flex min-w-0 flex-col gap-4 p-4 sm:p-5" aria-label="Chat">
      <h2 className="sr-only">Automations</h2>
      {!started && (
        <Intro
          p={p}
          onSuggestion={(s) => {
            const kind = s.key.startsWith("answer:") ? s.key.slice(7) : null;
            if (kind) void goal(s.title, KIND_FACT[kind] ?? "website", s.draft?.keywords);
            else void commentGoal(s.title);
          }}
          onGoal={(key, title) => {
            if (key === "comment_word") void commentGoal(title);
            else {
              const g = GOALS.find((x) => x.key === key);
              if (g && "editor" in g.opens) p.onOpen({ editor: g.opens.editor });
            }
          }}
          onWhat={() => {
            add(
              { who: "owner", text: "What else can you set up?" },
              {
                who: "waggle",
                line: chatLine({ kind: "what", say: null }),
                block: { type: "what" },
              },
            );
          }}
        />
      )}

      {started && (
        <ol className="flex flex-col gap-3" aria-live="polite">
          {entries.map((e) =>
            e.who === "owner" ? (
              <li key={e.id} className="flex justify-end">
                <p
                  className={
                    e.honey
                      ? "bg-honey text-ink max-w-[85%] rounded-2xl px-4 py-2.5 font-semibold"
                      : "bg-ink text-surface max-w-[85%] rounded-2xl px-4 py-2.5 break-words"
                  }
                >
                  {e.text}
                </p>
              </li>
            ) : e.who === "note" ? (
              <li key={e.id} className="text-ink-2 flex items-center gap-2 pl-12 text-sm">
                <Check className="size-4 shrink-0" aria-hidden /> {e.text}
              </li>
            ) : (
              <li key={e.id} className="flex items-start gap-3">
                <WaggleAvatar />
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  {e.line && <p className="pt-1.5">{e.line}</p>}
                  {e.block && (
                    <BlockView
                      entry={e}
                      block={e.block}
                      p={p}
                      draft={draft}
                      ids={ids}
                      mode={mode}
                      live={live}
                      dirty={dirty}
                      busy={busy || syncing}
                      error={error}
                      queueHead={queue[0] ?? null}
                      menuPhoto={menuPhoto}
                      onPhotoAdded={setAddedPhoto}
                      onAnswer={answer}
                      onNote={(t) => add({ who: "note", text: t })}
                      onContinue={(d) => void proceed(queue.slice(1), d, null)}
                      onChange={changeBy}
                      onUndo={(d, entryId) => {
                        answer(entryId, "Undone.");
                        void apply(d);
                      }}
                      onTurnOn={() => void turnOn()}
                      onChangeSomething={() => box.current?.focus()}
                      onGoal={commentGoal}
                      onSeeMine={p.onSeeMine}
                      onAnother={reset}
                      onWhat={(editor, title) =>
                        editor === "comment" ? void commentGoal(title) : p.onOpen({ editor })
                      }
                    />
                  )}
                </div>
              </li>
            ),
          )}
          {busy && (
            <li className="flex items-center gap-3">
              <WaggleAvatar />
              <span className="meta" role="status">
                Waggle is thinking…
              </span>
            </li>
          )}
          <div ref={end} />
        </ol>
      )}
      {error && !draft && (
        <p role="alert" className="text-danger text-sm">
          {error}
        </p>
      )}

      {p.canEdit && (
        <form
          className="flex flex-col gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            void send(text);
          }}
        >
          <label htmlFor="waggle-chat" className="sr-only">
            Tell Waggle what to set up
          </label>
          <div className="border-line bg-surface flex items-end gap-2 rounded-xl border p-1.5 pl-3">
            <textarea
              id="waggle-chat"
              ref={box}
              rows={1}
              value={text}
              maxLength={CHAT_TEXT_MAX}
              disabled={!typing || busy}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void send(text);
                }
              }}
              placeholder={
                started
                  ? "Ask for a change, or something new"
                  : "e.g. When someone comments BOOK, DM them my booking link"
              }
              className="field-sizing-content max-h-40 min-h-11 min-w-0 flex-1 resize-none bg-transparent py-2.5 text-base outline-none disabled:opacity-60 sm:text-sm"
            />
            <Button
              type="submit"
              variant="ink"
              size="icon"
              aria-label="Send"
              disabled={!typing || busy || !text.trim()}
            >
              <ArrowRight aria-hidden />
            </Button>
          </div>
          {capped ? (
            <p className="meta">{chatLine({ kind: "capped" })}</p>
          ) : turns >= CHAT_TURNS_MAX ? (
            <p className="meta">This chat is long. Start over to set up something new.</p>
          ) : (
            <p className="meta">
              Waggle uses only your Business info. Nothing goes live until you tap Turn on.
            </p>
          )}
        </form>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {!p.canEdit && (
          <p className="meta w-full">Only an owner or admin can set up automations.</p>
        )}
        {started && p.canEdit && (
          <button type="button" onClick={reset} className="action-link text-ink-2 min-h-11">
            Start over
          </button>
        )}
        <button type="button" onClick={p.onBuild} className="action-link text-ink-2 min-h-11">
          Build one step by step
        </button>
      </div>
    </section>
  );
}

function Intro({
  p,
  onSuggestion,
  onGoal,
  onWhat,
}: {
  p: ChatProps;
  onSuggestion: (s: InboxSuggestion) => void;
  onGoal: (key: string, title: string) => void;
  onWhat: () => void;
}) {
  return (
    <div className="flex items-start gap-3">
      <WaggleAvatar />
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <p>
          Hi{p.firstName ? ` ${p.firstName}` : ""}. Tell me what you&apos;d like to automate and
          I&apos;ll set it up. You&apos;ll see exactly what customers get before anything goes live.
        </p>
        {p.suggestions.length > 0 && (
          <div className="flex flex-col gap-2">
            <p className="meta">From your Inbox this week</p>
            <ul className="flex flex-col gap-2">
              {p.suggestions.map((s) => (
                <li key={s.key}>
                  <button
                    type="button"
                    disabled={!p.canEdit}
                    onClick={() => onSuggestion(s)}
                    className={row}
                  >
                    {s.chip && <Chip tone="honey">{s.chip}</Chip>}
                    <span className="min-w-0 flex-1">{s.title}</span>
                    <ChevronRight className="text-ink-3 size-4 shrink-0" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="flex flex-col gap-2">
          <p className="meta">Or pick a goal</p>
          {/* HIG pass (11 Dec): one even grid. Every goal is a 56px row with the same padding,
              its title centred, the Team chip trailing on the same line; "What else can you set
              up?" is the grid's last, full-width row. One column on a phone, two from 640px. */}
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {GOALS.map((g) => {
              const inner = (
                <>
                  <span className="min-w-0 flex-1 font-semibold">{g.title}</span>
                  {g.team && <Chip className="bg-ink text-surface shrink-0">Team</Chip>}
                  <ChevronRight className="text-ink-3 size-4 shrink-0" aria-hidden />
                </>
              );
              return (
                <li key={g.key} className="flex">
                  {"href" in g.opens ? (
                    <Link
                      href={g.opens.href}
                      aria-disabled={!p.canEdit || undefined}
                      className={GOAL_CARD}
                    >
                      {inner}
                    </Link>
                  ) : (
                    <button
                      type="button"
                      disabled={!p.canEdit}
                      onClick={() => onGoal(g.key, g.title)}
                      className={GOAL_CARD}
                    >
                      {inner}
                    </button>
                  )}
                </li>
              );
            })}
            {p.canEdit && (
              <li className="flex sm:col-span-2">
                <button
                  type="button"
                  onClick={onWhat}
                  className={`${GOAL_CARD} text-ink-2 border-dashed font-medium`}
                >
                  <span className="min-w-0 flex-1">What else can you set up?</span>
                  <ChevronRight className="text-ink-3 size-4 shrink-0" aria-hidden />
                </button>
              </li>
            )}
          </ul>
        </div>
      </div>
    </div>
  );
}

function BlockView(b: {
  entry: Extract<Entry, { who: "waggle" }>;
  block: Block;
  p: ChatProps;
  draft: ChatDraft | null;
  ids: Record<string, string>;
  mode: Mode;
  live: boolean;
  dirty: boolean;
  busy: boolean;
  error: string | null;
  queueHead: ChatAsk | null;
  menuPhoto: string | null;
  onPhotoAdded: (url: string) => void;
  onAnswer: (id: number, done: string | null) => void;
  onNote: (text: string) => void;
  onContinue: (d: ChatDraft) => void;
  onChange: (next: ChatDraft, rows: ChangeRow[], said?: string) => Promise<void>;
  onUndo: (d: ChatDraft, entryId: number) => void;
  onTurnOn: () => void;
  onChangeSomething: () => void;
  onGoal: (title: string) => void;
  onSeeMine: () => void;
  onAnother: () => void;
  onWhat: (editor: EditorKind, title: string) => void;
}) {
  const { block, entry, draft } = b;
  const answered = entry.done !== undefined;
  switch (block.type) {
    case "accounts":
      return answered || !draft ? null : (
        <AccountsPicker
          accounts={eligibleAccounts(draft.trigger, b.p.accounts)}
          all={b.p.accounts}
          ticked={draft.accountIds}
          onDone={(accountIds) => {
            const next = { ...draft, accountIds };
            b.onAnswer(entry.id, null);
            b.onNote(pickedLine(accountIds, b.p.accounts));
            b.onContinue(next);
          }}
        />
      );
    case "fact":
      return answered || !draft ? null : (
        <FactAsk
          fact={block.fact}
          onSaved={(value) => {
            b.onAnswer(entry.id, null);
            b.onNote("Saved to Business info too");
            b.onContinue({ ...draft, link: value });
          }}
          onPhoto={(url) => {
            // Decision 6b: the menu as a photo, saved to Business info and sent as a 2nd message.
            b.onPhotoAdded(url);
            b.onAnswer(entry.id, null);
            b.onNote("Saved to Business info too");
            b.onContinue({
              ...draft,
              link: null,
              photo: true,
              message:
                draft.message === FACT_INFO.menu.message ? MENU_PHOTO_MESSAGE : draft.message,
            });
          }}
          onSkip={() => {
            b.onAnswer(entry.id, null);
            b.onNote(`No ${FACT_INFO[block.fact].label} in the message`);
            b.onContinue(withoutLink(draft));
          }}
        />
      );
    case "conflict":
      return answered || !draft ? null : (
        <ConflictAsk
          block={block}
          onPick={(value, saved) => {
            b.onAnswer(entry.id, null);
            b.onNote(saved ? `Updated in Business info: ${value}` : `Kept ${value}`);
            b.onContinue({ ...draft, link: value });
          }}
        />
      );
    case "draft":
      return draft ? (
        <DraftCard
          draft={draft}
          accounts={b.p.accounts}
          ids={b.ids}
          mode={b.mode}
          live={b.live}
          dirty={b.dirty}
          busy={b.busy || b.queueHead !== null}
          error={b.error}
          menuPhoto={b.menuPhoto}
          onTurnOn={b.onTurnOn}
          onChangeSomething={b.onChangeSomething}
          onChange={b.onChange}
        />
      ) : null;
    case "change":
      return (
        <ul className="border-line flex flex-col gap-1 rounded-xl border px-3 py-1">
          {block.rows.map((r, i) => (
            <li key={i} className="flex min-h-11 items-center gap-2 text-sm">
              <Chip tone={r.tag === "Removed" ? "grey" : "green"}>{r.tag}</Chip>
              <span className="min-w-0 flex-1">{r.text}</span>
              {i === 0 && !answered && !b.live && (
                <button
                  type="button"
                  onClick={() => b.onUndo(block.undo, entry.id)}
                  className="text-honey-text flex min-h-11 shrink-0 items-center px-2 font-semibold underline underline-offset-4"
                >
                  Undo
                </button>
              )}
              {i === 0 && answered && <span className="meta">{entry.done}</span>}
            </li>
          ))}
        </ul>
      );
    case "live":
      return (
        <div className="bg-success-soft border-success/30 flex flex-col gap-3 rounded-xl border p-4">
          <p className="flex items-center gap-2 font-semibold">
            <span className="bg-success text-surface inline-grid size-7 place-items-center rounded-full">
              <Check className="size-4" aria-hidden />
            </span>
            {block.name} is live
          </p>
          <p className="text-sm">
            It&apos;s in My automations now. I&apos;ll show how it&apos;s doing on Today.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" onClick={b.onSeeMine}>
              See My automations
            </Button>
            <Button type="button" variant="secondary" onClick={b.onAnother}>
              Make another
            </Button>
          </div>
        </div>
      );
    case "prices":
      return (
        <Link
          href="/posts?new=1"
          className="border-line hover:bg-subtle flex min-h-11 w-fit items-center rounded-md border px-3.5 text-sm font-medium"
        >
          Make a post with a word
        </Link>
      );
    case "cant":
      return (
        <button
          type="button"
          className={row}
          onClick={() => {
            const k = block.closest;
            if (k === "comment_dm" || k === "story_mention") b.onGoal(KIND_TITLE.comment_dm);
            else
              b.onWhat(
                k === "chat_flow" ? "flow" : k === "sequence" ? "sequence" : "link",
                KIND_TITLE[k],
              );
          }}
        >
          <span className="min-w-0 flex-1 font-medium">
            {KIND_TITLE[block.closest === "story_mention" ? "comment_dm" : block.closest]}
          </span>
          <ChevronRight className="text-ink-3 size-4 shrink-0" aria-hidden />
        </button>
      );
    case "handoff":
      return (
        <Button
          type="button"
          variant="secondary"
          className="self-start"
          onClick={() => b.onWhat(block.editor, "")}
        >
          {HANDOFF_BUTTON[block.editor]}
        </Button>
      );
    case "what":
      return (
        <ul className="flex flex-col gap-2">
          {BUILD_KINDS.map((k) => (
            <li key={k.editor}>
              <button
                type="button"
                className={row}
                onClick={() => b.onWhat(k.editor, KIND_TITLE.comment_dm)}
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <b className="font-semibold">{k.title}</b>
                  <span className="text-ink-2">{k.line}</span>
                </span>
                <ChevronRight className="text-ink-3 size-4 shrink-0" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      );
  }
}

function AccountsPicker({
  accounts,
  all,
  ticked,
  onDone,
}: {
  accounts: ChatAccount[];
  all: ChatAccount[];
  ticked: string[];
  onDone: (ids: string[]) => void;
}) {
  const [on, setOn] = useState<string[]>(ticked);
  const note = replyOnlyNote(accounts);
  return (
    <div className="border-line flex flex-col gap-3 rounded-xl border p-3">
      <div className="flex flex-wrap gap-2">
        {accounts.map((a) => {
          const checked = on.includes(a.zernioId);
          return (
            <label
              key={a.zernioId}
              className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm font-medium ${checked ? "border-ink" : "border-line"}`}
            >
              <input
                type="checkbox"
                className="size-4"
                checked={checked}
                onChange={() =>
                  setOn((list) =>
                    checked ? list.filter((x) => x !== a.zernioId) : [...list, a.zernioId],
                  )
                }
              />
              {platformTitle(a, all)}
            </label>
          );
        })}
      </div>
      {note && <p className="meta">{note}</p>}
      <Button
        type="button"
        variant="secondary"
        className="self-start"
        disabled={!on.length}
        onClick={() => onDone(on)}
      >
        Use these
      </Button>
    </div>
  );
}

/** "Instagram", or "Instagram @sams" when two accounts share a platform. */
function platformTitle(a: ChatAccount, all: ChatAccount[]) {
  const name =
    {
      instagram: "Instagram",
      facebook: "Facebook",
      tiktok: "TikTok",
      threads: "Threads",
      linkedin: "LinkedIn",
      youtube: "YouTube",
    }[a.platform] ?? a.platform;
  const twins = all.filter((x) => x.platform === a.platform).length > 1;
  return twins && a.username ? `${name} @${a.username}` : name;
}

function FactAsk({
  fact,
  onSaved,
  onPhoto,
  onSkip,
}: {
  fact: LinkFact;
  onSaved: (value: string) => void;
  /** The menu only (decision 6b): "Add a menu photo" next to the link field. */
  onPhoto: (url: string) => void;
  onSkip: () => void;
}) {
  const [value, setValue] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = `fact-${fact}`;
  return (
    <form
      className="border-line flex flex-col gap-2 rounded-xl border p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setPending(true);
        const res = await saveChatLink({ fact, value, entryId: null }).catch(() => ({
          error: "Couldn't save. Try again.",
          value: undefined,
        }));
        setPending(false);
        if (res.value) onSaved(res.value);
        else setError(res.error ?? "Couldn't save. Try again.");
      }}
    >
      <label htmlFor={id} className="text-sm font-medium">
        {FACT_INFO[fact].title === "Menu" ? "Menu link" : FACT_INFO[fact].title}
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          id={id}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          inputMode="url"
          autoComplete="url"
          placeholder={FACT_INFO[fact].example}
          className="field min-w-0 flex-1 basis-48"
        />
        <Button type="submit" variant="ink" disabled={pending || !value.trim()}>
          {pending ? "Adding…" : "Add"}
        </Button>
        {fact === "menu" && <AddMenuPhotoButton onSaved={onPhoto} disabled={pending} />}
        <Button type="button" variant="secondary" onClick={onSkip} disabled={pending}>
          Skip
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-danger text-sm">
          {error}
        </p>
      )}
    </form>
  );
}

function ConflictAsk({
  block,
  onPick,
}: {
  block: Extract<Block, { type: "conflict" }>;
  onPick: (value: string, saved: boolean) => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="secondary"
          disabled={pending}
          className="max-w-full"
          onClick={async () => {
            // The owner says their new one is right: Business info is changed (never quietly).
            setPending(true);
            const res = await saveChatLink({
              fact: block.fact,
              value: block.typed,
              entryId: block.saved.entryId,
            }).catch(() => ({ error: "Couldn't save. Try again.", value: undefined }));
            setPending(false);
            if (res.value) onPick(res.value, true);
            else setError(res.error ?? "Couldn't save. Try again.");
          }}
        >
          <span className="truncate">{block.typed}</span>
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={pending}
          className="max-w-full"
          onClick={() => onPick(block.saved.value, false)}
        >
          <span className="truncate">{block.saved.value}</span>
        </Button>
      </div>
      <p className="meta">Picking the new one changes it in Business info too.</p>
      {error && (
        <p role="alert" className="text-danger text-sm">
          {error}
        </p>
      )}
    </div>
  );
}

const chipCls =
  "bg-honey-tint border-honey-border text-honey-text inline-block rounded-md border border-dashed px-2 py-0.5 font-semibold";

function DraftCard({
  draft,
  accounts,
  ids,
  mode,
  live,
  dirty,
  busy,
  error,
  menuPhoto,
  onTurnOn,
  onChangeSomething,
  onChange,
}: {
  draft: ChatDraft;
  accounts: ChatAccount[];
  ids: Record<string, string>;
  mode: Mode;
  live: boolean;
  dirty: boolean;
  busy: boolean;
  error: string | null;
  menuPhoto: string | null;
  onTurnOn: () => void;
  onChangeSomething: () => void;
  onChange: (next: ChatDraft, rows: ChangeRow[], said?: string) => Promise<void>;
}) {
  const [trying, setTrying] = useState(false);
  const [editing, setEditing] = useState(false);
  const s = draftSentence(draft, accounts);
  const ticked = accounts.filter((a) => draft.accountIds.includes(a.zernioId));
  const dmOn = ticked.some((a) => canDm(a.platform));
  const replyOnly = ticked.filter((a) => REPLY_ONLY.has(a.platform));
  const existing = mode.kind === "existing";
  const badge = live
    ? "Live"
    : existing
      ? dirty
        ? "Changes not saved"
        : mode.on
          ? "On"
          : "Off"
      : "Draft · not live";
  // A dry run reads the saved automation: a new draft is always saved; a saved one with changes
  // not saved yet is checked by our matcher.
  const tryId = existing
    ? dirty
      ? null
      : mode.id
    : (ticked.map((a) => ids[a.zernioId]).find(Boolean) ?? null);
  const done = live;

  return (
    <div className="border-honey-border flex min-w-0 flex-col overflow-hidden rounded-xl border">
      <div className="bg-honey-tint flex items-center gap-2 px-4 py-3">
        <b className="min-w-0 flex-1 truncate">{draft.name}</b>
        <span className="border-honey-border text-honey-text shrink-0 rounded-full border px-2 py-0.5 text-xs font-medium">
          {badge}
        </span>
      </div>
      <div className="flex flex-col gap-3 p-4">
        <p className="leading-8">
          {s.words === null ? (
            <>
              When someone mentions you in their story on <span className={chipCls}>{s.on}</span>,
              DM them <span className={chipCls}>{s.sends}</span>
            </>
          ) : (
            <>
              When someone comments <span className={chipCls}>{s.words}</span> on{" "}
              <span className={chipCls}>{s.where}</span> on <span className={chipCls}>{s.on}</span>,{" "}
              {dmOn ? "DM them" : "reply with"} <span className={chipCls}>{s.sends}</span>
            </>
          )}
        </p>
        {dmOn && (
          <div className="flex flex-col gap-2">
            <p className="text-ink-2 text-xs font-semibold tracking-wide uppercase">
              What they get
            </p>
            {editing ? (
              <MessageEditor
                draft={draft}
                onCancel={() => setEditing(false)}
                onSave={async (message) => {
                  setEditing(false);
                  const next = { ...draft, message };
                  await onChange(
                    next,
                    [{ tag: "Changed", text: `The message: “${dmText(next)}”` }],
                    "Change the message",
                  );
                }}
              />
            ) : (
              <p className="bg-subtle max-w-sm rounded-xl px-3.5 py-2.5 text-sm break-words whitespace-pre-wrap">
                {dmText(draft)}
              </p>
            )}
            {draft.link && draft.sends && (
              <span className="border-line flex min-h-11 max-w-sm items-center justify-center rounded-md border text-sm font-semibold">
                {FACT_INFO[draft.sends].button}
              </span>
            )}
            {draft.photo && draft.sends === "menu" && menuPhoto && (
              // eslint-disable-next-line @next/next/no-img-element -- a public storage URL
              <img
                src={menuPhoto}
                alt="Your menu photo, sent next"
                className="border-line max-h-40 max-w-[12rem] rounded-xl border object-cover"
              />
            )}
            {draft.publicReply && (
              <p className="text-sm">
                Public reply under their comment: <b>“{draft.publicReply}”</b>
              </p>
            )}
          </div>
        )}
        {replyOnly.length > 0 && (
          <p className="text-sm">
            {replyOnly.map((a) => platformTitle(a, accounts)).join(", ")}: a public reply only,{" "}
            <b>“{replyOnlyText(draft)}”</b>
          </p>
        )}
        <div className="border-line flex flex-col gap-1 border-t pt-3">
          <p className="text-ink-2 text-xs font-semibold tracking-wide uppercase">Set for you</p>
          {setForYou(draft).map((l) => (
            <p key={l} className="text-ink-2 flex items-start gap-2 text-sm">
              <Check className="mt-0.5 size-4 shrink-0" aria-hidden /> {l}
            </p>
          ))}
        </div>
        {!done && (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="primary"
              className="max-sm:flex-1"
              disabled={busy || (existing && !dirty)}
              onClick={onTurnOn}
            >
              {existing ? "Save changes" : "Turn on"}
            </Button>
            {draft.trigger === "comment" && (
              <Button
                type="button"
                variant="secondary"
                aria-expanded={trying}
                onClick={() => setTrying((t) => !t)}
              >
                Try a comment
              </Button>
            )}
            <Button type="button" variant="secondary" onClick={onChangeSomething}>
              Change something
            </Button>
          </div>
        )}
        {trying && !done && (
          // A changed draft starts a fresh try (an old answer could be wrong now).
          <TryBox
            key={`${draft.words.join()}|${dmText(draft)}`}
            draft={draft}
            id={tryId}
            disabled={busy}
          />
        )}
        {error && (
          <p role="alert" className="text-danger text-sm">
            {error}
          </p>
        )}
      </div>
      {!done && (
        <div className="border-line flex flex-wrap gap-2 border-t px-4 py-3">
          {dmOn && !draft.publicReply && draft.trigger === "comment" && (
            <button
              type="button"
              className="border-line hover:bg-subtle min-h-11 rounded-full border px-4 text-sm disabled:opacity-60"
              disabled={busy}
              onClick={() =>
                void onChange(
                  { ...draft, publicReply: PUBLIC_REPLY },
                  [{ tag: "Added", text: `Public reply under their comment: “${PUBLIC_REPLY}”` }],
                  "Also reply under the comment",
                )
              }
            >
              Also reply under the comment
            </button>
          )}
          {dmOn && (
            <button
              type="button"
              className="border-line hover:bg-subtle min-h-11 rounded-full border px-4 text-sm disabled:opacity-60"
              disabled={busy || editing}
              onClick={() => setEditing(true)}
            >
              Change the message
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function MessageEditor({
  draft,
  onSave,
  onCancel,
}: {
  draft: ChatDraft;
  onSave: (message: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(dmText(draft));
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor="chat-dm" className="text-sm font-medium">
        Message they get
      </label>
      <textarea
        id="chat-dm"
        rows={3}
        value={value}
        maxLength={900}
        onChange={(e) => setValue(e.target.value)}
        className="field min-h-20 py-2.5"
      />
      <span className="meta">{"{first name}"} is filled in for each person.</span>
      <div className="flex gap-2">
        <Button
          type="button"
          variant="ink"
          disabled={!value.trim()}
          onClick={() => {
            // The link stays the Business info one: kept as its spot in the message.
            const t = value.trim();
            const message =
              draft.link && t.includes(draft.link) ? t.replace(draft.link, "{link}") : t;
            onSave(message);
          }}
        >
          Save
        </Button>
        <Button type="button" variant="quiet" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

function TryBox({
  draft,
  id,
  disabled,
}: {
  draft: ChatDraft;
  id: string | null;
  disabled: boolean;
}) {
  const [value, setValue] = useState("");
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<{ fires: boolean } | { error: string } | null>(null);
  return (
    <form
      className="bg-subtle flex flex-col gap-2 rounded-xl p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setPending(true);
        const res = await tryChatComment({ id, text: value, draft }).catch(() => ({
          error: "That couldn't be checked right now. Try again in a moment.",
          fires: undefined,
        }));
        setPending(false);
        setResult(
          res.fires === undefined ? { error: res.error ?? "Try again." } : { fires: res.fires },
        );
      }}
    >
      <label htmlFor="try-comment" className="text-sm font-medium">
        Type a comment someone might write
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          id="try-comment"
          value={value}
          maxLength={300}
          onChange={(e) => {
            setValue(e.target.value);
            setResult(null);
          }}
          placeholder={`${(draft.words[0] ?? "book").toLowerCase()} pls!`}
          className="field min-w-0 flex-1 basis-40"
        />
        <Button type="submit" variant="ink" disabled={pending || disabled || !value.trim()}>
          {pending ? "Trying…" : "Try"}
        </Button>
      </div>
      {result && "error" in result && (
        <p role="alert" className="text-danger text-sm">
          {result.error}
        </p>
      )}
      {result && "fires" in result && (
        <div role="status" className="flex flex-col gap-2">
          <p className="text-sm">{tryLine({ fires: result.fires, words: draft.words })}</p>
          {result.fires && (
            <p className="bg-surface max-w-sm rounded-xl px-3.5 py-2.5 text-sm break-words whitespace-pre-wrap">
              {dmText(draft)}
            </p>
          )}
        </div>
      )}
    </form>
  );
}
