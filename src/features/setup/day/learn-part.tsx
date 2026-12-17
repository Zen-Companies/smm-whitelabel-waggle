"use client";

import { useEffect, useState } from "react";
import { cn } from "cn";
import { BeeLoading } from "@/components/app/bee";
import { PRIMARY, QUIET, SECONDARY } from "../setup-frame";
import {
  EXTRA_WORDS,
  foundRows,
  knowTitle,
  thingName,
  WORDS,
  type Conflict,
  type DaySnapshot,
  type Finding,
} from "./day";
import { FoundMark, Note, Title, useMedia } from "./parts";

// Screen 3, "Getting to know {business}": what was really found, one by one; tap one to fix it. It
// stays on one screen however much was found (owner, 17 Dec): the first few, then "and 31 more",
// which opens the rest inside the same box.
// 3b: a thing that can't be read is named and the rest carries on. 3c: two things that disagree are
// asked about once, never picked. The day opens by itself (view.tsx).

function Fix({
  finding,
  saving,
  onSave,
  onCancel,
}: {
  finding: Finding;
  saving: boolean;
  onSave: (value: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(finding.value);
  return (
    <form
      className="flex flex-col gap-2 py-1"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(value);
      }}
    >
      <textarea
        autoFocus
        aria-label={finding.strong}
        rows={Math.min(8, Math.max(1, finding.value.split("\n").length))}
        value={value}
        maxLength={4000}
        onChange={(e) => setValue(e.target.value)}
        className="field"
      />
      <span className="flex gap-2">
        <button type="submit" className={PRIMARY} disabled={saving} aria-busy={saving}>
          {EXTRA_WORDS.save}
        </button>
        <button type="button" className={QUIET} onClick={onCancel}>
          {EXTRA_WORDS.cancel}
        </button>
      </span>
    </form>
  );
}

/** "and 31 more" counts up to it in this long. */
export const COUNT_MS = 1_200;

/** The number climbing, at the pace of somebody reading through them. */
function CountUp({ to }: { to: number }) {
  const still = useMedia("(prefers-reduced-motion: reduce)");
  const [n, setN] = useState(1);
  useEffect(() => {
    if (still || n >= to) return;
    const by = Math.max(1, Math.ceil(to / 24));
    const t = setTimeout(() => setN((x) => Math.min(to, x + by)), (COUNT_MS * by) / to);
    return () => clearTimeout(t);
  }, [n, to, still]);
  return (
    <>
      <span aria-hidden className="tabular-nums">
        {EXTRA_WORDS.andMore(still ? to : n)}
      </span>
      <span className="sr-only">{EXTRA_WORDS.andMore(to)}</span>
    </>
  );
}

const ROW = "flex min-h-11 w-full items-center gap-2.5 rounded-lg px-1.5 text-left text-[15px]";

