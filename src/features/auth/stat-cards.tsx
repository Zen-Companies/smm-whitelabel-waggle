import { cn } from "cn";

// Walter's sign up (combined onboarding, approved 5 Dec): stat cards above the title. The numbers
// are the wall's, verified 13 Nov (Sprout Social Index 2025). HIG pass (7 Dec, design.md §9): the
// two stat cards sit side by side so nothing hides off-screen and nobody has to swipe; the third
// (Waggle's own rule, rule 8) is the trust line under "Create my account" (TRUST_LINE). On a
// computer the wall beside the card shows the cards, so this row is for phones and tablets.

const CARDS = [
  {
    kick: "The cost of waiting",
    num: "73%",
    text: "will buy from a competitor if a business doesn't answer",
    src: "Sprout Social, 2025",
    tone: "honey",
  },
  {
    kick: "The cost of waiting",
    num: "3 in 4",
    text: "expect a reply within 24 hours",
    src: "Sprout Social, 2025",
    tone: "ink",
  },
] as const;

/** Walter's third card, said under "Create my account" on phones (his words). */
export const TRUST_LINE = {
  num: "0",
  text: "made-up prices. Not in your answers? Waggle asks you first.",
} as const;

export function SignupStatCards({ className }: { className?: string }) {
  return (
    <ul
      aria-label="Why fast replies matter"
      className={cn(
        // Two equal columns inside the card's content area, lined up with the heading (7 Dec).
        "grid grid-cols-2 gap-2.5",
        className,
      )}
    >
      {CARDS.map((c) => (
        <li
          key={c.num}
          className={cn(
            "flex min-h-[132px] min-w-0 flex-col gap-1 rounded-[18px] border p-3.5",
            c.tone === "honey" && "border-honey-border bg-honey text-[#17140F]",
            c.tone === "ink" && "border-transparent bg-[#17140F] text-[#F3EFE6]",
            c.tone === "plain" && "border-line bg-surface text-ink",
          )}
        >
          <span className="text-xs font-bold tracking-[0.06em] uppercase opacity-80">{c.kick}</span>
          <b className="font-display text-[30px] leading-none font-semibold">{c.num}</b>
          <span className="text-[13px] leading-snug">{c.text}</span>
          {c.src && <span className="mt-auto text-xs opacity-70">{c.src}</span>}
        </li>
      ))}
    </ul>
  );
}
