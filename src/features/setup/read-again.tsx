"use client";

import { useState, useTransition } from "react";
import { readAgainAction } from "./read-again-actions";
import type { ReadAgain } from "./reading";
import { PRIMARY } from "./setup-frame";

// Onboarding fix 6 (board "Fix 6", approved 4 Dec): under "Waggle already read this account's
// last 30 days", the owner may read it again (once every 30 days), or sees the date they can.
// Feedback in place, never a toast.

export function ReadAgainCard({ readAgain }: { readAgain: ReadAgain }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [started, setStarted] = useState(false);

  if (readAgain.kind === "wait") {
    return (
      <p className="text-ink-2 m-0 text-[14px]">
        You can read the last 30 days again on{" "}
        <b className="text-ink font-semibold">{readAgain.until}</b>.
      </p>
    );
  }
  return (
    <section
      aria-labelledby="read-again"
      className="border-honey-border bg-honey-tint flex flex-col gap-2 rounded-[18px] border p-4"
    >
      <h2 id="read-again" className="m-0 text-[15px] font-semibold">
        Want a fresh look?
      </h2>
      <p className="text-ink-2 m-0 text-[13.5px]">
        Waggle can read the last 30 days again. You can do this once every 30 days.
      </p>
      {started ? (
        <p className="m-0 text-[13.5px] font-semibold" role="status">
          Reading your last 30 days…
        </p>
      ) : (
        <button
          type="button"
          className={`${PRIMARY} self-start`}
          disabled={pending}
          onClick={() =>
            start(async () => {
              setError(null);
              const r = await readAgainAction().catch(() => ({
                error: "Waggle couldn’t start reading it. Try again.",
              }));
              if (r.error) setError(r.error);
              else setStarted(true);
            })
          }
        >
          {pending ? "Starting…" : "Read the last 30 days again"}
        </button>
      )}
      {error && (
        <p role="alert" className="text-danger m-0 text-[13.5px]">
          {error}
        </p>
      )}
    </section>
  );
}
