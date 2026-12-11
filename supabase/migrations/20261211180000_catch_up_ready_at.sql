-- Onboarding: the reading screen waits for the Google search (owner, 11 Dec). Additive.
--
-- ready_at: when the server first saw the 30-day read as done (phase "ready"). The reading screen
-- holds for the Google search ("Is this you?") at most 20 seconds after this, measured on the
-- server, so a reload never breaks or skips the wait. A search that finds its match later goes to
-- Business info "to check" instead (no question).

alter table public.catch_ups add column ready_at timestamptz;
