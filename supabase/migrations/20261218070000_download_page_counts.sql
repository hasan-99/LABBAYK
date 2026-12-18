-- Counts for the Android download page (hasan-99.github.io/LABBAYK/download/).
-- The page is static, so nothing told how many people open it or use its buttons. It now reports
-- four moments, and this keeps one number per day for each:
--   open   the page was opened
--   start  the direct-download button was pressed
--   done   the direct download finished on the phone
--   store  the Google Play button was pressed
-- "source" tells the printed QR code (the plain address) from a link that carries extra text after
-- a question mark. Only counters are kept: no person, phone, address or device is stored, and
-- every opening is counted, repeats included.
create table if not exists public.download_page_counts (
  day date not null,
  event text not null check (event in ('open', 'start', 'done', 'store')),
  source text not null check (source in ('qr', 'link')),
  total bigint not null default 0,
  primary key (day, event, source)
);

-- Nobody reads or writes the table through the API: the page can only add one through the function
-- below, and the numbers are read in the SQL editor.
alter table public.download_page_counts enable row level security;
revoke all on table public.download_page_counts from anon, authenticated;

-- Adds one to today's number (Damascus date). An unknown event is ignored, and any source other
-- than 'link' counts as the QR code, so a caller cannot create rows of its own.
create or replace function public.count_download_page(p_event text, p_source text default 'qr')
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.download_page_counts as c (day, event, source, total)
  select (now() at time zone 'Asia/Damascus')::date,
         p_event,
         case when p_source = 'link' then 'link' else 'qr' end,
         1
  where p_event in ('open', 'start', 'done', 'store')
  on conflict (day, event, source) do update set total = c.total + 1;
$$;
revoke all on function public.count_download_page(text, text) from public;
grant execute on function public.count_download_page(text, text) to anon, authenticated;
