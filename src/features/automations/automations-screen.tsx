"use client";

import { ChevronRight } from "lucide-react";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { SidePanel } from "@/components/app/side-panel";
import { Button } from "@/components/ui/button";
import type { CommentAutomation } from "@/lib/social/types";
import { changeFlow, changeSequence, deleteCommentDm, type AutomationFormState } from "./actions";
import {
  CardSwitch,
  FollowupsFullCard,
  FollowupsSwitch,
  FullCard,
  HoldLine,
  UndoLine,
  type FollowupsInfo,
} from "./automation-card";
import {
  BUILD_KINDS,
  filterCounts,
  filtersFor,
  passes,
  type AutomationCard,
  type CommentDraft,
  type EditorKind,
  type Filter,
  type InboxSuggestion,
} from "./cards";
import { AutomationsChat } from "./chat-view";
import { CommentDmForm, type AutomationAccount } from "./comment-dm-form";
import { FlowForm } from "./flows-section";
import { FollowupsCard } from "./followups-card";
import { AddPeople, LinkDetails } from "./item-details";
import { SequenceForm, type SequenceTemplate } from "./sequences-section";
import { FilterPicker } from "./filter-picker";
import { automationsHref } from "@/lib/routes";

// Automations without tabs (board "RAutomationsNoTabs", approved 10 Dec, part 1; Walter's B1, B3,
// B5/B6), on its own page since board "RAutomationsPage" (approved 11 Dec): its own title and
// line (no Teach Waggle header), Pause…, then Chat / My automations as the page's only tabs. The
// chat area is the way in (opening message, Inbox suggestions, goal cards and, since part 2, the
// chat with Waggle: chat-view.tsx); My automations has a "This week" line and one compact filter.
// Every card opens today's editor ("Edit details"): a side panel on a computer, its own screen
// with "← My automations" on a phone.

/** The page's line (board "RAutomationsPage"). */
export const AUTOMATIONS_LINE =
  "Your words, sent when someone comments a word, taps a link or goes quiet. No AI.";

type View = "chat" | "mine" | "new";
type Target = { editor: EditorKind; id?: string; draft?: CommentDraft | null; from: View };

const HREF: Record<View, string> = {
  chat: automationsHref("chat"),
  mine: automationsHref("mine"),
  new: automationsHref("new"),
};
const BACK: Record<View, string> = {
  chat: "Chat",
  mine: "My automations",
  new: "Build one step by step",
};

/** The Undo time (as Delete topic in Business info, design.md §5). */
const UNDO_MS = 6_000;

const WIDE = "(min-width: 1024px)";
const subscribeWide = (cb: () => void) => {
  const m = window.matchMedia(WIDE);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};
const useWide = () =>
  useSyncExternalStore(
    subscribeWide,
    () => window.matchMedia(WIDE).matches,
    () => true,
  );

export interface AutomationsScreenProps {
  /** The pause (same choices as Teach → Overview); none for people who can't change it. */
  pause?: React.ReactNode;
  /** "This week · 18 got details by DM · …", or null when nothing ran. */
  weekLine: string | null;
  firstName: string | null;
  suggestions: InboxSuggestion[];
  cards: AutomationCard[];
  /** The comment automations, for their editor. */
  comments: CommentAutomation[];
  accounts: Record<Exclude<EditorKind, "followups">, AutomationAccount[]>;
  /** Approved WhatsApp templates (≤ 1 placeholder) per WhatsApp account id. */
  templates: Record<string, SequenceTemplate[]>;
  /** Each link's QR code (SVG), by flow id. */
  qr: Record<string, string>;
  followups: FollowupsInfo & { line: string };
  canEdit: boolean;
  unavailable: boolean;
  /** After paying for follow-ups: its editor opens switched on. */
  startFollowups: boolean;
  /** Decision 3: the monthly AI cap is reached (the chat's typing rests). */
  aiCapped: boolean;
  /** The business type's one-answer kind ("book", "menu"…), for Comment a word, get a DM. */
  oneAnswer: string;
  /** Part 3 (decision 6b): the menu photo in Business info (its public URL), or null. */
  menuPhoto: string | null;
}

