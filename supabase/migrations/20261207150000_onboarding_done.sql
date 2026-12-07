-- Onboarding gate (owner, 7 Dec): with Walter's flow, onboarding goes on after the first account
-- connects (the scan, the owner's pick, the first win), so "setup passed" (set at connect) no
-- longer means the owner is through. onboarding_done_at is set once: at the first win (replies
-- sent, first post live), or when the owner leaves through one of setup's own links (Finish
-- later, Skip for now, Go to my home…). Until then an app page sends them back to setup.
-- Additive; the business's own row (RLS as tenants already has). Every business that exists now
-- counts as done, so nobody already in the app is sent back.
alter table public.tenants
  add column onboarding_done_at timestamptz,
  add column onboarding_done_how text
    check (onboarding_done_how in ('first_win', 'left', 'setup_done', 'existing'));

update public.tenants
  set onboarding_done_at = coalesce(setup_done_at, created_at, now()),
      onboarding_done_how = 'existing'
  where onboarding_done_at is null;
