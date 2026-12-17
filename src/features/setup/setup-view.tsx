import Link from "next/link";
import { PlatformMark } from "@/components/app/platform-mark";
import { upgradeHref } from "@/features/billing";
import { HelpButton } from "@/features/feedback";
import { quietPathEnabled } from "@/lib/flags/quiet-path";
import { platformLabel } from "@/lib/social/platforms";
import { getServiceClient } from "@/lib/supabase/service";
import { TeachChoice } from "./ai-choice";
import { AiConnectScreen, AiPasteScreen, AiReviewScreen } from "./ai-screens";
import { BackGuard } from "./back-guard";
import { combsFilled } from "./card-first";
import { ConnectProblemBox, TryAgain } from "./connect-step-parts";
import { ConnectingScreen } from "./connecting-screen";
import type { ConnectProblem } from "./first-connect";
import { FirstReplyScreen } from "./first-reply-screen";
import { ReadingProvider } from "./reading-part";
import { StartingScan } from "./scan-view";
import { SetupChat } from "./setup-chat";
import { loadSetupScreen, type SetupScreenData } from "./setup-screen";
import { SetupFrame } from "./setup-shell";
import { Step2Story } from "./step2-story";

// Setup steps 2 and 3 (Walter's flow, one screen at a time; boards approved 20 Nov), on the
// first-connect engine. Step 1 (Connect) is /welcome. Which screen, and what it says:
// setup-screen.ts.

const BACK =
  "text-ink-2 hover:text-ink inline-flex min-h-11 items-center text-sm font-medium no-underline";

export async function SetupView({
  requested,
  connecting,
  problem = null,
  ai,
}: {
  requested: string | null;
  /** Connect your AI's open tab (?ai=claude). */
  ai?: string;
  connecting?: string;
  /** What a failed first connect came back with (23 Nov): said on the connecting screen. */
  problem?: ConnectProblem | null;
  /** Old links' "past the reading screen" (step 2 now reads in place): ignored. */
  go?: boolean;
}) {
  const s = await loadSetupScreen({ requested, connecting });
  switch (s.kind) {
    case "not-allowed":
      return (
        <main className="mx-auto w-full max-w-[640px] px-4 py-10">
          <h1 className="page-title">Setting up {s.brandName}</h1>
          <p className="text-ink-2 mt-2">
            An owner or admin sets this up. <Link href="/today">Go to Today</Link>
          </p>
        </main>
      );
    case "ai":
      return <AiScreens s={s} ai={ai} />;
    case "connecting":
      return <Connecting s={s} platform={connecting ?? ""} problem={problem} />;
    case "first-reply":
      return (
        <SetupFrame step={3} done={s.done} combs={combsFilled("first")} note={s.note}>
          <FirstReplyScreen {...s.reply} />
        </SetupFrame>
      );
    case "starting":
      // Connected moments ago, its read on its way: show reading and look again until it starts.
      // Onboarding P4 (owner, 11 Dec): it is the reading screen (S13) itself, in the same frame, so
      // nothing visibly swaps when the read starts.
      return (
        <SetupFrame
          step={2}
          done={s.done}
          wide={s.onFree && s.mayReply}
          combs={s.cardFirst ? combsFilled("reading") : null}
        >
          <StartingScan platformId={s.platformId} platform={s.platform} handle={s.handle} />
          {/* The Back rule's exceptions 2 and 5: no Back into the platform's sign-in. */}
          <BackGuard to="/connect" />
        </SetupFrame>
      );
    case "results":
      return <Results s={s} />;
    case "chat":
      return (
        <SetupFrame
          step={3}
          done={s.done}
          wayOut={!s.inApp && !s.chat.finished}
          combs={!s.inApp && s.cardFirst ? combsFilled(s.chat.finished ? "done" : "answers") : null}
          note={s.note}
          back={
            s.inApp ? (
              <Link href="/today" className={BACK}>
                ← Today
              </Link>
            ) : null
          }
        >
          <SetupChat {...s.chat} />
        </SetupFrame>
      );
  }
}

type Of<K extends SetupScreenData["kind"]> = Extract<SetupScreenData, { kind: K }>;

function AiScreens({ s, ai }: { s: Of<"ai">; ai?: string }) {
  const quiet = quietPathEnabled();
  const db = getServiceClient();
  return (
    <SetupFrame
      step={3}
      done={s.done}
      wayOut={!s.fromApp && !quiet}
      back={
        quiet ? (
          <Link href="/teach/business-info" className={BACK}>
            ← Business info
          </Link>
        ) : null
      }
    >
      {s.screen === "teach" && (
        <TeachChoice
          connected={s.connected}
          platform={s.platform}
          found={s.found}
          reading={s.reading}
        />
      )}
      {s.screen === "ai" && <AiConnectScreen ai={ai} />}
      {/* In the app (onboarding done): Business info is where it came from and where it goes back. */}
      {s.screen === "ai-review" && (
        <AiReviewScreen db={db} tenantId={s.tenantId} finished={s.fromApp} />
      )}
      {s.screen === "ai-paste" && (
        <AiPasteScreen db={db} tenantId={s.tenantId} businessName={s.businessName} />
      )}
    </SetupFrame>
  );
}

/**
 * Signed in, the account is on its way (board "Setup, start to finish", approved 23 Nov): the
 * connecting screen checks by itself and opens step 2; a failed sign-in says why in place.
 */
function Connecting({
  s,
  platform,
  problem,
}: {
  s: Of<"connecting">;
  platform: string;
  problem: ConnectProblem | null;
}) {
  return (
    <SetupFrame step={1} done={s.done}>
      {/* Free's "accounts used" only comes back to /welcome, never here. */}
      {problem && problem.kind !== "free-full" ? (
        <ConnectProblemBox
          problem={problem}
          hasBrand
          finishHref={s.onFree ? "/catch-up" : "/today"}
        />
      ) : (
        <ConnectingScreen
          label={platformLabel(platform)}
          mark={<PlatformMark platform={platform} size={44} />}
          retry={platform ? <TryAgain platform={platform} hasBrand /> : null}
          help={<HelpButton className="action-link font-semibold">Get help</HelpButton>}
        />
      )}
    </SetupFrame>
  );
}

function Results({ s }: { s: Of<"results"> }) {
  const { story } = s;
  return (
    <SetupFrame
      step={2}
      done={s.done}
      wide={s.onFree && s.mayReply && !story.quiet}
      combs={s.cardFirst ? combsFilled("reading") : null}
    >
      {/* The Back rule's exceptions 2 and 5 (onboarding P9): after connecting, the browser's
          Back never reopens the platform's sign-in; it goes to Connect. */}
      {!s.inApp && <BackGuard to="/connect" />}
      {/* Around the story: the reading goes on whichever scene shows. */}
      <ReadingProvider initial={story.progress} days={story.days} hold={story.hold ?? "go"}>
        <Step2Story
          {...story}
          // Free full: the chip opens the Solo pop-up for that platform on this page.
          more={story.more.map((m) => ({
            platform: m.platform,
            label: m.label,
            upgradeHref: m.upgrade
              ? upgradeHref("accounts", `/setup?platform=${encodeURIComponent(m.platform)}`)
              : null,
          }))}
          // Free's home is What's waiting; with a plan, Today.
          choice={story.choice && { ...story.choice, homeHref: s.onFree ? "/catch-up" : "/today" }}
        />
      </ReadingProvider>
    </SetupFrame>
  );
}
