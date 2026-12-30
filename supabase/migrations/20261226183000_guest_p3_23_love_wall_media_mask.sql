-- 游客端整改第 3 批 B 线：P3-23（love_wall_media 残留与 legacy UUID 路径掩码）。
-- 本迁移（只进仓库，不执行生产库）：
--   (a) 删死策略 love_wall_media_public_guest_read。
--       PHASE1B_VERIFY.md §2.3 曾写该策略在生产不存在（计数 0）、P3-23(a)
--       可销项；B 线 2026-12-26 再次只读核对，两次独立查询均证实它在生产
--       存在（public.love_wall_media 上 SELECT、to anon，
--       qual = guest_api_private.love_wall_media_public_readable(path)），
--       PHASE1B 的计数结论不成立（应以本次实读为准）。该策略是死代码：
--       141015 已 revoke anon 对 love_wall_media 的表级 SELECT
--       （生产 has_table_privilege 实读 false），策略无表授权配合永不生效；
--       但它是个隐患——将来任一迁移若误恢复 anon 表授权，策略会立刻活过来，
--       anon 可直接读表拿 path。故按 PHASE1 原建议删策略（不补授权）。
--       只删策略，不改表、不删数据、不改其余策略。
--   (b) love_wall_media_for_posts 掩码条件去掉 is_anonymous 区分。
--       原文（141015 版 + 第 0 批 P1-2 门控，见 20261226150000）只在
--       “匿名帖 + legacy <uuid>/love/... 路径”时对非作者/非管理员返回
--       path = NULL；非匿名已发布帖的同款路径原样返回，作者 UUID 随 path
--       泄露给 anon（可跨帖关联同一作者）。改为对所有非作者/非管理员
--       调用方统一掩码 legacy UUID 路径：删掉 case 里的
--       coalesce(lp.is_anonymous, true) 一行，其余一字不动。
--       影响：非匿名帖的 legacy 路径附件对非作者/非管理员同样不可见
--       （与匿名帖现有一致，P2-3 前端已有“匿名投稿附件不公开”说明文案
--       口径；非匿名帖附件变不可见是本次有意的隐私收敛，见报告）。
--       作者本人与管理员仍可见原路径（case 末段豁免条件不动）；非 legacy
--       路径（不匹配 ^<uuid>/love/ 正则）原样返回，不受影响；P1-2 的
--       匿名门控（关游客浏览时 anon 返回 0 行）不动。
--       残留说明（不在本次改动内）：love_wall_media_public_readable 的
--       第二分支仍允许 anon 对已知非匿名 legacy 路径签名——路径一旦被爬过
--       就无法从签名层收回，与 P0-1 配图签名同款性质；本迁移堵住的是
--       “经 RPC 新泄露路径”这一口，旧爬链须另行轮换路径才能断。
-- 幂等：DROP POLICY IF EXISTS、CREATE OR REPLACE，可重复执行。
-- 回滚：重建 141015 版策略（见 20261107170000:210-215）与
-- 20261226150000 版 love_wall_media_for_posts（加回 is_anonymous 一行）。

begin;

drop policy if exists love_wall_media_public_guest_read on public.love_wall_media;

create or replace function public.love_wall_media_for_posts(p_post_ids uuid[])
returns table(id uuid, post_id uuid, path text, kind text, sort integer)
language plpgsql
stable
security definer
set search_path = ''
as $function$
begin
  if p_post_ids is null or cardinality(p_post_ids) > 500 then
    raise exception 'invalid post id list' using errcode = '22023';
  end if;
  if auth.uid() is null
     and not guest_api_private.guest_love_wall_available() then
    return;  -- P1-2: anonymous + guest closed => zero rows (logged-in members unaffected)
  end if;
  return query
    select lm.id,
           lm.post_id,
           case
             when lp.status = 'published'
              -- P3-23(b): mask legacy UUID paths for ALL non-author/non-admin
              -- callers, not just anonymous posts (is_anonymous no longer
              -- distinguishes: author UUIDs must not leak via any path).
              and lm.path ~* '^([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})/love/[^/]+$'
              and (
                auth.uid() is null
                or (lp.author_id <> auth.uid()
                  and coalesce(public.my_role(), 'member') not in ('admin', 'super_admin'))
              )
               then null::text
             else lm.path
           end,
           lm.kind,
           lm.sort
      from public.love_wall_media lm
      join public.love_wall_posts lp on lp.id = lm.post_id
     where lm.post_id = any(p_post_ids)
       and (
         (lp.status = 'published' and public.site_feature_enabled('love_wall'))
         or (auth.uid() is not null and lp.author_id = auth.uid())
         or (auth.uid() is not null and public.my_role() in ('admin', 'super_admin'))
       )
     order by lm.sort;
end;
$function$;

revoke all on function public.love_wall_media_for_posts(uuid[]) from public;
grant execute on function public.love_wall_media_for_posts(uuid[]) to anon, authenticated;

commit;
