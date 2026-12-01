import Link from "next/link";
import { can } from "@/features/orgs";
import { getCurrentTenant } from "@/features/tenants";
import { platformLabel } from "@/lib/social/platforms";
import { createServerSupabase } from "@/lib/supabase/server";
import { getServiceClient } from "@/lib/supabase/service";
import { viewerTimeZone } from "@/lib/time/viewer-zone";
import { approvalCardLine, postTitle } from "./approval";
import { ApprovalControls } from "./approval-buttons";
import { loadPeople } from "./post-approval";
import { dateTimeIn } from "./post-time";

// Today (Posts Round 5, part 2; board section 3): an Editor's post waiting for the Owner's OK,
// "Jonah wants to post "New winter menu is here" · Fri 9:00 AM · Instagram, Facebook" with
// Approve, Edit and Send back with a note. An Editor sees their posts that were sent back, with
// the note. Nothing shows when there's nothing to do.

const SHOWN = 5;

export async function PostApprovals() {
  const tenant = await getCurrentTenant();
  const approver = can(tenant.role, "posts.approve");
  if (!approver && !can(tenant.role, "posts.write")) return null;
  const supabase = await createServerSupabase();
  let q = supabase
    .from("posts")
    .select(
      "id, content, status, scheduled_for, queued, target_account_ids, submitted_by, review_note",
    )
    .eq("tenant_id", tenant.id);
  q = approver
    ? q.eq("status", "waiting_approval")
    : q.eq("status", "sent_back").eq("submitted_by", tenant.userId);
  const { data: posts } = await q.order("submitted_at", { ascending: true }).limit(SHOWN + 1);
  if (!posts?.length) return null;

  const [timeZone, { data: accounts }, people] = await Promise.all([
    viewerTimeZone(),
    supabase.from("social_accounts").select("id, platform").eq("tenant_id", tenant.id),
    loadPeople(getServiceClient(), tenant.id).catch(() => []),
  ]);
  const platformOf = new Map((accounts ?? []).map((a) => [a.id, platformLabel(a.platform)]));
  const nameOf = new Map(people.map((p) => [p.userId, p.name]));
  const when = (p: (typeof posts)[number]) =>
    p.queued
      ? "Next free time"
      : p.scheduled_for
        ? dateTimeIn(p.scheduled_for, timeZone)
        : "As soon as it's approved";

  if (!approver) {
    return (
      <section className="card p-6" aria-labelledby="sent-back-title">
        <h2 id="sent-back-title" className="section-title">
          {posts.length === 1 ? "A post was sent back" : "Posts sent back"}
        </h2>
        <ul className="mt-3 flex flex-col">
          {posts.slice(0, SHOWN).map((p) => (
            <li
              key={p.id}
              className="border-line flex flex-col gap-1.5 border-b py-3 last:border-b-0"
            >
              <span className="text-[15px] font-semibold">
                &ldquo;{postTitle(p.content)}&rdquo;
              </span>
              {p.review_note && (
                <span className="bg-honey-tint text-ink rounded-xl px-3 py-2 text-sm">
                  {p.review_note}
                </span>
              )}
              <Link
                href={`/posts?post=${p.id}`}
                className="action-link with-arrow self-start text-sm"
              >
                Open the post
              </Link>
            </li>
          ))}
        </ul>
      </section>
    );
  }

  return (
    <section className="card p-6" aria-labelledby="approvals-title">
      <h2 id="approvals-title" className="section-title">
        {posts.length === 1 ? "A post is waiting for your OK" : "Posts waiting for your OK"}
      </h2>
      <p className="text-ink-3 mt-1 text-sm">
        Nothing goes out until you approve it, even when its time comes.
      </p>
      <ul className="mt-3 flex flex-col">
        {posts.slice(0, SHOWN).map((p) => (
          <li
            key={p.id}
            className="border-line flex flex-col gap-2.5 border-b py-3.5 last:border-b-0"
          >
            <p className="min-w-[200px] text-sm">
              {approvalCardLine({
                author: (p.submitted_by && nameOf.get(p.submitted_by)) || "",
                content: p.content,
                when: when(p),
                platforms: p.target_account_ids.flatMap((id) => platformOf.get(id) ?? []),
              })}
            </p>
            <ApprovalControls
              postId={p.id}
              editHref={`/posts?edit=${p.id}`}
              picker={{ timeZone, chips: null, busyDays: [] }}
            />
          </li>
        ))}
      </ul>
      {posts.length > SHOWN && (
        <Link href="/posts?view=list" className="action-link with-arrow mt-2 inline-flex text-sm">
          See all in Posts
        </Link>
      )}
    </section>
  );
}
