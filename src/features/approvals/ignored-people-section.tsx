import { EmptySpot } from "@/components/app/empty-spot";
import { listIgnoredPeople } from "@/features/inbox";
import { can } from "@/features/orgs";
import { getCurrentTenant } from "@/features/tenants";
import { platformLabel } from "@/lib/social/platforms";
import { createServerSupabase } from "@/lib/supabase/server";
import { viewerTimeZone } from "@/lib/time/viewer-zone";
import { StopIgnoringButton } from "./ignore-person";
import { ignoredSinceLine, initialsOf } from "./ignore-words";

/**
 * Settings › Ignored people (approved 9 Dec, board "Ignore a person", S2): everyone ignored for
 * this business, each with Stop ignoring (Owners and Admins). Read with the owner's client (RLS:
 * members read inbox_senders).
 */
export async function IgnoredPeopleSection() {
  const [tenant, supabase, timeZone] = await Promise.all([
    getCurrentTenant(),
    createServerSupabase(),
    viewerTimeZone(),
  ]);
  const people = await listIgnoredPeople(supabase, tenant.id);
  const canChange = can(tenant.role, "brand.settings");
  return (
    <section className="flex flex-col gap-4" aria-labelledby="ignored-heading">
      <div>
        <h2 id="ignored-heading" className="section-title">
          Ignored people
        </h2>
        <p className="meta">
          Waggle doesn&apos;t draft or send replies to these people, and their messages go to
          Hidden. Automations can still message them.
        </p>
      </div>
      {people.length === 0 ? (
        <EmptySpot>No one is ignored.</EmptySpot>
      ) : (
        <ul className="card flex flex-col divide-y" aria-label="Ignored people">
          {people.map((p) => (
            <li key={p.itemId} className="flex min-h-14 items-center gap-3 px-4 py-2">
              <span
                aria-hidden
                className="bg-subtle text-ink-2 inline-flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
              >
                {initialsOf(p.name)}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-medium">{p.name}</span>
                <span className="text-ink-2 truncate text-sm">
                  {ignoredSinceLine(platformLabel(p.platform), p.ignoredAt, timeZone)}
                </span>
              </span>
              {canChange && <StopIgnoringButton itemId={p.itemId} />}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
