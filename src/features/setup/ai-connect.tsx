"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "cn";
import { CopyButton } from "@/components/app/copy-button";
import { StateMark } from "@/components/app/state-mark";
import { BeeStatus } from "@/components/app/bee";
import { PRIMARY, ScreenTitle } from "./setup-frame";

// Board "Set up with your AI", screens 2–5 (approved 30 Nov): Connect your AI (tabs ChatGPT /
// Claude / Grok, drawn steps, Waggle's link with Copy, the AI's connectors), "Waiting for Claude
// to connect…" → "Claude is connected", "Open Claude with 'Set up my Waggle'", then Waggle's page
// filling in live while the AI writes. Asks /api/setup/ai-live every 3 seconds (no Realtime).

export type StepPartView = { text: string; bold: boolean } | { link: true };

export interface AiView {
  key: "chatgpt" | "claude" | "grok";
  label: string;
  steps: StepPartView[][];
  connectorsUrl: string;
  note: string | null;
  phone: string;
  openChat: { href: string; label: string; typed: boolean; note: string };
  alsoOpen: { href: string; label: string } | null;
}

interface Live {
  business: { known: string[]; label: string };
  offers: { count: number; prices: number };
  questions: { answered: number; total: number; read: "not_connected" | "reading" | "ready" };
  voice: boolean;
  toCheck: number;
  latest: { question: string; answer: string }[];
}

const POLL_MS = 3000;

function Step({ n, parts, address }: { n: number; parts: StepPartView[]; address: string }) {
  return (
    <li className="flex gap-3">
      <span className="bg-ink text-surface mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full text-[12px] font-bold">
        {n}
      </span>
      <span className="min-w-0 flex-1 text-[14.5px] leading-relaxed">
        {parts.map((p, i) =>
          "link" in p ? (
            <span key={i} className="mt-2 flex w-full flex-wrap items-center gap-2">
              <code className="border-line-strong bg-surface min-w-0 flex-[1_1_220px] truncate rounded-lg border px-3 py-2 font-mono text-[13px]">
                {address}
              </code>
              <CopyButton text={address} label="Copy" />
            </span>
          ) : p.bold ? (
            <b key={i} className="font-semibold">
              {p.text}
            </b>
          ) : (
            <span key={i}>{p.text}</span>
          ),
        )}
      </span>
    </li>
  );
}

function LiveLine({
  state,
  title,
  detail,
}: {
  state: "working" | "waiting" | "off";
  title: string;
  detail: string;
}) {
  return (
    <li className="flex items-start gap-2.5 py-2">
      <span className="mt-1">
        <StateMark state={state} />
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="text-[14.5px] font-semibold">{title}</span>
        <span className="text-ink-3 text-[12.5px]">{detail}</span>
      </span>
    </li>
  );
}

