-- 游客表白墙分页（P2-2）：love_wall_guest_published 加 p_limit/p_offset。
-- 只进仓库，不执行生产库。
-- 与 20261107170000_guest_access_controls.sql:152-187 的现行定义相比，
-- 只改三处：签名加两个带默认值的参数、LIMIT/OFFSET 改为夹取后的参数；
-- 其余一字不动：status='published'、guest_love_wall_available() 门控、
-- order by created_at desc、返回列、revoke/grant（anon + authenticated）。
-- 旧无参调用仍可用（默认值兼容）；先 DROP 无参旧版，避免同名双重载。
-- 回滚：重建 20261107170000 版无参定义即可。

drop function if exists public.love_wall_guest_published();

create or replace function public.love_wall_guest_published(
  p_limit integer default 20,
  p_offset integer default 0
)
returns table (
  id uuid,
  recipient_name text,
  category text,
  content text,
  is_anonymous boolean,
  created_at timestamptz,
  comment_count bigint
)
language sql
stable
security definer
set search_path = ''
as $function$
  select
    p.id,
    p.recipient_name,
    p.category,
    p.content,
    p.is_anonymous,
    p.created_at,
    count(c.id)::bigint as comment_count
  from public.love_wall_posts p
  left join public.love_wall_comments c
    on c.post_id = p.id
   and c.deleted_at is null
  where p.status = 'published'
    and guest_api_private.guest_love_wall_available()
  group by p.id
  order by p.created_at desc
  limit greatest(1, least(coalesce(p_limit, 20), 50))
  offset greatest(coalesce(p_offset, 0), 0);
$function$;

revoke all on function public.love_wall_guest_published(integer, integer) from public, anon, authenticated;
grant execute on function public.love_wall_guest_published(integer, integer) to anon, authenticated;
