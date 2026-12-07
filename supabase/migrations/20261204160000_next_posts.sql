-- Quiet accounts, part 3 (board "Quiet accounts: the whole flow", approved 4 Dec). Additive only.
--
-- Step 5 "Your next 3 posts are ready": Worker Bee writes 3 posts for the business, each with a
-- short title, the text and a day and time (the account's best hours, or plain weekday mornings),
-- kept here as the business's saved posts. Then, one of two ways out, each at most once per post:
--   * by hand (What's waiting, Option A): without a card each saved post may go out once, now, to
--     the one platform they connected; claimed (claimed_at, claim = 'post_now') before sending,
--     only while unclaimed, so two taps can't both send; given back when it clearly didn't go out.
--   * scheduled when the plan becomes paid (claim = 'schedule'), at its time, moved to the next
--     good slot when that time has passed. schedule_wanted_at: the owner tapped "Start my free
--     month" from these posts; the jobs route schedules wanted posts once the stored plan is paid.
-- post_id: the post it became. Written by the app with the service role only; members read their
-- own business's rows (RLS). Deleted with the business when it is purged. Audited
-- (next_posts_written, next_post_published, next_post_refused, next_posts_wanted,
-- next_post_scheduled).

create table public.setup_post_ideas (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  position smallint not null check (position between 1 and 3),
  title text not null check (char_length(title) between 1 and 80),
  content text not null check (char_length(content) between 1 and 5000),
  -- The wall-clock day and time in the owner's zone when written, and the instant they name.
  plan_day date not null,
  plan_time time not null,
  time_zone text not null check (char_length(time_zone) between 1 and 64),
  planned_for timestamptz not null,
  -- The day and time came from the account's best time to post (else plain defaults).
  best_hours boolean not null default false,
  claimed_at timestamptz,
  claim text check (claim in ('post_now', 'schedule')),
  post_id uuid references public.posts (id) on delete set null,
  schedule_wanted_at timestamptz,
  created_at timestamptz not null default now(),
  unique (tenant_id, position),
  check ((claimed_at is null) = (claim is null))
);

create index setup_post_ideas_wanted on public.setup_post_ideas (schedule_wanted_at)
  where schedule_wanted_at is not null and claimed_at is null;

alter table public.setup_post_ideas enable row level security;
grant select on public.setup_post_ideas to authenticated;
create policy "members read their tenant" on public.setup_post_ideas
  for select to authenticated using (tenant_id in (select private.user_tenant_ids()));
create policy "no oauth clients" on public.setup_post_ideas as restrictive for all to authenticated, anon
  using ((select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'client_id') is null);

-- A purged brand's saved posts go with it (T21; they hold post text).
create function private.forget_purged_setup_post_ideas()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.setup_post_ideas where tenant_id = new.id;
  return new;
end;
$$;

create trigger tenants_forget_purged_setup_post_ideas after update of purged_at on public.tenants
  for each row when (old.purged_at is null and new.purged_at is not null)
  execute function private.forget_purged_setup_post_ideas();