function Ask({
  conflict,
  busy,
  onPick,
}: {
  conflict: Conflict;
  busy: boolean;
  onPick: (factId: string) => void;
}) {
  return (
    <div className="border-honey bg-surface flex flex-col gap-2.5 rounded-2xl border p-4">
      <div className="flex flex-col gap-0.5">
        <h2 className="text-[15px] font-semibold">
          {conflict.kind === "price" ? WORDS.whichPrice : EXTRA_WORDS.whichHours}
        </h2>
        {conflict.about && <p className="text-ink-2 text-[13px]">{conflict.about}</p>}
      </div>
      {conflict.options.map((o) => (
        <button
          key={o.factId}
          type="button"
          disabled={busy}
          onClick={() => onPick(o.factId)}
          className={`${SECONDARY} w-full py-2`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function LearnPart({
  snap,
  revealed,
  reading,
  error,
  busy,
  editing,
  written,
  open,
  onOpen,
  onGo,
  onEdit,
  onFix,
  onPick,
  onPhotos,
  onFile,
  onAi,
  onBack,
}: {
  snap: DaySnapshot;
  /** How many rows show so far. */
  revealed: number;
  /** Something is still being read. */
  reading: boolean;
  error: string | null;
  busy: boolean;
  editing: string | null;
  /** The day is planned: it opens in a moment. */
  written: boolean;
  /** All the findings show, in a box that scrolls; the day waits until they ask for it. */
  open: boolean;
  onOpen: () => void;
  onGo: () => void;
  onEdit: (ref: string | null) => void;
  onFix: (ref: string, value: string) => void;
  onPick: (key: string, factId: string) => void;
  onPhotos: () => void;
  onFile: () => void;
  onAi: () => void;
  onBack: () => void;
}) {
  const { first, more, steps } = foundRows(snap.findings);
  const shown = open ? snap.findings : first.slice(0, revealed);
  // Real steps, not a clock: each row that shows, then the day itself.
  const done = written && revealed >= steps ? 1 : steps ? 0.1 + 0.65 * (revealed / steps) : 0.1;
  const unread = snap.things.filter((t) => t.state === "failed");
  const some = snap.things.some((t) => t.state !== "failed");
  const ask = reading ? null : snap.conflicts[0];
  return (
    <section className="flex flex-col gap-4">
      {/* Flex: the bee's box only keeps its size as a flex child (QA, 17 Dec: it sat on the title). */}
      <span className="-mt-5 -mb-3 flex self-center">
        <BeeLoading />
      </span>
      <Title center>{knowTitle(snap.name)}</Title>
      {some && (
        <div className="card flex flex-col gap-1 rounded-2xl p-3">
          <ul
            className={cn(
              "flex flex-col gap-1",
              open && "max-h-[clamp(11rem,calc(100dvh-30rem),22rem)] overflow-y-auto",
            )}
            aria-live="polite"
          >
            {shown.map((f) => (
              <li key={f.ref} className="part-in">
                {editing === f.ref ? (
                  <Fix
                    finding={f}
                    saving={busy}
                    onSave={(v) => onFix(f.ref, v)}
                    onCancel={() => onEdit(null)}
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => onEdit(f.ref)}
                    className={cn(ROW, "hover:bg-subtle cursor-pointer py-1.5")}
                  >
                    <FoundMark found />
                    <span className="min-w-0 break-words">
                      <b className="font-semibold">{f.strong}</b>
                      {f.rest}
                    </span>
                  </button>
                )}
              </li>
            ))}
            {more > 0 && !open && revealed >= steps && (
              <li className="part-in">
                <button
                  type="button"
                  onClick={onOpen}
                  className={cn(ROW, "text-ink-2 hover:bg-subtle cursor-pointer font-semibold")}
                >
                  <FoundMark found />
                  <CountUp to={more} />
                </button>
              </li>
            )}
          </ul>
          {!ask && !(open && written) && (
            <div className="flex flex-col gap-1.5 pb-1">
              <p className={cn(ROW, "text-ink-2")}>
                <FoundMark found={false} />
                {reading ? WORDS.reading : WORDS.writingPost}
              </p>
              <span
                aria-hidden
                className="bg-subtle mx-1.5 block h-1.5 overflow-hidden rounded-full"
              >
                <span
                  className={cn(
                    "bg-honey block h-full origin-left rounded-full transition-transform ease-out motion-reduce:transition-none",
                    // The last stretch fills while the day is about to open.
                    done === 1 ? "duration-[2400ms]" : "duration-700",
                  )}
                  style={{ transform: `scaleX(${done})` }}
                />
              </span>
            </div>
          )}
        </div>
      )}
      {shown.length > 0 && <p className="text-ink-3 text-center text-sm">{WORDS.tapToFix}</p>}
      {open && written && !ask && editing === null && (
        <button type="button" className={`${PRIMARY} w-full`} disabled={busy} onClick={onGo}>
          {WORDS.go}
        </button>
      )}
      {ask && <Ask conflict={ask} busy={busy} onPick={(id) => onPick(ask.key, id)} />}
      {unread.map((t) => (
        <div
          key={t.id}
          className="border-line bg-surface flex flex-col gap-2.5 rounded-2xl border p-4 text-[15px]"
        >
          <p className="break-words">
            <b className="font-semibold">I couldn&apos;t read {thingName(t)}.</b>
            {some && ` ${WORDS.restFine}`}
            {t.old && ` ${EXTRA_WORDS.oldOffice}`}
          </p>
          <button
            type="button"
            className={`${SECONDARY} w-full`}
            onClick={
              { photos: onPhotos, file: onFile, ai: onAi, link: onBack, words: onBack }[t.kind]
            }
          >
            {
              {
                photos: EXTRA_WORDS.tryPhoto,
                file: WORDS.tryFile,
                ai: WORDS.ai,
                link: EXTRA_WORDS.tryLink,
                words: EXTRA_WORDS.back,
              }[t.kind]
            }
          </button>
        </div>
      ))}
      <Note text={error} />
      <button type="button" className={cn(QUIET, "self-center")} onClick={onBack}>
        {EXTRA_WORDS.back}
      </button>
    </section>
  );
}
