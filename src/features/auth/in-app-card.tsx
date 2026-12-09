"use client";

import { useState } from "react";
import { cn } from "cn";
import { BeeBody } from "@/components/app/bee";
import { buttonVariants } from "@/components/ui/button";
import type { BreakerApp, Device } from "./in-app-browser";
import {
  cardCopy,
  chromeIntentUrl,
  leaveSteps,
  plainPageUrl,
  type InAppWhere,
} from "./in-app-switch";
import { OkLine, StepRow } from "./step-drawings";

// The full card for the browsers known to break sign-in (Connect fix 2, 24 Nov; "Any in-app
// browser", approved 27 Nov): Instagram's, Facebook's, Messenger's and TikTok's. On sign-up and
// sign-in it replaces the form; at Connect it replaces the tiles that would fail. That app's drawn
// steps out to Safari or Chrome, the bee, and on Android one big "Open in Chrome". No "Try here
// anyway". The link copied or opened is this page's plain address (no secrets).

const WIDE = "w-full min-h-11 text-sm rounded-xl";

function Divider() {
  return (
    <div className="text-ink-3 flex items-center gap-2 text-xs" aria-hidden>
      <span className="bg-line h-px flex-1" />
      or
      <span className="bg-line h-px flex-1" />
    </div>
  );
}

/** "Now open Safari, tap the address bar and choose Paste and Go", with the bar drawn. */
export function PasteHint({ browser }: { browser: string }) {
  const ios = browser === "Safari";
  const paste = ios ? "Paste and Go" : "Paste";
  return (
    <div
      role="status"
      className="bg-success-soft border-success/30 flex items-center gap-3 rounded-xl border px-3 py-2"
    >
      <div
        aria-hidden
        className="border-ink bg-surface text-ink relative flex h-20 w-[70px] shrink-0 flex-col overflow-hidden rounded-[13px] border-2 text-[7.5px] font-semibold"
      >
        <div className="flex-1" />
        <div className="p-[5px]">
          <span className="bg-ink text-surface absolute bottom-[27px] left-2 rounded-[5px] px-[5px] py-[3px] whitespace-nowrap">
            {paste}
          </span>
          <span className="bg-line text-ink-3 block rounded-[4px] p-1 shadow-[0_0_0_2px_var(--honey),0_0_0_5px_rgba(246,178,27,.3)]">
            Address bar
          </span>
        </div>
      </div>
      <p className="min-w-0 flex-1 text-[13px]">
        <b className="font-semibold">Now open {browser}</b>, tap the address bar and choose{" "}
        <b className="font-semibold">{paste}</b>.
      </p>
    </div>
  );
}

/** Pure-ish: copy this page's plain address; true when it worked. */
export async function copyPlainLink(): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(plainPageUrl(window.location.href) ?? window.location.href);
    return true;
  } catch {
    return false;
  }
}

/** Fix 8: makes a one-time sign-in link on tap (Connect's server action). */
export type SignInLink = () => Promise<{ url: string } | { error: "limit" | "failed" }>;

/**
 * Copies a link that is still being made. Safari only lets a page write to the clipboard during
 * the tap, so the link goes in as a promise (ClipboardItem); elsewhere it's written once made.
 * The link is made once either way.
 */
async function copyMadeLink(make: SignInLink): Promise<"yes" | "no" | "limit"> {
  const made = make();
  const url = made.then((r) => ("url" in r ? r.url : null));
  try {
    if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
      const blob = url.then((u) => {
        if (!u) throw new Error("no link");
        return new Blob([u], { type: "text/plain" });
      });
      await navigator.clipboard.write([new ClipboardItem({ "text/plain": blob })]);
      return "yes";
    }
  } catch {
    // Not allowed here, or no link: tried below.
  }
  const r = await made;
  if (!("url" in r)) return r.error === "limit" ? "limit" : "no";
  try {
    await navigator.clipboard.writeText(r.url);
    return "yes";
  } catch {
    return "no";
  }
}

