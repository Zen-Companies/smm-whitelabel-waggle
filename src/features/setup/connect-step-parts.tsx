import Link from "next/link";
import { BeeBody } from "@/components/app/bee";
import { StateMark } from "@/components/app/state-mark";
import { buttonVariants } from "@/components/ui/button";
import { connectAccount, ConnectTrouble } from "@/features/accounts";
import { platformLabel } from "@/lib/social/platforms";
import { connectFirstAccount } from "./actions";
import { ConnectSubmit } from "./connect-pending";
import { didntConnectTitle, type ConnectProblem } from "./first-connect";
import { switchSteps } from "./connect-help";
import { PRIMARY, QUIET } from "./setup-frame";
import { OkLine, PROGRESS_SAVED, StepRow } from "@/features/auth";
import { HelpButton } from "@/features/feedback";

// Setup step 1's states around leaving for a sign-in (board "Setup, start to finish", approved
// 23 Nov): "Before you connect", what came back wrong, and Free with its account used.

/** Instagram and Facebook: where a personal account fails, so Waggle says what to sign in with. */
export const BEFORE_CONNECT = new Set<string>(["instagram", "facebook"]);

function Bee({ width = 30 }: { width?: number }) {
  return (
    <svg width={width} height={Math.round((width * 16) / 24)} viewBox="0 0 24 16" aria-hidden>
      <BeeBody />
    </svg>
  );
}

/** A form that starts the connect: the normal one, or the first one that makes the brand. */
function ConnectForm({
  platform,
  hasBrand,
  children,
  className,
}: {
  platform: string;
  hasBrand: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <form action={hasBrand ? connectAccount : connectFirstAccount} className={className}>
      <input type="hidden" name="platform" value={platform} />
      <input type="hidden" name="back" value="/connect" />
      {children}
    </form>
  );
}

/** "Before you connect Instagram": two checks, then Continue (it shows the bee while it goes). */
export function BeforeConnect({ platform, hasBrand }: { platform: string; hasBrand: boolean }) {
  const label = platformLabel(platform);
  return (
    <section aria-labelledby="before-connect-title" className="card flex flex-col gap-4 p-5 md:p-6">
      <span className="bee-bob self-center">
        <Bee width={44} />
      </span>
      <h2 id="before-connect-title" className="font-display text-[22px] font-semibold">
        Before you connect {label}
      </h2>
      <ul className="border-line bg-surface flex flex-col gap-2 rounded-xl border px-4 py-3 text-sm">
        <li className="flex items-center gap-2">
          <StateMark state="working" />
          <span>
            Use a <b className="font-semibold">business or creator</b> account
          </span>
        </li>
        <li className="flex items-center gap-2">
          <StateMark state="working" />
          <span>Log in to your business’s {label}, the one customers message</span>
        </li>
      </ul>
      <div className="flex flex-wrap items-center justify-end gap-3">
        <Link href="/connect" scroll={false} className="action-link text-sm">
          Pick another
        </Link>
        <ConnectForm platform={platform} hasBrand={hasBrand}>
          <ConnectSubmit platform={label} className={PRIMARY}>
            Continue to {label}
          </ConnectSubmit>
        </ConnectForm>
      </div>
      <ConnectTrouble className="self-start" />
    </section>
  );
}

/** Free with its accounts used: Solo in place, not a trip to the plan page. */
export function FreeFullCard({
  accounts,
  soloAccounts,
}: {
  accounts: number;
  soloAccounts: number;
}) {
  const n = (k: number) => (k === 1 ? "1 platform" : `${k} platforms`);
  return (
    <div role="status" className="card flex flex-wrap items-center gap-3 px-4 py-3">
      <Bee />
      <p className="min-w-[200px] flex-1 text-sm">
        <b className="font-semibold">Free connects {n(accounts)}.</b> Solo connects{" "}
        {n(soloAccounts)}.
      </p>
      {/* The plan picker (board "The Free flow", screen 8), not a pop-up over setup. */}
      <Link
        href="/connect-more"
        scroll={false}
        className={buttonVariants({ variant: "secondary" })}
      >
        See Solo
      </Link>
    </div>
  );
}

/** Setup's way out, in a problem box: /today, or /catch-up on Free (no dashboard, 2 Dec). */
function FinishLaterLink({ href }: { href: string }) {
  return (
    <Link href={href} className={QUIET}>
      Finish later
    </Link>
  );
}

function GetHelp({ still = true }: { still?: boolean }) {
  return (
    <p className="text-ink-2 text-sm">
      {still ? "Still stuck? " : ""}
      <HelpButton className="action-link font-semibold">Get help</HelpButton>
    </p>
  );
}

/** Try again: the same connect, started over (a server form; client screens get it as a node). */
export function TryAgain({
  platform,
  hasBrand,
  children = "Try again",
}: {
  platform: string;
  hasBrand: boolean;
  children?: string;
}) {
  const label = platformLabel(platform);
  return (
    <ConnectForm platform={platform} hasBrand={hasBrand}>
      <ConnectSubmit platform={label} className={PRIMARY}>
        {children}
      </ConnectSubmit>
    </ConnectForm>
  );
}

/**
 * What came back from the sign-in, in place (Fix 3b, approved 4 Dec): a personal Instagram (switch
 * it, try again, or pick another), a cancelled sign-in, a platform's "didn't connect" with its plain
 * reason, Facebook's two "no Page" cases, or our own connect banner's words. Every one has a way on.
 * `finishHref` is setup's way out: /today, or /catch-up on Free.
 */
