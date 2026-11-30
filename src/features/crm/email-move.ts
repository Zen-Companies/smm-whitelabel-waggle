// email_changed (Walter, 30 Nov): the person's HighLevel contact moves to the new address before
// the event goes out, so the upsert that follows lands on it instead of making a second contact.

import { GhlError, type GhlClient } from "@/lib/ghl/client";

export type EmailMoveResult =
  /** The contact now has the new email. */
  | { moved: string }
  /** The new address already had its own contact in HighLevel: the event goes there. */
  | { taken: true }
  /** No contact had the old address: the upsert makes the first one. */
  | { none: true };

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Moves the contact: the one Waggle last sent to (`knownId`, from crm_events.ghl_contact_id),
 * else the one with the old email. A known id HighLevel no longer has (404) falls back to the old
 * email. Other failures throw, so the queue retries.
 */
export async function moveContactEmail(
  client: GhlClient,
  input: { knownId: string | null; oldEmail: string; newEmail: string },
): Promise<EmailMoveResult> {
  if (!input.oldEmail || same(input.oldEmail, input.newEmail)) return { none: true };
  const tryMove = async (id: string): Promise<EmailMoveResult | "gone"> => {
    try {
      await client.updateContactEmail(id, input.newEmail);
      return { moved: id };
    } catch (err) {
      if (err instanceof GhlError && err.status === 404) return "gone";
      // Another contact already has the new address (email uniqueness): never a duplicate.
      if (err instanceof GhlError && (err.status === 400 || err.status === 409)) {
        return { taken: true };
      }
      throw err;
    }
  };
  if (input.knownId) {
    const r = await tryMove(input.knownId);
    if (r !== "gone") return r;
  }
  const byOld = await client.findContactId(input.oldEmail);
  if (!byOld || byOld === input.knownId) return { none: true };
  const r = await tryMove(byOld);
  return r === "gone" ? { none: true } : r;
}
