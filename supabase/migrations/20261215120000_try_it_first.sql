-- Try it first (board approved 15 Dec). Additive only.
-- 1. AI usage gets the purpose 'demo' (Try it first's fact extraction, questions and photo reading).
alter table public.ai_usage drop constraint ai_usage_purpose_check;
alter table public.ai_usage
  add constraint ai_usage_purpose_check
  check (purpose in ('classify', 'draft', 'embed', 'agent', 'setup', 'caption', 'demo'));

-- 2. Business info found from what the owner told Try it first (a sentence or a photo of a price
--    list), saved "to check" like other found facts.
alter table public.kb_entries drop constraint kb_entries_found_source_check;
alter table public.kb_entries
  add constraint kb_entries_found_source_check
    check (found_source in (
      'facebook_page', 'instagram_profile', 'post_caption', 'google_listing', 'website',
      'owner_demo'
    ));
