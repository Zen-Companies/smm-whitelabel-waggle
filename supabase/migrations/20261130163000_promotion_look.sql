-- A promotion's Look (Cyber Monday look, approved 30 Nov): 'classic' is the black and honey bar
-- and pass; 'cyber' is the Cyber Monday touches from gowaggle.ai (ink strip with a rainbow line,
-- the dark tag, a turning rainbow edge, holographic text). Staff pick it on Staff → Promotions;
-- everything goes back to normal when the promotion ends or is switched off. Additive.

alter table public.promotions
  add column look text not null default 'classic' check (look in ('classic', 'cyber'));
