import Link from "next/link";
import { BeeBody } from "@/components/app/bee";
import { BeeDance } from "@/components/app/bee-setup";
import { InAppGuard } from "@/features/auth";
import { recordInAppSwitch } from "@/features/tenants";
import { combsFilled } from "./card-first";
import { SetupCombs } from "./combs";
import type { Device, InApp } from "./connect-help";
import { InAppGate } from "./in-app-gate";
import { PRIMARY } from "./setup-frame";

// Card-first onboarding, after the card (board "Card-first onboarding", 5 · approved 30 Nov):
// back from Stripe's success, a short celebration (the bee dances once, about 2 s; reduced motion:
// a still bee), the first honeycomb filled, then straight to Connect: Connect Instagram, Connect
// Facebook, More… (every platform), and Connect later (the business name, then Today). Inside an
// app's own browser (#124) Instagram and Facebook can't sign in here, so the next step is opening
// Waggle in Safari or Chrome (the in-app card), said as the next step.

const SECONDARY =
  "border-line-strong bg-surface hover:border-honey text-ink inline-flex min-h-11 w-full items-center justify-center rounded-xl border px-4 text-sm font-semibold no-underline";

export function FreeMonthStarted({
  instagram,
  facebook,
  inApp,
  device,
}: {
  /** Instagram can connect now (Staff → Platforms). */
  instagram: boolean;
  facebook: boolean;
  inApp: InApp | null;
  device: Device;
}) {
  const browser = device === "ios" ? "Safari" : "Chrome";
  return (
    <section
      aria-labelledby="started-title"
      className="mx-auto flex w-full max-w-[420px] flex-col items-center gap-4 text-center"
    >
      <SetupCombs on={combsFilled("started")} />
      <div
        aria-hidden
        className="grid h-[110px] w-full place-items-center bg-[radial-gradient(circle_at_50%_55%,var(--honey-tint),transparent_70%)]"
      >
        <span className="motion-reduce:hidden">
          <BeeDance times={1} scale={0.6} />
        </span>
        <svg width="48" height="32" viewBox="0 0 24 16" className="hidden motion-reduce:block">
          <BeeBody flutter={false} />
        </svg>
      </div>
      <div className="flex flex-col gap-1">
        <h1 id="started-title" className="page-title">
          Your free month has started
        </h1>
        <p className="text-ink-2 m-0 text-[15px]">
          {inApp
            ? `Next: open Waggle in ${browser}, then connect your accounts`
            : "Next: connect your accounts"}
        </p>
      </div>
      <InAppGuard where="connect" record={recordInAppSwitch} />
      {inApp ? (
        <div className="w-full text-left">
          <InAppGate app={inApp} device={device} />
        </div>
      ) : (
        <div className="flex w-full flex-col gap-2">
          {instagram && (
            <Link
              href="/connect?before=instagram"
              scroll={false}
              className={`${PRIMARY} w-full no-underline`}
            >
              Connect Instagram
            </Link>
          )}
          {facebook && (
            <Link href="/connect?before=facebook" scroll={false} className={SECONDARY}>
              Connect Facebook
            </Link>
          )}
          <Link href="/connect?all=1" scroll={false} className={SECONDARY}>
            More…
          </Link>
        </div>
      )}
      <Link
        href="/connect?later=1"
        className="text-ink-2 hover:text-ink inline-flex min-h-10 items-center text-[13.5px] font-semibold underline"
      >
        Connect later
      </Link>
    </section>
  );
}
