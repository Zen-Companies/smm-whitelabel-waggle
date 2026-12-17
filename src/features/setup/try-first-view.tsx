"use client";

import Link from "next/link";
import { ArrowUp } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition } from "react";
import { cn } from "cn";
import { PRIMARY, QUIET, SECONDARY } from "./setup-frame";
import {
  CHAT_CLOSING,
  canReply,
  quickReplies,
  SAMPLE_CAFE,
  THIN_SENTENCE,
  type ChatTurn,
} from "./try-first";
import {
  addWebsiteForTry,
  answerListingForTry,
  askWaggle,
  findListingForTry,
  readPricePhoto,
  tellWaggle,
  tryFirstConnect,
} from "./try-first-actions";

// Try it first (board "Try it first, round 2: one sentence", approved 15 Dec): the 30-second demo
// before connecting. Feedback in place, never a toast (design.md §4); phone first; 44px targets.

type Step =
  "tell" | "reading" | "read" | "unreadable" | "questions" | "answer" | "google" | "nomatch";

const FAILED = "Couldn't do that. Please try again.";
const FIELD =
  "border-line-strong bg-surface text-ink w-full rounded-xl border px-3 py-2.5 text-[15px] outline-none focus:border-ink";

function Demo() {
  return (
    <span className="bg-honey-tint text-honey-text self-start rounded-full px-2.5 py-0.5 text-[11px] font-bold tracking-wide">
      DEMO
    </span>
  );
}

function Bubble({ from, children }: { from: "customer" | "waggle"; children: React.ReactNode }) {
  return (
    <p
      className={cn(
        "max-w-[85%] rounded-2xl px-3.5 py-2.5 text-[15px]",
        from === "customer"
          ? "bg-subtle text-ink self-end rounded-br-md"
          : "border-honey-border bg-honey-tint text-ink self-start rounded-bl-md border",
      )}
    >
      {children}
    </p>
  );
}

