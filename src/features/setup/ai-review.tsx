"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { cn } from "cn";
import { confirmAiSetup, editSetupItem, removeSetupItem } from "./ai-actions";
import { PRIMARY, ScreenTitle } from "./setup-frame";

// Board "Set up with your AI", screen 6 (approved 30 Nov): "From Claude: check these". One
// "Looks right" for everything, with each price called out (its own tick before Looks right
// works), Edit on every item, and the voice card (tone and example replies, editable). Nothing is
// used for replies before Looks right. No toasts: errors and saves are said in place.

export interface ReviewItemView {
  id: string;
  kind: "business" | "offer" | "answer" | "voice";
  label: string;
  title: string;
  content: string;
  price: string | null;
  examples: { question: string; reply: string }[] | null;
}

const INPUT =
  "border-line-strong bg-surface w-full rounded-xl border px-3 py-2 text-[14px] focus:outline-2 focus:outline-[var(--honey)]";
const QUIET_BTN = "text-ink-2 hover:text-ink min-h-9 px-1 text-[13px] font-semibold";

function ItemEditor({
  item,
  onDone,
}: {
  item: ReviewItemView;
  onDone: (next: ReviewItemView | null) => void;
}) {
  const [title, setTitle] = useState(item.title);
  const [content, setContent] = useState(item.content);
  const [price, setPrice] = useState(item.price ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const save = () =>
    start(async () => {
      const r = await editSetupItem({
        id: item.id,
        ...(item.kind === "business" ? {} : { title }),
        ...(item.kind === "offer" ? { price } : { content }),
      });
      if (r.error) setError(r.error);
      else
        onDone({
          ...item,
          title,
          content,
          price: item.kind === "offer" ? price || null : item.price,
        });
    });
  const remove = () =>
    start(async () => {
      const r = await removeSetupItem({ id: item.id });
      if (r.error) setError(r.error);
      else onDone(null);
    });
  return (
    <div className="flex flex-col gap-2 py-2">
      {item.kind !== "business" && (
        <label className="flex flex-col gap-1 text-[12.5px] font-semibold">
          {item.kind === "offer" ? "Item" : "Question"}
          <input
            className={INPUT}
            value={title}
            maxLength={200}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
      )}
      {item.kind === "offer" ? (
        <label className="flex flex-col gap-1 text-[12.5px] font-semibold">
          Price (leave empty if there&apos;s none)
          <input
            className={INPUT}
            value={price}
            maxLength={60}
            onChange={(e) => setPrice(e.target.value)}
          />
        </label>
      ) : (
        <label className="flex flex-col gap-1 text-[12.5px] font-semibold">
          {item.kind === "business" ? item.label : "Answer"}
          <textarea
            className={INPUT}
            rows={item.kind === "answer" ? 3 : 2}
            value={content}
            maxLength={2000}
            onChange={(e) => setContent(e.target.value)}
          />
        </label>
      )}
      {error && <p className="text-danger text-[13px]">{error}</p>}
      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={save} disabled={pending} className={`${PRIMARY} min-h-9`}>
          {pending ? "Saving…" : "Save"}
        </button>
        <button type="button" onClick={() => onDone(item)} className={QUIET_BTN}>
          Cancel
        </button>
        <button
          type="button"
          onClick={remove}
          disabled={pending}
          className={cn(QUIET_BTN, "text-danger ml-auto")}
        >
          Remove
        </button>
      </div>
    </div>
  );
}

function Row({
  item,
  ticked,
  onTick,
  onChange,
}: {
  item: ReviewItemView;
  ticked: boolean;
  onTick: (on: boolean) => void;
  onChange: (next: ReviewItemView | null) => void;
}) {
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <li>
        <ItemEditor
          item={item}
          onDone={(next) => {
            setEditing(false);
            onChange(next);
          }}
        />
      </li>
    );
  }
  const isPrice = item.kind === "offer" && !!item.price;
  return (
    <li className="flex flex-wrap items-start gap-x-3 gap-y-1 py-2.5">
      {isPrice ? (
        <input
          type="checkbox"
          aria-label={`Confirm the price of ${item.title}`}
          checked={ticked}
          onChange={(e) => onTick(e.target.checked)}
          className="mt-1 size-[18px] shrink-0 accent-[var(--honey)]"
        />
      ) : (
        <span aria-hidden className="text-success mt-0.5 w-[18px] shrink-0 text-center">
          ✓
        </span>
      )}
      <span className="flex min-w-[200px] flex-1 flex-col text-[14.5px]">
        {item.kind === "business" && (
          <span>
            <b className="font-semibold">{item.label}:</b> {item.content}
          </span>
        )}
        {item.kind === "offer" && (
          <span>
            {isPrice ? (
              <>
                <b className="font-semibold">Price:</b> {item.title} {item.price}
                {!ticked && <span className="text-honey-text font-semibold"> · confirm price</span>}
              </>
            ) : (
              <>
                <b className="font-semibold">Offer:</b> {item.title}
              </>
            )}
          </span>
        )}
        {item.kind === "answer" && (
          <span>
            <b className="font-semibold">“{item.title}”</b> → {item.content}
          </span>
        )}
      </span>
      <button type="button" onClick={() => setEditing(true)} className={QUIET_BTN}>
        Edit
      </button>
    </li>
  );
}

