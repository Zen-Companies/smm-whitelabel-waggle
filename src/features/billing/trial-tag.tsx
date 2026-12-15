import {
  ConversionTag,
  conversionEventId,
  matchKeys,
  sendServerConversion,
} from "@/features/ad-tracking";
import { getCurrentUser } from "@/lib/supabase/server";
import { loadTrialConversion } from "./trial-conversion";

/**
 * StartTrial or Subscribe for the ads (17 and 19 Nov): on Stripe's return from a first-time plan
 * checkout, only after Stripe confirms that checkout started this organization's trial or plan.
 */
export async function TrialConversionTag({
  sessionId,
  orgId,
}: {
  sessionId: unknown;
  orgId: string;
}) {
  const trial = await loadTrialConversion(sessionId, orgId);
  if (!trial?.first) return null;
  const user = await getCurrentUser();
  const keys = matchKeys(user.id, user.email);
  // The server's copy for the ads (14 Dec), same event id as the tag. A reload sends it again
  // and the ad platform keeps one.
  await sendServerConversion({
    event: trial.kind === "trial" ? "StartTrial" : "Subscribe",
    key: trial.sessionId,
    userId: user.id,
    email: user.email,
    valueUsd: trial.valueUsd,
  });
  return (
    <ConversionTag
      event={trial.kind === "trial" ? "StartTrial" : "Subscribe"}
      eventId={conversionEventId(
        trial.kind === "trial" ? "StartTrial" : "Subscribe",
        trial.sessionId,
      )}
      em={keys.em}
      externalId={keys.externalId}
      valueUsd={trial.valueUsd}
      plan={trial.plan}
    />
  );
}
