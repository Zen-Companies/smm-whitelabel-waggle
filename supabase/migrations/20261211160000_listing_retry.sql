-- Know the business faster, one more try (owner, 11 Dec). Additive.
--
-- A search that ended skipped (no_query, online_only) or not_found tries once more on its own,
-- in the background, when new information shows up within 14 days of the first try (a city or
-- phone in a bio, a business name or city in the posts, another platform connected). It stays
-- inside the call cap (2 searches + 4 details, ever). Only one strong match (name and city, or
-- the phone) is taken: its facts go to Business info "to check", with no question to the owner.
-- retry_checked_at: when the job last looked for new information (at most every few hours);
-- retried_at: the one retry happened (never again).

alter table public.business_listings
  add column retry_checked_at timestamptz,
  add column retried_at timestamptz;

create index business_listings_retry on public.business_listings (retry_checked_at nulls first)
  where retried_at is null and state in ('not_found', 'skipped');
