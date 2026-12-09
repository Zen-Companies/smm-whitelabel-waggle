// Honeycomb cells (design.md §6): honey for what's done, empty cells for what's still to come.
// Plain SVG: it renders on the server and the client.

const HEX = "M7 1 13 4.5v7L7 15 1 11.5v-7Z";

/** Honeycomb cells, `on` of them filled with honey (up to `max` drawn, 10 by default). */
export function Combs({
  on,
  of,
  size = 16,
  max = 10,
}: {
  on: number;
  of: number;
  size?: number;
  max?: number;
}) {
  const cells = Math.min(Math.max(of, 0), max);
  const filled = Math.min(Math.max(on, 0), cells);
  return (
    <span aria-hidden className="inline-flex items-center gap-[3px]">
      {Array.from({ length: cells }, (_, i) => (
        <svg key={i} width={size} height={Math.round((size * 16) / 14)} viewBox="0 0 14 16">
          <path
            d={HEX}
            fill={i < filled ? "var(--honey)" : "var(--surface)"}
            stroke={i < filled ? "var(--ink)" : "var(--line-strong)"}
            strokeWidth="1.1"
            strokeLinejoin="round"
            className="transition-[fill] duration-500"
          />
        </svg>
      ))}
    </span>
  );
}

/**
 * Card-first onboarding (approved 30 Nov): the 5 honeycombs on top of every setup step after the
 * card, one filled per step (card-first.ts's combsFilled).
 */
export function SetupCombs({ on, of = 5 }: { on: number; of?: number }) {
  return (
    <span className="flex justify-center" role="img" aria-label={`${on} of ${of} steps done`}>
      <Combs on={on} of={of} size={18} />
    </span>
  );
}
