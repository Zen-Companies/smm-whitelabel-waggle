"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Check } from "lucide-react";
import { cn } from "cn";
import { PlatformMark } from "@/components/app/platform-mark";
import { checkoutPageHref } from "@/features/billing/client";
import { AddPlatformSheet } from "./add-platform-sheet";
import {
  FACT_PLACEHOLDER,
  FACT_QUESTION,
  otherPlaces,
  type FactAsk,
  addPlaceHref,
} from "./first-post";
import { BUSINESS_KINDS } from "./starter";

// The first post's pieces (quiet accounts, part 2, board approved 4 Dec): the post as the platform
// shows it, "Where it goes", Worker Bee's missing-fact card and the bottom bar.

export const CHIP =
  "border-line-strong bg-surface text-ink hover:border-ink inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-left text-sm font-semibold disabled:opacity-60";
export const OUTLINE =
  "border-line-strong bg-surface text-ink hover:border-ink inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border px-3.5 text-sm font-semibold disabled:opacity-60";

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("") || "W";

export interface PreviewMedia {
  src: string;
  type: "image" | "video";
}

/** The post as the platform shows it: name, "Just now", the text, the photo. */
export function PostPreview({
  name,
  platform,
  when,
  text,
  media,
  editor,
}: {
  name: string;
  platform: string;
  when: string;
  text: string;
  media: PreviewMedia | null;
  /** In place of the text while ✎ Edit is open. */
  editor?: ReactNode;
}) {
  return (
    <article className="card flex flex-col gap-2.5 p-3.5" aria-label="Your post">
      <div className="flex items-center gap-2.5">
        <span
          aria-hidden
          className="bg-honey-tint text-honey-text inline-flex size-9 shrink-0 items-center justify-center rounded-full text-[13px] font-bold"
        >
          {initials(name)}
        </span>
        <span className="flex min-w-0 flex-col leading-tight">
          <b className="truncate text-[14px] font-semibold">{name || "Your business"}</b>
          <span className="text-ink-3 text-[12px]">
            {platform} · {when} · <span aria-label="Public">🌐</span>
          </span>
        </span>
      </div>
      {editor ?? <p className="text-[14px] leading-relaxed whitespace-pre-line">{text}</p>}
      {media &&
        (media.type === "video" ? (
          <video
            src={media.src}
            className="bg-subtle max-h-[320px] w-full rounded-xl object-cover"
            controls
            muted
            playsInline
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element -- an uploaded or page photo
          <img
            src={media.src}
            alt=""
            className="bg-subtle max-h-[320px] w-full rounded-xl object-cover"
          />
        ))}
      <div className="border-line text-ink-3 flex justify-around border-t pt-2 text-[12.5px] font-semibold">
        <span>👍 Like</span>
        <span>💬 Comment</span>
        <span>↗ Share</span>
      </div>
    </article>
  );
}

/** "Where it goes": the connected platform checked; the others "+ Add" to the plan page. */
export function WhereItGoes({
  destinations,
  connected,
  noCard,
  connectAction,
}: {
  destinations: { id: string; platform: string; label: string; username: string | null }[];
  connected: string[];
  /**
   * Without a card "+ Add" opens a pop-up with Start my free month (owner, 7 Dec: it went to the
   * plan page, out of the post); with one it connects the platform and comes back here.
   */
  noCard: boolean;
  /** The accounts feature's connect action (passed from the server page). */
  connectAction?: (formData: FormData) => Promise<void>;
}) {
  const others = otherPlaces(connected);
  const [adding, setAdding] = useState<{ platform: string; label: string } | null>(null);
  const add = (o: { platform: string; label: string }, className: string, children: ReactNode) =>
    noCard || !connectAction ? (
      noCard ? (
        <button
          key={o.platform}
          type="button"
          aria-label={`Add ${o.label}`}
          onClick={() => setAdding(o)}
          className={cn(className, "cursor-pointer")}
        >
          {children}
        </button>
      ) : (
        <Link key={o.platform} href={addPlaceHref(o.platform, noCard)} className={className}>
          {children}
        </Link>
      )
    ) : (
      <form key={o.platform} action={connectAction} className="contents">
        <input type="hidden" name="platform" value={o.platform} />
        <input type="hidden" name="back" value="/setup/first-post" />
        <button
          type="submit"
          aria-label={`Add ${o.label}`}
          className={cn(className, "cursor-pointer")}
        >
          {children}
        </button>
      </form>
    );
  return (
    <section className="flex flex-col gap-2" aria-label="Where it goes">
      <h2 className="text-[14px] font-semibold">Where it goes</h2>
      <ul className="flex flex-col gap-2">
        {destinations.map((d) => (
          <li
            key={d.id}
            className="border-ink bg-surface flex min-h-12 items-center gap-2.5 rounded-xl border px-3"
          >
            <PlatformMark platform={d.platform} size={22} />
            <b className="text-[14px] font-semibold">{d.label}</b>
            {d.username && (
              <span className="text-ink-3 min-w-0 truncate text-[12.5px]">@{d.username}</span>
            )}
            <span
              className="bg-success text-surface ml-auto inline-flex size-5 shrink-0 items-center justify-center rounded-full"
              aria-label="Goes here"
            >
              <Check className="size-3.5" strokeWidth={3} aria-hidden />
            </span>
          </li>
        ))}
        {others.map((o) => (
          <li key={o.platform} className="hidden sm:block">
            {add(
              o,
              "border-line text-ink-2 hover:border-ink flex min-h-12 w-full items-center gap-2.5 rounded-xl border border-dashed px-3 text-left no-underline",
              <>
                <span className="opacity-70">
                  <PlatformMark platform={o.platform} size={22} />
                </span>
                <span className="text-[14px]">{o.label}</span>
                <span className="text-ink ml-auto text-[13px] font-semibold">+ Add</span>
              </>,
            )}
          </li>
        ))}
      </ul>
      {/* Phone: the others as a row of small "+ Add" chips (the board's phone frame). */}
      {others.length > 0 && (
        <div className="flex flex-wrap gap-1.5 sm:hidden">
          {others.map((o) =>
            add(
              o,
              "border-line-strong text-ink inline-flex min-h-11 items-center gap-1.5 rounded-full border border-dashed px-2.5 text-[13px] font-semibold no-underline",
              <>
                <PlatformMark platform={o.platform} size={16} />+ Add
              </>,
            ),
          )}
        </div>
      )}
      {adding && (
        <AddPlatformSheet
          platform={adding.platform}
          label={adding.label}
          mode="post"
          // After the card: back to this post (kept in the browser), where "+ Add" now connects.
          startHref={checkoutPageHref({
            plan: "solo",
            interval: "month",
            returnTo: `/setup/first-post?connect=${encodeURIComponent(adding.platform)}&`,
            cancelPath: "/setup/first-post",
            from: "engagement",
          })}
          onClose={() => setAdding(null)}
        />
      )}
    </section>
  );
}

