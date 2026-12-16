import Link from "next/link";
import { BeeBody } from "@/components/app/bee";
import { StateMark } from "@/components/app/state-mark";
import { buttonVariants } from "@/components/ui/button";
import {
  connectAccount,
  ConnectTrouble,
  FinishOnComputerButton,
  isFinishPlatform,
} from "@/features/accounts";
import { platformLabel } from "@/lib/social/platforms";
import { appSwitchTip, connectHint } from "@/lib/social/connect-hints";
import { connectFirstAccount, sendFinishLinkFromConnect } from "./actions";
import { ExitLink } from "./exit-link";
import { ConnectSubmit } from "./connect-pending";
import { didntConnectTitle, type ConnectProblem } from "./first-connect";
import { beforeConnectChecks, switchSteps } from "./connect-help";
import { PRIMARY, QUIET, SECONDARY } from "./setup-frame";
import { OkLine, PROGRESS_SAVED, StepRow } from "@/features/auth";
import { HelpButton } from "@/features/feedback";

// Setup step 1's states around leaving for a sign-in (board "Setup, start to finish", approved
// 23 Nov): "Before you connect", what came back wrong, and Free with its account used.

/** Instagram, Facebook and TikTok: Waggle says what to sign in with first (connect-help). */
export { BEFORE_CONNECT } from "./connect-help";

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
export function BeforeConnect({
  platform,
  hasBrand,
  phone = false,
  started = null,
}: {
  platform: string;
  hasBrand: boolean;
  /** On a phone: the "come back to this tab" tip for Instagram, Facebook and TikTok (9 Dec). */
  phone?: boolean;
  /** Opened from "Finish on my computer": the line saying it started on the phone (9 Dec). */
  started?: string | null;
}) {
  const label = platformLabel(platform);
  // The account this platform needs: the same line as its tile (connect-hints, from Zernio's
  // docs). It said "business or creator account" for every platform, Instagram's rule (7 Dec).
  const { checks, tip, login, password, permission } = beforeConnectChecks(platform, label, phone);
  return (
    <section aria-labelledby="before-connect-title" className="flex flex-col gap-4">
      <span className="bee-bob self-center">
        <Bee width={44} />
      </span>
      <h2 id="before-connect-title" className="font-display pr-8 text-[22px] font-semibold">
        Before you connect {label}
      </h2>
      {started && <p className="text-ink-2 -mt-2 text-sm">{started}</p>}
      <ul className="border-line bg-surface flex flex-col gap-2 rounded-xl border px-4 py-3 text-sm">
        {checks.map((check) => (
          <li key={check} className="flex items-center gap-2">
            <StateMark state="working" />
            <span>{check}</span>
          </li>
        ))}
      </ul>
      <div className="text-ink-2 flex flex-col gap-1.5 text-sm">
        <p>{login}</p>
        {password && <p>{password}</p>}
        <p>{permission}</p>
      </div>
      {tip && <p className="text-ink-2 text-[13px]">{tip}</p>}
      {/* HIG (7 Dec): on a phone the main action full width, "Pick another" full width under
          it, "Having trouble?" last. On a computer one footer row: "Having trouble?" on the left,
          Pick another · Continue on the right, the same height, corners and weight. */}
      {/* The tips open on their own full-width line under the buttons (QA, 16 Dec): the toggle
          and the list are direct children of this row (ConnectTrouble "contents"), and the row
          wraps on a computer. */}
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
        <ConnectTrouble
          className="contents"
          buttonClassName="order-3 self-start whitespace-nowrap sm:order-1 sm:mr-auto sm:self-center"
          tipsClassName="order-4 w-full sm:basis-full"
        />
        {/* Replace (onboarding audit, 10 Dec): Back after Pick another doesn't reopen this. */}
        <Link
          href="/connect"
          replace
          scroll={false}
          className={`${SECONDARY} order-2 w-full whitespace-nowrap sm:w-auto`}
        >
          Pick another
        </Link>
        {/* Phones (board "Connect friction", approved 15 Dec): the computer, offered before any
            try, under Pick another. */}
        {phone && isFinishPlatform(platform) && (
          <div className="order-2 w-full sm:hidden">
            <FinishOnComputerButton
              platform={platform}
              label={label}
              buttonLabel="Do it on my computer"
              send={sendFinishLinkFromConnect}
            />
          </div>
        )}
        <ConnectForm
          platform={platform}
          hasBrand={hasBrand}
          className="order-1 w-full sm:order-3 sm:w-auto"
        >
          <ConnectSubmit
            platform={label}
            className={`${PRIMARY} w-full whitespace-nowrap sm:w-auto`}
          >
            Continue to {label}
          </ConnectSubmit>
        </ConnectForm>
      </div>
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
      {/* M1 (owner, 11 Dec): the Solo offer is onboarding's plan screen (S31), not this one. */}
      <Link
        href="/connect-more?from=dms"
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
    <ExitLink how="finish_later" to={href} className={QUIET}>
      Finish later
    </ExitLink>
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
/**
 * Walter's 3b (combined onboarding, approved 5 Dec): every connect problem in one layout, a soft
 * red "!" on top, the reason as the title, plain steps, Try again. Our reasons (fix 3b) kept.
 */
const PROBLEM_BOX =
  "border-line bg-surface flex flex-col items-center gap-3 rounded-2xl border px-5 py-6 text-center";

/**
 * What this platform needs before connecting (7 Dec), and on a phone the app tip (9 Dec): under a
 * failed or cancelled connect, so the owner sees why before trying again.
 */
function NeedsHint({ platform, phone }: { platform: string; phone: boolean }) {
  const detail = connectHint(platform)?.detail;
  const tip = appSwitchTip(platform, phone);
  if (!detail && !tip) return null;
  return (
    <div className="bg-subtle text-ink-2 flex w-full max-w-[440px] flex-col gap-1 rounded-xl px-3.5 py-2.5 text-left text-[13px]">
      {detail && <p>{detail}</p>}
      {tip && <p>{tip}</p>}
    </div>
  );
}

function ProblemMark() {
  return (
    <span
      aria-hidden
      className="bg-danger-soft text-danger inline-flex size-12 items-center justify-center rounded-full text-[22px] font-bold"
    >
      !
    </span>
  );
}

export function ConnectProblemBox({
  problem,
  hasBrand,
  finishHref = "/today",
  phone = false,
}: {
  problem: Exclude<ConnectProblem, { kind: "free-full" }>;
  hasBrand: boolean;
  finishHref?: string;
  /** On a phone: the "come back to this tab" tip (Instagram, Threads, Facebook, TikTok). */
  phone?: boolean;
}) {
  if (problem.kind === "message") {
    return (
      <section role="alert" className={PROBLEM_BOX}>
        <ProblemMark />
        <p className="text-ink text-sm">{problem.text}</p>
        <span className="flex flex-wrap items-center justify-center gap-3">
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
      <section role="alert" className={PROBLEM_BOX}>
        <ProblemMark />
        <h2 className="font-display text-[22px] leading-tight font-semibold">
          {didntConnectTitle(problem.platform, problem.reason)}
        </h2>
        <p className="text-ink-2 max-w-[440px] text-sm">{problem.body}</p>
        <NeedsHint platform={problem.platform} phone={phone} />
        <GetHelp />
        <span className="flex flex-wrap items-center justify-center gap-3">
          <Link href="/connect" className={QUIET}>
            Connect another platform
          </Link>
          <TryAgain platform={problem.platform} hasBrand={hasBrand} />
        </span>
      </section>
    );
  }
  if (problem.kind === "facebook-no-page" && problem.why === "not-admin") {
    return (
      <section role="alert" className={PROBLEM_BOX}>
        <ProblemMark />
        <h2 className="font-display text-[22px] leading-tight font-semibold">
          You&apos;re not an admin of that Page
        </h2>
        <p className="text-ink-2 max-w-[440px] text-sm">
          Ask its admin to add you in the Page&apos;s settings, or connect Instagram instead.
        </p>
        <span className="flex flex-wrap items-center justify-center gap-3">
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
    // Walter's 3b, in his words (the Page's name isn't known here, so "your Page").
    return (
      <section role="alert" className={PROBLEM_BOX}>
        <ProblemMark />
        <h2 className="font-display text-[22px] leading-tight font-semibold">
          Facebook didn&apos;t give us access
        </h2>
        <p className="text-ink-2 max-w-[440px] text-sm">
          Some boxes were unticked in the Facebook window, so Waggle can&apos;t see your Page&apos;s
          messages yet.
        </p>
        <div className="border-line bg-page w-full max-w-[440px] rounded-xl border p-3.5 text-left">
          <p className="text-sm font-semibold">Try it like this</p>
          <ol className="text-ink-2 mt-1.5 flex list-decimal flex-col gap-1 pl-5 text-sm">
            <li>
              Tap <b className="text-ink">Try again</b> below.
            </li>
            <li>Leave every box ticked in the Facebook window.</li>
            <li>Pick your business Page when Facebook asks which Page.</li>
          </ol>
        </div>
        <p className="bg-honey-tint/60 text-ink-2 w-full max-w-[440px] rounded-xl px-3.5 py-2.5 text-left text-[13px]">
          Only admins of a Page can connect it.
        </p>
        <span className="flex flex-wrap items-center justify-center gap-3">
          <Link href="/connect" className={QUIET}>
            Connect a different account instead
          </Link>
          <TryAgain platform="facebook" hasBrand={hasBrand} />
        </span>
      </section>
    );
  }
  if (problem.kind === "facebook-no-page") {
    return (
      <section role="alert" className={PROBLEM_BOX}>
        <ProblemMark />
        <h2 className="font-display text-[22px] leading-tight font-semibold">
          No Page came back from Facebook
        </h2>
        <p className="text-ink-2 max-w-[440px] text-sm">
          In the Facebook window, tap <b>Edit previous settings</b> and tick your business Page. No
          Page yet? Create one at facebook.com/pages/create first.
        </p>
        <span className="flex flex-wrap items-center justify-center gap-3">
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
      <section role="alert" className={PROBLEM_BOX}>
        <ProblemMark />
        <h2 className="font-display text-[22px] leading-tight font-semibold">
          {label} sign-in was cancelled
        </h2>
        <NeedsHint platform={problem.platform} phone={phone} />
        <span className="flex flex-wrap items-center justify-center gap-3">
          <Link href="/connect" className={QUIET}>
            Connect another platform
          </Link>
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
