-- Combined onboarding, part 1 (approved 5 Dec): after the read the owner picks where to start,
-- "Get on top of my DMs" or "Get more engagement". Saved on the business so a reload lands on the
-- same screen, and changed when 5a "Nothing to catch up on" steers to engagement. Additive; the
-- business's own row (tenant_id is the row's id, RLS as tenants already has). Every pick is
-- audited (start_path_picked).
alter table public.tenants
  add column start_path text check (start_path in ('dms', 'engagement')),
  add column start_path_at timestamptz;
