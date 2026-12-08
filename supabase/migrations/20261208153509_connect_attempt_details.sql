-- More detail on every connect (owner's request, 8 Dec): in production most failed connects are
-- "abandoned" (the person left for Facebook / Instagram / TikTok and never came back to our
-- return address), so Waggle knew nothing after the tap. Additive only: new nullable columns on
-- connect_attempts. Written by the server with the service role (as before); members of the
-- business read their own rows through the existing policy; staff read with the service role.
-- No policy, publication or replica identity change.

alter table public.connect_attempts
  -- The Waggle page became visible again (or the app was reopened) with this try still open and
  -- nothing back: the first time only. away_ms is the time since the try started.
  add column came_back_at timestamptz,
  add column away_ms integer check (away_ms >= 0),
  -- What the owner said happened, from the "What happened?" line by the Connect button. The note
  -- is the owner's own words (optional, 200 characters), kept here only, never in audit details.
  add column owner_reason text check (owner_reason in
    ('closed', 'error', 'no_business_account', 'couldnt_log_in', 'other')),
  add column owner_note text check (char_length(owner_note) <= 200),
  add column owner_reason_at timestamptz,
  -- The device at the start, parsed on the server from the user agent plus a small payload from
  -- the browser (os, browser, device type, in-app browser, viewport, pixel ratio, language,
  -- time zone, cookies, home-screen app). One jsonb: read by staff only, never filtered on.
  add column client jsonb check (
    client is null or (jsonb_typeof(client) = 'object' and octet_length(client::text) <= 2048)
  ),
  -- Where and how the connect started.
  add column origin_screen text check (char_length(origin_screen) <= 40),
  add column first_account boolean,
  -- Earlier tries this business made for this platform (any outcome); 0 for the first.
  add column try_number integer check (try_number >= 0),
  add column ms_on_screen_before_tap integer check (ms_on_screen_before_tap >= 0),
  -- The organization's plan and its status when the try started, e.g. "solo · trialing".
  add column plan text check (char_length(plan) <= 60),
  -- Whether Zernio's branded welcome screen was asked for (Facebook's headless sign-in: never).
  add column welcome_screen boolean;
