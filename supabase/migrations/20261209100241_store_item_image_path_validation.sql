-- Use simple path checks so storage object keys cannot contain traversal segments.
alter table public.store_items drop constraint if exists store_items_image_path_check;
alter table public.store_items add constraint store_items_image_path_check
  check (image_path is null or (char_length(image_path) <= 180 and left(image_path, 1) <> '/' and strpos(image_path, '..') = 0));