export function TryFirstView() {
  const router = useRouter();
  const [step, setStep] = useState<Step>("tell");
  const [text, setText] = useState("");
  const [told, setTold] = useState("");
  const [lines, setLines] = useState<string[]>([]);
  const [sample, setSample] = useState(false);
  const [questions, setQuestions] = useState<string[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const [own, setOwn] = useState("");
  // The conversation (board RTryChat, option A, approved 16 Dec): the turns so far, the question
  // waiting for its answer, and the owner's reply as the customer.
  const [thread, setThread] = useState<ChatTurn[]>([]);
  const [pending, setPending] = useState<string | null>(null);
  const [reply, setReply] = useState("");
  const [added, setAdded] = useState<string[]>([]);
  const [found, setFound] = useState<{ name: string; where: string } | null>(null);
  const [name, setName] = useState("");
  const [city, setCity] = useState("");
  const [site, setSite] = useState("");
  // Where "Add your Google listing or website" goes back to (QA, 16 Dec): the screen it was opened
  // from, so Back never lands on an empty answer screen.
  const [googleFrom, setGoogleFrom] = useState<"answer" | "questions">("answer");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const photo = useRef<HTMLInputElement>(null);
  const readTry = useRef(0);
  const textId = useId();

  const fail = (message = FAILED) => setError(message);
  const openGoogle = (from: "answer" | "questions") => {
    setError(null);
    setGoogleFrom(from);
    setStep("google");
  };
  // "Have a Google listing or website? Add it" (QA, 16 Dec): on the questions screen too, so after
  // a search with no match (or "Not you?") the owner can try again or add a website. Not for the
  // sample café, and not once a listing is matched.
  const addListing = (from: "answer" | "questions") =>
    !sample &&
    !found && (
      <button type="button" className={`${QUIET} self-center`} onClick={() => openGoogle(from)}>
        Have a Google listing or website? Add it
      </button>
    );

  const tell = (words: string, source: "sentence" | "photo" = "sentence") =>
    start(async () => {
      setError(null);
      // A price list photo's lines are longer than a sentence (review fix 5).
      const r = await tellWaggle(source === "photo" ? { text: words, source } : words).catch(
        () => null,
      );
      if (r?.ok) {
        setSample(false);
        setTold(words);
        setQuestions(r.questions);
        setPicked(r.questions[0] ?? null);
        setAdded([]);
        setStep("questions");
      } else if (r?.reason === "thin") {
        fail(THIN_SENTENCE);
      } else fail();
    });

  const showSample = () => {
    setError(null);
    setSample(true);
    setTold("");
    setQuestions([...SAMPLE_CAFE.questions]);
    setPicked(SAMPLE_CAFE.questions[0]);
    setStep("questions");
  };

  const readPhoto = (file: File | undefined) => {
    if (!file) return;
    const attempt = ++readTry.current;
    setError(null);
    setStep("reading");
    start(async () => {
      const form = new FormData();
      form.set("photo", file);
      const r = await readPricePhoto(form).catch(() => null);
      if (attempt !== readTry.current) return; // Cancelled meanwhile.
      if (r?.ok) {
        setLines(r.lines);
        setStep("read");
      } else setStep("unreadable");
    });
  };

  // One question in the thread: shown at once with Waggle typing; on failure it comes back to the
  // field (or the questions screen for the first one) with the usual line.
  const send = (question: string, prior: ChatTurn[]) =>
    start(async () => {
      setError(null);
      setPending(question);
      setStep("answer");
      const r = await askWaggle({
        question,
        sample,
        ...(prior.length ? { history: prior } : {}),
      }).catch(() => null);
      setPending(null);
      if (r?.ok) {
        setThread([
          ...prior,
          { from: "customer", text: question },
          { from: "business", text: r.reply },
        ]);
        setOwn("");
        setReply("");
        return;
      }
      if (!prior.length) setStep("questions");
      else setReply(question);
      fail();
    });

  const ask = () => {
    const q = own.trim() || picked;
    if (!q) return;
    setThread([]);
    send(q, []);
  };

  const replyAgain = (text: string) => {
    const q = text.trim();
    if (!q || busy || !canReply(thread)) return;
    send(q, thread);
  };

  const anotherQuestion = () => {
    setError(null);
    setThread([]);
    setReply("");
    setStep("questions");
  };

  const connect = () =>
    start(async () => {
      await tryFirstConnect().catch(() => undefined);
      router.push("/connect?before=instagram");
    });

  const findListing = () =>
    start(async () => {
      setError(null);
      const r = await findListingForTry({ name, city }).catch(() => null);
      if (!r?.ok) return fail();
      if (!r.found) return setStep("nomatch");
      const a = await answerListingForTry({ placeId: r.found.placeId }).catch(() => null);
      if (!a?.ok) return fail();
      setFound({ name: r.found.name, where: r.found.where });
      setAdded(a.added);
      if (a.questions) {
        setQuestions(a.questions);
        setPicked(a.questions[0] ?? null);
      }
      setStep("questions");
    });

  const notYou = () =>
    start(async () => {
      await answerListingForTry({ notMe: true }).catch(() => null);
      setFound(null);
      setAdded([]);
      setStep("nomatch");
    });

  const readSite = () =>
    start(async () => {
      setError(null);
      const r = await addWebsiteForTry(site).catch(() => null);
      if (r?.ok) setStep("questions");
      else fail(r?.error ?? FAILED);
    });

  // "Tell me a bit more…" is a nudge, not an error (QA, 15 Dec): grey and announced politely.
  const hint = error === THIN_SENTENCE;
  const errorLine = error && (
    <p
      role={hint ? "status" : "alert"}
      className={`${hint ? "text-ink-2" : "text-danger"} text-sm`}
    >
      {error}
    </p>
  );

  return (
    <section
      className="card mx-auto flex w-full max-w-[560px] flex-col gap-4 p-5 sm:p-7"
      aria-live="polite"
    >
      <Demo />
      <input
        ref={photo}
        type="file"
        accept="image/*"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          readPhoto(e.target.files?.[0]);
          e.target.value = "";
        }}
      />

      {step === "tell" && (
        <>
          <h1 className="font-display text-2xl font-semibold">Try Waggle first</h1>
          <label htmlFor={textId} className="text-ink-2 text-[15px]">
            Tell Waggle about your business in a sentence.
          </label>
          <textarea
            id={textId}
            rows={3}
            maxLength={600}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Custom cakes in Austin, from $45, order 3 days ahead, pickup only."
            className={FIELD}
          />
          {errorLine}
          <div className="flex flex-wrap gap-x-4">
            <button type="button" className={QUIET} onClick={() => photo.current?.click()}>
              Or snap your price list or menu
            </button>
            <button type="button" className={QUIET} onClick={showSample}>
              Just show me an example
            </button>
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
            <Link href="/connect" className={QUIET}>
              ← Connect
            </Link>
            <button
              type="button"
              className={`${PRIMARY} w-full sm:w-auto`}
              disabled={busy}
              aria-busy={busy}
              onClick={() => tell(text)}
            >
              Show me what customers ask
            </button>
          </div>
        </>
      )}

      {step === "reading" && (
        <>
          <p className="text-ink text-lg font-semibold">Reading your price list…</p>
          <p className="text-ink-2 text-sm">Waggle reads the words. The photo isn&apos;t kept.</p>
          <button
            type="button"
            className={`${SECONDARY} self-start`}
            onClick={() => {
              readTry.current += 1;
              setStep("tell");
            }}
          >
            Cancel
          </button>
        </>
      )}

      {step === "read" && (
        <>
          <p className="text-ink text-lg font-semibold">Here&apos;s what I read:</p>
          <ul className="flex flex-col gap-2">
            {lines.map((line, i) => (
              <li key={i}>
                <input
                  aria-label={`Line ${i + 1}`}
                  value={line}
                  onChange={(e) => setLines((l) => l.map((x, j) => (j === i ? e.target.value : x)))}
                  className={FIELD}
                />
              </li>
            ))}
          </ul>
          <p className="text-ink-2 text-sm">Saved for you to check later in Teach Waggle.</p>
          {errorLine}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
            <button type="button" className={QUIET} onClick={() => setStep("tell")}>
              ← Back
            </button>
            <button
              type="button"
              className={`${PRIMARY} w-full sm:w-auto`}
              disabled={busy}
              aria-busy={busy}
              onClick={() => tell(lines.filter((l) => l.trim()).join("\n"), "photo")}
            >
              Show me what customers ask
            </button>
          </div>
        </>
      )}

      {step === "unreadable" && (
        <>
          <p className="text-ink text-[15px]">
            I couldn&apos;t read that one. Try a clearer photo, or type it.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <button type="button" className={PRIMARY} onClick={() => photo.current?.click()}>
              Try another photo
            </button>
            <button type="button" className={SECONDARY} onClick={() => setStep("tell")}>
              Type it instead
            </button>
          </div>
        </>
      )}

      {step === "questions" && (
        <>
          {sample ? (
            <p className="text-ink-2 text-sm">
              Showing a sample café. Tell Waggle about yours anytime.
            </p>
          ) : (
            <div className="bg-subtle flex items-start justify-between gap-3 rounded-xl p-3">
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="text-ink-3 text-[12px] font-semibold">What you told me</span>
                <span className="text-ink line-clamp-3 text-sm">{told}</span>
              </div>
              <button type="button" className={QUIET} onClick={() => setStep("tell")}>
                Edit
              </button>
            </div>
          )}
          {found && (
            <div className="border-line flex items-start justify-between gap-3 rounded-xl border p-3">
              <div className="flex flex-col gap-0.5">
                <span className="text-ink font-semibold">{found.name}</span>
                <span className="text-ink-2 text-sm">{found.where} · from Google</span>
                {added.length > 0 && (
                  <span className="text-ink-2 text-sm">Added: {added.join(", ")}</span>
                )}
              </div>
              <button type="button" className={QUIET} onClick={notYou} disabled={busy}>
                Not you?
              </button>
            </div>
          )}
          <p className="text-ink font-semibold">Here&apos;s what your customers might ask.</p>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Questions">
            {questions.map((q) => (
              <button
                key={q}
                type="button"
                aria-pressed={picked === q && !own.trim()}
                onClick={() => {
                  setPicked(q);
                  setOwn("");
                }}
                className={cn(
                  "min-h-11 rounded-full border px-3.5 text-sm",
                  picked === q && !own.trim()
                    ? "border-ink bg-ink text-surface"
                    : "border-line-strong bg-surface text-ink",
                )}
              >
                {q}
              </button>
            ))}
          </div>
          <input
            aria-label="Ask your own"
            placeholder="Ask your own"
            value={own}
            maxLength={300}
            onChange={(e) => setOwn(e.target.value)}
            className={FIELD}
          />
          {errorLine}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
            <button type="button" className={QUIET} onClick={() => setStep("tell")}>
              ← Back
            </button>
            <button
              type="button"
              className={`${PRIMARY} w-full sm:w-auto`}
              disabled={busy || (!own.trim() && !picked)}
              aria-busy={busy}
              onClick={ask}
            >
              Ask Waggle
            </button>
          </div>
          {addListing("questions")}
        </>
      )}

      {step === "answer" && (thread.length > 0 || pending) && (
        <>
          {/* Option A: while the conversation goes on, "Try another question" is a quiet link at
              the top; the buttons come back with the closing line after the last answer. */}
          {canReply(thread) && (
            <button
              type="button"
              className={`${QUIET} self-end`}
              onClick={anotherQuestion}
              disabled={busy}
            >
              Try another question
            </button>
          )}
          <div className="flex flex-col gap-2">
            {thread.map((turn, i) => (
              <Bubble key={i} from={turn.from === "customer" ? "customer" : "waggle"}>
                {turn.text}
              </Bubble>
            ))}
            {pending && (
              <>
                <Bubble from="customer">{pending}</Bubble>
                <div role="status" className="flex flex-col gap-1 self-start">
                  <span className="border-honey-border bg-honey-tint flex gap-1 self-start rounded-2xl rounded-bl-md border px-3.5 py-3">
                    {[0, 1, 2].map((d) => (
                      <span
                        key={d}
                        aria-hidden
                        className="bg-ink-3 size-1.5 animate-pulse rounded-full"
                        style={{ animationDelay: `${d * 150}ms` }}
                      />
                    ))}
                  </span>
                  <span className="text-ink-3 text-[12px]">Waggle is typing…</span>
                </div>
              </>
            )}
            {!pending && (
              <span className="text-ink-3 self-start text-[12px]">
                {sample ? "Demo · sample café" : "Demo · from what you told me"}
              </span>
            )}
          </div>
          {canReply(thread) ? (
            <div className="flex flex-col gap-2">
              {quickReplies(questions, thread).length > 0 && (
                <div className="flex flex-wrap gap-2" role="group" aria-label="Questions">
                  {quickReplies(questions, thread).map((q) => (
                    <button
                      key={q}
                      type="button"
                      disabled={busy}
                      onClick={() => replyAgain(q)}
                      className="border-line-strong bg-surface text-ink min-h-11 rounded-full border px-3.5 text-sm"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              )}
              <form
                className="flex items-center gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  replyAgain(reply);
                }}
              >
                <input
                  aria-label="Reply as your customer"
                  placeholder="Reply as your customer"
                  value={reply}
                  maxLength={300}
                  disabled={busy}
                  onChange={(e) => setReply(e.target.value)}
                  className={FIELD}
                />
                <button
                  type="submit"
                  aria-label="Send"
                  disabled={busy || !reply.trim()}
                  aria-busy={busy}
                  className={`${PRIMARY} size-11 shrink-0 p-0`}
                >
                  <ArrowUp className="size-5" aria-hidden strokeWidth={2.5} />
                </button>
              </form>
              {errorLine}
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <p className="text-ink text-[15px]">
                {CHAT_CLOSING}{" "}
                <span className="font-semibold">Nothing is ever sent without your OK.</span>
              </p>
              <button
                type="button"
                className={`${PRIMARY} w-full`}
                disabled={busy}
                aria-busy={busy}
                onClick={connect}
              >
                Connect Instagram so Waggle answers your real messages
              </button>
              <button type="button" className={`${SECONDARY} w-full`} onClick={anotherQuestion}>
                Try another question
              </button>
              {addListing("answer")}
            </div>
          )}
        </>
      )}

      {step === "google" && (
        <>
          <h2 className="text-ink text-lg font-semibold">Add your Google listing or website</h2>
          <p className="text-ink-2 text-sm">Optional. Waggle uses what you told it either way.</p>
          <label htmlFor="try-business-name" className="flex flex-col gap-1 text-sm font-medium">
            Business name
            <input
              id="try-business-name"
              value={name}
              maxLength={120}
              onChange={(e) => setName(e.target.value)}
              className={FIELD}
            />
          </label>
          <label htmlFor="try-city" className="flex flex-col gap-1 text-sm font-medium">
            City
            <input
              id="try-city"
              value={city}
              maxLength={80}
              onChange={(e) => setCity(e.target.value)}
              className={FIELD}
            />
          </label>
          <button
            type="button"
            className={`${PRIMARY} w-full`}
            disabled={busy || !name.trim()}
            aria-busy={busy}
            onClick={findListing}
          >
            Find my business
          </button>
          <p className="text-ink-3 text-center text-sm">or</p>
          <label htmlFor="try-website" className="flex flex-col gap-1 text-sm font-medium">
            Website
            <input
              id="try-website"
              value={site}
              maxLength={500}
              inputMode="url"
              onChange={(e) => setSite(e.target.value)}
              className={FIELD}
            />
          </label>
          <button
            type="button"
            className={`${SECONDARY} w-full`}
            disabled={busy || !site.trim()}
            onClick={readSite}
          >
            Read my website
          </button>
          {errorLine}
          <button
            type="button"
            className={`${QUIET} self-start`}
            onClick={() =>
              setStep(googleFrom === "answer" && thread.length ? "answer" : "questions")
            }
          >
            ← Back
          </button>
        </>
      )}

      {step === "nomatch" && (
        <>
          <p className="text-ink text-[15px]">
            No match? That&apos;s fine — Waggle uses what you told it.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <button type="button" className={PRIMARY} onClick={() => setStep("questions")}>
              Back to my questions
            </button>
            <button type="button" className={SECONDARY} onClick={() => openGoogle("questions")}>
              Read my website
            </button>
          </div>
        </>
      )}
    </section>
  );
}
