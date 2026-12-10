import Link from "next/link";
import { StateMark } from "@/components/app/state-mark";
import { chooseTeachWay } from "./ai-actions";
import { PRIMARY, ScreenTitle } from "./setup-frame";

// Board "Set up with your AI", screen 1 (approved 30 Nov): right after connecting accounts,
// "Now teach Waggle your answers. How?". Answer a few questions is setup as today. Skipped or
// failed connecting: the choice still shows, "Set up with your AI anyway".

const SECONDARY =
  "border-line-strong bg-surface hover:bg-subtle inline-flex min-h-11 items-center justify-center rounded-xl border px-4 text-sm font-semibold";

/** The three marks on the AI card (letters on brand-neutral tiles: the vendors' logos aren't ours). */
export function AiMarks({ small = false }: { small?: boolean }) {
  return (
    <span className={`flex ${small ? "gap-0.5" : "gap-1"}`} aria-hidden>
      {[
        ["G", "#10A37F"],
        ["C", "#D97757"],
        ["X", "#17140F"],
      ].map(([l, c]) => (
        <span
          key={l}
          className={`inline-flex items-center justify-center font-bold text-white ${
            small ? "size-[18px] rounded-[5px] text-[9px]" : "size-[22px] rounded-[7px] text-[10px]"
          }`}
          style={{ background: c }}
        >
          {l}
        </span>
      ))}
    </span>
  );
}

export function TeachChoice({
  connected,
  platform,
  found,
  reading,
}: {
  /** An account is connected (else: "Set up with your AI anyway"). */
  connected: boolean;
  platform: string;
  /** Messages read so far (the 30-day read). */
  found: number | null;
  reading: boolean;
}) {
  return (
    <section className="flex flex-col gap-4" aria-labelledby="teach-title">
      {connected ? (
        <p className="text-ink-2 flex items-center gap-2 text-[13.5px]">
          <StateMark state={reading ? "waiting" : "working"} />
          <span>
            {platform} connected
            {reading
              ? ` · reading your last 30 days${found ? ` (${found} messages so far)` : ""}`
              : found
                ? ` · read your last 30 days (${found} messages)`
                : ""}
          </span>
        </p>
      ) : (
        <p className="text-ink-2 flex items-center gap-2 text-[13.5px]">
          <StateMark state="off" />
          <span>
            No account connected yet. Your AI can do the basics now; Waggle hands it your
            customers&apos; real questions once you{" "}
            <Link href="/connect" className="link-inline">
              connect one
            </Link>
            .
          </span>
        </p>
      )}
      <ScreenTitle title="Now teach Waggle your answers. How?" />

      <form action={chooseTeachWay} className="flex flex-col gap-3">
        <div className="border-honey bg-honey-tint/50 flex flex-col gap-3 rounded-[18px] border-2 p-4">
          <AiMarks />
          <div className="flex flex-col gap-1">
            <h2 id="teach-title" className="font-display text-[18px] font-semibold">
              {connected ? "Set up with your AI" : "Set up with your AI anyway"}
            </h2>
            <p className="text-ink-2 text-[14px]">
              ChatGPT, Claude or Grok already knows your business and how you write. It answers the
              questions your customers actually asked, in your voice. About 3 minutes.
            </p>
          </div>
          <button type="submit" name="way" value="ai" className={`${PRIMARY} self-start`}>
            Use my AI
          </button>
        </div>

        <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="flex min-w-[200px] flex-1 flex-col gap-1">
            <h2 className="font-display text-[17px] font-semibold">Answer a few questions</h2>
            <p className="text-ink-2 text-[14px]">Waggle asks, you answer. About 5 minutes.</p>
          </div>
          <button type="submit" name="way" value="questions" className={SECONDARY}>
            Start
          </button>
        </div>
      </form>
    </section>
  );
}
