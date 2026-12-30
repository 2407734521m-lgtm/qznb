-- 游客端整改第 3 批 B 线：P3-2 + P3-18（guest_public_posts）。
-- 本迁移（只进仓库，不执行生产库）：
--   P3-2：comment_count 子查询加 c.moderation_status = 'visible'。
--         之前只滤 deleted_at，被审核隐藏的评论仍计入游客可见的评论数，
--         数字与实际可见评论不一致。口径与 RLS p_sel / P0-1 的帖子过滤一致
--         （comments.moderation_status 列由 20261205120000 新增，
--         not null default 'visible'，check in ('visible','hidden')，无空值语义问题）。
--         生产只读核对 2026-12-26：comments 表当前 0 行、已隐藏评论 0 条，
--         故本次改动对当前游客可见数字零影响，是口径预防（下一条被隐藏的
--         评论出现时计数不再虚高）。
--   P3-18（最小安全收敛）：p_offset 夹取上限 1000。
--         之前 offset 只 greatest(...,0)，无上限，可分页爬完全部公开动态。
--         上限 1000 不影响正常浏览（生产游客作用域帖子现 56 条；前端
--         PAGE_SIZE=20，按帖子数翻页远到不了 1000）。
--         作者在班过滤（exists profiles joined）本次不加：属产品定夺，
--         离班成员历史动态是否对游客可见未定，见 b-report.md P3-18 节
--         （两种口径的利害）；擅自加会改变可见内容范围。
-- 其余一字未动：基底为 20261226150000（含 P0-1 的 moderation_status='visible'
-- 帖子过滤），public 包装器直接调 private 版，无需改动。
-- 幂等：CREATE OR REPLACE，可重复执行。
-- 回滚：用 20261226150000 版 guest_public_posts 重建（去掉本文件标出的两行改动）。

create or replace function guest_api_private.guest_public_posts(
  p_section text default 'all',
  p_limit integer default 20,
  p_offset integer default 0
)
returns table (
  id bigint,
  author_name text,
  content text,
  image_url text,
  created_at timestamptz,
  section text,
  like_count bigint,
  comment_count bigint
)
language sql
stable
security definer
set search_path = ''
as $function$
  select
    p.id,
    case
      when coalesce(pp.show_name, true) then
        coalesce(nullif(pg_catalog.btrim(pr.display_name), ''), pr.username::text, '用户')
      else '匿名用户'
    end as author_name,
    p.content,
    p.image_url,
    p.created_at,
    p.section,
    (
      select count(*)::bigint
      from public.post_likes pl
      where pl.post_id = p.id
    ) as like_count,
    (
      select count(*)::bigint
      from public.comments c
      where c.post_id = p.id
        and c.deleted_at is null
        and c.moderation_status = 'visible'  -- P3-2: hidden comments must not count toward the guest-visible total
    ) as comment_count
  from public.posts p
  left join public.profiles pr on pr.id = p.author_id
  left join public.profile_privacy pp on pp.profile_id = p.author_id
  where guest_api_private.guest_browse_available()
    and p.deleted_at is null
    and p.moderation_status = 'visible'
    and p.section = any (array['feed', 'daily']::text[])
    and (
      p_section = 'all'
      or p_section = p.section
    )
    and p_section = any (array['all', 'feed', 'daily']::text[])
  order by p.created_at desc, p.id desc
  limit greatest(1, least(coalesce(p_limit, 20), 50))
  offset least(greatest(coalesce(p_offset, 0), 0), 1000);  -- P3-18: offset cap (was unbounded)
$function$;

revoke all on function guest_api_private.guest_public_posts(text, integer, integer) from public, anon, authenticated;
grant execute on function guest_api_private.guest_public_posts(text, integer, integer) to anon, authenticated;
