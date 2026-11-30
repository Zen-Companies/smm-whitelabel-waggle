"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { CopyButton } from "@/components/app/copy-button";
import { pasteSetup } from "./ai-actions";
import { PRIMARY, ScreenTitle } from "./setup-frame";

// Board "Set up with your AI", fallback (approved 30 Nov): "Can't connect your AI?". Copy a
// prompt into any AI (free ChatGPT included), paste its answer; Waggle reads it without an AI
// call, then the same review screen.

export function AiPaste({ prompt, max }: { prompt: string; max: number }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const read = () =>
    start(async () => {
      setError(null);
      const r = await pasteSetup({ text });
      if (r.error) setError(r.error);
      else router.push("/setup?screen=ai-review");
    });
  return (
    <section className="flex flex-col gap-4">
      <ScreenTitle
        title="Can't connect your AI?"
        sub="Works with any AI, free ChatGPT included. Waggle reads the answer itself, then you check it."
      />
      <div className="card flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-[17px] font-semibold">1 · Copy this into any AI</h2>
          <CopyButton text={prompt} label="Copy prompt" />
        </div>
        <pre className="bg-subtle text-ink-2 max-h-48 overflow-auto rounded-xl p-3 text-[12.5px] whitespace-pre-wrap">
          {prompt}
        </pre>
      </div>
      <div className="card flex flex-col gap-3 p-4">
        <label htmlFor="paste" className="font-display text-[17px] font-semibold">
          2 · Paste your AI&apos;s answer here
        </label>
        <textarea
          id="paste"
          rows={10}
          maxLength={max}
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="border-line-strong bg-surface w-full rounded-xl border px-3 py-2 font-mono text-[13px]"
        />
        {error && <p className="text-danger text-[13px]">{error}</p>}
        <button
          type="button"
          onClick={read}
          disabled={pending || !text.trim()}
          className={`${PRIMARY} self-start`}
        >
          {pending ? "Reading…" : "Read it · Check next"}
        </button>
      </div>
      <p className="text-ink-2 text-[13.5px]">
        <Link href="/setup?screen=ai" className="link-inline">
          Connect your AI instead
        </Link>
      </p>
    </section>
  );
}
