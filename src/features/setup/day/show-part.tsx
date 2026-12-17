"use client";

import Link from "next/link";
import { FileText, Image as ImageIcon, Link2, MessageSquare, X } from "lucide-react";
import { useId, useState, useSyncExternalStore } from "react";
import { cn } from "cn";
import { PRIMARY, QUIET, SECONDARY } from "../setup-frame";
import {
  EXTRA_WORDS,
  isBusy,
  PDF_TYPE,
  thingName,
  WORDS,
  WORDS_MAX,
  type ThingView,
} from "./day";
import { Note, Title } from "./parts";

// Screens 2 and 2a, "Show Waggle your business": one field (a link or words), Photos and A file,
// and the list of what's been shown, each read as soon as it's added.

const ICON = { link: Link2, file: FileText, photos: ImageIcon, words: MessageSquare } as const;

const WIDE = "(min-width: 640px)";
const useWide = () =>
  useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(WIDE);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia(WIDE).matches,
    () => false,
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
  const Icon = ICON[thing.kind];
  const name = thingName(thing);
  const thumbs = thing.thumbs.length ? thing.thumbs : isBusy(thing) ? previews : [];
  return (
    <li className="border-line bg-surface flex items-start gap-3 rounded-xl border py-2 pr-1 pl-3.5">
      <Icon className="text-ink-2 mt-3 size-[18px] shrink-0" strokeWidth={1.75} aria-hidden />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 py-1.5">
        <b className="text-[15px] font-semibold break-words">{name}</b>
        <span
          className={cn(
            "text-[13px]",
            thing.state === "read"
              ? "text-success"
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

export function ShowPart({
  things,
  previews,
  error,
  adding,
  removing,
  onAdd,
  onPhotos,
  onFile,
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
  /** True once it's in: the field empties. */
  onAdd: (text: string) => Promise<boolean>;
  onPhotos: () => void;
  onFile: () => void;
  /** Dropped on the field (a computer). */
  onFiles: (files: File[]) => void;
  onRemove: (id: string) => void;
  onGo: () => void;
}) {
  const id = useId();
  const wide = useWide();
  const [text, setText] = useState("");
  const [over, setOver] = useState(false);
  const some = things.length > 0;
  const label = !some ? WORDS.firstField : wide ? WORDS.moreFieldWide : WORDS.moreField;
  const ready = things.some((t) => t.state === "read");
  const add = async () => {
    if (adding || !text.trim()) return;
    if (await onAdd(text)) setText("");
  };
  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Title>{WORDS.showTitle}</Title>
        <p className="text-ink-2 text-[15px]">{WORDS.showSub}</p>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          onFiles([...(e.dataTransfer.files ?? [])]);
        }}
        className={cn(
          "bg-surface focus-within:border-ink flex items-end gap-2 rounded-xl border py-1 pr-1 pl-3",
          over ? "border-honey bg-honey-tint" : "border-line-strong",
        )}
      >
        <label htmlFor={id} className="sr-only">
          {label}
        </label>
        <textarea
          id={id}
          rows={some ? 1 : 2}
          value={text}
          maxLength={WORDS_MAX}
          placeholder={label}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void add();
            }
          }}
          className="text-ink placeholder:text-ink-3 min-w-0 flex-1 resize-none bg-transparent py-2.5 text-[16px] outline-none sm:text-[15px]"
        />
        <button
          type="submit"
          disabled={adding || !text.trim()}
          aria-busy={adding}
          className="text-ink inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg px-3 text-sm font-semibold disabled:cursor-default disabled:opacity-50"
        >
          {WORDS.add}
        </button>
      </form>
      {error && <Note text={error.text} nudge={error.nudge} />}

      {some ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={SECONDARY} onClick={onPhotos}>
            {WORDS.photos}
          </button>
          <button type="button" className={SECONDARY} onClick={onFile}>
            {WORDS.file}
          </button>
        </div>
      ) : (
        <>
          <p className="text-ink-3 text-center text-sm">{WORDS.orAdd}</p>
          <div className="grid grid-cols-2 gap-2.5">
            {(
              [
                [WORDS.photos, WORDS.photosSub, onPhotos],
                [WORDS.file, EXTRA_WORDS.fileSub, onFile],
              ] as const
            ).map(([name, sub, pick]) => (
              <button
                key={name}
                type="button"
                onClick={pick}
                className="border-line bg-surface hover:border-honey flex min-h-[76px] cursor-pointer flex-col items-start gap-0.5 rounded-xl border p-3.5 text-left transition-colors duration-150"
              >
                <b className="text-[15px] font-semibold">{name}</b>
                <span className="text-ink-2 text-[13px]">{sub}</span>
              </button>
            ))}
          </div>
        </>
      )}

      {some && (
        <div className="flex flex-col gap-2">
          <h2 className="text-ink-2 text-[13px] font-semibold">{WORDS.shown}</h2>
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

      <div className="flex flex-col gap-2 sm:flex-row-reverse sm:items-center sm:justify-between">
        {some && (
          <button
            type="button"
            className={`${PRIMARY} w-full sm:w-auto sm:px-8`}
            disabled={!ready}
            onClick={onGo}
          >
            {WORDS.go}
          </button>
        )}
        <p className="text-ink-3 text-[13px]">{WORDS.keep}</p>
      </div>
      <Link href="/connect" className={`${QUIET} self-center`}>
        ← Connect
      </Link>
    </section>
  );
}

export const PHOTO_ACCEPT = "image/jpeg,image/png,image/webp";
export const FILE_ACCEPT = PDF_TYPE;
