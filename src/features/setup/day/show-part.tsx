"use client";

import Link from "next/link";
import { FileText, Image as ImageIcon, Link2, MessageSquare, Sparkles, X } from "lucide-react";
import { useId, useState } from "react";
import { cn } from "cn";
import { PRIMARY, QUIET, SECONDARY } from "../setup-frame";
import {
  EXTRA_WORDS,
  FILE_TYPES,
  isBusy,
  PHOTO_TYPES,
  thingName,
  WORDS,
  WORDS_MAX,
  type ThingView,
} from "./day";
import { Note, Title, useMedia } from "./parts";
import { useSpeech } from "./speech";

// Screens 2 and 2a, "Show Waggle your business": one field (a link or words, typed or said), four
// ways to add (Photos, A file, Say it, Ask my AI), and the list of what's been shown, each read as
// soon as it's added. On a computer, files can be dropped anywhere on it.

export const PHOTO_ACCEPT = PHOTO_TYPES.join(",");
/** By ending too: browsers without Office don't know its types. Old ones get a plain answer. */
export const FILE_ACCEPT = [...FILE_TYPES, ".pdf", ".docx", ".xlsx", ".csv", ".doc", ".xls"].join(
  ",",
);

const ICON = {
  link: Link2,
  file: FileText,
  photos: ImageIcon,
  words: MessageSquare,
  ai: Sparkles,
} as const;

function Shown({
  thing,
  previews,
  onRemove,
  removing,
}: {
  thing: ThingView;
  /** The photos just picked, before their links come back. */
  previews: readonly string[];
  onRemove: () => void;
  removing: boolean;
}) {
  const Icon = ICON[thing.kind];
  const name = thingName(thing);
  const thumbs = thing.thumbs.length ? thing.thumbs : isBusy(thing) ? previews : [];
  return (
    <li className="border-line bg-surface flex min-h-[52px] items-center gap-3 rounded-xl border py-1.5 pr-1 pl-3.5">
      <Icon className="text-ink-2 size-[18px] shrink-0" strokeWidth={1.75} aria-hidden />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 py-1">
        <b className="line-clamp-3 text-[15px] font-semibold break-words">{name}</b>
        <span
          className={cn(
            "text-[13px]",
            thing.state === "read"
              ? "text-success font-semibold"
              : thing.state === "failed"
                ? "text-danger"
                : "text-ink-3",
          )}
        >
          {thing.state === "read"
            ? thing.kind === "words"
              ? WORDS.gotIt
              : WORDS.read
            : thing.state === "failed"
              ? EXTRA_WORDS.unread
              : WORDS.reading}
        </span>
        {thing.old && <span className="text-ink-2 text-[13px]">{EXTRA_WORDS.oldOffice}</span>}
        {thumbs.length > 0 && (
          <span className="mt-1 flex flex-wrap gap-1.5">
            {thumbs.map((src) => (
              // eslint-disable-next-line @next/next/no-img-element -- the owner's own photo
              <img key={src} src={src} alt="" className="h-10 w-14 rounded-lg object-cover" />
            ))}
          </span>
        )}
      </div>
      <button
        type="button"
        aria-label={`Remove ${name}`}
        disabled={removing}
        onClick={onRemove}
        className="text-ink-2 hover:text-ink inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-lg disabled:opacity-50"
      >
        <X className="size-[18px]" strokeWidth={2} aria-hidden />
      </button>
    </li>
  );
}

const PROBLEM = {
  blocked: EXTRA_WORDS.micBlocked,
  nothing: EXTRA_WORDS.notHeard,
  broken: EXTRA_WORDS.cantListen,
} as const;

/** The microphone is on. */
const Dot = () => (
  <span
    aria-hidden
    className="bg-danger mr-1.5 inline-block size-2 animate-pulse rounded-full motion-reduce:animate-none"
  />
);