export function ConnectProblemBox({
  problem,
  hasBrand,
  finishHref = "/today",
}: {
  problem: Exclude<ConnectProblem, { kind: "free-full" }>;
  hasBrand: boolean;
  finishHref?: string;
}) {
  if (problem.kind === "message") {
    return (
      <section role="alert" className="card flex flex-col gap-3 p-5">
        <p className="text-ink text-sm">{problem.text}</p>
        <span className="flex flex-wrap items-center justify-end gap-3">
          <FinishLaterLink href={finishHref} />
          {problem.platform ? (
            <TryAgain platform={problem.platform} hasBrand={hasBrand} />
          ) : (
            <Link href="/connect" className={PRIMARY}>
              Try again
            </Link>
          )}
        </span>
      </section>
    );
  }
  if (problem.kind === "didnt-connect") {
    return (
      <section role="alert" className="card flex flex-col gap-3 p-5">
        <h2 className="font-display text-[20px] font-semibold">
          {didntConnectTitle(problem.platform, problem.reason)}
        </h2>
        <p className="text-ink-2 text-sm">{problem.body}</p>
        <GetHelp />
        <span className="flex flex-wrap items-center justify-end gap-3">
          {problem.reason ? (
            <Link href="/connect" className={QUIET}>
              Connect another platform
            </Link>
          ) : (
            <FinishLaterLink href={finishHref} />
          )}
          <TryAgain platform={problem.platform} hasBrand={hasBrand} />
        </span>
      </section>
    );
  }
  if (problem.kind === "facebook-no-page" && problem.why === "not-admin") {
    return (
      <section role="alert" className="card flex flex-col gap-3 p-5">
        <h2 className="font-display text-[20px] font-semibold">
          You&apos;re not an admin of that Page
        </h2>
        <p className="text-ink-2 text-sm">
          Ask its admin to add you in the Page&apos;s settings, or connect Instagram instead.
        </p>
        <span className="flex flex-wrap items-center justify-end gap-3">
          <Link href="/connect" className={QUIET}>
            Connect another platform
          </Link>
          <TryAgain platform="instagram" hasBrand={hasBrand}>
            Connect Instagram
          </TryAgain>
        </span>
      </section>
    );
  }
  if (problem.kind === "facebook-no-page" && problem.why === "declined") {
    return (
      <section role="alert" className="card flex flex-col gap-3 p-5">
        <h2 className="font-display text-[20px] font-semibold">
          Tick your Page when Facebook asks
        </h2>
        <p className="text-ink-2 text-sm">
          In the Facebook window, tap <b>Edit previous settings</b> and tick your business Page.
        </p>
        <span className="flex flex-wrap items-center justify-end gap-3">
          <Link href="/connect" className={QUIET}>
            Another platform
          </Link>
          <TryAgain platform="facebook" hasBrand={hasBrand}>
            Try Facebook again
          </TryAgain>
        </span>
      </section>
    );
  }
  if (problem.kind === "facebook-no-page") {
    return (
      <section role="alert" className="card flex flex-col gap-3 p-5">
        <h2 className="font-display text-[20px] font-semibold">No Page came back from Facebook</h2>
        <p className="text-ink-2 text-sm">
          In the Facebook window, tap <b>Edit previous settings</b> and tick your business Page. No
          Page yet? Create one at facebook.com/pages/create first.
        </p>
        <span className="flex flex-wrap items-center gap-3">
          <TryAgain platform="facebook" hasBrand={hasBrand}>
            Try Facebook again
          </TryAgain>
          <Link href="/connect" className={QUIET}>
            Connect something else
          </Link>
        </span>
      </section>
    );
  }
  if (problem.kind === "cancelled") {
    const label = platformLabel(problem.platform);
    return (
      <section role="alert" className="card flex flex-col gap-3 p-5">
        <h2 className="font-display text-[20px] font-semibold">{label} sign-in was cancelled</h2>
        <span className="self-start">
          <TryAgain platform={problem.platform} hasBrand={hasBrand} />
        </span>
      </section>
    );
  }
  // Connect fix 2 (approved 24 Nov): the switch steps already open, only Instagram's (we know
  // which one failed); one primary, "I switched, try again"; free, posts kept, progress saved.
  return (
    <section aria-labelledby="personal-title" className="flex flex-col gap-3">
      <div
        role="alert"
        className="border-danger-border bg-danger-soft flex flex-col gap-3 rounded-xl border p-4"
      >
        <div className="flex flex-col gap-1">
          <h2 id="personal-title" className="text-danger text-[15px] font-semibold">
            That’s a personal Instagram
          </h2>
          <p className="text-ink text-sm">
            Waggle needs a business or creator account. Switching is free and takes 30 seconds. Your
            posts and followers stay the same.
          </p>
        </div>
        <div className="bg-surface rounded-xl p-3">
          <StepRow
            steps={switchSteps("instagram")}
            label="How to switch Instagram to business or creator"
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-3">
        <Link href="/connect" className={QUIET}>
          Connect another account
        </Link>
        <ConnectForm platform="instagram" hasBrand={hasBrand}>
          <ConnectSubmit platform="Instagram" className={PRIMARY}>
            I switched, try again
          </ConnectSubmit>
        </ConnectForm>
      </div>
      <OkLine>{PROGRESS_SAVED}</OkLine>
    </section>
  );
}

/** The "I switched, connect …" button under the switch steps (a connect form, made here). */
export function SwitchedConnect({
  platform,
  hasBrand,
}: {
  platform: "instagram" | "facebook" | "tiktok";
  hasBrand: boolean;
}) {
  const label = platformLabel(platform);
  return (
    <ConnectForm platform={platform} hasBrand={hasBrand}>
      <ConnectSubmit platform={label} className={PRIMARY}>
        {platform === "facebook"
          ? "I have a Page, connect Facebook"
          : `I switched, connect ${label}`}
      </ConnectSubmit>
    </ConnectForm>
  );
}
