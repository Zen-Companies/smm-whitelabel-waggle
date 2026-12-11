"use client";

import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { AI_CARD_UNDO_MS, aiCardHideCookieStrings } from "./ai-card-hide";

// "Set up with your AI" on Teach Waggle → Business info (board RAiCard, approved 10 Dec), the
// way in with QUIET_PATH_ENABLED. Three additions to the 9 Dec card: ✕ hides it for a day (Undo in
// its place for a few seconds, no confirm, no toast), the marks sit inside Use my AI, and a quiet
// line opens "Can't connect your AI?" (copy a prompt into any AI) without connecting.

type State = "card" | "undo" | "gone";

export function AiTeachCard({
  action,
  cookieName,
  marks,
}: {
  action: (formData: FormData) => Promise<void>;
  cookieName: string;
  /** The ChatGPT / Claude / Grok marks (AiMarks small), drawn on the server. */
  marks: React.ReactNode;
}) {
  const [state, setState] = useState<State>("card");
  const cookie = aiCardHideCookieStrings(cookieName);

  useEffect(() => {
    if (state !== "undo") return;
    const timer = setTimeout(() => setState("gone"), AI_CARD_UNDO_MS);
    return () => clearTimeout(timer);
  }, [state]);

  if (state === "gone") return null;
  if (state === "undo") {
    return (
      <p className="bg-honey-tint flex min-h-11 items-center gap-2 rounded-md py-1 pr-1 pl-3 text-[14px]">
        <span role="status" className="text-ink-2 min-w-0 flex-1">
          Card hidden.
        </span>
        <button
          type="button"
          className="action-link min-h-11 px-3"
          onClick={() => {
            document.cookie = cookie.show;
            setState("card");
          }}
        >
          Undo
        </button>
      </p>
    );
  }
  return (
    <form action={action} className="card relative flex flex-wrap items-center justify-between gap-3 p-4 pr-12">
      <input type="hidden" name="from" value="teach" />
      <input type="hidden" name="way" value="ai" />
      <button
        type="button"
        aria-label="Hide for a day"
        title="Hide for a day"
        className="text-ink-3 hover:bg-subtle hover:text-ink absolute top-1 right-1 inline-flex size-11 items-center justify-center rounded-xl"
        onClick={() => {
          document.cookie = cookie.hide;
          setState("undo");
        }}
      >
        <X className="size-4" aria-hidden />
      </button>
      <div className="flex min-w-[200px] flex-1 flex-col gap-1.5">
        <h2 className="font-display text-[17px] font-semibold">Set up with your AI</h2>
        <p className="text-ink-2 text-[14px]">
          ChatGPT, Claude or Grok already knows your business and how you write. It answers the
          questions your customers actually asked, in your voice. About 3 minutes.
        </p>
        <p className="text-ink-2 text-[13.5px]">
          Don&apos;t want to connect?{" "}
          <button type="submit" name="then" value="paste" className="link-inline">
            Copy a prompt into any AI instead.
          </button>
        </p>
      </div>
      <button
        type="submit"
        className="border-line-strong bg-surface hover:bg-subtle inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border px-4 text-sm font-semibold"
      >
        Use my AI
        {marks}
      </button>
    </form>
  );
}
