"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "cn";
import type { ChatTurn } from "../try-first";
import {
  addAiAnswer,
  addTyped,
  dayShown,
  fixFinding,
  loadDay,
  removeThing,
  savePost,
  sendLine,
  settle,
  startDay,
  teachLine,
  writeDayLine,
  type AddResult,
} from "./actions";
import { ChatPart, threadOf } from "./chat-part";
import {
  DAY_WAIT_MS,
  EXTRA_WORDS,
  fileTypeOf,
  foundRows,
  isBusy,
  isWriting,
  LINE_TRIES,
  shownLines,
  WORDS,
  type DaySnapshot,
} from "./day";
import { DayPart, type DayMode } from "./day-part";
import { COUNT_MS, LearnPart } from "./learn-part";
import { sceneOf } from "./place";
import { PlacesPart } from "./places-part";
import { FILE_ACCEPT, PHOTO_ACCEPT, ShowPart } from "./show-part";
import { uploadThing, type UploadResult } from "./upload";

// Your day with Waggle (board RDayWithWaggle, approved 17 Dec), at /connect/try: show Waggle the
// business (2, their own AI's answer too) → getting to know it (3) → the day (4), a message opened (5), one thing taught (6) →
// the place to put it (7). What's shown and the day are kept on the server, so leaving and coming
// back opens the same ones. Nothing is sent to anyone.

type Screen = "show" | "learn" | "day" | "message" | "places";

/**
 * "Ask my AI" sends people to another app, and a phone may drop this page meanwhile: this tab
 * remembers that it was open and the prompt copied. Never what they pasted.
 */
const AI_KEY = "waggle-day-ai";
const rememberAi = (v: "open" | "copied" | null) => {
  try {
    if (v) sessionStorage.setItem(AI_KEY, v);
    else sessionStorage.removeItem(AI_KEY);
  } catch {
    // No storage (a private window): it just isn't remembered.
  }
};

/** While something is being read or written, the screen asks this often. */
const ASK_MS = 1_500;
/**
 * "Getting to know…" at a pace that can be read (owner, 17 Dec: not too fast, not too slow): a row
 * at a time, then a moment before the day opens, and never gone in a blink when little was found.
 */
const REVEAL_MS = 800;
const LINGER_MS = 1_500;
const LEARN_MIN_MS = 5_000;
/** Longer when a thing couldn't be read, so it's seen. */
const LINGER_UNREAD_MS = 3_500;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const REASON: Record<
  Exclude<AddResult, { ok: true }>["reason"],
  { text: string; nudge?: boolean }
> = {
  thin: { text: EXTRA_WORDS.thin, nudge: true },
  link: { text: EXTRA_WORDS.badLink },
  full: { text: EXTRA_WORDS.full },
  limit: { text: EXTRA_WORDS.readLimit },
  type: { text: EXTRA_WORDS.failed },
  size: { text: EXTRA_WORDS.failed },
  failed: { text: EXTRA_WORDS.failed },
};

const hasDay = (s: DaySnapshot) => !!s.day && !s.day.stale && shownLines(s.day.lines).length > 0;

