-- Free is back (Jason, 1 Dec; board "The whole Free flow", approved 1 Dec): new sign-ups start on
-- the Free plan again (1 connected account, no card). This reverses the 30 Nov default once, at
-- deploy; Staff → Switches → "New sign-ups start on" still changes it without a deploy.

insert into public.signup_settings_changes (changed_by, before, after)
select null, s.new_signups, 'free'
from public.signup_settings s
where s.id and s.new_signups <> 'free';

update public.signup_settings set new_signups = 'free' where id;
alter table public.signup_settings alter column new_signups set default 'free';