function LivePanel({ ai, live }: { ai: string; live: Live }) {
  const q = live.questions;
  const filling = live.toCheck > 0;
  return (
    <section
      className="card flex flex-col gap-2 p-4"
      aria-live="polite"
      aria-labelledby="live-title"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="live-title" className="font-display text-[17px] font-semibold">
          {filling ? `${ai} is setting up Waggle…` : `Waiting for ${ai} to start…`}
        </h2>
        <span className="text-honey-text flex items-center gap-1.5 text-[12px] font-semibold">
          <BeeStatus /> live
        </span>
      </div>
      <ul className="divide-line divide-y">
        <LiveLine
          state={
            live.business.known.length >= 4
              ? "working"
              : live.business.known.length
                ? "waiting"
                : "off"
          }
          title="Business info"
          detail={live.business.label || "name, type, address, hours"}
        />
        <LiveLine
          state={live.offers.count ? "working" : "off"}
          title="What you offer"
          detail={
            live.offers.count
              ? `${live.offers.count} ${live.offers.count === 1 ? "item" : "items"} · ${live.offers.prices} ${live.offers.prices === 1 ? "price" : "prices"}`
              : "products or services, and prices"
          }
        />
        <LiveLine
          state={q.total && q.answered === q.total ? "working" : q.answered ? "waiting" : "off"}
          title="Your customers' real questions"
          detail={
            q.total
              ? `${q.answered} of ${q.total} answered · from your last 30 days`
              : q.read === "reading"
                ? "Waggle is still reading your last 30 days"
                : q.read === "not_connected"
                  ? "once you connect Instagram or Facebook"
                  : "none in your last 30 days"
          }
        />
        <LiveLine
          state={live.voice ? "working" : "off"}
          title="Your voice"
          detail="tone + example replies"
        />
      </ul>
      {live.latest.length > 0 && (
        <ul className="bg-subtle flex flex-col gap-1.5 rounded-xl px-3 py-2.5 text-[13.5px]">
          {live.latest.map((a) => (
            <li key={a.question} className="flex flex-col">
              <span className="font-semibold">+ “{a.question}”</span>
              <span className="text-ink-2">→ {a.answer}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-ink-3 text-[12.5px]">
        Nothing is used for replies until you check it. You can close this page; it keeps filling.
      </p>
      {filling && (
        <Link href="/setup?screen=ai-review" className={`${PRIMARY} self-start`}>
          Check what {ai} wrote ({live.toCheck}) →
        </Link>
      )}
    </section>
  );
}

export function AiConnect({
  assistants,
  initial,
  address,
  start,
}: {
  assistants: AiView[];
  initial: AiView["key"];
  address: string;
  start: string;
}) {
  const [tab, setTab] = useState<AiView["key"]>(initial);
  const [connected, setConnected] = useState<string[]>([]);
  const [live, setLive] = useState<Live | null>(null);
  const picked = useRef(false);
  const keys = useMemo(() => assistants.map((a) => a.key), [assistants]);
  const ai = assistants.find((a) => a.key === tab) ?? assistants[0];
  const isConnected = connected.includes(ai.key);

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = async () => {
      try {
        const res = await fetch("/api/setup/ai-live", { cache: "no-store" });
        if (res.ok) {
          const body = (await res.json()) as { connected: string[]; live: Live };
          if (!stop) {
            setConnected(body.connected);
            setLive(body.live);
            // A connected assistant opens its own tab, unless the owner picked one.
            const first = keys.find((k) => body.connected.includes(k));
            if (first && !picked.current) {
              setTab((t) => (body.connected.includes(t) ? t : first));
            }
          }
        }
      } catch {
        // Next tick tries again.
      }
      if (!stop) timer = setTimeout(ask, POLL_MS);
    };
    void ask();
    return () => {
      stop = true;
      if (timer) clearTimeout(timer);
    };
  }, [keys]);

  return (
    <section className="flex flex-col gap-4">
      <ScreenTitle
        title={`Add Waggle to ${ai.label}`}
        sub="Your AI connects to Waggle, fills in your business and answers, and Waggle shows it here as it writes."
      />
      <div
        role="tablist"
        aria-label="Your AI"
        className="bg-subtle flex gap-1 self-start rounded-xl p-1"
      >
        {assistants.map((a) => (
          <button
            key={a.key}
            role="tab"
            type="button"
            aria-selected={a.key === tab}
            onClick={() => {
              picked.current = true;
              setTab(a.key);
            }}
            className={cn(
              "min-h-10 rounded-lg px-4 text-sm font-semibold",
              a.key === tab ? "bg-surface text-ink shadow-sm" : "text-ink-2 hover:text-ink",
            )}
          >
            {a.label}
            {connected.includes(a.key) && <span className="sr-only"> (connected)</span>}
          </button>
        ))}
      </div>

      {!isConnected ? (
        <div className="card flex flex-col gap-4 p-4" role="tabpanel">
          <ol className="flex flex-col gap-3.5">
            {ai.steps.map((parts, i) => (
              <Step key={i} n={i + 1} parts={parts} address={address} />
            ))}
          </ol>
          {ai.note && <p className="text-ink-3 text-[12.5px]">{ai.note}</p>}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <a href={ai.connectorsUrl} target="_blank" rel="noreferrer" className={PRIMARY}>
              Open {ai.label}&apos;s connectors ↗
            </a>
            <span className="text-ink-2 flex items-center gap-2 text-[13.5px]" aria-live="polite">
              <span className="border-ink-3 inline-block size-3 animate-spin rounded-full border-2 border-t-transparent motion-reduce:animate-none" />
              Waiting for {ai.label} to connect…
            </span>
          </div>
          <p className="border-honey-border bg-honey-tint text-ink-2 rounded-xl border px-3 py-2 text-[13px]">
            {ai.phone}
          </p>
        </div>
      ) : (
        <div className="card flex flex-col gap-3 p-4" role="tabpanel">
          <p className="text-success flex items-center gap-2 text-[14.5px] font-semibold">
            <span aria-hidden>●</span> {ai.label} is connected
          </p>
          <h2 className="font-display text-[18px] font-semibold">
            Now tell {ai.label} to set you up
          </h2>
          <div className="flex flex-wrap items-center gap-3">
            <a href={ai.openChat.href} target="_blank" rel="noreferrer" className={PRIMARY}>
              {ai.openChat.label}
            </a>
            {ai.alsoOpen && (
              <a href={ai.alsoOpen.href} target="_blank" rel="noreferrer" className="action-link">
                {ai.alsoOpen.label}
              </a>
            )}
          </div>
          <p className="text-ink-2 flex flex-wrap items-center gap-2 text-[13.5px]">
            <span className="min-w-[200px]">{ai.openChat.note}</span>
            <b className="bg-subtle rounded-md px-2 py-1 font-mono text-[13px]">{start}</b>
            <CopyButton text={start} label="Copy" />
          </p>
        </div>
      )}

      {live && (isConnected || live.toCheck > 0) && <LivePanel ai={ai.label} live={live} />}

      <p className="text-ink-2 text-[13.5px]">
        Can&apos;t connect your AI?{" "}
        <Link href="/setup?screen=ai-paste" className="link-inline">
          Copy a prompt into any AI and paste its answer
        </Link>
        {" · "}
        <Link href="/setup?screen=teach" className="link-inline">
          Answer a few questions instead
        </Link>
      </p>
    </section>
  );
}