export function AutomationsScreen(p: AutomationsScreenProps) {
  const pathname = usePathname();
  const search = useSearchParams();
  const view: View = pathname.endsWith("/new")
    ? "new"
    : search.get("view") === "mine"
      ? "mine"
      : "chat";
  const wide = useWide();
  const [open, setOpen] = useState<Target | null>(() =>
    p.startFollowups ? { editor: "followups", from: "mine" } : null,
  );
  const [filter, setFilter] = useState<Filter>("all");
  // Change in chat (decision 2): the chat starts fresh from this automation's card.
  const [changeFrom, setChangeFrom] = useState<{ id: string; on: boolean; nonce: number } | null>(
    null,
  );
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});

  // Delete with Undo (HIG, no confirm box). A Zernio delete can't be undone, so the real delete
  // waits until the Undo time is up: Undo only cancels the timer. Leaving the page (in the app)
  // sends the waiting deletes at once; closing the tab before the time is up keeps the automation.
  const [gone, setGone] = useState<Record<string, { name: string; done: boolean }>>({});
  const timers = useRef(
    new Map<string, { timer: ReturnType<typeof setTimeout>; card: AutomationCard }>(),
  );

  const commit = async (card: AutomationCard) => {
    timers.current.delete(card.key);
    const data = new FormData();
    data.set("id", card.id);
    data.set("op", "delete");
    let res: AutomationFormState;
    try {
      res =
        card.kind === "comment"
          ? await deleteCommentDm({}, data)
          : card.kind === "sequence"
            ? await changeSequence({}, data)
            : await changeFlow({}, data);
    } catch {
      res = { error: "That couldn't be saved right now. Try again in a moment." };
    }
    if (res.error) {
      setGone((g) => {
        const next = { ...g };
        delete next[card.key];
        return next;
      });
      setErrors((e) => ({ ...e, [card.key]: res.error }));
      return;
    }
    // Hidden until the refreshed list no longer has it.
    setGone((g) => ({ ...g, [card.key]: { name: card.name, done: true } }));
  };
  const remove = (card: AutomationCard) => {
    setOpen(null);
    setErrors((e) => ({ ...e, [card.key]: undefined }));
    setGone((g) => ({ ...g, [card.key]: { name: card.name, done: false } }));
    timers.current.set(card.key, { card, timer: setTimeout(() => void commit(card), UNDO_MS) });
  };
  const undo = (key: string) => {
    const t = timers.current.get(key);
    if (t) clearTimeout(t.timer);
    timers.current.delete(key);
    setGone((g) => {
      const next = { ...g };
      delete next[key];
      return next;
    });
  };
  const commitRef = useRef(commit);
  useEffect(() => {
    commitRef.current = commit;
  });
  useEffect(() => {
    const waiting = timers.current;
    return () => {
      for (const { timer, card } of waiting.values()) {
        clearTimeout(timer);
        void commitRef.current(card);
      }
    };
  }, []);

  const go = (next: View) => {
    setOpen(null);
    window.history.pushState(null, "", HREF[next]);
  };
  const openEditor = (t: Omit<Target, "from">) => {
    setOpen({ ...t, from: view });
    if (!wide) window.scrollTo(0, 0);
  };

  const cards = p.cards.filter((c) => !gone[c.key]?.done);
  const live = cards.filter((c) => !gone[c.key]);
  const followupsOn = !!(p.followups.included && p.followups.settings?.enabled);
  const counts = filterCounts(live, { on: followupsOn });
  const filters = filtersFor(counts);
  const shown: Filter = filters.includes(filter) ? filter : "all";
  const setError = (key: string) => (error: string | undefined) =>
    setErrors((e) => ({ ...e, [key]: error }));

  // A phone: the editor is its own screen.
  if (open && !wide) {
    return (
      <div className="flex flex-col gap-4">
        <button type="button" onClick={() => setOpen(null)} className="action-link self-start">
          ← {BACK[open.from]}
        </button>
        <Editor
          p={p}
          target={open}
          cards={cards}
          onClose={() => setOpen(null)}
          onDelete={remove}
          titled
        />
      </div>
    );
  }

  const fullList = (
    <ul className="flex flex-col gap-3" aria-label="My automations">
      {cards
        .filter((c) => (gone[c.key] ? shown === "all" : passes(shown, c.on, c.state === "draft")))
        .map((c) =>
          gone[c.key] ? (
            <UndoLine key={c.key} name={gone[c.key].name} onUndo={() => undo(c.key)} />
          ) : (
            <FullCard
              key={c.key}
              card={c}
              canEdit={p.canEdit}
              error={errors[c.key]}
              onError={setError(c.key)}
              onEdit={() => openEditor({ editor: c.kind, id: c.id })}
              onChangeInChat={
                c.kind === "comment" && p.canEdit
                  ? () => {
                      setChangeFrom({ id: c.id, on: c.on, nonce: Date.now() });
                      go("chat");
                      window.scrollTo(0, 0);
                    }
                  : undefined
              }
            />
          ),
        )}
      {passes(shown, followupsOn) && (
        <FollowupsFullCard
          info={p.followups}
          line={p.followups.line}
          canEdit={p.canEdit}
          error={errors.followups}
          onError={setError("followups")}
          onEdit={() => openEditor({ editor: "followups" })}
        />
      )}
    </ul>
  );

  return (
    <div className="flex flex-col gap-5">
      <header className="flex min-w-0 flex-wrap items-start gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-[1_1_320px] flex-col gap-1">
          <h1 className="page-title">Automations</h1>
          <p className="text-ink-2">{AUTOMATIONS_LINE}</p>
        </div>
        {/* Paused, the card takes its own row under the title. */}
        {p.pause && <div className="hidden lg:block lg:has-[.card]:basis-full">{p.pause}</div>}
      </header>
      {view !== "new" && (
        <div className="flex flex-wrap items-center gap-3">
          {/* HIG segmented control: equal segments, one fixed width on a computer. */}
          <div
            className="segmented w-full sm:w-[360px] sm:shrink-0"
            role="tablist"
            aria-label="Automations"
          >
            {(["chat", "mine"] as const).map((v) => (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={view === v}
                data-active={view === v || undefined}
                onClick={() => go(v)}
                className="min-w-0 flex-1 basis-0 justify-center"
              >
                {v === "chat" ? "Chat" : `My automations · ${counts.all}`}
              </button>
            ))}
          </div>
          {view === "mine" && (
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
              <FilterPicker
                filters={filters}
                counts={counts}
                value={shown}
                onChange={setFilter}
                wide={wide}
              />
              {p.pause && <div className="has-[.card]:basis-full lg:hidden">{p.pause}</div>}
              <Button
                type="button"
                variant="primary"
                className="ml-auto hidden lg:inline-flex"
                onClick={() => go("chat")}
              >
                New automation
              </Button>
            </div>
          )}
        </div>
      )}

      {view === "new" ? (
        <BuildStepByStep
          canEdit={p.canEdit}
          onBack={() => go("chat")}
          onPick={(editor) => openEditor({ editor })}
        />
      ) : view === "mine" ? (
        <section className="flex flex-col gap-4" aria-labelledby="mine-title">
          <h2 id="mine-title" className="sr-only">
            My automations
          </h2>
          {p.weekLine && <p className="text-ink-2 text-sm">{p.weekLine}</p>}
          {p.unavailable && <Unavailable />}
          {fullList}
          <Button
            type="button"
            variant="primary"
            className="w-full lg:hidden"
            onClick={() => go("chat")}
          >
            New automation
          </Button>
        </section>
      ) : (
        // HIG pass (11 Dec): the chat takes what's left, the side panel a fixed 300px from 1280px (340px from 1536px)
        // (below that the segmented control is the way to My automations), so nothing clips.
        <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_300px] 2xl:grid-cols-[minmax(0,1fr)_340px]">
          <AutomationsChat
            firstName={p.firstName}
            suggestions={p.suggestions}
            canEdit={p.canEdit}
            capped={p.aiCapped}
            accounts={p.accounts.comment}
            oneAnswer={p.oneAnswer}
            menuPhoto={p.menuPhoto}
            changeFrom={changeFrom}
            onOpen={openEditor}
            onBuild={() => go("new")}
            onSeeMine={() => go("mine")}
          />
          <section
            className="card hidden min-w-0 flex-col gap-1 p-5 xl:flex"
            aria-labelledby="side-title"
          >
            <div className="flex items-center gap-3">
              <h2 id="side-title" className="section-title flex-1">
                My automations
              </h2>
              <button type="button" onClick={() => go("mine")} className="action-link min-h-11">
                See all
              </button>
            </div>
            <p className="meta mb-1">
              {counts.on} on · {counts.off} off
              {counts.drafts > 0 &&
                ` · ${counts.drafts} ${counts.drafts === 1 ? "draft" : "drafts"}`}
            </p>
            {p.unavailable && <Unavailable />}
            <ul className="divide-line flex flex-col divide-y">
              {cards.map((c) =>
                gone[c.key] ? (
                  <UndoLine key={c.key} name={gone[c.key].name} onUndo={() => undo(c.key)} />
                ) : (
                  <li key={c.key} className="flex min-h-12 flex-col justify-center">
                    <span className="flex items-center gap-3">
                      <span className="min-w-0 flex-1 truncate text-sm">{c.name}</span>
                      <CardSwitch card={c} canEdit={p.canEdit} onError={setError(c.key)} />
                    </span>
                    {c.hold && <HoldLine note={c.hold} />}
                    {errors[c.key] && (
                      <span role="alert" className="text-danger pb-2 text-sm">
                        {errors[c.key]}
                      </span>
                    )}
                  </li>
                ),
              )}
              <li className="flex min-h-12 flex-col justify-center">
                <span className="flex items-center gap-3">
                  <span className="min-w-0 flex-1 truncate text-sm">Follow up quiet leads</span>
                  <FollowupsSwitch
                    info={p.followups}
                    canEdit={p.canEdit}
                    onOpen={() => openEditor({ editor: "followups" })}
                    onError={setError("followups")}
                  />
                </span>
                {errors.followups && (
                  <span role="alert" className="text-danger pb-2 text-sm">
                    {errors.followups}
                  </span>
                )}
              </li>
            </ul>
          </section>
        </div>
      )}

      {open && wide && (
        <Editor p={p} target={open} cards={cards} onClose={() => setOpen(null)} onDelete={remove} />
      )}
    </div>
  );
}

