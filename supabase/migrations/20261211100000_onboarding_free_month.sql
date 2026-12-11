-- Onboarding P6 (owner, 11 Dec): starting the free month counts as finishing onboarding, like the
-- first win. Its own value, so the audit and Staff can tell them apart. Additive: the check only
-- widens.
alter table public.tenants drop constraint tenants_onboarding_done_how_check;
alter table public.tenants
  add constraint tenants_onboarding_done_how_check
    check (onboarding_done_how in (
      'first_win', 'finish_later', 'go_home', 'left', 'setup_done', 'existing', 'free_month'
    ));
