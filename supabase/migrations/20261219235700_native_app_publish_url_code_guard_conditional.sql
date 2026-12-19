-- 原生版发布硬拦（回滚感知版）：全新地址才要求序号等于地址里的数字
--
-- 背景（2026-12-19 晚事故）：正式 APK 2.0-batch13、内部 version_code 29，
-- 下载地址是 https://qianzhi.pw/app/releases/29/qianzhi-native-2.0-batch13.apk，
-- 但发布时序号填成 32，发布记录与 site_settings.native_app_version_code 都写成 32。
-- 更新接口 public_native_app_update() 读的是 site_settings 里的序号，App 拿自己的
-- 29 一比，32 > 29 就一直弹更新；点的还是同一个 /29/ 的安装包，装完下次启动照样弹，
-- 死循环。事后是直接改库把两处改回 29 才修好的。
--
-- 本文件取代 20261219234000_native_app_publish_url_code_guard.sql 的严格版
-- （PR #1142 已合，但从未应用到生产库——Supabase apply_migration 工具执行
-- dollar-quoted 函数体时会报 42601，见函数体拆分执行的问题；严格版也因此
-- 从未在生产库生效，本文件是实际要应用的那一版，改用单条语句执行）。
-- 与严格版的区别：回滚流程是“用旧版内容填表、序号自动取当前序号 +1 再发”，
-- 也就是拿着旧 APK 地址（如 /releases/29/）配一个新序号发出去，严格比对
-- 会把回滚拦死。所以规则改成回滚感知：
--   只有当下载地址从未在 native_app_releases 里出现过（全新发布）时，
--   才要求地址里的 /releases/<数字>/ 存在且等于 p_version_code；
--   地址已在历史里出现过的属于重发/回滚，跳过这一条。
-- 验算这次事故：出事的 #30 发布前表里还没有 /releases/29/ 这一条地址，
-- NOT EXISTS 为真，地址里的 29 ≠ 填的 30，会被拦住。
--
-- 函数其余部分与生产库现状一字不差（管理员身份、新序号必须大于当前序号、
-- SHA 格式、大小等原校验全留着）。不发新版本、不改任何已发布记录与
-- site_settings 的值。
-- 注：本函数的原始迁移 20261219132407 不在仓里（只在本地备份目录
-- qznb-compose-batch2-local-only-backup-20261219/，PR #1123 未合并），
-- 函数是直接在生产库建的；20261219234000 与本文件是仓里仅有的两次改动记录。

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

  -- 2026-12-19 事故硬拦（回滚感知）：全新地址才要求地址里的 /releases/<数字>/
  -- 等于本次发布的序号；历史里出现过的地址属于重发/回滚，跳过这一条。
  if not exists (select 1 from public.native_app_releases r where r.apk_url = v_url)
     and (pg_catalog.substring(v_url from '/releases/([0-9]+)/') is null
          or pg_catalog.substring(v_url from '/releases/([0-9]+)/')::integer <> p_version_code) then
    raise exception 'version code must equal the number in the apk download url (/releases/<code>/) for a new apk url: 新地址的序号必须等于下载地址里的数字' using errcode = '22023';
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
