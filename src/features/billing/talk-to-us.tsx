"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Check } from "lucide-react";
import { cn } from "cn";
import { sendBusinessRequest } from "./business-request-actions";
import { LOCATIONS, REACH_BY, thanksTitle } from "./business-request";

// Walter's 8a "Talk to us" (combined onboarding, approved 5 Dec): a short form for many locations
// or a big team. Send swaps it for the thanks in place (no toast, no new page); they stay on Free.

const PRIMARY =
  "bg-honey hover:bg-honey-hover inline-flex min-h-12 w-full items-center justify-center rounded-xl px-4 text-[15px] font-semibold text-[#17140F] disabled:opacity-60";

function Chips<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-[13.5px] font-semibold">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={value === o.value}
            onClick={() => onChange(o.value)}
            className={cn(
              "min-h-10 rounded-full border px-3.5 text-[13.5px] font-semibold",
              value === o.value
                ? "bg-ink border-ink text-surface"
                : "border-line-strong bg-surface hover:border-honey",
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export function TalkToUs({
  businessName,
  firstName,
  backHref,
  soloHref,
  homeHref,
}: {
  businessName: string;
  firstName: string | null;
  backHref: string;
  /** Start on Solo while you wait: the checkout. */
  soloHref: string;
  /** Back to Waggle after the thanks. */
  homeHref: string;
}) {
  const [name, setName] = useState(businessName);
  const [locations, setLocations] = useState<(typeof LOCATIONS)[number]["value"]>("2-5");
  const [reachBy, setReachBy] = useState<(typeof REACH_BY)[number]["value"]>("email");
  const [note, setNote] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="mx-auto flex w-full max-w-[520px] flex-col gap-4">
      <Link href={backHref} className="text-ink-2 hover:text-ink self-start text-sm font-medium">
        ← Back to plans
      </Link>
      {sent ? (
        <div role="status" className="flex flex-col items-center gap-3 py-6 text-center">
          <span className="bg-success text-surface inline-flex size-12 items-center justify-center rounded-full">
            <Check className="size-6" strokeWidth={3} aria-hidden />
          </span>
          <h1 className="font-display text-[24px] leading-tight font-semibold">
            {thanksTitle(firstName)}
          </h1>
          <p className="text-ink-2 text-[14.5px]">
            We&apos;ll email you to set up a quick call. Your Free account keeps working in the
            meantime.
          </p>
          <Link href={homeHref} className={cn(PRIMARY, "no-underline")}>
            Back to Waggle
          </Link>
        </div>
      ) : (
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              setError(null);
              const r = await sendBusinessRequest({
                businessName: name,
                locations,
                reachBy,
                note,
              }).catch(() => ({ error: "Couldn’t send. Try again." }));
              if ("error" in r) setError(r.error);
              else setSent(true);
            });
          }}
        >
          <div className="flex flex-col gap-1">
            <span className="font-display text-honey-text text-[12.5px] font-bold tracking-[0.1em] uppercase">
              Business
            </span>
            <h1 className="font-display text-[24px] leading-tight font-semibold">
              Tell us about your business
            </h1>
            <p className="text-ink-2 text-[14px]">
              For many locations or a big team. A real person gets back to you.
            </p>
          </div>
          <label className="flex flex-col gap-1.5">
            <span className="text-[13.5px] font-semibold">Business name</span>
            <input
              className="field"
              value={name}
              maxLength={120}
              required
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <Chips
            label="How many locations?"
            options={LOCATIONS}
            value={locations}
            onChange={setLocations}
          />
          <Chips
            label="Best way to reach you"
            options={REACH_BY}
            value={reachBy}
            onChange={setReachBy}
          />
          <label className="flex flex-col gap-1.5">
            <span className="text-[13.5px] font-semibold">
              Anything we should know? <span className="text-ink-3 font-normal">Optional</span>
            </span>
            <textarea
              className="field"
              rows={3}
              maxLength={1000}
              placeholder="e.g. 3 salons, one team answering"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          {error && (
            <p role="alert" className="text-danger text-sm">
              {error}
            </p>
          )}
          <button type="submit" className={PRIMARY} disabled={pending}>
            {pending ? "Sending…" : "Send"}
          </button>
          <Link
            href={soloHref}
            className="text-ink-2 hover:text-ink self-center text-sm font-medium underline"
          >
            Start on Solo while you wait
          </Link>
        </form>
      )}
    </div>
  );
}
