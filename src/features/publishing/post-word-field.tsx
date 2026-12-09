"use client";

import { useState } from "react";
import { Switch } from "@/components/app/switch";
// The client-safe part of automations (its barrel re-exports server-only code).
import { POST_WORD_LINE, postWordMessage, suggestPostWord } from "@/features/automations/client";

// Automations round 2, part C (board P1, approved 9 Dec): under the caption, "Comment a word to
// get the details by DM", off by default (decision 2). The word is suggested from the caption and
// the message written from it until the owner changes them; Edit opens the message in place. The
// automation is made for this post once it's live on Instagram or Facebook.

export interface PostWordStart {
  on: boolean;
  word: string;
  message: string;
}

export function PostWordField({
  caption,
  start,
  disabled,
  error,
}: {
  caption: string;
  /** A post opened again with its word, or the next-post word chosen in setup. */
  start: PostWordStart | null;
  disabled?: boolean;
  error?: React.ReactNode;
}) {
  const [on, setOn] = useState(start?.on ?? false);
  // Null: follows the caption until the owner types their own.
  const [word, setWord] = useState<string | null>(start?.word ?? null);
  const [message, setMessage] = useState<string | null>(start?.message ?? null);
  const [editing, setEditing] = useState(false);
  const shownWord = word ?? suggestPostWord(caption);
  const shownMessage = message ?? postWordMessage(caption);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <span id="post-word-label" className="text-sm font-medium">
          Comment a word to get the details by DM
        </span>
        <Switch
          type="button"
          on={on}
          label="Comment a word to get the details by DM"
          disabled={disabled}
          onClick={() => setOn((v) => !v)}
        />
      </div>
      {on && (
        <div className="border-line flex flex-col gap-2 rounded-xl border px-3 py-2.5">
          <input type="hidden" name="postWordOn" value="yes" />
          <input type="hidden" name="postWordMessage" value={shownMessage} />
          <label className="flex items-center gap-2 text-sm">
            <span className="text-ink-2">Word:</span>
            <input
              name="postWord"
              value={shownWord}
              maxLength={30}
              autoCapitalize="characters"
              onChange={(e) => setWord(e.target.value.toUpperCase().replace(/\s+/g, ""))}
              className="field h-9 w-40 font-semibold tracking-wide uppercase"
              aria-describedby="post-word-label"
            />
          </label>
          {editing ? (
            <span className="flex flex-col gap-1.5">
              <label className="sr-only" htmlFor="post-word-message">
                The message they get
              </label>
              <textarea
                id="post-word-message"
                rows={3}
                maxLength={900}
                value={shownMessage}
                onChange={(e) => setMessage(e.target.value)}
                className="field py-2 text-sm"
              />
              <button
                type="button"
                className="action-link self-start text-[13px]"
                onClick={() => setEditing(false)}
              >
                Done
              </button>
            </span>
          ) : (
            <p className="bg-subtle text-ink-2 rounded-lg px-2.5 py-1.5 text-[13.5px]">
              &ldquo;{shownMessage}&rdquo;
            </p>
          )}
          <p className="meta">
            {POST_WORD_LINE} ·{" "}
            <button
              type="button"
              className="action-link text-[13px]"
              onClick={() => setEditing((v) => !v)}
            >
              Edit
            </button>
          </p>
          {error}
        </div>
      )}
    </div>
  );
}
