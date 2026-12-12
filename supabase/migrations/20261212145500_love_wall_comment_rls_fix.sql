-- 表白墙评论误拦修复（2026-12-12 用户截图：超管评论报「请确认你已加入班级」）。
-- 根因：love_wall_comments 的 insert/read 策略里用 EXISTS 子查询查 love_wall_posts，
-- 该子查询受 love_wall_posts 自身 RLS 约束（love_wall_read 只放行作者本人或
-- my_role() 为 admin/super_admin；管理员未完成二级 PIN 时 my_role() 返回 member）。
-- 结果：非帖子作者的已加入成员（含未验证二级 PIN 的超管）EXISTS 恒为 false，
-- 评论被误拦，评论列表也读不到。
-- 修复：新增 SECURITY DEFINER 辅助函数判断帖子是否已发布，策略改走该函数，
-- 不再受帖子表 RLS 影响；成员/功能开关/禁言等其余条件不变，未加入者仍被拦。

create or replace function public.love_wall_post_published(p_post_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select exists (
    select 1 from public.love_wall_posts p
    where p.id = p_post_id and p.status = 'published'
  );
$$;

revoke all on function public.love_wall_post_published(uuid) from public;
grant execute on function public.love_wall_post_published(uuid) to authenticated;

drop policy if exists love_wall_comments_insert on public.love_wall_comments;
create policy love_wall_comments_insert on public.love_wall_comments
  for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and is_member()
    and public.love_wall_post_published(post_id)
    and site_feature_enabled('love_wall')
  );

drop policy if exists love_wall_comments_read on public.love_wall_comments;
create policy love_wall_comments_read on public.love_wall_comments
  for select to authenticated
  using (
    my_role() = any (array['admin'::text, 'super_admin'::text])
    or (deleted_at is null and public.love_wall_post_published(post_id))
  );
