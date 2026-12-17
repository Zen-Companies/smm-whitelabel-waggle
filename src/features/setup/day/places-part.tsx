"use client";

import { useState, type ReactNode } from "react";
import { TrustBand } from "../onboarding-steps";
import { QUIET, SECONDARY } from "../setup-frame";
import { dayConnectTapped, emailDay } from "./actions";
import { EXTRA_WORDS, WORDS } from "./day";
import { Note, Title } from "./parts";

// Screen 7, "Put Waggle on your real messages": Connect's own rows (drawn on the server, like on
// Connect), none picked for them; each goes on to that platform's "Before you connect". Email me my
// day sends it to their own login address.

export function PlacesPart({
  main,
  more,
  gate,
  onBack,
}: {
  main: ReactNode;
  /** Behind "Show more places"; null when there are none. */
  more: ReactNode;
  /** Inside Instagram's or Facebook's own browser: Connect's card about it. */
  gate: ReactNode;
  onBack: () => void;
}) {
  const [all, setAll] = useState(false);
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const email = async () => {
    setSending(true);
    setError(null);
    const r = await emailDay().catch(() => null);
    setSending(false);
    if (r?.ok) setSentTo(r.email);
    else setError(r?.reason === "limit" ? EXTRA_WORDS.emailLimit : EXTRA_WORDS.failed);
  };
  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Title>{WORDS.placesTitle}</Title>
        <p className="text-ink-2 text-[15px]">{WORDS.places}</p>
      </div>
      {gate}
      <div
        className="flex flex-col gap-2.5"
        onClickCapture={(e) => {
          const row = (e.target as HTMLElement).closest<HTMLElement>("[data-place]");
          if (row?.dataset.place) void dayConnectTapped(row.dataset.place).catch(() => undefined);
        }}
      >
        {main}
        {all && more}
      </div>
      {more && (
        <button
          type="button"
          aria-expanded={all}
          onClick={() => setAll((v) => !v)}
          className="action-link inline-flex min-h-11 cursor-pointer items-center self-start text-sm"
        >
          {all ? "Show fewer places" : "Show more places"}
        </button>
      )}
      <TrustBand>
        <b className="font-semibold">{WORDS.trust}</b> {WORDS.saved}
      </TrustBand>
      {sentTo ? (
        <p role="status" className="text-success text-center text-sm font-medium">
          {EXTRA_WORDS.emailed(sentTo)}
        </p>
      ) : (
        <button
          type="button"
          className={`${SECONDARY} w-full`}
          disabled={sending}
          aria-busy={sending}
          onClick={() => void email()}
        >
          {sending ? "Sending…" : WORDS.email}
        </button>
      )}
      <Note text={error} />
      <button type="button" className={`${QUIET} self-center`} onClick={onBack}>
        {WORDS.backToDay}
      </button>
    </section>
  );
}
