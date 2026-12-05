-- 首页改版第三批：成员可见的社区小统计（只回计数，无个人信息）。
create or replace function public.member_community_stats()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'members_joined', (select count(*) from public.profiles where joined = true),
    'posts_7d', (
      (select count(*) from public.posts where deleted_at is null and created_at >= now() - interval '7 days')
      + (select count(*) from public.love_wall_posts where status = 'published' and created_at >= now() - interval '7 days')
      + (select count(*) from public.song_posts where status = 'published' and created_at >= now() - interval '7 days')
    ),
    'active_members_7d', (
      select count(*) from (
        select author_id from public.posts where deleted_at is null and created_at >= now() - interval '7 days'
        union
        select author_id from public.love_wall_posts where status = 'published' and created_at >= now() - interval '7 days'
        union
        select author_id from public.song_posts where status = 'published' and created_at >= now() - interval '7 days'
      ) u
    ),
    'photos_total', (select count(*) from public.album_photos where deleted_at is null),
    'songs_total', (select count(*) from public.song_posts where status = 'published'),
    'events_upcoming', (select count(*) from public.events where event_at is not null and event_at >= now()),
    'capsules_total', (select count(*) from public.time_capsules)
  );
$$;

revoke all on function public.member_community_stats() from public;
revoke all on function public.member_community_stats() from anon;
grant execute on function public.member_community_stats() to authenticated;