function Unavailable() {
  return (
    <p className="danger-box">
      Your automations couldn&apos;t be loaded right now. Try again in a moment.
    </p>
  );
}

function BuildStepByStep({
  canEdit,
  onBack,
  onPick,
}: {
  canEdit: boolean;
  onBack: () => void;
  onPick: (editor: EditorKind) => void;
}) {
  return (
    <section className="flex max-w-[640px] flex-col gap-3" aria-labelledby="build-title">
      <button type="button" onClick={onBack} className="action-link self-start">
        ← Chat
      </button>
      <h2 id="build-title" className="section-title">
        Build one step by step
      </h2>
      <p className="text-ink-2">Pick what it does.</p>
      <ul className="flex flex-col gap-2">
        {BUILD_KINDS.map((k) => (
          <li key={k.editor}>
            <button
              type="button"
              disabled={!canEdit}
              onClick={() => onPick(k.editor)}
              className="card hover:bg-subtle flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left disabled:opacity-60"
            >
              <span className="flex min-w-0 flex-1 flex-col">
                <b className="font-semibold">{k.title}</b>
                <span className="text-ink-2 text-sm">{k.line}</span>
              </span>
              <ChevronRight className="text-ink-3 size-5 shrink-0" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      {!canEdit && <p className="meta">Only an owner or admin can set up automations.</p>}
    </section>
  );
}

/** "Connect … first." per kind (as under the old tabs). */
const CONNECT_FIRST: Record<Exclude<EditorKind, "followups">, string> = {
  comment: "Connect Instagram, Facebook, TikTok, Threads, LinkedIn or YouTube first.",
  flow: "Connect WhatsApp, Instagram, Facebook, Telegram, Bluesky or TikTok first.",
  link: "Connect Instagram or Facebook first.",
  sequence: "Connect WhatsApp, Instagram, Facebook, Telegram or Bluesky first.",
};

/** Today's editor for a target: the side panel on a computer, its own screen on a phone. */
function Editor({
  p,
  target,
  cards,
  onClose,
  onDelete,
  titled = false,
}: {
  p: AutomationsScreenProps;
  target: Target;
  cards: AutomationCard[];
  onClose: () => void;
  onDelete: (card: AutomationCard) => void;
  /** A phone: the label is the screen's title (no panel header). */
  titled?: boolean;
}) {
  const card = target.id ? cards.find((c) => c.kind === target.editor && c.id === target.id) : null;
  const { label, body } = editorContent(p, target, card ?? null, onClose);
  const canDelete = p.canEdit && card;
  const content = (
    <>
      {body}
      {canDelete && (
        <Button
          type="button"
          variant="destructive"
          className="self-start"
          onClick={() => onDelete(card)}
        >
          Delete
        </Button>
      )}
    </>
  );
  if (titled) {
    return (
      <section className="flex flex-col gap-4" aria-label={label}>
        <h2 className="section-title">{label}</h2>
        {content}
      </section>
    );
  }
  return (
    <SidePanel label={label} onClose={onClose}>
      {content}
    </SidePanel>
  );
}

function editorContent(
  p: AutomationsScreenProps,
  t: Target,
  card: AutomationCard | null,
  onClose: () => void,
): { label: string; body: React.ReactNode } {
  const intro = (text: string) => <p className="text-ink-2 text-sm">{text}</p>;
  if (t.editor === "followups") {
    return {
      label: "Follow up quiet leads",
      body: (
        <FollowupsCard
          settings={p.followups.settings}
          platforms={p.followups.platforms}
          templates={Object.values(p.templates).flat()}
          canEdit={p.canEdit}
          included={p.followups.included}
          startOn={p.startFollowups}
        />
      ),
    };
  }
  const accounts = p.accounts[t.editor];
  const connect = !accounts.length && <p className="meta">{CONNECT_FIRST[t.editor]}</p>;
  if (t.editor === "comment") {
    const editing = card ? (p.comments.find((a) => a.id === card.id) ?? null) : null;
    return {
      label: editing ? `Edit “${editing.name}”` : "New comment to DM",
      body: (
        <>
          {intro("When someone comments a word, Waggle sends them a message.")}
          {p.canEdit && (
            <CommentDmForm
              key={card?.key ?? "new"}
              accounts={accounts}
              editing={editing}
              draft={t.draft}
              onDone={onClose}
            />
          )}
          {connect}
          <p className="meta">
            Instagram and Facebook get the DM. TikTok, Threads, LinkedIn and YouTube get the public
            reply only.
          </p>
        </>
      ),
    };
  }
  if (card) {
    // Chat flows, links and sequences have no edit form today: what their rows offered.
    return {
      label: card.name,
      body: (
        <>
          <p className="text-ink-2 text-sm">{card.line}</p>
          {card.kind === "link" && card.link && (
            <LinkDetails name={card.name} link={card.link} qrSvg={p.qr[card.id] ?? ""} />
          )}
          {card.kind === "sequence" && p.canEdit && (
            <div className="flex flex-col gap-2">
              <b className="text-sm font-semibold">Add people</b>
              <AddPeople id={card.id} canEdit={p.canEdit} />
            </div>
          )}
          <p className="meta">
            Its steps can&apos;t be changed once it&apos;s made. To change them, build a new one and
            delete this one.
          </p>
        </>
      ),
    };
  }
  if (t.editor === "flow") {
    return {
      label: "New chat flow",
      body: (
        <>
          {intro("A short conversation that runs on its own, then hands over to you.")}
          {p.canEdit && accounts.length > 0 && <FlowForm accounts={accounts} onDone={onClose} />}
          {connect}
        </>
      ),
    };
  }
  if (t.editor === "link") {
    return {
      label: "New link",
      body: (
        <>
          {intro(
            "Opens a chat with you and starts a short conversation. Print the QR code on tables, flyers and receipts.",
          )}
          {p.canEdit && accounts.length > 0 && (
            <FlowForm mode="link" accounts={accounts} onDone={onClose} />
          )}
          {connect}
          <p className="meta">
            Instagram and Facebook conversations can only continue within 24 hours of the
            person&apos;s last message.
          </p>
        </>
      ),
    };
  }
  return {
    label: "New sequence",
    body: (
      <>
        {intro("Timed follow-up messages to the people you add.")}
        {p.canEdit && accounts.length > 0 && (
          <SequenceForm accounts={accounts} templates={p.templates} onDone={onClose} />
        )}
        {connect}
      </>
    ),
  };
}
