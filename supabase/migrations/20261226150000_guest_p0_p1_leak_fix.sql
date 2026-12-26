-- 游客端整改第 0 批：P0-1 / P0-2 / P1-1 / P1-2 同批修复（2026-12-26）
--
-- 背景：阶段一审计（guest-audit-20261226/PHASE1_FINDINGS.md）发现 4 处服务端
-- 过滤缺失，阶段一 B 生产只读核对（PHASE1B_VERIFY.md §2.1）用
-- pg_get_functiondef 逐字比对证实生产定义与仓库迁移一致、无漂移；
-- 现存可泄露对象为零（隐藏帖 0、草稿/定时公告 0、已发布表白附件 0 行），
-- 但下一条隐藏帖 / 草稿公告 / 表白附件出现即会被游客看到，故仍须修复。
--
-- 改动清单（全部 CREATE OR REPLACE FUNCTION，不改表、不删数据、
-- 不改 RLS 策略、不改 Storage 策略、不改任何授权；幂等，可重复执行）：
--   P0-1a guest_public_posts：加 p.moderation_status = 'visible'
--   P0-1b guest_post_image_public_readable：加 p.moderation_status = 'visible'
--   P0-2  public_guest_landing_data：公告子查询加 is_draft / publish_at 过滤
--   P1-1  love_wall_media_public_readable：首行加回 guest_love_wall_available() 门控
--   P1-2  love_wall_media_for_posts：仅匿名调用者加 guest_love_wall_available() 门控
--         （登录成员共用此 RPC，无条件加门控会打断成员看附件，故只限 auth.uid() IS NULL）
--
-- 回滚：对每一项，用“修改前定义原文” CREATE OR REPLACE 重建即可。
-- 修改前定义原文见：P0-1 20261108090000_guest_public_posts_readonly.sql；
-- P0-2 20261220120001_guest_landing_maintenance_effective.sql；
-- P1-1/P1-2 20261114101500_priority_reliability_privacy_fixes.sql。
-- 执行前须先用 pg_get_functiondef 取一份生产快照存档。
--
-- 执行前置：须先在独立测试环境验证（隐藏测试帖、草稿/定时测试公告、
-- 已发布表白测试附件各一，游客不可见；正常内容仍可见；登录成员看表白
-- 附件不受影响；跑两遍验幂等；跑一遍回滚再重应用），并经最终验收后
-- 才可上生产。本迁移未在生产执行。

-- ============ P0-1a：guest_public_posts 加 moderation_status 过滤 ============
-- 原文取自 20261108090000_guest_public_posts_readonly.sql:30-58，仅加一行谓词；
-- public.guest_public_posts 包装器直接调 private 版，无自有过滤，无需改动。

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
    ) as comment_count
  from public.posts p
  left join public.profiles pr on pr.id = p.author_id
  left join public.profile_privacy pp on pp.profile_id = p.author_id
  where guest_api_private.guest_browse_available()
    and p.deleted_at is null
    and p.moderation_status = 'visible'  -- P0-1: hidden posts must not leak to guests (RLS p_sel 同口径)
    and p.section = any (array['feed', 'daily']::text[])
    and (
      p_section = 'all'
      or p_section = p.section
    )
    and p_section = any (array['all', 'feed', 'daily']::text[])
  order by p.created_at desc, p.id desc
  limit greatest(1, least(coalesce(p_limit, 20), 50))
  offset greatest(coalesce(p_offset, 0), 0);
$function$;

revoke all on function guest_api_private.guest_public_posts(text, integer, integer) from public, anon, authenticated;
grant execute on function guest_api_private.guest_public_posts(text, integer, integer) to anon, authenticated;

-- ============ P0-1b：guest_post_image_public_readable 加 moderation_status 过滤 ============
-- 原文取自 20261108090000_guest_public_posts_readonly.sql:97-115，仅加一行谓词。
-- Storage 策略 guest_public_post_image_read 直接调本函数，策略本身不动。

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
      where p.image_url = p_path
        and p.deleted_at is null
        and p.moderation_status = 'visible'  -- P0-1: hidden posts' images must not be signable
        and p.section = any (array['feed', 'daily']::text[])
    );
