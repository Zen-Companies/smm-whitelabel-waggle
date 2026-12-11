-- Only 3 things end onboarding (owner, 10 Dec): Finish later, Go to my home, and the first win.
-- The two ways out get their own values; an app page opened mid-onboarding no longer marks it
-- done ('left' stays allowed for the rows written before today). Additive: the check only widens.
alter table public.tenants drop constraint tenants_onboarding_done_how_check;
alter table public.tenants
  add constraint tenants_onboarding_done_how_check
    check (onboarding_done_how in (
      'first_win', 'finish_later', 'go_home', 'left', 'setup_done', 'existing'
    ));
