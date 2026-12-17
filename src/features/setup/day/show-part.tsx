"use client";

import Link from "next/link";
import { X } from "lucide-react";
import { useId, useState } from "react";
import { cn } from "cn";
import { PRIMARY, QUIET, SECONDARY } from "../setup-frame";
import { AskAiRow, type AskAi } from "./ai-part";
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
import { sceneOf } from "./place";
import { PlaceArt, ThingIcon } from "./place-art";
import { useSpeech } from "./speech";

// Screens 2 and 2a, "Show Waggle your business": one field (a link or words, typed or said), Ask my
// AI on its own row, three more ways to add (Photos, A file, Say it), and the list of what's been shown, each read as
// soon as it's added. On a computer, files can be dropped anywhere on it. Beside them (above, on a
// phone) is the little place that becomes theirs (place.ts, place-art.tsx).

export const PHOTO_ACCEPT = PHOTO_TYPES.join(",");
/** By ending too: browsers without Office don't know its types. Old ones get a plain answer. */
export const FILE_ACCEPT = [...FILE_TYPES, ".pdf", ".docx", ".xlsx", ".csv", ".doc", ".xls"].join(
  ",",
);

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
  const name = thingName(thing);
  const thumbs = thing.thumbs.length ? thing.thumbs : isBusy(thing) ? previews : [];
  return (
    <li className="border-line flex min-h-[54px] items-center gap-3 border-t py-1">
      <ThingIcon kind={thing.kind} size={26} />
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
  business,
  previews,
  error,
  adding,
  removing,
  canTalk,
  onAdd,
  onPhotos,
  onFile,
  ai,
  onFiles,
  onRemove,
  onGo,
}: {
  things: readonly ThingView[];
  /** What Waggle read about it: the name on the sign, and which place it is. */
  business: { name: string | null; kind: string | null };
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
  /** "Ask my AI", opened where it is. */
  ai: AskAi;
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
  const aiDone = things.some((t) => t.kind === "ai" && t.state !== "failed");
  // Small while there's a list, or while the AI's steps need the room.
  const small = some || (ai.open && wide);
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
    {
      icon: "photos" as const,
      name: WORDS.photos,
      sub: WORDS.photosSub,
      pick: onPhotos,
      on: false,
    },
    { icon: "file" as const, name: WORDS.file, sub: WORDS.fileSub, pick: onFile, on: false },
    ...(speech.supported
      ? [{ icon: "words" as const, name: WORDS.say, sub: WORDS.saySub, pick: say, on: listening }]
      : []),
    // Its own row until an answer is in; then one more small button.
    ...(aiDone
      ? [{ icon: "ai" as const, name: WORDS.ai, sub: WORDS.aiSub, pick: ai.onOpen, on: ai.open }]
      : []),
  ];
  const hasFiles = (e: React.DragEvent) => e.dataTransfer.types.includes("Files");
  return (
    <section
      className="mx-auto grid max-w-[640px] gap-x-13 gap-y-3 lg:max-w-none lg:grid-cols-[minmax(0,500px)_minmax(0,1fr)] lg:items-center"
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
      {/* A long list scrolls past it on a computer. */}
      <div className={cn("min-w-0", things.length > 5 && "lg:sticky lg:top-10 lg:self-start")}>
        <PlaceArt scene={sceneOf(things, business)} />
      </div>
      <div className="flex min-w-0 flex-col gap-3.5">
        <div className="flex flex-col gap-1.5">
          <Title wide>{WORDS.showTitle}</Title>
          {/* The AI's steps need the room (board RDayAskAi). */}
          {!(ai.open && wide) && (
            <p className={cn("text-ink-2 text-[15px]", some && "hidden sm:block")}>
              {WORDS.showSub}
            </p>
          )}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
          className={cn(
            "focus-within:border-ink flex items-center gap-2 rounded-2xl border py-1 pr-[5px] pl-3.5 transition-colors duration-150",
            some ? "min-h-[54px]" : "min-h-[62px]",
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
            className={cn(
              "inline-flex min-h-11 min-w-[62px] shrink-0 cursor-pointer items-center justify-center self-end rounded-xl px-3 text-sm font-semibold disabled:cursor-default",
              // Honey while it's the one thing to do; after that, "Show me my day" is.
              !text.trim() ? "text-ink-3" : some ? "text-ink" : "bg-honey text-ink",
              !some && "mb-1",
            )}
          >
            {WORDS.add}
          </button>
        </form>
        {error && <Note text={error.text} nudge={error.nudge} />}
        {speech.problem && !listening && <Note text={PROBLEM[speech.problem]} nudge />}

        <AskAiRow ai={ai} done={aiDone} />

        {!some && <p className="text-ink-3 text-center text-[13px]">{WORDS.orAdd}</p>}
        {small ? (
          <div
            className={cn(
              "grid gap-2 sm:flex",
              { 2: "grid-cols-2", 3: "grid-cols-3", 4: "grid-cols-4" }[ways.length],
            )}
          >
            {ways.map((w) => (
              <button
                key={w.name}
                type="button"
                aria-pressed={w.icon === "words" ? w.on : undefined}
                aria-expanded={w.icon === "ai" ? w.on : undefined}
                onClick={w.pick}
                className={cn(
                  "flex min-h-16 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border px-0.5 py-2 text-[13px] font-semibold transition-colors duration-150 sm:min-h-11 sm:flex-row sm:gap-2 sm:py-0 sm:pr-3.5 sm:pl-2.5 sm:text-sm",
                  w.on
                    ? "border-honey bg-honey-tint"
                    : "border-line-strong bg-surface hover:border-honey",
                )}
              >
                <ThingIcon kind={w.icon} size={24} />
                <span>
                  {w.icon === "words" && w.on && <Dot />}
                  {w.icon === "words" && w.on ? EXTRA_WORDS.listening : w.name}
                </span>
              </button>
            ))}
          </div>
        ) : (
          <div className={cn("grid gap-2.5", ways.length === 3 ? "grid-cols-3" : "grid-cols-2")}>
            {ways.map((w) => (
              <button
                key={w.name}
                type="button"
                aria-pressed={w.icon === "words" ? w.on : undefined}
                onClick={w.pick}
                className={cn(
                  "flex min-h-16 cursor-pointer flex-col items-start gap-1.5 rounded-[14px] px-1.5 py-2 text-left transition-colors duration-150",
                  w.on ? "bg-honey-tint" : "hover:bg-subtle",
                )}
              >
                <ThingIcon kind={w.icon} size={40} />
                <b className="text-[15px] font-semibold">{w.name}</b>
                <span className="text-ink-2 text-[13px] leading-snug">
                  {w.on && <Dot />}
                  {w.on ? EXTRA_WORDS.listening : w.sub}
                </span>
              </button>
            ))}
          </div>
        )}
        <span role="status" className="sr-only">
          {listening ? EXTRA_WORDS.listening : ""}
        </span>

        {some && (
          <div className="flex flex-col gap-2">
            <h2 className="text-ink-3 text-[13px]">{WORDS.shown}</h2>
            <ul aria-live="polite">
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

        {some && (
          <button
            type="button"
            // One honey button at a time: while the AI's steps are open, theirs is.
            className={cn(ai.open ? SECONDARY : PRIMARY, "w-full")}
            disabled={!ready}
            onClick={() => {
              speech.cancel();
              onGo();
            }}
          >
            {WORDS.go}
          </button>
        )}
        {!(ai.open && wide) && <p className="text-ink-3 text-[13px]">{WORDS.keep}</p>}
        <Link href="/connect" className={`${QUIET} self-center lg:self-start`}>
          ← Connect
        </Link>
      </div>
    </section>
  );
}
