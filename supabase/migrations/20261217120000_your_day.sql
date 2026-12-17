-- Your day with Waggle (approved 17 Dec), part 1. Additive only.
--
-- Before connecting, an owner shows Waggle a few things about the business (a link, words, photos,
-- a PDF) and sees a day of finished work made from them. Kept here: what was shown (kind, label and
-- state; never a file's contents), and the day itself, so leaving and coming back shows the same
-- one and the approved post waits after connecting. Server only: RLS on, no grants to the browser.

create table public.day_things (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  created_by uuid references auth.users (id) on delete set null,
  kind text not null check (kind in ('link', 'words', 'photos', 'file')),
  label text not null check (char_length(label) between 1 and 600),
  state text not null check (state in ('uploading', 'reading', 'read', 'failed')),
  -- How many it counts for, out of 10 (photos count one by one).
  items smallint not null default 1 check (items between 1 and 10),
  -- Files waiting to be read in the private day-files bucket; emptied once they're deleted.
  paths text[] not null default '{}',
  -- Photos of the owner's work, kept there for the post.
  work_paths text[] not null default '{}',
  -- Short things said on screen: the business's name, place, what it sells, how it talks.
  found jsonb not null default '{}'::jsonb
);
create index day_things_tenant on public.day_things (tenant_id, created_at);
-- The job's work: files left behind by a closed page or a stopped read.
create index day_things_open on public.day_things (updated_at) where state in ('uploading', 'reading');
create trigger day_things_set_updated_at before update on public.day_things
  for each row execute function private.set_updated_at();

-- A fact found in something shown goes with it, and only with it.
alter table public.kb_entries
  add column day_thing_id uuid references public.day_things (id) on delete cascade;
create index kb_entries_day_thing on public.kb_entries (day_thing_id) where day_thing_id is not null;

-- One day per business.
create table public.day_previews (
  tenant_id uuid primary key references public.tenants (id) on delete cascade,
  created_at timestamptz not null default now(),
  -- The owner's weekday when it was written (0 = Sunday): "Your Saturday with Waggle".
  weekday smallint not null check (weekday between 0 and 6),
  -- Something was added or fixed since: "Show me my day" writes it again.
  stale boolean not null default false,
  shown_at timestamptz
);

create table public.day_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade
    references public.day_previews (tenant_id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  slot text not null check (slot in ('morning', 'midday', 'afternoon', 'evening', 'night')),
  channel text not null check (channel in ('message', 'comment', 'post')),
  -- The customer's question, or what the post is about.
  question text not null check (char_length(question) between 1 and 600),
  -- Waggle's answer, or the post.
  reply text check (char_length(reply) <= 5000),
  state text not null default 'waiting' check (state in ('waiting', 'writing', 'ready', 'failed')),
  attempts smallint not null default 0 check (attempts >= 0),
  -- The facts don't answer it: only the owner can.
  needs_owner boolean not null default false,
  -- What the owner told Waggle for this question.
  kb_entry_id uuid references public.kb_entries (id) on delete set null,
  sent_at timestamptz,
  approved_at timestamptz,
  -- The post's photo in day-files.
  photo_path text,
  unique (tenant_id, slot)
);
create trigger day_lines_set_updated_at before update on public.day_lines
  for each row execute function private.set_updated_at();

alter table public.day_things enable row level security;
create policy "no oauth clients" on public.day_things as restrictive for all to authenticated, anon
  using ((select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'client_id') is null);
revoke all on public.day_things from anon, authenticated;

alter table public.day_previews enable row level security;
create policy "no oauth clients" on public.day_previews as restrictive for all to authenticated, anon
  using ((select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'client_id') is null);
revoke all on public.day_previews from anon, authenticated;

alter table public.day_lines enable row level security;
create policy "no oauth clients" on public.day_lines as restrictive for all to authenticated, anon
  using ((select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'client_id') is null);
revoke all on public.day_lines from anon, authenticated;

-- The files themselves: private, 10 MB, PDF and pictures. No policies on purpose: the browser
-- uploads with a one-time signed link the server makes, and only the server reads or deletes.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('day-files', 'day-files', false, 10485760,
  array['application/pdf', 'image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

-- A purged brand's day goes with it (T21); the app deletes its files.
create function private.forget_purged_day()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.day_previews where tenant_id = new.id;
  delete from public.day_things where tenant_id = new.id;
  return new;
end;
$$;

create trigger tenants_forget_purged_day after update of purged_at on public.tenants
  for each row when (old.purged_at is null and new.purged_at is not null)
  execute function private.forget_purged_day();
