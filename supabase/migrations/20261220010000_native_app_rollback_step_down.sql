-- 原生版回滚改“序号降回去”
--
-- 背景（2026-12-19 晚事故的后续）：回滚原来是拿旧 APK（内部 code 不变，
-- 如 29）配新序号（当前序号 +1，如 30）再发，服务器序号抬高后，已装 29
-- 的手机一比就弹更新，下的还是同一个旧包，死循环。
-- 改成：回滚直接把线上序号降回目标版本的值，不再抬高序号发旧包。
--
-- 两处改动：
-- 1) admin_publish_native_app_release 只改序号下限口径：新序号必须大于
--    历史最高序号（site_settings 当前值与 native_app_releases 最大值取
--    大者）。回滚会把当前值降回去，只比当前值的话，回滚后会放行一个比
--    坏版低、却比当前高的序号，已升坏版的设备会直接忽略那种更新。
--    其余内容（管理员校验、字段校验、回滚感知的序号-地址核对、写表、
--    写镜像键、审计日志）与 20261220000400 一字不差。
-- 2) 新增 admin_rollback_native_app_release(p_release_id bigint)：把线上
--    8 个 native_app_* 镜像键写回目标版本的值，并插一条新历史行记录
--    这次回滚（与目标版本同名同号，靠发布时间与审计日志区分），同时写
--    admin_audit_logs。目标序号高于当前值时拒绝回滚（防抬回坏版），
--    已是当前版本时也拒绝。
--
-- 注意：substring 必须用逗号形式 pg_catalog.substring(v_url, '...')，
-- FROM 形式是无效语法（20261220000400 已实测纠正过）。

-- 1) 发布函数：只改序号下限为“历史最高”，其余全文重贴、一字不动。
create or replace function public.admin_publish_native_app_release(p_version_name text, p_version_code integer, p_apk_url text, p_update_notes text, p_force_update boolean, p_min_code integer, p_apk_sha256 text, p_file_size_bytes bigint)
 returns bigint
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_max_code integer;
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
     and (pg_catalog.substring(v_url, '/releases/([0-9]+)/') is null
          or pg_catalog.substring(v_url, '/releases/([0-9]+)/')::integer <> p_version_code) then
    raise exception 'version code must equal the number in the apk download url (/releases/<code>/) for a new apk url: 新地址的序号必须等于下载地址里的数字' using errcode = '22023';
  end if;

  -- 2026-12-20 回滚改“序号降回去”配套：新序号必须大于历史最高序号
  -- （site_settings 当前值与 native_app_releases 最大值取大者）。
  -- 回滚会把当前值降回去，只比当前值会在回滚后放行比坏版低、却比当前高
  -- 的序号，已升坏版的设备会直接忽略那种更新。
  select greatest(
      coalesce((select nullif(s.value, '')::integer from public.site_settings s where s.key = 'native_app_version_code'), 0),
      coalesce((select max(r.version_code) from public.native_app_releases r), 0)
    )
    into v_max_code;

  if p_version_code <= v_max_code then
    raise exception 'new version code must be greater than the highest version ever published (%)', v_max_code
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

-- 2) 新增回滚函数：把线上序号直接降回目标版本，不再抬高序号发旧包。
create or replace function public.admin_rollback_native_app_release(p_release_id bigint)
 returns bigint
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_target public.native_app_releases%ROWTYPE;
  v_current_code integer;
  v_new_history_id bigint;
begin
  if v_actor is null or coalesce(public.my_role(), '') not in ('admin', 'super_admin') then
    raise exception 'administrator required' using errcode = '42501';
  end if;

  if p_release_id is null then
    raise exception 'release id is required' using errcode = '22023';
  end if;

  select * into v_target from public.native_app_releases where id = p_release_id;
  if not found then
    raise exception 'release not found' using errcode = '22023';
  end if;

  select coalesce(nullif(value, '')::integer, 0) into v_current_code
    from public.site_settings where key = 'native_app_version_code';
  v_current_code := coalesce(v_current_code, 0);

  if v_target.version_code = v_current_code then
    raise exception 'already on this version, no rollback needed' using errcode = '22023';
  end if;

  -- 防抬回坏版：目标序号高于当前值时拒绝。回滚列表里仍有坏版高序号行，
  -- 点它等于把坏版请回来；这道拦让那种回滚发不出去（前端列表也只列
  -- 低于当前值的行，双重保险）。
  if v_target.version_code > v_current_code then
    raise exception 'cannot roll back to a higher version (%) than the current version (%)', v_target.version_code, v_current_code
      using errcode = '22023';
  end if;

  insert into public.site_settings(key, value)
  values
    ('native_app_version_name', v_target.version_name),
    ('native_app_version_code', v_target.version_code::text),
    ('native_app_apk_url', v_target.apk_url),
    ('native_app_update_notes', v_target.update_notes),
    ('native_app_force_update', v_target.force_update::text),
    ('native_app_min_code', v_target.min_code::text),
    ('native_app_sha256', v_target.apk_sha256),
    ('native_app_file_size', v_target.file_size_bytes::text)
  on conflict (key) do update
    set value = excluded.value, updated_at = now();

  -- 记一笔回滚历史：与目标版本同名同号，靠发布时间与审计日志区分。
  insert into public.native_app_releases(
    version_name, version_code, apk_url, update_notes, force_update, min_code,
    apk_sha256, file_size_bytes, published_by
  ) values (
    v_target.version_name, v_target.version_code, v_target.apk_url, v_target.update_notes,
    v_target.force_update, v_target.min_code, v_target.apk_sha256, v_target.file_size_bytes, v_actor
  )
  returning id into v_new_history_id;

  insert into public.admin_audit_logs(actor, action, detail)
  values (
    v_actor,
    'native_app_release_rolled_back',
    pg_catalog.jsonb_build_object(
      'release_id', v_new_history_id,
      'rolled_back_to_release_id', p_release_id,
      'version_name', v_target.version_name,
      'version_code', v_target.version_code,
      'previous_version_code', v_current_code
    )
  );

  return v_new_history_id;
end;
$function$;
