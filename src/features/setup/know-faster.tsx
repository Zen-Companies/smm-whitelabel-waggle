"use client";

import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { useEffect, useId, useState, useSyncExternalStore, useTransition } from "react";
import { cn } from "cn";
import { GoogleMapsCredit } from "@/components/app/google-maps-credit";
import { Sheet } from "@/components/app/sheet";
// Straight to the modules, not the knowledge-base barrel (it re-exports server-only code).
import type { KnowFasterView, PlaceCard } from "@/features/knowledge-base/know-faster-data";
import { todayLine } from "@/features/knowledge-base/listing-match";
import {
  addWebsiteAction,
  answerListingAction,
  noWebsiteAction,
  searchAgainAction,
} from "@/features/knowledge-base/listing-actions";
import { Combs } from "./combs";
import { PRIMARY, QUIET, SECONDARY } from "./setup-frame";

// Know the business faster (board RKnowFaster, approved 10 Dec), on the reading screen while
// Waggle reads: "Is this you?" (a centred box on a computer, a bottom sheet on a phone), Search
// again after Not me, "Have a website or link in bio?" when the page lists none and Google found
// nothing, and "What Waggle knows so far", which fills as each source is read. Answers happen in
// place (no toasts); the read keeps going whatever the owner does.
// Onboarding PA (owner, 11 Dec): the questions live on the reading screen only, every one has a
// Not now, and one open when the read finishes keeps the screen ("Your results are ready") until
// it's answered or put off; then the results.

/** "✓ Your results are ready", over a question that's still open once the read is done. */
function ReadyLine() {
  return (
    <p
      role="status"
      className="text-success inline-flex items-center gap-1.5 text-[13px] font-semibold"
    >
      <Check className="size-4" strokeWidth={2.4} aria-hidden />
      Your results are ready
    </p>
  );
}

/** Looks at the clock once after mount (the server can't know the owner's day). */
const afterMount = (onChange: () => void) => {
  const id = setTimeout(onChange, 0);
  return () => clearTimeout(id);
};

function ListingCard({
  card,
  picked,
  onPick,
}: {
  card: PlaceCard;
  /** In a pick list: whether this one is chosen. */
  picked?: boolean;
  onPick?: () => void;
}) {
  // Today's hours in the owner's own time zone (the browser's); none on the server.
  const weekday = useSyncExternalStore(
    afterMount,
    () => new Date().getDay(),
    () => null,
  );
  const today = weekday === null ? null : todayLine(card.hours, weekday);
  const body = (
    <>
      <span className="flex items-start justify-between gap-3">
        <b className="text-[15.5px] font-semibold">{card.name}</b>
        <GoogleMapsCredit className="pt-0.5" />
      </span>
      {card.kind && <span className="text-ink-2 text-[13px]">{card.kind}</span>}
      {card.address && <span className="text-[13.5px]">{card.address}</span>}
      {(today || card.phone) && (
        <span className="text-ink-2 text-[13px]">
          {[today, card.phone].filter(Boolean).join(" · ")}
        </span>
      )}
    </>
  );
  const box = "border-line bg-page flex w-full flex-col gap-1 rounded-2xl border p-3.5 text-left";
  if (!onPick) return <div className={box}>{body}</div>;
  return (
    <button
      type="button"
      role="radio"
      aria-checked={picked}
      onClick={onPick}
      className={cn(
        box,
        "min-h-11",
        picked ? "border-honey ring-honey ring-1" : "hover:border-honey",
      )}
    >
      {body}
    </button>
  );
}

