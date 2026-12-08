"use client";

import { X } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Fragment, useState } from "react";
import {
  BAR_COOKIE,
  BAR_COOKIE_MAX_AGE_S,
  barHiddenValue,
  type ActiveBar,
  type BarLine,
  type PromotionLook,
} from "./promotions";
import { promoBarHref } from "./banners";

// The moving bar above the navbar (board "Promotions in the app", 1 · Top bar, approved 24 Nov).
// Walter's website strip: black, honey label, cream text drifting slowly left. Tapping it opens
// the plan pop-up in place (an Owner on Free), or Your plan when the pop-up doesn't apply. × hides it for the rest of the viewer's day (a cookie the server
// reads, so it never flashes back in). Reduced motion: still, one line cut with ….

// The Cyber look (approved 30 Nov): the site's ink strip with a 2px rainbow line, a lavender
// label, link and accents, thin lavender separators instead of honey hexagons.
const LOOK = {
  classic: {
    strip: "bg-[#0d0b08] py-[9px]",
    accent: "text-honey",
    label: "text-honey text-xs tracking-[2px]",
  },
  cyber: {
    strip: "cm-strip pt-[10px] pb-[11px]",
    accent: "text-[#b9a6ff]",
    label: "text-[#b9a6ff] text-xs tracking-[2.6px]",
  },
} as const;

function Sep({ look }: { look: PromotionLook }) {
  if (look === "cyber") {
    return (
      <span
        aria-hidden
        className="mx-3.5 inline-block h-3 w-px shrink-0 self-center bg-[rgb(185_166_255/0.5)]"
      />
    );
  }
  return (
    <span aria-hidden className="text-honey px-3.5 opacity-55">
      ⬢
    </span>
  );
}

function Lines({ label, lines, look }: { label: string; lines: BarLine[]; look: PromotionLook }) {
  const s = LOOK[look];
  return (
    <>
      <b className={`${s.label} whitespace-nowrap uppercase`}>{label}</b>
      {lines.map((l, i) => (
        <Fragment key={i}>
          <Sep look={look} />
          <span className="whitespace-nowrap">
            {l.text}
            {l.honey && <span className={s.accent}>{l.honey}</span>}
          </span>
        </Fragment>
      ))}
      <Sep look={look} />
    </>
  );
}

