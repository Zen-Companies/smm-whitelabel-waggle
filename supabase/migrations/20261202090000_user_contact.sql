-- Mobile number at sign-up (board "Mobile number and SMS consent", approved 2 Dec): each person's
-- mobile number and whether they agreed to texts, sent to HighLevel (phone + SMS Do Not Disturb).
-- Every change is also kept in user_contact_changes, the proof of consent (what, when, where,
-- which wording). Written by the server only; people read their own row (Settings → Account).

create table public.user_contact (
  user_id uuid primary key references auth.users (id) on delete cascade,
  phone text not null check (phone ~ '^\+[1-9][0-9]{6,14}$'),
  country text check (country is null or country ~ '^[A-Z]{2}$'),
  sms_consent boolean not null default false,
  sms_consent_at timestamptz,
  sms_consent_source text check (sms_consent_source in ('signup', 'after_google', 'settings')),
  sms_consent_version text check (sms_consent_version is null or char_length(sms_consent_version) <= 20),
  updated_at timestamptz not null default now()
);

alter table public.user_contact enable row level security;
create policy "no oauth clients" on public.user_contact as restrictive for all to authenticated, anon
  using ((select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'client_id') is null);
create policy "own contact: read" on public.user_contact for select to authenticated
  using (user_id = (select auth.uid()));
revoke insert, update, delete on public.user_contact from anon, authenticated;
grant select on public.user_contact to authenticated;

create table public.user_contact_changes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  at timestamptz not null default now(),
  phone text not null,
  sms_consent boolean not null,
  source text not null check (source in ('signup', 'after_google', 'settings')),
  consent_version text not null,
  consent_text text not null
);
create index user_contact_changes_user on public.user_contact_changes (user_id, at);

alter table public.user_contact_changes enable row level security;
create policy "no oauth clients" on public.user_contact_changes as restrictive for all to authenticated, anon
  using ((select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'client_id') is null);
revoke all on public.user_contact_changes from anon, authenticated;
