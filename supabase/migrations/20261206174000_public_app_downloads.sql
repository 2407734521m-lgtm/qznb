-- 设置页「App 下载与更新」面板的版本数据通道。
--
-- 为什么需要：site_settings 的 SELECT 策略已收紧为 ss_sel_admin
-- （my_role() 为 admin/super_admin 才可读）+ ss_sel_public（仅
-- site_title/site_subtitle）。my_role() 对未完成二级 PIN 验证的管理员
-- 会话返回 member，因此普通成员与未验证的管理员会话都直读不到
-- app_* / admin_app_* 版本键，设置面板只能靠固定地址兜底、显示不了
-- 最新版本号。本函数以 SECURITY DEFINER 只回版本元数据（版本号、
-- 序号、APK 地址、更新说明、强制/最低序号），不回任何敏感设置。
--
-- 权限口径：
--  - 仅已登录且已入班（profiles.joined）的成员可读主站版本字段；
--  - 管理版字段仅 profiles.role 为 admin/super_admin 的账号可读。
--    这里按 profiles.role 直查而不是 my_role()：管理版 APK 本就是
--    公开下载文件，下载链接不构成后台权限（后台仍由登录+二级 PIN
--    把关），用直查角色避免 PIN 会话状态让管理员在主站设置里看不到
--    管理版条目。普通成员拿不到管理版字段，前端据此不展示该条目。
-- 回滚：drop function public.public_app_downloads() 即可，前端读不到
-- RPC 时会回退直读 site_settings + 固定下载地址，不影响下载入口。

begin;

create or replace function public.public_app_downloads()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $function$
  select case when auth.uid() is not null
    and exists (
      select 1 from public.profiles p
       where p.id = auth.uid() and p.joined = true
    )
  then pg_catalog.jsonb_build_object(
    'app_version_name', coalesce((select value from public.site_settings where key = 'app_version_name' limit 1), ''),
    'app_version_code', coalesce((select value from public.site_settings where key = 'app_version_code' limit 1), '0'),
    'app_apk_url', coalesce((select value from public.site_settings where key = 'app_apk_url' limit 1), ''),
    'app_update_notes', coalesce((select value from public.site_settings where key = 'app_update_notes' limit 1), ''),
    'app_force_update', coalesce((select value from public.site_settings where key = 'app_force_update' limit 1), 'false'),
    'app_min_code', coalesce((select value from public.site_settings where key = 'app_min_code' limit 1), '0'),
    'is_admin', exists (
      select 1 from public.profiles p
       where p.id = auth.uid() and p.role in ('admin', 'super_admin')
    ),
    'admin_app_version_name', case when exists (
      select 1 from public.profiles p
       where p.id = auth.uid() and p.role in ('admin', 'super_admin')
    ) then coalesce((select value from public.site_settings where key = 'admin_app_version_name' limit 1), '') else '' end,
    'admin_app_version_code', case when exists (
      select 1 from public.profiles p
       where p.id = auth.uid() and p.role in ('admin', 'super_admin')
    ) then coalesce((select value from public.site_settings where key = 'admin_app_version_code' limit 1), '0') else '0' end,
    'admin_app_apk_url', case when exists (
      select 1 from public.profiles p
       where p.id = auth.uid() and p.role in ('admin', 'super_admin')
    ) then coalesce((select value from public.site_settings where key = 'admin_app_apk_url' limit 1), '') else '' end,
    'admin_app_update_notes', case when exists (
      select 1 from public.profiles p
       where p.id = auth.uid() and p.role in ('admin', 'super_admin')
    ) then coalesce((select value from public.site_settings where key = 'admin_app_update_notes' limit 1), '') else '' end,
    'admin_app_force_update', case when exists (
      select 1 from public.profiles p
       where p.id = auth.uid() and p.role in ('admin', 'super_admin')
    ) then coalesce((select value from public.site_settings where key = 'admin_app_force_update' limit 1), 'false') else 'false' end,
    'admin_app_min_code', case when exists (
      select 1 from public.profiles p
       where p.id = auth.uid() and p.role in ('admin', 'super_admin')
    ) then coalesce((select value from public.site_settings where key = 'admin_app_min_code' limit 1), '0') else '0' end
  )
  else null end;
$function$;

revoke all on function public.public_app_downloads() from public, anon;
grant execute on function public.public_app_downloads() to authenticated;

commit;
