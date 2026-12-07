import { cn } from "cn";

// Walter's sign up (combined onboarding, approved 5 Dec): three swipeable stat cards above the
// title. The numbers are the wall's, verified 13 Nov (Sprout Social Index 2025); the third is
// Waggle's own rule (rule 8: no made-up prices). On a computer the wall beside the card shows the
// same cards, so the strip is for phones and tablets.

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
  {
    kick: "You stay in charge",
    num: "0",
    text: "made-up prices. Not in your answers? Waggle asks you first.",
    src: null,
    tone: "plain",
  },
] as const;

export function SignupStatCards({ className }: { className?: string }) {
  return (
    <ul
      aria-label="Why fast replies matter"
      className={cn(
        // Inside the card's content area, lined up with the heading and the fields (7 Dec): the cards
        // snap to the strip's edge, so a strip bled to the card's edge put them flush on its border.
        "flex snap-x snap-mandatory gap-2.5 overflow-x-auto pb-1",
        className,
      )}
    >
      {CARDS.map((c) => (
        <li
          key={c.num}
          className={cn(
            "flex min-h-[132px] w-[168px] shrink-0 snap-start flex-col gap-1 rounded-[18px] border p-3.5",
            c.tone === "honey" && "border-honey-border bg-honey text-[#17140F]",
            c.tone === "ink" && "border-transparent bg-[#17140F] text-[#F3EFE6]",
            c.tone === "plain" && "border-line bg-surface text-ink",
          )}
        >
          <span className="text-[10.5px] font-bold tracking-[0.1em] uppercase opacity-80">
            {c.kick}
          </span>
          <b className="font-display text-[30px] leading-none font-semibold">{c.num}</b>
          <span className="text-[12.5px] leading-snug">{c.text}</span>
          {c.src && <span className="mt-auto text-[10.5px] opacity-70">{c.src}</span>}
        </li>
      ))}
    </ul>
  );
}