$function$;

revoke all on function guest_api_private.guest_post_image_public_readable(text) from public, anon, authenticated;
grant execute on function guest_api_private.guest_post_image_public_readable(text) to anon, authenticated;

-- ============ P0-2：public_guest_landing_data 公告子查询加 is_draft / publish_at 过滤 ============
-- 整函数原文取自 20261220120001_guest_landing_maintenance_effective.sql，
-- 其余一字不动，只在 notices 子查询加两行谓词（与 RLS bm_sel 同口径）。

create or replace function guest_api_private.public_guest_landing_data()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_manual boolean;
  v_sched jsonb;
  v_sched_enabled boolean;
  v_sched_start timestamptz;
  v_sched_end timestamptz;
  v_maint boolean;
  v_reason text;
  v_guest_available boolean;
  v_entry_visible boolean;
  v_session_minutes text;
  v_session_epoch text;
  v_show_love boolean;
  v_show_ann boolean;
begin
  v_manual := coalesce((select value from public.site_settings where key = 'maintenance' limit 1), 'false') = 'true';
  begin
    v_sched := (select value::jsonb from public.site_settings where key = 'maintenance_schedule' limit 1);
  exception when others then
    v_sched := null;
  end;
  v_sched_enabled := coalesce((v_sched ->> 'enabled')::boolean, false);
  begin
    v_sched_start := nullif(v_sched ->> 'start_at', '')::timestamptz;
    v_sched_end := nullif(v_sched ->> 'end_at', '')::timestamptz;
  exception when others then
    v_sched_start := null;
    v_sched_end := null;
  end;
  if v_sched_enabled and v_sched_start is not null and v_sched_end is not null and v_sched_end > v_sched_start then
    v_reason := 'scheduled';
    v_maint := pg_catalog.now() >= v_sched_start and pg_catalog.now() < v_sched_end;
  elsif v_manual then
    v_reason := 'manual';
    v_maint := true;
  else
    v_reason := 'off';
    v_maint := false;
  end if;

  v_guest_available := guest_api_private.guest_browse_available();
  v_entry_visible := coalesce((select value from public.site_settings where key = 'guest_entry_visible' limit 1), 'false') = 'true';
  v_session_minutes := case
    when (select value from public.site_settings where key = 'guest_session_minutes' limit 1)
      = any (array['15','30','60','120','240','480','720','1440']::text[])
    then (select value from public.site_settings where key = 'guest_session_minutes' limit 1)
    else '60'
  end;
  v_session_epoch := coalesce((select value from public.site_settings where key = 'guest_session_epoch' limit 1), '1');
  v_show_love := coalesce((select value from public.site_settings where key = 'guest_show_love_wall' limit 1), 'false') = 'true';
  v_show_ann := coalesce((select value from public.site_settings where key = 'guest_show_announcements' limit 1), 'false') = 'true';

  return pg_catalog.jsonb_build_object(
    'site_title', coalesce((select value from public.site_settings where key = 'site_title' limit 1), 'Class Memory'),
    'site_subtitle', coalesce((select value from public.site_settings where key = 'site_subtitle' limit 1), 'Our Class · Our Story'),
    'home_banner_text', coalesce((select value from public.site_settings where key = 'home_banner_text' limit 1), '让分享与连接，自然发生。'),
    'home_banner_url', coalesce((select value from public.site_settings where key = 'home_banner_url' limit 1), ''),
    'close_login_entry', coalesce((select value from public.site_settings where key = 'close_login_entry' limit 1), 'false'),
    'skip_login_screen', coalesce((select value from public.site_settings where key = 'skip_login_screen' limit 1), 'false'),
    'guest_browse_available', v_guest_available,
    'guest_entry_visible', v_entry_visible,
    'guest_session_minutes', v_session_minutes,
    'guest_session_epoch', v_session_epoch,
    'guest_show_love_wall', v_show_love,
    'guest_show_announcements', v_show_ann,
    'guest', pg_catalog.jsonb_build_object(
      'browse_available', v_guest_available,
      'entry_visible', v_entry_visible,
      'session_minutes', v_session_minutes,
      'session_epoch', v_session_epoch,
      'show_love_wall', v_show_love,
      'show_announcements', v_show_ann
    ),
    'maintenance', case when v_maint then 'true' else 'false' end,
    'maintenance_effective', v_maint,
    'maintenance_reason', v_reason,
    'maintenance_start', case when v_sched_enabled then v_sched_start else null end,
    'maintenance_end', case when v_sched_enabled then v_sched_end else null end,
    'maintenance_title', coalesce((select value from public.site_settings where key = 'maintenance_title' limit 1), ''),
    'maintenance_msg', coalesce((select value from public.site_settings where key = 'maintenance_msg' limit 1), ''),
    'notices', case
      when v_show_ann
      then coalesce((
        select pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object('id', n.id, 'title', n.title, 'content', n.content, 'created_at', n.created_at)
          order by n.is_pinned desc, n.created_at desc
        )
        from (
          select id, title, content, created_at, is_pinned
          from public.board_messages
          where is_admin_msg = true
            and deleted_at is null
            and audience <> 'app'
            and (expires_at is null or expires_at > now())
            and not coalesce(is_draft, false)  -- P0-2: drafts must not leak to guests
            and (publish_at is null or publish_at <= now())  -- P0-2: not-yet-published must not leak
          order by is_pinned desc, created_at desc
          limit 8
        ) as n
      ), '[]'::jsonb)
      else '[]'::jsonb
    end
  );
