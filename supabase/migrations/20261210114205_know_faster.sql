-- Know the business faster: Google + website (board RKnowFaster, approved 10 Dec). Additive.
--
-- At a brand's first connect, while the 30-day read runs, Waggle looks for its Google listing
-- (Places API, no Google login) and reads its website or link in bio. business_listings holds
-- one row per brand: where the search is, how many Google calls it made (decision 2: 1 search,
-- 1 Search again, 2 Place Details, ever), and the website read.
--
-- Google's terms (decision 3): the place id may be kept indefinitely; Google's other content
-- may not be kept as Google data. Waggle keeps the place id once the owner says "Yes, that's
-- me". The details shown on "Is this you?" and in Business info until the owner checks them live
-- in `candidates`, and the job drops them 30 days after the search (google_until) whatever
-- happens. A fact the owner checks becomes a kb_entries row in their own words
-- (found_source google_listing). Website facts are the business's own and are saved "to check"
-- as kb_entries like the page's (found_source website, found_url).
--
-- Members read their brand's row; only the server writes it (after its role check). Not in the
-- Realtime publication: the reading screen polls.

alter table public.kb_entries drop constraint kb_entries_found_source_check;
alter table public.kb_entries
  add constraint kb_entries_found_source_check
    check (found_source in (
      'facebook_page', 'instagram_profile', 'post_caption', 'google_listing', 'website'
    )),
  add column found_url text check (char_length(found_url) <= 500);

create table public.business_listings (
  tenant_id uuid primary key references public.tenants (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- The first connect's read this started with.
  catch_up_id uuid references public.catch_ups (id) on delete set null,
  -- searching: Google not asked yet or on its way; asking: "Is this you?" (one or a pick);
  -- confirmed: Yes; not_me: Not me / None of these / I'm not on Google; not_found: nothing good;
  -- skipped: no search (skip_reason).
  state text not null default 'searching'
    check (state in ('searching', 'asking', 'confirmed', 'not_me', 'not_found', 'skipped')),
  skip_reason text check (skip_reason in ('online_only', 'no_query', 'no_google', 'failed')),
  search_name text check (char_length(search_name) <= 120),
  search_city text check (char_length(search_city) <= 80),
  search_phone text check (char_length(search_phone) <= 40),
  -- Decision 2, also enforced by the claims in code.
  text_searches smallint not null default 0 check (text_searches between 0 and 2),
  details_calls smallint not null default 0 check (details_calls between 0 and 4),
  -- Only once the owner said Yes (Google allows keeping it).
  place_id text check (char_length(place_id) <= 300),
  -- Google's details being shown (the card, then the unchecked facts); dropped at google_until.
  candidates jsonb not null default '[]'::jsonb check (jsonb_typeof(candidates) = 'array'),
  google_until timestamptz,
  -- Google facts not checked yet (hours, address, phone, service).
  pending_facts text[] not null default '{}'
    check (pending_facts <@ array['hours', 'address', 'phone', 'service']::text[]),
  answered_at timestamptz,
  answered_by uuid references auth.users (id) on delete set null,
  -- The website or link in bio: from the bio, Google's listing, or typed by the owner.
  website_url text check (char_length(website_url) <= 500),
  website_from text check (website_from in ('bio', 'google', 'owner')),
  website_state text not null default 'none'
    check (website_state in ('none', 'pending', 'reading', 'done', 'failed', 'declined')),
  website_pages smallint not null default 0 check (website_pages between 0 and 5),
  website_facts smallint not null default 0 check (website_facts >= 0),
  website_link_in_bio boolean not null default false,
  website_read_at timestamptz,
  check ((state = 'skipped') = (skip_reason is not null)),
  check (place_id is null or state = 'confirmed')
);
-- The job's work: websites to read, Google content to drop.
create index business_listings_website_pending on public.business_listings (updated_at)
  where website_state = 'pending';
create index business_listings_google_until on public.business_listings (google_until)
  where google_until is not null;

alter table public.business_listings enable row level security;
grant select on public.business_listings to authenticated;
create policy "members read their tenant" on public.business_listings
  for select to authenticated using (tenant_id in (select private.user_tenant_ids()));
create policy "no oauth clients" on public.business_listings as restrictive for all to authenticated, anon
  using ((select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'client_id') is null);

-- A purged brand's listing row goes with it (T21).
create function private.forget_purged_business_listings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.business_listings where tenant_id = new.id;
  return new;
end;
$$;

create trigger tenants_forget_purged_business_listings after update of purged_at on public.tenants
  for each row when (old.purged_at is null and new.purged_at is not null)
  execute function private.forget_purged_business_listings();
