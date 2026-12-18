import "server-only";
import { getCurrentTenant } from "@/features/tenants";
import { platformLabel } from "@/lib/social/platforms";
import { createServerSupabase } from "@/lib/supabase/server";
import { loadMissedMessages } from "./data";
import { messageAge } from "./rules";

/** Pure: the list's title. */
export function missedTitle(count: number): string {
  return count === 1 ? "1 message too old to answer" : `${count} messages too old to answer`;
}

/**
 * Inbox → messages too old to answer (approved 19 Nov), for the open brand: read only, no draft,
 * no send. `where`: the apps to answer them in ("Instagram or Facebook").
 */
export async function loadMissedView() {
  const tenant = await getCurrentTenant();
  const supabase = await createServerSupabase();
  const messages = await loadMissedMessages(supabase, tenant.id);
  const now = new Date();
  const platforms = [...new Set(messages.map((m) => platformLabel(m.platform)))];
  return {
    title: missedTitle(messages.length),
    where: platforms.length ? platforms.join(" or ") : "Instagram",
    messages: messages.map((m) => ({ ...m, age: messageAge(m.receivedAt, now) })),
  };
}