export function DayView({
  initial,
  places,
  morePlaces,
  gate,
  canTalk,
  ai,
}: {
  initial: DaySnapshot;
  /** Connect's own rows, drawn on the server. */
  places: ReactNode;
  morePlaces: ReactNode;
  gate: ReactNode;
  /** False inside another app's browser: no microphone there. */
  canTalk: boolean;
  /** "Ask my AI": the prompt to copy, and the longest answer read. */
  ai: { prompt: string; max: number };
}) {
  const [snap, setSnap] = useState(initial);
  const [screen, setScreen] = useState<Screen>(hasDay(initial) ? "day" : "show");
  const [note, setNote] = useState<{ text: string; nudge?: boolean } | null>(null);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [previews, setPreviews] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(0);
  /** "and 31 more" is open: the day waits for them. */
  const [allOpen, setAllOpen] = useState(false);
  const [mode, setMode] = useState<DayMode>("ask");
  const [timeUp, setTimeUp] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [threads, setThreads] = useState<Record<string, ChatTurn[]>>({});
  const photos = useRef<HTMLInputElement>(null);
  const file = useRef<HTMLInputElement>(null);

  // --- Keeping up with the server ---------------------------------------------------------------

  // An answer asked for before the owner's last tap is older than the tap: it's left out.
  const taps = useRef(0);
  const refresh = useCallback(async () => {
    const at = taps.current;
    const next = await loadDay().catch(() => null);
    if (next && at === taps.current) setSnap(next);
    return next;
  }, []);
  /** A tap that changes something: saved, then what's really there is shown. */
  const change = async (key: string, save: () => Promise<{ ok: boolean }>) => {
    taps.current += 1;
    setBusy(key);
    setNote(null);
    const r = await save().catch(() => ({ ok: false }));
    if (!r.ok) setNote({ text: EXTRA_WORDS.failed });
    await refresh();
    setBusy(null);
    return r.ok;
  };

  const reading = snap.things.some(isBusy);
  const lines = snap.day?.lines ?? [];
  const writing = hasDay(snap) && lines.some(isWriting);
  const going = reading || (writing && !timeUp);
  useEffect(() => {
    if (!going) return;
    let on = true;
    let timer: ReturnType<typeof setTimeout>;
    const ask = async () => {
      await refresh();
      if (on) timer = setTimeout(ask, ASK_MS);
    };
    timer = setTimeout(ask, ASK_MS);
    return () => {
      on = false;
      clearTimeout(timer);
    };
  }, [going, refresh]);

  // Each line has its own call, so one failing is its own; it's asked for at most twice.
  const asked = useRef(new Map<string, number>());
  useEffect(() => {
    if (!snap.day || snap.day.stale) return;
    for (const l of snap.day.lines) {
      const times = asked.current.get(l.id) ?? 0;
      if (l.state === "waiting" ? times < LINE_TRIES : l.state === "writing" && times === 0) {
        asked.current.set(l.id, times + 1);
        void writeDayLine(l.id).catch(() => undefined);
      }
    }
  }, [snap.day]);

  // 45 seconds after "Show me my day" (or after coming back to one half-written), it stops.
  const startedAt = useRef<number | null>(null);
  useEffect(() => {
    if (!writing || timeUp) return;
    startedAt.current ??= Date.now();
    const left = Math.max(0, startedAt.current + DAY_WAIT_MS - Date.now());
    const t = setTimeout(() => setTimeUp(true), left);
    return () => clearTimeout(t);
  }, [writing, timeUp]);

  const counted = useRef(true);
  useEffect(() => {
    if (counted.current || screen !== "day" || (writing && !timeUp) || !hasDay(snap)) return;
    counted.current = true;
    const ready = snap.day!.lines.filter((l) => l.state === "ready").length;
    const seconds = (Date.now() - (startedAt.current ?? Date.now())) / 1000;
    void dayShown({ seconds, lines: ready }).catch(() => undefined);
  }, [screen, writing, timeUp, snap]);

  // --- 2 · Show Waggle your business -----------------------------------------------------------------

  const add = async (text: string) => {
    taps.current += 1;
    setNote(null);
    setAdding(true);
    const r = await addTyped(text).catch(() => ({ ok: false, reason: "failed" }) as const);
    if (!r.ok) setNote(REASON[r.reason]);
    await refresh();
    setAdding(false);
    return r.ok;
  };

  // --- Ask my AI, opened where it is
  const [aiOpen, setAiOpen] = useState(false);
  const [aiCopied, setAiCopied] = useState(false);
  const [aiText, setAiText] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [aiNote, setAiNote] = useState<typeof note>(null);
  useEffect(() => {
    // After the page is live: the server can't know what this tab remembers.
    const t = setTimeout(() => {
      let was: string | null = null;
      try {
        was = sessionStorage.getItem(AI_KEY);
      } catch {}
      if (!was) return;
      setAiOpen(true);
      setAiCopied(was === "copied");
    });
    return () => clearTimeout(t);
  }, []);
  const openAi = () => {
    setAiNote(null);
    setAiOpen(true);
    rememberAi(aiCopied ? "copied" : "open");
  };
  const closeAi = () => {
    setAiOpen(false);
    rememberAi(null);
  };
  /** Their AI's answer: one more thing on the list. */
  const addAnswer = async () => {
    taps.current += 1;
    setAiNote(null);
    setAiBusy(true);
    const r = await addAiAnswer(aiText).catch(() => ({ ok: false, reason: "failed" }) as const);
    await refresh();
    setAiBusy(false);
    if (!r.ok) return setAiNote(REASON[r.reason]);
    closeAi();
    setAiCopied(false);
    setAiText("");
  };

  /** What to tell them when it couldn't be added, or null. */
  const addPicked = async (kind: "photos" | "file", picked: File[]) => {
    taps.current += 1;
    const r = await uploadThing(kind, picked, (id, files) => {
      if (kind === "photos") {
        setPreviews((p) => ({ ...p, [id]: files.map((f) => URL.createObjectURL(f)) }));
      }
      void refresh();
    }).catch((): UploadResult => ({ ok: false, reason: "failed" }));
    await refresh();
    if (r.ok) return null;
    return r.reason === "type" || r.reason === "size"
      ? { text: kind === "photos" ? EXTRA_WORDS.badPhoto : EXTRA_WORDS.badFile }
      : REASON[r.reason];
  };
  /**
   * Files picked or dropped: photos together as one thing, every document as its own. One Waggle
   * can't read is named at once, and the rest still goes in.
   */
  const take = async (files: File[], unreadable: (name: string) => string) => {
    if (!files.length) return;
    const bad = files.find((f) => !fileTypeOf(f));
    setNote(bad ? { text: unreadable(bad.name) } : null);
    const photosIn = files.filter((f) => fileTypeOf(f)?.kind === "photos");
    const documents = files.filter((f) => fileTypeOf(f)?.kind === "file");
    const failed = photosIn.length ? [await addPicked("photos", photosIn)] : [];
    for (const d of documents) failed.push(await addPicked("file", [d]));
    const first = failed.find(Boolean);
    if (first && !bad) setNote(first);
  };
  // The previews' memory goes with the page.
  const kept = useRef(previews);
  useEffect(() => {
    kept.current = previews;
  }, [previews]);
  useEffect(
    () => () =>
      Object.values(kept.current)
        .flat()
        .forEach((u) => URL.revokeObjectURL(u)),
    [],
  );

  const remove = async (id: string) => {
    setRemoving(id);
    await change(id, () => removeThing(id));
    setRemoving(null);
  };

  // --- 3 · Getting to know {business} ------------------------------------------------------------------

  const showDay = () => {
    if (!hasDay(snap)) return learn();
    setNote(null);
    setEditing(null);
    setScreen("day");
  };
  const learn = () => {
    setNote(null);
    setEditing(null);
    startedAt.current = Date.now();
    counted.current = false;
    setTimeUp(false);
    setMode("ask");
    setRevealed(0);
    setAllOpen(false);
    setThreads({});
    setScreen("learn");
  };

  const { steps, more } = foundRows(snap.findings);
  useEffect(() => {
    if (screen !== "learn" || revealed >= steps) return;
    const t = setTimeout(() => setRevealed((n) => n + 1), REVEAL_MS);
    return () => clearTimeout(t);
  }, [screen, revealed, steps]);

  // Once everything is read and nothing disagrees, the day is planned while the findings show.
  const planning = useRef(false);
  const [planned, setPlanned] = useState(0);
  const somethingRead = snap.things.some((t) => t.state === "read");
  const canPlan =
    screen === "learn" &&
    !reading &&
    !snap.conflicts.length &&
    somethingRead &&
    !hasDay(snap) &&
    editing === null &&
    busy === null;
  useEffect(() => {
    if (!canPlan || planning.current) return;
    planning.current = true;
    void (async () => {
      const r = await startDay({ weekday: new Date().getDay() }).catch(
        () => ({ ok: false, reason: "failed" }) as const,
      );
      if (r.ok) setSnap(r.day);
      else if (r.reason === "reading" || r.reason === "conflict") {
        await wait(ASK_MS);
        await refresh();
      } else {
        setNote(
          r.reason === "thin" ? REASON.thin : r.reason === "limit" ? REASON.limit : REASON.failed,
        );
        setScreen("show");
      }
      planning.current = false;
      setPlanned((n) => n + 1);
    })();
  }, [canPlan, refresh, planned]);

  // "Opens by itself", never while something is being fixed.
  const allShown = revealed >= steps;
  const unread = snap.things.some((t) => t.state === "failed");
  const opens =
    screen === "learn" && hasDay(snap) && allShown && !allOpen && editing === null && busy === null;
  useEffect(() => {
    if (!opens) return;
    const linger = unread ? LINGER_UNREAD_MS : LINGER_MS + (more ? COUNT_MS : 0);
    const least = (startedAt.current ?? 0) + LEARN_MIN_MS - Date.now();
    const t = setTimeout(() => setScreen("day"), Math.max(linger, least));
    return () => clearTimeout(t);
  }, [opens, unread, more]);

  const fix = async (ref: string, value: string) => {
    if (await change(ref, () => fixFinding({ ref, value }))) setEditing(null);
  };

  // --- The screens ---------------------------------------------------------------------------------------

  const opened = lines.find((l) => l.id === openId);
  const pickPhotos = () => photos.current?.click();
  const pickFile = () => file.current?.click();
  return (
    <div
      className={cn(
        "mx-auto w-full",
        screen === "day"
          ? "max-w-[640px] lg:max-w-[1180px]"
          : screen === "show"
            ? "max-w-[1084px]"
            : "max-w-[640px]",
      )}
    >
      <input
        ref={photos}
        type="file"
        accept={PHOTO_ACCEPT}
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          void take([...(e.target.files ?? [])], () => EXTRA_WORDS.badPhoto);
          e.target.value = "";
        }}
      />
      <input
        ref={file}
        type="file"
        accept={FILE_ACCEPT}
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          void take([...(e.target.files ?? [])], () => EXTRA_WORDS.badFile);
          e.target.value = "";
        }}
      />
      {screen === "learn" ? (
        <LearnPart
          snap={snap}
          revealed={revealed}
          reading={reading}
          error={note?.text ?? null}
          busy={busy !== null}
          editing={editing}
          written={hasDay(snap)}
          open={allOpen}
          onOpen={() => setAllOpen(true)}
          onGo={() => setScreen("day")}
          onEdit={setEditing}
          onFix={(ref, value) => void fix(ref, value)}
          onPick={(key, factId) => void change(key, () => settle({ key, factId }))}
          onPhotos={pickPhotos}
          onFile={pickFile}
          onAi={() => {
            setScreen("show");
            openAi();
          }}
          onBack={() => setScreen("show")}
        />
      ) : screen === "message" && opened?.reply ? (
        <ChatPart
          line={opened}
          thread={threads[opened.id] ?? threadOf(opened)}
          others={lines
            .filter((l) => l.id !== opened.id && l.channel !== "post")
            .map((l) => l.question)}
          onThread={(t) => setThreads((all) => ({ ...all, [opened.id]: t }))}
          onBack={() => setScreen("day")}
        />
      ) : screen === "places" ? (
        <PlacesPart main={places} more={morePlaces} gate={gate} onBack={() => setScreen("day")} />
      ) : screen !== "show" && snap.day && hasDay(snap) ? (
        <DayPart
          day={snap.day}
          mode={mode}
          onMode={setMode}
          timeUp={timeUp}
          busy={busy}
          error={note?.text ?? null}
          scene={sceneOf(snap.things, { name: snap.name, kind: snap.kind })}
          threads={threads}
          onThread={(id, t) => setThreads((all) => ({ ...all, [id]: t }))}
          onOpen={(id) => {
            setOpenId(id);
            setScreen("message");
          }}
          onSend={(id) => {
            // Shown at once: it's only the preview.
            setSnap((s) =>
              s.day
                ? {
                    ...s,
                    day: {
                      ...s.day,
                      lines: s.day.lines.map((l) => (l.id === id ? { ...l, sent: true } : l)),
                    },
                  }
                : s,
            );
            void change(id, () => sendLine(id));
          }}
          onTell={(id, answer) => void change(id, () => teachLine({ id, answer }))}
          onSavePost={(id, c) => void change(id, () => savePost({ id, ...c }))}
          onReal={() => setScreen("places")}
          onBack={() => setScreen("show")}
        />
      ) : (
        <ShowPart
          things={snap.things}
          business={{ name: snap.name, kind: snap.kind }}
          previews={previews}
          error={note}
          adding={adding}
          removing={removing}
          canTalk={canTalk}
          onAdd={add}
          onPhotos={pickPhotos}
          onFile={pickFile}
          ai={{
            ...ai,
            open: aiOpen,
            text: aiText,
            copied: aiCopied,
            busy: aiBusy,
            error: aiNote,
            onOpen: openAi,
            onClose: closeAi,
            onText: setAiText,
            onCopied: () => {
              setAiCopied(true);
              rememberAi("copied");
            },
            onAdd: () => void addAnswer(),
          }}
          onFiles={(files) => void take(files, EXTRA_WORDS.badDrop)}
          onRemove={(id) => void remove(id)}
          onGo={showDay}
        />
      )}
      <span className="sr-only" role="status">
        {screen === "learn" && reading ? WORDS.reading : ""}
      </span>
    </div>
  );
}