end;
$function$;

revoke all on function guest_api_private.public_guest_landing_data() from public, anon, authenticated;
grant execute on function guest_api_private.public_guest_landing_data() to anon, authenticated;

-- ============ P1-1：love_wall_media_public_readable 加回游客开关门控 ============
-- 原文取自 20261114101500_priority_reliability_privacy_fixes.sql:113-138，
-- 两个 exists 分支原样保留，只在首行加回 0717 版的 guest_love_wall_available() 门控
-- （该门控在 141015 重写时丢失；生产只读核对已证实）。
-- 本函数只被 anon Storage 策略 love_wall_media_public_guest_object_read 调用，
-- 登录成员读附件走 love_wall_media_object_readable，不受影响。

create or replace function guest_api_private.love_wall_media_public_readable(p_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select guest_api_private.guest_love_wall_available()  -- P1-1: restored guest gate
    and (
      exists (
        select 1
          from love_private.media_objects m
          join public.love_wall_posts p on p.id = m.post_id
         where m.object_path = p_path
           and p.status = 'published'
           and public.site_feature_enabled('love_wall')
      ) or exists (
        select 1
          from public.love_wall_media lm
          join public.love_wall_posts lp on lp.id = lm.post_id
         where lm.path = p_path
           and lp.status = 'published'
           and public.site_feature_enabled('love_wall')
           and not coalesce(lp.is_anonymous, true)
      )
    );
$function$;

revoke all on function guest_api_private.love_wall_media_public_readable(text) from public;
grant execute on function guest_api_private.love_wall_media_public_readable(text) to anon, authenticated;

-- ============ P1-2：love_wall_media_for_posts 仅对匿名调用者加游客开关门控 ============
-- 原文取自 20261114101500_priority_reliability_privacy_fixes.sql:150-187，
-- 只在 cardinality 校验后插入 early return，其余一字不动。
-- 关键：本 RPC 由登录成员与游客共用（登录版 LoveWall.tsx 同款调用），
-- 门控必须只限 auth.uid() IS NULL，否则关游客浏览会打断登录成员看表白附件。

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
              and coalesce(lp.is_anonymous, true)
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
