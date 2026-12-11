-- Set up with your AI (board "Set up with your AI", approved 30 Nov). The owner's own AI
-- (ChatGPT, Claude, Grok) fills in business info, what they offer, answers and their voice through
-- Waggle's AI-assistant connection. Everything it writes lands here as "to check" and is NOT used
-- for replies until the owner confirms it on the review screen; confirming moves it into
-- kb_entries (answers) and voice_profiles (voice). The paste fallback lands here too.
-- Additive only.

-- How the owner chose to teach Waggle in setup, and where the AI setup got to.
alter table public.tenants
  add column teach_way text check (teach_way in ('ai', 'questions')),
  add column ai_setup_started_at timestamptz,
  add column ai_setup_reviewed_at timestamptz;

create table public.setup_items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  -- business: one fact about the business (field); offer: an item or service, maybe a price;
  -- answer: a question and its answer; voice: the tone and example replies.
  kind text not null check (kind in ('business', 'offer', 'answer', 'voice')),
  field text check (field in ('name', 'type', 'address', 'hours', 'area', 'contact')),
  -- business: the field's label; offer: the item; answer: the question; voice: 'Your voice'.
  title text not null check (char_length(title) between 1 and 200),
  -- business: the value; answer: the answer; voice: the tone; offer: ''.
  content text not null default '' check (char_length(content) <= 2000),
  price text check (char_length(price) <= 60),
  -- voice only: [{"question": "...", "reply": "..."}], 3 to 5.
  examples jsonb,
  source text not null check (source in ('assistant', 'paste')),
  -- The AI assistant that wrote it ("Claude"), for "From Claude: check these".
  client_name text check (char_length(client_name) <= 80),
  status text not null default 'to_check' check (status in ('to_check', 'confirmed', 'discarded')),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  confirmed_at timestamptz,
  confirmed_by uuid references auth.users (id) on delete set null,
  kb_entry_id uuid references public.kb_entries (id) on delete set null,
  check ((kind = 'business') = (field is not null)),
  check (kind <> 'voice' or examples is not null)
);

create index setup_items_tenant_idx on public.setup_items (tenant_id, status, created_at desc);

-- The owner's voice: how they write (style only; facts still come only from kb_entries).
create table public.voice_profiles (
  tenant_id uuid primary key references public.tenants (id) on delete cascade,
  tone text not null check (char_length(tone) between 1 and 400),
  examples jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);

-- Members read their business's rows (the live setup page and the review screen); only the
-- server writes them, after its own role check (owners and admins). Not in the Realtime
-- publication: the live page polls (hard rule 15).
alter table public.setup_items enable row level security;
grant select on public.setup_items to authenticated;
create policy "members read their tenant" on public.setup_items
  for select to authenticated using (tenant_id in (select private.user_tenant_ids()));
create policy "no oauth clients" on public.setup_items as restrictive for all to authenticated, anon
  using ((select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'client_id') is null);

alter table public.voice_profiles enable row level security;
grant select on public.voice_profiles to authenticated;
create policy "members read their tenant" on public.voice_profiles
  for select to authenticated using (tenant_id in (select private.user_tenant_ids()));
create policy "no oauth clients" on public.voice_profiles as restrictive for all to authenticated, anon
  using ((select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'client_id') is null);

-- A purged brand's setup items and voice go with it (T21).
create function private.forget_purged_ai_setup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.setup_items where tenant_id = new.id;
  delete from public.voice_profiles where tenant_id = new.id;
  return new;
end;
$$;

create trigger tenants_forget_purged_ai_setup after update of purged_at on public.tenants
  for each row when (old.purged_at is null and new.purged_at is not null)
  execute function private.forget_purged_ai_setup();
