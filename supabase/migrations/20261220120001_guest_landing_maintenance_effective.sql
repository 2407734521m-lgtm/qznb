-- 一致性整改 P1-4 + P1-7（2026-12-20）：public_guest_landing_data 一次性收敛。
--
-- P1-4：游客配置对象化。旧扁平字段（guest_browse_available /
-- guest_entry_visible / guest_session_minutes / guest_session_epoch /
-- guest_show_love_wall / guest_show_announcements）全部保留一版兼容，
-- 新增 'guest' 对象为唯一规范来源；前端优先读 guest 对象，旧字段只作回退。
-- P1-7：维护最终状态由库内一次算出。新增 maintenance_effective（boolean）、
-- maintenance_reason（'off' | 'manual' | 'scheduled'）、maintenance_start /
-- maintenance_end（定时计划窗，无计划为 null）；旧 'maintenance' 字符串保留兼容。
-- 规则（与 20261122153000 的既有语义一致，不改产品口径）：
--   * 定时计划 enabled=true 时，计划窗优先于手动开关：窗内维护、窗外不维护；
--   * 无有效计划时，手动开关决定；
--   * 计划 JSON 非法 / 时间非法时 fail-closed：按窗外处理（不维护），不抛错。
-- P2-1：默认文案去旧品牌：site_title 缺省 'Class Memory'（原 '堯'），
--   site_subtitle 缺省 'Our Class · Our Story'（原 '公开浏览'），
--   home_banner_text 缺省 '让分享与连接，自然发生。'（原 '欢迎来到堯'）。
--   生产库已有这些键时默认值不生效，不改生产配置。
-- 回滚：重新执行上一版定义（20261122153000_sync_permissions.sql 中
--   public_guest_landing_data 的 CREATE OR REPLACE 段）即可；本迁移不改表、
--   不删数据、不改任何授权。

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
