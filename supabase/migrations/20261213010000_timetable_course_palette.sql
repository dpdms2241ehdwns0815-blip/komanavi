-- Preserve existing color IDs and allow the additional eight course colors.
alter table public.timetable_items
  drop constraint if exists timetable_items_color_idx_check,
  add constraint timetable_items_color_idx_check check (color_idx between 0 and 15);
