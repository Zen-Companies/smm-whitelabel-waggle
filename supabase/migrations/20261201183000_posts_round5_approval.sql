-- Posts Round 5, part 2 (board "Posts Round 5" section 3, approved 27 Nov): drafts, and approval
-- for the Editor role (the `member` role). Owners and Admins post directly. Additive only.
--
--   draft             Save draft: everything kept, no time, nothing sent anywhere.
--   waiting_approval  An Editor pressed Schedule / Post now: kept here until an Owner or Admin
--                     approves (then `queued`, the normal publish path) or sends it back.
--   sent_back         An Owner or Admin sent it back with a note; the Editor edits and sends again.
--
-- None of the three is ever handed to the platforms: the publisher only takes `queued` posts and
-- the job route only retries `queued` ones. A waiting post whose time passes stays waiting.

alter table public.posts drop constraint posts_status_check;
alter table public.posts add constraint posts_status_check check (status in (
  'draft', 'waiting_approval', 'sent_back',
  'queued', 'scheduled', 'publishing', 'published', 'partial', 'failed', 'cancelled'
));

-- Who wrote, sent and reviewed a post: login ids, kept without a foreign key so a post is never
-- refused over its author (an assistant's or a job's call, a login deleted later). Names are
-- looked up from the team; an id that's gone just shows no name.
alter table public.posts
  add column created_by uuid,
  -- Last saved (a draft) or last sent for approval: the Drafts strip and the Today card's order.
  add column updated_at timestamptz not null default now(),
  add column submitted_by uuid,
  add column submitted_at timestamptz,
  -- Who approved it or sent it back, and when.
  add column reviewed_by uuid,
  add column reviewed_at timestamptz,
  -- "Send back with a note": shown to the Editor on the post.
  add column review_note text check (review_note is null or char_length(review_note) <= 500),
  -- The composer's Repeat choice while the post is a draft or waits for approval
  -- ({ every, ends, endDate, count, timeZone }); the repeat starts once it's approved.
  add column repeat_plan jsonb;

-- A held post never has the platforms' id (it was never sent). New rows only: older rows are
-- untouched.
alter table public.posts add constraint posts_held_not_sent
  check (status not in ('draft', 'waiting_approval', 'sent_back') or zernio_post_id is null)
  not valid;

create index posts_held_idx on public.posts (tenant_id, status, updated_at desc)
  where status in ('draft', 'waiting_approval', 'sent_back');

-- RLS is unchanged: members read their brand's posts (drafts included, per brand); through the
-- Data API nobody can set `status` (column grants since 20261028123209 allow content, media,
-- accounts and time only), so an Editor can't approve their own post by writing the row. Only the
-- server (service role) moves a post out of the held statuses, after checking the role.

-- Settings → Notifications: "A teammate's post waits for your OK" (Owners and Admins).
alter table public.email_opt_outs drop constraint email_opt_outs_kind_check;
alter table public.email_opt_outs
  add constraint email_opt_outs_kind_check check (kind in ('check_in', 'weekly', 'post_approval'));