/** Whether a link only changes this page's query (the pop-up), not the page. */
function samePage(href: string, path: string): boolean {
  return href.split(/[?#]/)[0] === path;
}

function plain(label: string, lines: BarLine[]): string {
  return [label, ...lines.map((l) => `${l.text}${l.honey ?? ""}`)].join(" · ");
}

export function PromoBarView({
  bar,
  timeZone,
  popup,
  variant = "strip",
}: {
  bar: ActiveBar;
  timeZone: string;
  /** The upgrade pop-up opens for this viewer (an Owner on Free); otherwise Your plan. */
  popup: boolean;
  /**
   * strip: the bar across the top (phones). pill: a black card in the desktop sidebar (App HIG
   * pass option B, owner 8 Dec: no top bar on a computer), the same offer and Hide for today.
   */
  variant?: "strip" | "pill";
}) {
  const [hidden, setHidden] = useState(false);
  const path = usePathname();
  const params = useSearchParams();
  if (hidden) return null;
  const q = params.toString();
  const href = promoBarHref({ link: bar.link, here: q ? `${path}?${q}` : path, popup });
  const { label, lines, phoneLines, cta, phoneCta } = bar.copy;
  const look = bar.look;
  const s = LOOK[look];
  const joiner = look === "cyber" ? " · " : " ⬢ ";
  const hide = () => {
    try {
      const secure = window.location.protocol === "https:" ? "; Secure" : "";
      const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || timeZone;
      document.cookie = `${BAR_COOKIE}=${encodeURIComponent(
        barHiddenValue(bar.promotionId, new Date(), zone),
      )}; Max-Age=${BAR_COOKIE_MAX_AGE_S}; Path=/; SameSite=Lax${secure}`;
    } catch {
      // Blocked cookies: it just shows again on the next page.
    }
    setHidden(true);
  };
  const open = (e: React.MouseEvent) => {
    // The pop-up opens from the address on this same page: change it in the browser only.
    if (!samePage(href, path) || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    window.history.pushState(null, "", href);
  };
  if (variant === "pill") {
    const first = (phoneLines ?? lines)[0];
    return (
      <div role="region" aria-label={label} className="relative">
        <Link
          href={href}
          scroll={false}
          onClick={open}
          aria-label={`${plain(label, lines)}. ${cta.replace(/\s*→$/, "")}`}
          className={`flex min-h-11 flex-col gap-1 rounded-2xl ${look === "cyber" ? "cm-strip" : "bg-[#0d0b08]"} px-3.5 py-3 pr-11 text-[13px] leading-snug text-[#fff6e6] no-underline`}
        >
          <b className={`${s.label} uppercase`}>{label}</b>
          {first && (
            <span>
              {first.text}
              {first.honey && <span className={s.accent}>{first.honey}</span>}
            </span>
          )}
          <span className={`${s.accent} font-bold`}>{phoneCta ?? cta}</span>
        </Link>
        <button
          type="button"
          onClick={hide}
          aria-label="Hide for today"
          title="Hide for today"
          className="absolute top-0 right-0 grid size-11 place-items-center rounded-full text-[#d9ccb0] hover:text-[#fff6e6]"
        >
          <X className="size-3.5" aria-hidden />
        </button>
      </div>
    );
  }
  return (
    <div
      role="region"
      aria-label={label}
      className={`flex items-center gap-3 ${s.strip} pr-2.5 pl-3.5 text-[13px] font-medium text-[#fff6e6] sm:pr-3.5`}
    >
      <Link
        href={href}
        scroll={false}
        onClick={(e) => {
          // The pop-up opens from the address on this same page: change it in the browser only
          // (Next keeps useSearchParams in sync), instead of a server round trip that re-renders
          // the whole page first (~8 s on staging with nothing on screen, QA 25 Nov).
          if (!samePage(href, path) || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0)
            return;
          e.preventDefault();
          window.history.pushState(null, "", href);
        }}
        aria-label={`${plain(label, lines)}. ${cta.replace(/\s*→$/, "")}`}
        className="flex min-w-0 flex-1 items-center gap-3"
      >
        <span className="promo-fade min-w-0 flex-1 overflow-hidden">
          {/* Computer */}
          <span aria-hidden className="promo-marquee hidden motion-reduce:!hidden sm:flex">
            <Lines label={label} lines={lines} look={look} />
            <Lines label={label} lines={lines} look={look} />
          </span>
          {/* Phone: shorter lines */}
          <span aria-hidden className="promo-marquee flex motion-reduce:!hidden sm:!hidden">
            <Lines label={label} lines={phoneLines} look={look} />
            <Lines label={label} lines={phoneLines} look={look} />
          </span>
          {/* Reduced motion: still, one line */}
          <span aria-hidden className="hidden truncate motion-reduce:block">
            <b className={`${s.label} uppercase`}>{label}</b>
            {look === "cyber" ? (
              <span className="mx-2 inline-block h-3 w-px bg-[rgb(185_166_255/0.5)] align-middle" />
            ) : (
              <span className="text-honey px-2 opacity-55">⬢</span>
            )}
            <span className="max-sm:hidden">
              {lines
                .slice(0, 2)
                .map((l) => `${l.text}${l.honey ?? ""}`)
                .join(joiner)}
            </span>
            <span className="sm:hidden">
              {phoneLines.map((l) => `${l.text}${l.honey ?? ""}`).join(joiner)}
            </span>
          </span>
        </span>
        <span aria-hidden className={`${s.accent} shrink-0 font-bold whitespace-nowrap`}>
          <span className="max-sm:hidden">{cta}</span>
          <span className="sm:hidden">{phoneCta}</span>
        </span>
      </Link>
      <button
        type="button"
        onClick={hide}
        aria-label="Hide for today"
        title="Hide for today"
        className="grid size-11 shrink-0 place-items-center rounded-full text-[#d9ccb0] hover:text-[#fff6e6]"
      >
        <span className="grid size-[22px] place-items-center rounded-full border border-[rgba(217,204,176,0.3)]">
          <X className="size-3" aria-hidden />
        </span>
      </button>
    </div>
  );
}
