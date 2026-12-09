import { OkLine, StepRow } from "./step-drawings";
import { switchNote, switchSteps, type SwitchPlatform } from "./switch-steps-data";

// Moved from setup with the phone rescue (9 Dec): setup's "How to switch (30 sec)" and the
// "Didn't finish?" note on a phone show the same drawn steps.

/** The drawn steps for one platform and the "it's free" line. */
export function SwitchStepsBody({ platform }: { platform: SwitchPlatform }) {
  return (
    <>
      <StepRow
        steps={switchSteps(platform)}
        label={
          platform === "facebook"
            ? "How to make a Facebook Page"
            : platform === "tiktok"
              ? "How to switch TikTok to a business account"
              : "How to switch Instagram to business or creator"
        }
      />
      <OkLine>{switchNote(platform)}</OkLine>
    </>
  );
}
