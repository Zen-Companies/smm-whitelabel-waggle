import "server-only";
import { buttonVariants } from "@/components/ui/button";
import { getServiceClient } from "@/lib/supabase/service";
import { respondToInvite } from "./join-actions";

/** Open invites to this login's email (T56): the teams they can join. */
export async function loadPendingInvites(userId: string) {
  const { data } = await getServiceClient().rpc("invites_for_user", { p_user: userId });
  return (data ?? []).map((i) => ({
    id: i.invite_id,
    orgName: i.organization_name,
    organizationId: i.organization_id,
  }));
}

/**
 * Above the locked screen (no Free plan, 30 Nov): someone invited to a team joins it with no card
 * (they're on the owner's plan). Join or decline, as on /welcome.
 */
export function PendingInvites({ invites }: { invites: { id: string; orgName: string }[] }) {
  if (!invites.length) return null;
  return (
    <section
      aria-labelledby="pending-invites"
      className="border-honey bg-honey-tint/60 flex flex-col gap-3 rounded-xl border p-4"
    >
      <h2 id="pending-invites" className="m-0 text-[15px] font-semibold">
        {invites.length === 1 ? "An invite is" : `${invites.length} invites are`} waiting for you
      </h2>
      <p className="text-ink-2 m-0 text-[13px]">
        Joining a team needs no card: you’re on its plan.
      </p>
      {invites.map((i) => (
        <form
          key={i.id}
          action={respondToInvite}
          className="border-line bg-surface flex flex-wrap items-center gap-2 rounded-lg border p-3"
        >
          <input type="hidden" name="inviteId" value={i.id} />
          <b className="min-w-0 flex-1 font-semibold">{i.orgName}</b>
          <button
            type="submit"
            name="intent"
            value="join"
            className={buttonVariants({ variant: "primary" })}
          >
            Join
          </button>
          <button
            type="submit"
            name="intent"
            value="decline"
            className={buttonVariants({ variant: "secondary" })}
          >
            Decline
          </button>
        </form>
      ))}
    </section>
  );
}
