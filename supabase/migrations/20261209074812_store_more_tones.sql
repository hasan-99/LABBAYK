-- Allow the additional rose and sky store accent colours.
alter table public.stores drop constraint if exists stores_tone_check;
alter table public.stores add constraint stores_tone_check
  check (tone in ('lime', 'dark', 'mint', 'sun', 'rose', 'sky'));
