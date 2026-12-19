-- 原生版发布硬拦：下载地址里的序号必须等于本次发布的序号
--
-- 背景（2026-12-19 晚事故）：正式 APK 2.0-batch13、内部 version_code 29，
-- 下载地址是 https://qianzhi.pw/app/releases/29/qianzhi-native-2.0-batch13.apk，
-- 但发布时序号填成 32，发布记录与 site_settings.native_app_version_code 都写成 32。
-- 更新接口 public_native_app_update() 读的是 site_settings 里的序号，App 拿自己的
-- 29 一比，32 > 29 就一直弹更新；点的还是同一个 /29/ 的安装包，装完下次启动照样弹，
-- 死循环。事后是直接改库把两处改回 29 才修好的。
--
-- 本迁移只给 admin_publish_native_app_release() 加一条校验，函数其余部分与生产库
-- 现状一字不差（管理员身份、新序号必须大于当前序号、SHA 格式、大小等原校验全留着）：
--   从 p_apk_url 里取 /releases/<数字>/ 的数字，必须存在且等于 p_version_code，
--   否则直接拒绝（errcode 22023）。前端发布前也有同样的核对，这一层是兜底，
--   绕过前端直接调接口也发不出去。
-- 不发新版本、不改任何已发布记录与 site_settings 的值。

create or replace function public.admin_publish_native_app_release(p_version_name text, p_version_code integer, p_apk_url text, p_update_notes text, p_force_update boolean, p_min_code integer, p_apk_sha256 text, p_file_size_bytes bigint)
 returns bigint
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_current_code integer;
  v_release_id bigint;
  v_url text := pg_catalog.btrim(coalesce(p_apk_url, ''));
  v_name text := pg_catalog.btrim(coalesce(p_version_name, ''));
  v_notes text := coalesce(p_update_notes, '');
  v_sha256 text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_apk_sha256, '')));
begin
  if v_actor is null or coalesce(public.my_role(), '') not in ('admin', 'super_admin') then
    raise exception 'administrator required' using errcode = '42501';
  end if;

  if pg_catalog.char_length(v_name) not between 1 and 40
     or p_version_code is null or p_version_code < 1
     or pg_catalog.char_length(v_notes) > 4000
     or v_url !~ '^https://'
     or pg_catalog.char_length(v_url) > 1000
     or p_min_code is null or p_min_code < 0
     or p_min_code > p_version_code
     or v_sha256 !~ '^[0-9a-f]{64}$'
     or p_file_size_bytes is null or p_file_size_bytes < 1 then
    raise exception 'invalid release information' using errcode = '22023';
  end if;

  -- 2026-12-19 事故硬拦：下载地址里的 /releases/<数字>/ 必须等于本次发布的序号，
  -- 否则客户端会拿“服务器序号 > APK 真实序号”反复弹更新、死循环。
  if pg_catalog.substring(v_url from '/releases/([0-9]+)/') is null
     or pg_catalog.substring(v_url from '/releases/([0-9]+)/')::integer <> p_version_code then
    raise exception 'version code must equal the number in the apk download url (/releases/<code>/): 序号必须等于下载地址里的数字' using errcode = '22023';
  end if;

  select coalesce(nullif(s.value, '')::integer, 0)
    into v_current_code
    from public.site_settings s
   where s.key = 'native_app_version_code';
  v_current_code := coalesce(v_current_code, 0);

  if p_version_code <= v_current_code then
    raise exception 'new version code must be greater than the current version (%)', v_current_code
      using errcode = '22023';
  end if;

  insert into public.native_app_releases(
    version_name, version_code, apk_url, update_notes, force_update, min_code,
    apk_sha256, file_size_bytes, published_by
  ) values (
    v_name, p_version_code, v_url, v_notes, coalesce(p_force_update, false), p_min_code,
    v_sha256, p_file_size_bytes, v_actor
  )
  returning id into v_release_id;

  insert into public.site_settings(key, value)
  values
    ('native_app_version_name', v_name),
    ('native_app_version_code', p_version_code::text),
    ('native_app_apk_url', v_url),
    ('native_app_update_notes', v_notes),
    ('native_app_force_update', coalesce(p_force_update, false)::text),
    ('native_app_min_code', p_min_code::text),
    ('native_app_sha256', v_sha256),
    ('native_app_file_size', p_file_size_bytes::text)
  on conflict (key) do update
    set value = excluded.value, updated_at = now();

  insert into public.admin_audit_logs(actor, action, detail)
  values (
    v_actor,
    'native_app_release_published',
    pg_catalog.jsonb_build_object(
      'release_id', v_release_id,
      'version_name', v_name,
      'version_code', p_version_code,
      'force_update', coalesce(p_force_update, false),
      'min_code', p_min_code,
      'apk_sha256', v_sha256,
      'file_size_bytes', p_file_size_bytes
    )
  );

  return v_release_id;
end;
$function$;
