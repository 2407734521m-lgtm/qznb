-- 用户 2026-12-12 定规：App 打开就弹窗提醒更新，以后升级应用都这样。
-- 原 public_app_update 要求已登录+已加入+有 mobile presence，未登录打开 App 查不到更新、不弹框。
-- 版本号/下载地址本就是公开信息（设置页下载面板与 musicdl-version.json 均公开），
-- 改为 anon 可查，去掉登录门槛；返回结构不变。
create or replace function public.public_app_update()
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  select pg_catalog.jsonb_build_object(
    'app_version_name', coalesce((select value from public.site_settings where key = 'app_version_name' limit 1), ''),
    'app_version_code', coalesce((select value from public.site_settings where key = 'app_version_code' limit 1), '0'),
    'app_update_notes', coalesce((select value from public.site_settings where key = 'app_update_notes' limit 1), ''),
    'app_apk_url', coalesce((select value from public.site_settings where key = 'app_apk_url' limit 1), ''),
    'app_force_update', coalesce((select value from public.site_settings where key = 'app_force_update' limit 1), 'false'),
    'app_min_code', coalesce((select value from public.site_settings where key = 'app_min_code' limit 1), '0')
  );
$function$;

revoke all on function public.public_app_update() from public;
grant execute on function public.public_app_update() to anon, authenticated;
