import { Orbitron } from "next/font/google";
import { cn } from "cn";

// The Cyber Monday look (board "Cyber Monday look", approved 30 Nov): the site's touches
// (gowaggle.ai), used only when a promotion's Look is Cyber. The tag's lettering (Orbitron 900)
// is never preloaded, so it never blocks a page; it only downloads where a tag shows.
// The ring, holographic text and strip are in globals.css (.cm-ring, .cm-holo-text, .cm-strip).

const y2k = Orbitron({ subsets: ["latin"], weight: ["900"], preload: false, display: "swap" });

/** The dark tag ("CYBER MONDAY"): the promotion's own label, never hard-coded. */
export function CyberTag({ label, className }: { label: string; className?: string }) {
  return (
    <span
      className={cn(
        y2k.className,
        "shrink-0 rounded-full bg-[#141822] font-black tracking-[0.16em] whitespace-nowrap text-white uppercase",
        className,
      )}
    >
      {label}
    </span>
  );
}

/** The small pill on top of the upgrade pop-up and the success modal (the site's hero pill). */
export function CyberPill({ tag, className }: { tag: string; className?: string }) {
  return (
    <p
      className={cn(
        "cm-ring m-0 flex w-fit max-w-full items-center gap-2 rounded-full py-[5px] pr-3 pl-[5px] text-[12px] font-semibold sm:gap-2.5 sm:pr-3.5 sm:text-[13px]",
        className,
      )}
    >
      <CyberTag label={tag} className="px-2.5 py-[5px] text-[9.5px] sm:text-[10px]" />
      <span className="min-w-0">
        First month free on <span className="cm-holo-text">Solo and Team</span>
      </span>
    </p>
  );
}