/** Worker Bee asks the one fact this post needs, with Skip. */
export function FactCard({
  ask,
  value,
  onValue,
  kind,
  kindWords,
  onKind,
  onKindWords,
  onSkip,
  saving,
  error,
}: {
  ask: FactAsk;
  value: string;
  onValue: (v: string) => void;
  kind: string | null;
  kindWords: string;
  onKind: (k: string) => void;
  onKindWords: (w: string) => void;
  onSkip: () => void;
  saving: boolean;
  error: string | null;
}) {
  return (
    <section
      aria-label="Worker Bee"
      className="border-honey-border bg-honey-tint part-in flex flex-col gap-2.5 rounded-[18px] border p-3.5"
    >
      <div className="flex items-center gap-2">
        <span aria-hidden>🐝</span>
        <label htmlFor="first-post-fact" className="min-w-[160px] flex-1 text-[14px] font-semibold">
          {FACT_QUESTION[ask]}
        </label>
        <button
          type="button"
          disabled={saving}
          onClick={onSkip}
          className="text-ink-2 hover:text-ink min-h-11 px-1 text-[13px] font-medium underline disabled:opacity-60"
        >
          Skip
        </button>
      </div>
      {ask === "kind" ? (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-2" role="group" aria-label={FACT_QUESTION.kind}>
            {BUSINESS_KINDS.map((k) => (
              <button
                key={k.key}
                type="button"
                aria-pressed={kind === k.key}
                disabled={saving}
                onClick={() => onKind(k.key)}
                className={cn(CHIP, kind === k.key && "border-ink")}
              >
                {k.label}
              </button>
            ))}
          </div>
          {kind === "other" && (
            <input
              id="first-post-fact"
              value={kindWords}
              maxLength={60}
              onChange={(e) => onKindWords(e.target.value)}
              placeholder="What kind, in a few words?"
              className="border-line bg-surface min-h-11 rounded-xl border px-3 text-[14px]"
            />
          )}
        </div>
      ) : (
        <input
          id="first-post-fact"
          value={value}
          maxLength={ask === "name" ? 80 : 200}
          disabled={saving}
          onChange={(e) => onValue(e.target.value)}
          placeholder={FACT_PLACEHOLDER[ask]}
          autoComplete={ask === "place" ? "street-address" : "organization"}
          className="border-line bg-surface min-h-11 rounded-xl border px-3 text-[14px]"
        />
      )}
      {error && (
        <p role="alert" className="text-danger text-[13px]">
          {error}
        </p>
      )}
    </section>
  );
}

/** The bottom bar: ← Back on the left, the rest on the right; sticks to the bottom on a phone. */
export function FlowFooter({ back, children }: { back?: ReactNode; children: ReactNode }) {
  return (
    // Stuck to the bottom on every screen (owner's feedback 4 Dec): Post now never needs a scroll.
    <div className="border-line bg-page sticky bottom-0 z-10 -mx-4 mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 border-t px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))]">
      {back && <span className="mr-auto">{back}</span>}
      {/* HIG pass (7 Dec): with no Back beside it, the main button is full width on a phone,
          like every other onboarding screen; on the right from 640px up. */}
      <div
        className={
          back
            ? "contents"
            : "ml-auto flex w-full flex-wrap justify-end gap-2 *:flex-1 sm:w-auto sm:*:flex-none"
        }
      >
        {children}
      </div>
    </div>
  );
}

/** "← Back" on top of the page, like the plan page's (owner's feedback 4 Dec: one place for it). */
export const TOP_BACK =
  "text-ink-2 hover:text-ink inline-flex min-h-11 items-center self-start text-sm font-medium no-underline";

/** A problem said in place, with its fix (design.md §5). */
export function ProblemBox({ children }: { children: ReactNode }) {
  return (
    <div
      role="alert"
      className="border-danger/30 bg-danger-soft text-ink flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border px-3 py-2.5 text-[13.5px]"
    >
      {children}
    </div>
  );
}
