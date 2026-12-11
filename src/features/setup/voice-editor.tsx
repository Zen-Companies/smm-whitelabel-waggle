"use client";

import { useState, useTransition } from "react";
import { saveVoice } from "./ai-actions";
import { PRIMARY } from "./setup-frame";

// Your voice on Teach Waggle → Business info: how Waggle's replies should sound (tone and 3–5
// example replies). Style only: Waggle never takes a fact from it. Saved in place, no toasts.

type Example = { question: string; reply: string };

const INPUT =
  "border-line-strong bg-surface w-full rounded-xl border px-3 py-2 text-[14px] focus:outline-2 focus:outline-[var(--honey)]";

export function VoiceEditor({
  initial,
}: {
  initial: { tone: string; examples: Example[] } | null;
}) {
  const [saved, setSaved] = useState(initial);
  const [editing, setEditing] = useState(false);
  const [tone, setTone] = useState(initial?.tone ?? "");
  const [examples, setExamples] = useState<Example[]>(
    initial?.examples.length
      ? initial.examples
      : [0, 1, 2].map(() => ({ question: "", reply: "" })),
  );
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const save = () =>
    start(async () => {
      const clean = examples.filter((e) => e.question.trim() && e.reply.trim());
      const r = await saveVoice({ tone, examples: clean });
      if (r.error) setNote({ ok: false, text: r.error });
      else {
        setSaved({ tone, examples: clean });
        setEditing(false);
        setNote({ ok: true, text: "Saved. New replies follow it." });
      }
    });

  return (
    <section className="card flex flex-col gap-2 px-5 py-4" aria-labelledby="voice-heading">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="voice-heading" className="section-title">
          Your voice
        </h2>
        {!editing && (
          <button type="button" className="action-link" onClick={() => setEditing(true)}>
            {saved ? "Edit voice →" : "Add your voice →"}
          </button>
        )}
      </div>
      {!editing &&
        (saved ? (
          <>
            <p className="text-[14.5px]">{saved.tone}</p>
            <ul className="flex flex-col gap-1 text-[13.5px]">
              {saved.examples.map((e) => (
                <li key={e.question} className="text-ink-2">
                  “{e.question}” → <span className="text-ink">{e.reply}</span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="text-ink-2 text-[14px]">
            How your replies should sound: your tone and a few example replies. Waggle copies the
            style, never the facts.
          </p>
        ))}
      {editing && (
        <div className="flex flex-col gap-2">
          <label className="flex flex-col gap-1 text-[12.5px] font-semibold">
            How you write to customers
            <textarea
              className={INPUT}
              rows={2}
              maxLength={400}
              value={tone}
              placeholder="Warm, short, one emoji at most, signs off “See you soon!”"
              onChange={(e) => setTone(e.target.value)}
            />
          </label>
          <span className="text-[12.5px] font-semibold">3 to 5 example replies</span>
          {examples.map((e, i) => (
            <div key={i} className="flex flex-col gap-1 sm:flex-row">
              <input
                className={INPUT}
                aria-label={`Example ${i + 1}: customer's question`}
                placeholder="A customer asks…"
                value={e.question}
                maxLength={200}
                onChange={(ev) =>
                  setExamples(
                    examples.map((x, j) => (j === i ? { ...x, question: ev.target.value } : x)),
                  )
                }
              />
              <input
                className={INPUT}
                aria-label={`Example ${i + 1}: your reply`}
                placeholder="You reply…"
                value={e.reply}
                maxLength={400}
                onChange={(ev) =>
                  setExamples(
                    examples.map((x, j) => (j === i ? { ...x, reply: ev.target.value } : x)),
                  )
                }
              />
            </div>
          ))}
          {examples.length < 5 && (
            <button
              type="button"
              className="text-ink-2 hover:text-ink self-start text-[13px] font-semibold"
              onClick={() => setExamples([...examples, { question: "", reply: "" }])}
            >
              + Add an example
            </button>
          )}
          <div className="flex gap-3">
            <button type="button" onClick={save} disabled={pending} className={PRIMARY}>
              {pending ? "Saving…" : "Save voice"}
            </button>
            <button
              type="button"
              className="text-ink-2 hover:text-ink text-sm font-medium"
              onClick={() => setEditing(false)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
      {note && (
        <p className={note.ok ? "text-success text-[13px]" : "text-danger text-[13px]"}>
          {note.text}
        </p>
      )}
    </section>
  );
}
