import { getCurrentUser } from "@/lib/supabase/server";
import { getServiceClient } from "@/lib/supabase/service";
import { eligibleNudges, loadEarlier } from "./server";
import { FeedbackWidget } from "./widget";

/** The Feedback button and panel for the signed-in person, on every page of the app. */
export async function Feedback({
  orgId,
  tenantId,
  hideOnPhone = false,
  hideButton = false,
}: {
  /** No floating button (the app shell has its own ways in). */
  hideButton?: boolean;
  orgId: string | null;
  tenantId: string | null;
  /** Onboarding steps (HIG pass, 7 Dec): on a phone the button would cover the pinned main
   *  action; "Need help?" in the header is the way in there. */
  hideOnPhone?: boolean;
}) {
  const user = await getCurrentUser();
  const db = getServiceClient();
  const [earlier, nudges] = await Promise.all([loadEarlier(db, user.id), eligibleNudges(db, user)]);
  return (
    <FeedbackWidget
      orgId={orgId}
      tenantId={tenantId}
      earlier={earlier}
      nudges={nudges}
      hideOnPhone={hideOnPhone}
      hideButton={hideButton}
    />
  );
}