function IsThisYou({
  view,
  ready,
  onClose,
  onHold,
}: {
  view: KnowFasterView;
  /** The read is done: the results wait for this answer. */
  ready: boolean;
  /** Answered, Not now or closed: the box goes. */
  onClose: () => void;
  /** Keep this box open (Search again) while the page reloads without the question. */
  onHold: (hold: boolean) => void;
}) {
  const router = useRouter();
  const titleId = useId();
  const cards = view.ask?.cards ?? [];
  const pick = cards.length > 1;
  const [chosen, setChosen] = useState(cards[0]?.placeId ?? null);
  const [step, setStep] = useState<"ask" | "again" | "missed">("ask");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState(view.searchAgain?.name ?? "");
  const [city, setCity] = useState(view.searchAgain?.city ?? "");
  const chosenCard = cards.find((c) => c.placeId === chosen) ?? cards[0];

  const yes = () =>
    start(async () => {
      setError(null);
      if (!chosen) return;
      const r = await answerListingAction({ answer: "yes", placeId: chosen }).catch(() => null);
      if (!r?.ok) return setError(r && !r.ok ? r.error : "Couldn't save. Try again.");
      onClose();
      router.refresh();
    });
  const notMe = () =>
    start(async () => {
      setError(null);
      const r = await answerListingAction({ answer: pick ? "none_of_these" : "not_me" }).catch(
        () => null,
      );
      if (!r?.ok) return setError(r && !r.ok ? r.error : "Couldn't save. Try again.");
      if (view.searchAgain) {
        onHold(true);
        setStep("again");
      } else {
        onClose();
        router.refresh();
      }
    });
  const notOnGoogle = () =>
    start(async () => {
      await answerListingAction({ answer: "not_on_google" }).catch(() => null);
      onClose();
      router.refresh();
    });
  const search = () =>
    start(async () => {
      setError(null);
      const r = await searchAgainAction({ name, city }).catch(() => null);
      if (!r?.ok) return setError(r && !r.ok ? r.error : "Couldn't search. Try again.");
      if (r.found) {
        // The new card comes with the page and opens its own box.
        onHold(false);
        router.refresh();
      } else setStep("missed");
    });

  if (step === "again") {
    return (
      <Sheet labelledBy={titleId} onClose={onClose}>
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            search();
          }}
        >
          <div className="flex flex-col gap-1 pr-8">
            {ready && <ReadyLine />}
            <h2 id={titleId} className="font-display text-[20px] leading-tight font-semibold">
              Search Google again
            </h2>
            <p className="text-ink-2 text-[13.5px]">
              Change the name or city if it&apos;s listed another way.
            </p>
          </div>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Business name
            <input
              className="field"
              value={name}
              maxLength={120}
              required
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            City
            <input
              className="field"
              value={city}
              maxLength={80}
              onChange={(e) => setCity(e.target.value)}
            />
          </label>
          {error && (
            <p role="alert" className="text-danger text-sm">
              {error}
            </p>
          )}
          <div className="flex flex-col-reverse gap-1 sm:flex-row sm:items-center sm:justify-end sm:gap-2">
            <button
              type="button"
              className={cn(QUIET, "justify-center")}
              onClick={onClose}
              disabled={pending}
            >
              Not now
            </button>
            <button
              type="button"
              className={cn(QUIET, "justify-center")}
              onClick={notOnGoogle}
              disabled={pending}
            >
              I&apos;m not on Google
            </button>
            <button type="submit" className={PRIMARY} disabled={pending || !name.trim()}>
              {pending ? "Searching…" : "Search"}
            </button>
          </div>
        </form>
      </Sheet>
    );
  }

  if (step === "missed") {
    return (
      <Sheet labelledBy={titleId} onClose={onClose}>
        <div className="flex flex-col gap-3">
          <h2 id={titleId} className="font-display pr-8 text-[20px] leading-tight font-semibold">
            Not found on Google
          </h2>
          <p className="text-ink-2 text-[13.5px]">
            That&apos;s fine. Waggle keeps reading your page and messages.
          </p>
          <button
            type="button"
            className={PRIMARY}
            onClick={() => {
              onClose();
              router.refresh();
            }}
          >
            Close
          </button>
        </div>
      </Sheet>
    );
  }

  if (!chosenCard) return null;
  return (
    <Sheet labelledBy={titleId} onClose={onClose}>
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-0.5 pr-8">
          {ready && <ReadyLine />}
          <span className="text-ink-2 text-[12.5px] font-semibold">Found on Google Maps</span>
          <h2 id={titleId} className="font-display text-[20px] leading-tight font-semibold">
            Is this you?
          </h2>
          {pick && <p className="text-ink-2 text-[13.5px]">Pick yours.</p>}
        </div>
        {pick ? (
          <div role="radiogroup" aria-labelledby={titleId} className="flex flex-col gap-2">
            {cards.map((c) => (
              <ListingCard
                key={c.placeId}
                card={c}
                picked={c.placeId === chosen}
                onPick={() => setChosen(c.placeId)}
              />
            ))}
          </div>
        ) : (
          <ListingCard card={chosenCard} />
        )}
        <p className="text-ink-2 text-[13px]">
          If it&apos;s you, Waggle adds your {chosenCard.adds} to{" "}
          <b className="text-ink">Business info</b>, to check. Nothing is used in a reply until you
          check it.
        </p>
        {error && (
          <p role="alert" className="text-danger text-sm">
            {error}
          </p>
        )}
        {/* Phone: Yes full width on top; computer: one row, Yes on the right. */}
        <div className="flex flex-col gap-1 sm:flex-row-reverse sm:items-center sm:justify-start sm:gap-2">
          <button type="button" className={PRIMARY} onClick={yes} disabled={pending}>
            {pending ? "Saving…" : "Yes, that’s me"}
          </button>
          <button
            type="button"
            className={cn(SECONDARY, "max-sm:border-0 max-sm:bg-transparent max-sm:font-medium")}
            onClick={notMe}
            disabled={pending}
          >
            {pick ? "None of these" : "Not me"}
          </button>
          <button
            type="button"
            className={cn(QUIET, "justify-center")}
            onClick={onClose}
            disabled={pending}
          >
            Not now
          </button>
        </div>
        {!ready && (
          <p className="text-ink-3 text-center text-[12.5px] sm:text-left">
            The read keeps going while you choose.
          </p>
        )}
      </div>
    </Sheet>
  );
}

