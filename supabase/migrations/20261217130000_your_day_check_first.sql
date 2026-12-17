-- Your day with Waggle (17 Dec): a reply the engine answered from the facts but wants the owner to
-- look at first. It shows in "Ask me first"; in "Reply on its own" the line needs the owner.
-- Additive only.
alter table public.day_lines add column check_first boolean not null default false;
