-- Know the business faster for accounts with no bio (owner, 11 Dec). Additive.
--
-- An account that gives Waggle no city or phone (Instagram with Instagram Login, TikTok, YouTube…)
-- now waits for the 30-day read to have its posts, then looks for a city and a name in the post
-- captions, or searches the name alone near the owner. While it waits the row stays 'searching'
-- with waiting_posts_since set: the stale-search sweep leaves it alone (the read may take a few
-- minutes), and the next pass after the read takes it (claimed by clearing this column).

alter table public.business_listings
  add column waiting_posts_since timestamptz,
  add constraint business_listings_waiting_only_searching
    check (waiting_posts_since is null or state = 'searching');

create index business_listings_waiting_posts on public.business_listings (waiting_posts_since)
  where waiting_posts_since is not null;
