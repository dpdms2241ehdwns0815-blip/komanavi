-- Align status_notes default expiration from 60 minutes to 12 hours
alter table if exists public.status_notes
  alter column expires_at set default (now() + interval '12 hours');
