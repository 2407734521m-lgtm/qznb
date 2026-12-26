-- 游客端整改第 1 批 P1-3(a)：游客动态配图 _480 小图签名放行
--
-- 改动：仅放宽 guest_api_private.guest_post_image_public_readable 的一处谓词。
--   原谓词（20261226150000 迁移后的生产版，含 moderation_status='visible'）：
--     p.image_url = p_path
--   新谓词：原图相等，或 p_path 是同帖 _480 派生小图（去扩展名 + '_480.jpg'）：
--     (p.image_url = p_path
--       or p_path = regexp_replace(p.image_url, '\.[^.]*$', '') || '_480.jpg')
--   其余一字不动：仍要求 guest_browse_available()、deleted_at is null、
--   moderation_status = 'visible'、section in ('feed','daily')。
--   只放行同帖派生小图，不放行任意路径；隐藏帖的 _480 仍不可签。
--   函数体原文取自 supabase/migrations/20261226150000_guest_p0_p1_leak_fix.sql:99-115。
--
-- 不改表、不改 RLS、不改 Storage 策略（guest_public_post_image_read 直接调本函数，
-- 策略本身不动）、不改授权（revoke/grant 行重申 150000 版现状）；幂等。
--
-- 回滚：用修改前定义（20261226150000 版，即下述 CREATE OR REPLACE 中把新谓词
-- 换回 `p.image_url = p_path` 的版本）重建本函数即可。执行前须先用
-- pg_get_functiondef 取一份生产快照存档。
--
-- 声明：本迁移只进仓库，未在本批执行生产；生产执行须经最终验收后另行决定。
-- 前端同批配套：src/lib/media.ts 把原图与小图分开签名（useThumbSignedUrlsWithStatus），
-- 小图 batch 失败不再拖垮原图签名。

create or replace function guest_api_private.guest_post_image_public_readable(p_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select guest_api_private.guest_browse_available()
    and exists (
      select 1
      from public.posts p
      where (p.image_url = p_path
        or p_path = regexp_replace(p.image_url, '\.[^.]*$', '') || '_480.jpg')  -- P1-3: 同帖 _480 派生小图可签
        and p.deleted_at is null
        and p.moderation_status = 'visible'  -- P0-1: hidden posts' images must not be signable
        and p.section = any (array['feed', 'daily']::text[])
    );
$function$;

revoke all on function guest_api_private.guest_post_image_public_readable(text) from public, anon, authenticated;
grant execute on function guest_api_private.guest_post_image_public_readable(text) to anon, authenticated;