function WebsiteQuestion({
  pageWord,
  onDone,
}: {
  pageWord: string;
  /** Answered or Not now: the question goes (also once the read is done). */
  onDone: () => void;
}) {
  const router = useRouter();
  const inputId = useId();
  const [url, setUrl] = useState("");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const read = () =>
    start(async () => {
      setError(null);
      const r = await addWebsiteAction({ url }).catch(() => null);
      if (!r?.ok) return setError(r && !r.ok ? r.error : "Couldn't save. Try again.");
      onDone();
      router.refresh();
    });
  const none = () =>
    start(async () => {
      await noWebsiteAction().catch(() => null);
      onDone();
      router.refresh();
    });
  return (
    <form
      aria-labelledby={`${inputId}-title`}
      className="border-line bg-surface flex flex-col gap-2.5 rounded-2xl border p-4"
      onSubmit={(e) => {
        e.preventDefault();
        read();
      }}
    >
      <div className="flex flex-col gap-1">
        <h2 id={`${inputId}-title`} className="text-[15px] font-semibold">
          Have a website or link in bio?
        </h2>
        <p className="text-ink-2 text-[13.5px]">
          Your {pageWord} doesn&apos;t list one. If your prices are somewhere online, Waggle can
          read them while it reads your messages.
        </p>
      </div>
      <label htmlFor={inputId} className="text-sm font-medium">
        Website or link in bio
      </label>
      <input
        id={inputId}
        className="field"
        inputMode="url"
        autoComplete="url"
        placeholder="linktr.ee/yourname"
        value={url}
        maxLength={500}
        onChange={(e) => setUrl(e.target.value)}
        aria-invalid={error ? true : undefined}
      />
      {error && (
        <p role="alert" className="text-danger text-sm">
          {error}
        </p>
      )}
      <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
        <button type="submit" className={PRIMARY} disabled={pending || !url.trim()}>
          {pending ? "Saving…" : "Read it"}
        </button>
        <button
          type="button"
          className={cn(QUIET, "justify-center")}
          onClick={none}
          disabled={pending}
        >
          I don&apos;t have one
        </button>
        <button
          type="button"
          className={cn(QUIET, "justify-center")}
          onClick={onDone}
          disabled={pending}
        >
          Not now
        </button>
      </div>
    </form>
  );
}

