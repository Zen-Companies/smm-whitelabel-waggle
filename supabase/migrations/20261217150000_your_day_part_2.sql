-- Your day with Waggle, part 2 (17 Dec): an answer from the owner's own AI is a thing too, and Word,
-- Excel and CSV files go through the same private bucket as PDFs (10 MB, read, then deleted).
-- Additive: it only allows more.
alter table public.day_things drop constraint day_things_kind_check;
alter table public.day_things
  add constraint day_things_kind_check check (kind in ('link', 'words', 'photos', 'file', 'ai'));

update storage.buckets
  set allowed_mime_types = array[
    'application/pdf', 'image/png', 'image/jpeg', 'image/webp',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/csv'
  ]
  where id = 'day-files';
