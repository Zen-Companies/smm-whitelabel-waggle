"use client";

import { useState } from "react";
import { cn } from "cn";
import { BeeLoading } from "@/components/app/bee";
import { PRIMARY, QUIET, SECONDARY } from "../setup-frame";
import {
  EXTRA_WORDS,
  knowTitle,
  thingName,
  WORDS,
  type Conflict,
  type DaySnapshot,
  type Finding,
} from "./day";
import { FoundMark, Note, Title } from "./parts";

// Screen 3, "Getting to know {business}": what was really found, one by one; tap one to fix it.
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
  onEdit,
  onFix,
  onPick,
  onPhotos,
  onFile,
  onAi,
  onBack,
}: {
  snap: DaySnapshot;
  /** How many findings show so far. */
  revealed: number;
  /** Something is still being read. */
  reading: boolean;
  error: string | null;
  busy: boolean;
  editing: string | null;
  onEdit: (ref: string | null) => void;
  onFix: (ref: string, value: string) => void;
  onPick: (key: string, factId: string) => void;
  onPhotos: () => void;
  onFile: () => void;
  onAi: () => void;
  onBack: () => void;
}) {
  const shown = snap.findings.slice(0, revealed);
  const unread = snap.things.filter((t) => t.state === "failed");
  const some = snap.things.some((t) => t.state !== "failed");
  const ask = reading ? null : snap.conflicts[0];
  return (
    <section className="flex flex-col gap-4">
      {/* Flex: the bee's box only keeps its size as a flex child (QA, 17 Dec: it sat on the title). */}
      <span className="flex self-center">
        <BeeLoading />
      </span>
      <Title center>{knowTitle(snap.name)}</Title>
      {some && (
        <ul className="card flex flex-col gap-1 rounded-2xl p-3" aria-live="polite">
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
                  className="hover:bg-subtle flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-lg px-1.5 text-left text-[15px]"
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
          {!ask && (
            <li className="text-ink-2 flex min-h-11 items-center gap-2.5 px-1.5 text-[15px]">
              <FoundMark found={false} />
              {reading ? WORDS.reading : WORDS.writingPost}
            </li>
          )}
        </ul>
      )}
      {shown.length > 0 && <p className="text-ink-3 text-center text-sm">{WORDS.tapToFix}</p>}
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