function KnowsSoFar({ view, ready }: { view: KnowFasterView; ready: boolean }) {
  const titleId = useId();
  return (
    <section
      aria-labelledby={titleId}
      className="border-line bg-surface flex flex-col gap-3 rounded-2xl border p-4"
    >
      <h2 id={titleId} className="text-[15px] font-semibold">
        What Waggle knows so far
      </h2>
      {view.noListingLine && (
        <p className="text-ink-2 text-[13.5px]">
          No Google listing. That&apos;s normal when you sell online.
        </p>
      )}
      <ul className="flex flex-col gap-2.5" aria-live="polite">
        {view.rows.map((r) => (
          <li key={r.source} className="part-in flex items-start gap-2.5">
            <span className="pt-0.5">
              <Combs on={1} of={1} size={14} />
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              {r.where && <span className="text-ink-2 text-[12.5px]">{r.where}</span>}
              <b className="text-[14px] font-semibold">{r.what}</b>
              <span className="text-ink-2 text-[12.5px]">
                {r.label}
                {r.source === "google_listing" && (
                  <>
                    {" · "}
                    <GoogleMapsCredit />
                  </>
                )}
              </span>
            </span>
            <span className="text-honey-text shrink-0 text-[12.5px] font-semibold">
              {r.toCheck} to check
            </span>
          </li>
        ))}
        {view.skippedSocial && (
          <li className="text-ink-3 pl-6 text-[12.5px]">
            {view.skippedSocial} links: skipped (other socials)
          </li>
        )}
        {view.readingWebsite && (
          <li className="text-ink-2 flex items-center gap-2.5 text-[13.5px]">
            <Combs on={0} of={1} size={14} />
            Reading {view.readingWebsite}…
          </li>
        )}
        {!ready && (
          <li className="text-ink-2 flex items-center gap-2.5 text-[13.5px]">
            <Combs on={0} of={1} size={14} />
            Reading your messages…
          </li>
        )}
      </ul>
      {view.rows.length > 0 && (
        <p className="text-ink-2 border-line border-t pt-2.5 text-[13px]">
          All of it waits in <b className="text-ink">Business info</b>, to check. Waggle won&apos;t
          use any of it in a reply until you check it.
        </p>
      )}
    </section>
  );
}

/** The reading screen's part under the number tiles. Nothing while there's nothing to show. */
export function KnowFasterPart({
  view,
  ready = false,
  onOpen,
}: {
  view: KnowFasterView | null | undefined;
  /** The read is done and the screen waits for an open question ("Your results are ready"). */
  ready?: boolean;
  /** Whether a question is showing, for the results gate (resultsGate). */
  onOpen?: (open: boolean) => void;
}) {
  const [closed, setClosed] = useState<string | null>(null);
  // After Not me the page no longer asks, but the box stays for Search again.
  const [held, setHeld] = useState<{ key: string; view: KnowFasterView } | null>(null);
  // The website question answered or put off (Not now): gone for this visit.
  const [websiteDone, setWebsiteDone] = useState(false);
  // A new card (after Search again) opens the box again.
  const askKey = view?.ask?.cards.map((c) => c.placeId).join(",") ?? null;
  const box = held ?? (view?.ask && askKey && askKey !== closed ? { key: askKey, view } : null);
  const website = !!view?.askWebsite && !websiteDone;
  const open = !!box || website;
  useEffect(() => {
    onOpen?.(open);
  }, [open, onOpen]);
  // Off the reading screen: no question is open any more.
  useEffect(() => () => onOpen?.(false), [onOpen]);
  if (!view) return null;
  const showKnows = view.rows.length > 0 || !!view.readingWebsite || view.noListingLine;
  return (
    <>
      {box && (
        <IsThisYou
          key={box.key}
          view={box.view}
          ready={ready}
          onHold={(hold) => setHeld(hold ? box : null)}
          onClose={() => {
            setHeld(null);
            setClosed(box.key);
          }}
        />
      )}
      {website && <WebsiteQuestion pageWord={view.pageWord} onDone={() => setWebsiteDone(true)} />}
      {showKnows && <KnowsSoFar view={view} ready={ready} />}
    </>
  );
}
