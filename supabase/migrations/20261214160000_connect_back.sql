-- Back from Instagram on a phone (board approved 14 Dec). Additive only.
--
-- 1. One-time sign-in links get a purpose. 'switch' is today's link (the in-app card's "Open
--    Waggle in Safari" at Connect, Fix 8). 'connect_back' is made when the owner taps Continue to
--    Instagram, Facebook or TikTok and travels in the connect's return address: only
--    /auth/connect-back uses it, only after the account arrived. Each route redeems only its own
--    purpose, so a link seen in a return address can't be used anywhere else.
alter table public.sign_in_handoffs
  add column purpose text not null default 'switch'
    check (purpose in ('switch', 'connect_back'));

-- 2. How the owner got back to Waggle after the platform's sign-in, on the connect try: the same
--    signed-in browser, Safari/Chrome through the switch, the return page shown signed out, or
--    signed in inside the app's browser with the one-time sign-in. Written by the server with
--    the service role (as the table's other columns); members read their own rows as before.
alter table public.connect_attempts
  add column return_via text
    check (return_via in ('same_browser', 'switched', 'signed_out', 'signed_in_here'));