export function ShowPart({
  things,
  previews,
  error,
  adding,
  removing,
  canTalk,
  onAdd,
  onPhotos,
  onFile,
  onAi,
  onFiles,
  onRemove,
  onGo,
}: {
  things: readonly ThingView[];
  previews: Readonly<Record<string, readonly string[]>>;
  error: { text: string; nudge?: boolean } | null;
  /** The typed thing is on its way. */
  adding: boolean;
  removing: string | null;
  /** False inside another app's browser, where the microphone never works. */
  canTalk: boolean;
  /** True once it's in: the field empties. */
  onAdd: (text: string) => Promise<boolean>;
  onPhotos: () => void;
  onFile: () => void;
  onAi: () => void;
  /** Dropped here (a computer). */
  onFiles: (files: File[]) => void;
  onRemove: (id: string) => void;
  onGo: () => void;
}) {
  const id = useId();
  const wide = useMedia("(min-width: 640px)");
  const [text, setText] = useState("");
  const [over, setOver] = useState(false);
  const speech = useSpeech(canTalk, (said) => setText(said.slice(0, WORDS_MAX)));
  const some = things.length > 0;
  const label = !some ? WORDS.firstField : wide ? WORDS.moreFieldWide : WORDS.moreField;
  const ready = things.some((t) => t.state === "read");
  const add = async () => {
    if (adding || !text.trim()) return;
    speech.cancel();
    if (await onAdd(text)) setText("");
  };
  const say = () => {
    if (speech.listening) speech.stop();
    else speech.start(text);
  };
  const listening = speech.supported && speech.listening;
  const ways = [
    { name: WORDS.photos, sub: WORDS.photosSub, pick: onPhotos, on: false },
    { name: WORDS.file, sub: WORDS.fileSub, pick: onFile, on: false },
    ...(speech.supported ? [{ name: WORDS.say, sub: WORDS.saySub, pick: say, on: listening }] : []),
    { name: WORDS.ai, sub: WORDS.aiSub, pick: onAi, on: false },
  ];
  const hasFiles = (e: React.DragEvent) => e.dataTransfer.types.includes("Files");
  return (
    <section
      className="flex flex-col gap-4"
      onDragOver={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        setOver(false);
        onFiles([...e.dataTransfer.files]);
      }}
    >
      <div className="flex flex-col gap-1.5">
        <Title wide>{WORDS.showTitle}</Title>
        <p className={cn("text-ink-2 text-[15px]", some && "hidden sm:block")}>{WORDS.showSub}</p>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
        className={cn(
          "focus-within:border-ink flex items-stretch gap-2 rounded-[14px] border py-0.5 pr-1 pl-3 transition-colors duration-150",
          some ? "min-h-[50px] sm:min-h-[74px]" : "min-h-[92px]",
          over
            ? "border-honey bg-honey-tint outline-honey outline-2 outline-offset-2 outline-dashed"
            : "border-line-strong bg-surface",
        )}
      >
        <label htmlFor={id} className="sr-only">
          {label}
        </label>
        <textarea
          id={id}
          rows={1}
          value={text}
          maxLength={WORDS_MAX}
          placeholder={label}
          onChange={(e) => {
            // Their own hand wins: nothing heard overwrites what they type.
            speech.cancel();
            setText(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void add();
            }
          }}
          className="text-ink placeholder:text-ink-3 field-sizing-content max-h-60 min-w-0 flex-1 resize-none bg-transparent py-2.5 text-[16px] outline-none"
        />
        <button
          type="submit"
          disabled={adding || !text.trim()}
          aria-busy={adding}
          className="text-ink inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center self-end rounded-lg px-3 text-sm font-semibold disabled:cursor-default disabled:opacity-50"
        >
          {WORDS.add}
        </button>
      </form>
      {error && <Note text={error.text} nudge={error.nudge} />}
      {speech.problem && !listening && <Note text={PROBLEM[speech.problem]} nudge />}

      {some ? (
        <div className="flex flex-wrap gap-2">
          {ways.map((w) => (
            <button
              key={w.name}
              type="button"
              aria-pressed={w.name === WORDS.say ? w.on : undefined}
              className={cn(SECONDARY, "cursor-pointer", w.on && "border-honey bg-honey-tint")}
              onClick={w.pick}
            >
              {w.on && <Dot />}
              {w.on ? EXTRA_WORDS.listening : w.name}
            </button>
          ))}
        </div>
      ) : (
        <>
          <p className="text-ink-3 text-center text-[13px]">{WORDS.orAdd}</p>
          <div
            className={cn(
              "grid grid-cols-2 gap-2.5",
              ways.length === 4 ? "sm:grid-cols-4" : "sm:grid-cols-3",
            )}
          >
            {ways.map((w, i) => (
              <button
                key={w.name}
                type="button"
                aria-pressed={w.name === WORDS.say ? w.on : undefined}
                onClick={w.pick}
                className={cn(
                  "border-line bg-surface hover:border-honey flex min-h-[88px] cursor-pointer flex-col items-start gap-1 rounded-[14px] border p-3 text-left transition-colors duration-150",
                  // Without Say it, the odd one fills its row on a phone.
                  ways.length === 3 && i === 2 && "col-span-2 sm:col-span-1",
                  w.on && "border-honey bg-honey-tint",
                )}
              >
                <b className="text-[15px] font-semibold">{w.name}</b>
                <span className="text-ink-2 text-[13px] leading-snug">
                  {w.on && <Dot />}
                  {w.on ? EXTRA_WORDS.listening : w.sub}
                </span>
              </button>
            ))}
          </div>
        </>
      )}
      <span role="status" className="sr-only">
        {listening ? EXTRA_WORDS.listening : ""}
      </span>

      {some && (
        <div className="flex flex-col gap-2">
          <h2 className="text-ink-3 text-[13px]">{WORDS.shown}</h2>
          <ul className="grid gap-2 sm:grid-cols-2" aria-live="polite">
            {things.map((t) => (
              <Shown
                key={t.id}
                thing={t}
                previews={previews[t.id] ?? []}
                removing={removing === t.id}
                onRemove={() => onRemove(t.id)}
              />
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
        {some && (
          <button
            type="button"
            className={`${PRIMARY} w-full sm:order-2 sm:w-[220px] sm:shrink-0`}
            disabled={!ready}
            onClick={() => {
              speech.cancel();
              onGo();
            }}
          >
            {WORDS.go}
          </button>
        )}
        <p className={cn("text-ink-3 text-[13px] sm:flex-1 sm:text-left", some && "text-center")}>
          {WORDS.keep}
        </p>
      </div>
      <Link href="/connect" className={`${QUIET} self-center`}>
        ← Connect
      </Link>
    </section>
  );
}
