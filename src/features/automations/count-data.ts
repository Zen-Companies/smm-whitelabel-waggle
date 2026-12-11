import "server-only";
import * as Sentry from "@sentry/nextjs";
import { cache } from "react";
import { planAllowsFollowUps } from "@/features/billing";
import { getSocialProvider } from "@/lib/social";
import { getServiceClient } from "@/lib/supabase/service";
import { automationsOnCount } from "./cards";
import { FOLLOWUP_SEQUENCE_NAME, loadFollowupSettings } from "./quiet-leads-store";

/**
 * "Automations · 5 on" (board "RAutomationsPage", 11 Dec): how many are on, read from Zernio
 * (comment automations, chat flows and links, sequences) and our follow-ups switch, once per
 * request. Short timeouts; null on any failure, and the count is just left out.
 */
export const loadAutomationsOn = cache(
  async (tenantId: string, profileId: string | null): Promise<number | null> => {
    try {
      const db = getServiceClient();
      const social = getSocialProvider();
      const opts = profileId ? { profileId, signal: AbortSignal.timeout(4_000) } : null;
      const [comments, flows, sequences, followups, followupsIncluded] = await Promise.all([
        opts ? social.listCommentAutomations(opts) : Promise.resolve([]),
        opts ? social.listWorkflows(opts) : Promise.resolve([]),
        opts
          ? social
              .listSequences(opts)
              .then((list) => list.filter((s) => s.name !== FOLLOWUP_SEQUENCE_NAME))
          : Promise.resolve([]),
        loadFollowupSettings(db, tenantId),
        planAllowsFollowUps(db, tenantId),
      ]);
      return automationsOnCount({
        comments,
        flows,
        sequences,
        followupsOn: !!(followupsIncluded && followups?.enabled),
      });
    } catch (error) {
      Sentry.captureException(error, { extra: { tenantId, step: "automations_on_count" } });
      return null;
    }
  },
);
