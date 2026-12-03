import { processDueItems, type Steps } from "@/features/inbox";
import { claimItem, createDeadline } from "@/lib/jobs";
import type { ServiceClient } from "@/lib/supabase/service";

/** How long the run right after Try again may take before the job takes over. */
const INLINE_MS = 40_000;

/**
 * "Try again" (4 Dec): read, sort and write the reply right away instead of waiting for the next
 * job run (up to a minute). Sending stays with the job (rule 7). If the item is busy or a step
 * is missing, nothing happens here and the job picks it up as usual.
 */
export async function retryNow(
  deps: { db: ServiceClient; steps: Steps },
  itemId: string,
): Promise<void> {
  const steps: Steps = {
    ...(deps.steps.new ? { new: deps.steps.new } : {}),
    ...(deps.steps.classified ? { classified: deps.steps.classified } : {}),
    ...(deps.steps.drafted ? { drafted: deps.steps.drafted } : {}),
  };
  if (!steps.new) return;
  const claimed = await claimItem(deps.db, itemId, "new");
  if (!claimed) return;
  let handedOut = false;
  await processDueItems({
    db: deps.db,
    steps,
    deadline: createDeadline({ maxMs: INLINE_MS, claimUntilMs: INLINE_MS, minItemMs: 1_000 }),
    // Just this item, once.
    claim: async () => {
      if (handedOut) return [];
      handedOut = true;
      return [claimed];
    },
  });
}