function VoiceCard({
  voice,
  onChange,
}: {
  voice: ReviewItemView;
  onChange: (next: ReviewItemView) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [tone, setTone] = useState(voice.content);
  const [examples, setExamples] = useState(voice.examples ?? []);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const save = () =>
    start(async () => {
      const clean = examples.filter((e) => e.question.trim() && e.reply.trim());
      const r = await editSetupItem({ id: voice.id, content: tone, examples: clean });
      if (r.error) setError(r.error);
      else {
        onChange({ ...voice, content: tone, examples: clean });
        setEditing(false);
      }
    });
  return (
    <section className="card flex flex-col gap-2 p-4" aria-labelledby="voice-title">
      <h2 id="voice-title" className="font-display text-[17px] font-semibold">
        Your voice
      </h2>
      {editing ? (
        <div className="flex flex-col gap-2">
          <label className="flex flex-col gap-1 text-[12.5px] font-semibold">
            How you write
            <textarea
              className={INPUT}
              rows={2}
              maxLength={400}
              value={tone}
              onChange={(e) => setTone(e.target.value)}
            />
          </label>
          {examples.map((e, i) => (
            <div key={i} className="flex flex-col gap-1 sm:flex-row">
              <input
                className={INPUT}
                aria-label={`Example ${i + 1}: customer's question`}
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
              className={`${QUIET_BTN} self-start`}
              onClick={() => setExamples([...examples, { question: "", reply: "" }])}
            >
              + Add an example
            </button>
          )}
          {error && <p className="text-danger text-[13px]">{error}</p>}
          <div className="flex gap-3">
            <button
              type="button"
              onClick={save}
              disabled={pending}
              className={`${PRIMARY} min-h-9`}
            >
              {pending ? "Saving…" : "Save voice"}
            </button>
            <button type="button" onClick={() => setEditing(false)} className={QUIET_BTN}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <>
          <p className="text-[14.5px]">{voice.content}</p>
          <ul className="flex flex-col gap-1 text-[13.5px]">
            {(voice.examples ?? []).map((e) => (
              <li key={e.question} className="text-ink-2">
                “{e.question}” → <span className="text-ink">{e.reply}</span>
              </li>
            ))}
          </ul>
          <p className="text-ink-3 text-[12px]">
            Waggle copies how you write, never facts: prices and answers only come from what you
            checked above.
          </p>
          <button
            type="button"
            onClick={() => setEditing(true)}
            className={`${QUIET_BTN} self-start`}
          >
            Edit voice
          </button>
        </>
      )}
    </section>
  );
}

const SHOWN = 4;

export function AiReview({
  title,
  items: initial,
  next,
  emptyBack,
}: {
  title: string;
  items: ReviewItemView[];
  /** "Next, what you missed". */
  next: string;
  emptyBack: string;
}) {
  const router = useRouter();
  const [items, setItems] = useState(initial);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [showAll, setShowAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const change = (id: string) => (nextItem: ReviewItemView | null) =>
    setItems((all) =>
      nextItem ? all.map((i) => (i.id === id ? nextItem : i)) : all.filter((i) => i.id !== id),
    );
  const list = items.filter((i) => i.kind !== "voice");
  const voice = items.find((i) => i.kind === "voice") ?? null;
  // Prices first so they can't hide under "+ N more".
  const ordered = [
    ...list.filter((i) => i.kind === "business"),
    ...list.filter((i) => i.kind === "offer" && i.price),
    ...list.filter((i) => i.kind === "offer" && !i.price),
    ...list.filter((i) => i.kind === "answer"),
  ];
  const priceIds = ordered.filter((i) => i.kind === "offer" && i.price).map((i) => i.id);
  const unticked = priceIds.filter((id) => !ticked.has(id));
  const mustShow = ordered.findLastIndex((i) => i.kind === "offer" && !!i.price) + 1;
  const visible = showAll ? ordered : ordered.slice(0, Math.max(SHOWN, mustShow));
  const ready = items.length > 0 && unticked.length === 0;

  const confirm = () =>
    start(async () => {
      setError(null);
      const r = await confirmAiSetup({
        itemIds: items.map((i) => i.id),
        pricesTicked: [...ticked],
      });
      if (r.error) setError(r.error);
      else if (r.next) router.push(r.next);
    });

  if (!items.length) {
    return (
      <section className="flex flex-col gap-3">
        <ScreenTitle
          title="Nothing to check yet"
          sub="When your AI writes something, it shows here first."
        />
        <a href={emptyBack} className={`${PRIMARY} self-start`}>
          Back
        </a>
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-4">
      <ScreenTitle
        title={title}
        sub="Nothing is used for replies until you say it looks right. Tick each price: prices go to customers exactly as written."
      />
      {ordered.length > 0 && (
        <div className="card px-4 py-1">
          <ul className="divide-line divide-y">
            {visible.map((i) => (
              <Row
                key={i.id}
                item={i}
                ticked={ticked.has(i.id)}
                onTick={(on) =>
                  setTicked((t) => {
                    const n = new Set(t);
                    if (on) n.add(i.id);
                    else n.delete(i.id);
                    return n;
                  })
                }
                onChange={change(i.id)}
              />
            ))}
          </ul>
          {!showAll && ordered.length > visible.length && (
            <button type="button" className={`${QUIET_BTN} my-1`} onClick={() => setShowAll(true)}>
              + {ordered.length - visible.length} more
            </button>
          )}
        </div>
      )}
      {voice && <VoiceCard voice={voice} onChange={change(voice.id)} />}
      {error && (
        <p className="border-danger-border bg-danger-soft text-danger rounded-xl border px-3 py-2 text-[13.5px]">
          {error}
        </p>
      )}
      <div className="border-line bg-page sticky bottom-0 -mx-4 flex flex-wrap items-center gap-3 border-t px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))]">
        <button type="button" onClick={confirm} disabled={!ready || pending} className={PRIMARY}>
          {pending
            ? "Saving…"
            : ready
              ? `Looks right · ${next}`
              : unticked.length === 1
                ? "Confirm 1 price first"
                : `Confirm ${unticked.length} prices first`}
        </button>
      </div>
    </section>
  );
}
