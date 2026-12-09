-- Onboarding fix 5 (4 Dec): the 3 saved posts are scheduled however the owner pays (the plan
-- page, the menu, a HighLevel link, a promotion), not only after "Start my free month". Additive.
--
-- The jobs route now asks next_posts_due() for businesses on a live paid plan (card checked when
-- it's a free month, not a free month whose first charge failed) with saved posts not yet claimed,
-- newest first. A business that can't be scheduled (no Facebook page connected: the saved posts
-- are words, Instagram needs a photo) or a post the owner cancelled in Posts is marked skipped,
-- with a reason, so it never holds the queue and is never scheduled again by the job.

alter table public.setup_post_ideas
  add column schedule_skipped_at timestamptz,
  add column schedule_skip_reason text
    check (schedule_skip_reason in ('no_text_platform', 'refused', 'cancelled')),
  add constraint setup_post_ideas_skip_reason
    check ((schedule_skipped_at is null) = (schedule_skip_reason is null));

create index setup_post_ideas_due on public.setup_post_ideas (tenant_id, created_at)
  where claimed_at is null and schedule_skipped_at is null;

-- Service role only (the jobs route): businesses to schedule, newest saved posts first.
create function public.next_posts_due(p_since timestamptz, p_limit integer)
returns table (tenant_id uuid, organization_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select i.tenant_id, t.organization_id
  from public.setup_post_ideas i
  join public.tenants t on t.id = i.tenant_id
  join public.org_billing b on b.organization_id = t.organization_id
  where i.claimed_at is null
    and i.schedule_skipped_at is null
    and i.created_at >= p_since
    and t.offboarded_at is null
    and t.purged_at is null
    and b.status in ('trialing', 'active', 'past_due')
    and b.plan in ('solo', 'business', 'team')
    and not (b.status = 'past_due' and b.first_paid_at is null)
    and (b.status <> 'trialing' or b.card_checked_at is not null)
  group by i.tenant_id, t.organization_id
  order by max(i.created_at) desc
  limit least(greatest(p_limit, 1), 100);
$$;

revoke execute on function public.next_posts_due(timestamptz, integer) from public, anon, authenticated;
grant execute on function public.next_posts_due(timestamptz, integer) to service_role;
