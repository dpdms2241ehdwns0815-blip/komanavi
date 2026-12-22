-- Block unmoderated inline base64 data URL images from being written directly
-- into public board posts or campus feed posts (closes bypass from outdated APKs
-- or clients skipping `komanavi-media-api` / `moderate-image`).

create or replace function public.reject_unmoderated_post_data_urls()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.images is not null and new.images::text ~* 'data:image/' then
    raise exception 'UNMODERATED_DATA_URL_FORBIDDEN'
      using errcode = '22023',
            hint = 'Upload images through the moderated media pipeline instead of inline data URLs.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_reject_unmoderated_post_data_urls on public.posts;
create trigger trg_reject_unmoderated_post_data_urls
  before insert or update of images on public.posts
  for each row
  execute function public.reject_unmoderated_post_data_urls();

create or replace function public.reject_unmoderated_feed_data_urls()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_url text;
begin
  if new.photo_url is not null and new.photo_url ~* '^data:image/' then
    raise exception 'UNMODERATED_DATA_URL_FORBIDDEN'
      using errcode = '22023',
            hint = 'Upload images through the moderated media pipeline instead of inline data URLs.';
  end if;
  if new.photo_urls is not null then
    foreach v_url in array new.photo_urls loop
      if v_url is not null and v_url ~* '^data:image/' then
        raise exception 'UNMODERATED_DATA_URL_FORBIDDEN'
          using errcode = '22023',
                hint = 'Upload images through the moderated media pipeline instead of inline data URLs.';
      end if;
    end loop;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_reject_unmoderated_feed_data_urls on public.campus_feed_posts;
create trigger trg_reject_unmoderated_feed_data_urls
  before insert or update of photo_url, photo_urls on public.campus_feed_posts
  for each row
  execute function public.reject_unmoderated_feed_data_urls();
