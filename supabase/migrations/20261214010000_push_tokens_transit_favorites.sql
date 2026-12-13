-- Store user's favorited transit stations & lines on push_tokens so server transit sync
-- only dispatches push notifications for favorited stations/lines during commute hours.
alter table public.push_tokens
  add column if not exists favorite_stations text[] not null default '{}',
  add column if not exists favorite_lines text[] not null default '{}';