export function InAppCard({
  app,
  device,
  where,
  signInLink,
}: {
  app: BreakerApp;
  device: Device;
  where: InAppWhere;
  /** Fix 8 (Connect, signed in): the button copies a one-time sign-in link instead. */
  signInLink?: SignInLink;
}) {
  const [copied, setCopied] = useState<"yes" | "no" | "limit" | null>(null);
  const [busy, setBusy] = useState(false);
  const how = leaveSteps(device);
  const words = cardCopy(app, device, where, !!signInLink);
  const android = device === "android";

  const steps = <StepRow steps={how.steps} label={`How to open Waggle in ${how.browser}`} />;

  if (signInLink) {
    return (
      <section
        aria-labelledby="in-app-title"
        className="border-honey-border border-t-honey bg-surface flex flex-col gap-3 rounded-[18px] border border-t-4 p-4"
      >
        <div className="flex items-start gap-2.5">
          <span className="bee-bob shrink-0" aria-hidden>
            <svg width="34" height="23" viewBox="0 0 24 16">
              <BeeBody />
            </svg>
          </span>
          <div className="flex min-w-0 flex-col gap-1">
            <h2 id="in-app-title" className="font-display text-[19px] leading-tight font-semibold">
              {words.title}
            </h2>
            <p className="text-ink-2 text-[13.5px]">{words.body}</p>
          </div>
        </div>
        {android ? (
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              // Chrome opens the link itself: made on tap, then handed to Chrome.
              setBusy(true);
              const r = await signInLink();
              setBusy(false);
              const intent = "url" in r ? chromeIntentUrl(r.url) : null;
              if (intent) window.location.href = intent;
              else setCopied("url" in r ? "no" : r.error === "limit" ? "limit" : "no");
            }}
            className={buttonVariants({ variant: "primary", className: WIDE })}
          >
            {`Open in ${how.browser}`}
          </button>
        ) : copied === "yes" ? (
          <span
            className={cn(
              WIDE,
              "border-success/40 bg-success-soft text-success inline-flex items-center justify-center border font-semibold",
            )}
          >
            ✓ Copied
          </span>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setCopied(await copyMadeLink(signInLink));
              setBusy(false);
            }}
            className={buttonVariants({ variant: "primary", className: WIDE })}
          >
            {words.copyLabel}
          </button>
        )}
        {copied === "yes" && <PasteHint browser={how.browser} />}
        {copied === "limit" && (
          <p role="alert" className="text-danger text-[13px]">
            That’s a few links in an hour. Use the {how.menu} steps below, then sign in there.
          </p>
        )}
        {copied === "no" && (
          <p role="alert" className="text-danger text-[13px]">
            Couldn’t make the link here. Use the {how.menu} steps below, then sign in there.
          </p>
        )}
        {copied !== null && copied !== "yes" && steps}
        <OkLine>{words.footer}</OkLine>
      </section>
    );
  }

  return (
    <section
      aria-labelledby="in-app-title"
      className="border-honey-border border-t-honey bg-surface flex flex-col gap-3 rounded-[18px] border border-t-4 p-4"
    >
      <div className="flex items-start gap-2.5">
        <span className="bee-bob shrink-0" aria-hidden>
          <svg width="34" height="23" viewBox="0 0 24 16">
            <BeeBody />
          </svg>
        </span>
        <div className="flex min-w-0 flex-col gap-1">
          <h2 id="in-app-title" className="font-display text-[19px] leading-tight font-semibold">
            {words.title}
          </h2>
          <p className="text-ink-2 text-[13.5px]">{words.body}</p>
        </div>
      </div>

      {android ? (
        <>
          <a
            href="#"
            onClick={(e) => {
              // Built on tap from this page's plain address (the server can't see it).
              e.preventDefault();
              const page = plainPageUrl(window.location.href);
              const intent = page ? chromeIntentUrl(page) : null;
              if (intent) window.location.href = intent;
            }}
            className={buttonVariants({ variant: "primary", className: cn(WIDE, "no-underline") })}
          >
            Open in Chrome
          </a>
          <p className="text-ink-3 text-center text-[13px]">Didn’t open? Do it by hand:</p>
          {steps}
        </>
      ) : (
        steps
      )}

      <Divider />
      {copied === "yes" ? (
        <span
          className={cn(
            WIDE,
            "border-success/40 bg-success-soft text-success inline-flex items-center justify-center border font-semibold",
          )}
        >
          ✓ Copied
        </span>
      ) : (
        <button
          type="button"
          onClick={async () => setCopied((await copyPlainLink()) ? "yes" : "no")}
          className={buttonVariants({ variant: "secondary", className: WIDE })}
        >
          {words.copyLabel}
        </button>
      )}
      {copied === "yes" && <PasteHint browser={how.browser} />}
      {copied === "no" && (
        <p role="alert" className="text-danger text-[13px]">
          Couldn’t copy here. Use the {how.menu} steps above instead.
        </p>
      )}
      <OkLine>{words.footer}</OkLine>
    </section>
  );
}
