-- 20261231030000_null_role_guard_search_path_server_metrics.sql
--
-- 后台权限 / Edge / 监控三条线（用户 2026-12-31 点头“都要”）。
-- 本迁移只做三件事，全部是生产库实查后针对性修补，不改任何产品行为：
--
-- A. 空角色守卫（6 个函数）：SECURITY DEFINER 函数用 `my_role() NOT IN (...)` /
--    `my_role() <> 'super_admin'` 做守卫时，my_role() 返回 NULL（已登录但无 profiles
--    行）的调用会绕过守卫（NULL 比较结果为 NULL，IF 不触发）。2026-12-20 的
--    20261213190000 迁移修了 8 个写 RPC，本批补上漏网的 6 个：admin_member_stats、
--    admin_todo_counts、admin_event_checkin、admin_event_signups、
--    admin_handle_login_anomaly、restore_record_version。
--    当前生产无资料行账号为 0 人（auth.users 10 / profiles 10），漏洞当前不可利用，
--    属纵深防御；修法与已上线函数一致：coalesce(my_role(), '')。
--    除守卫行外函数体与生产逐字节一致。
-- B. search_path 固定（21 个函数）：C-20/C-27。4 个 `public, pg_temp`、
--    1 个 `pg_catalog, feedback_private`、16 个 `public` 全部改为 `SET search_path TO ''`。
--    其中 16 个 `public` 函数里 11 个只改 SET；5 个先限定表名再改 SET
--    （bootstrap_super_admin、is_member、member_directory、username_available；
--    resolve_login_email 体内只有 CTE 与已限定引用，只改 SET）。
--    未限定引用已逐函数核对：其余未限定名均为 pg_catalog 内置（now()、
--    jsonb_build_object、char_length 等，pg_catalog 恒隐式优先），改 SET 不影响执行。
--    只改 SET 的函数用 ALTER FUNCTION（不动函数体、不动授权）；需改体的 5 个与
--    A 部分 6 个用 CREATE OR REPLACE（签名不变，授权保留）。
-- C. 监控线新 RPC admin_server_metrics()：只读聚合，超管可调（与
--    admin_resource_usage 同口径）；返回库体积、运行时间、活跃/最大连接、
--    占用最大的 10 张表、关键计数。只返聚合数字，不含任何个人信息与行内容。
--    供管理后台系统运维页“服务器运行指标”块调用。
--
-- 影响：零数据改动；只改 27 个函数定义 + 新增 1 个函数。CREATE OR REPLACE 保留
-- 现有 EXECUTE 授权；新函数显式 REVOKE PUBLIC + GRANT authenticated。
-- 回滚：备份在 ~/workspace/backups/perm-edge-monitor-20261231/functions/，
-- 用备份定义重新 CREATE OR REPLACE（A/B 部分）/ DROP FUNCTION
-- public.admin_server_metrics()（C 部分）即可。
-- 验证（执行后回读）：proconfig 全为 search_path=""；6 个函数体含 coalesce 守卫；
-- admin_server_metrics 以超管会话调通、成员会话报 forbidden。


-- ============ A. 空角色守卫（仅改守卫行，其余与生产一致） ============

CREATE OR REPLACE FUNCTION public.admin_member_stats(p_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_role text;
  v_result jsonb;
begin
  v_role := coalesce(public.my_role(), '');
  if v_role not in ('admin', 'super_admin') then
    raise exception 'forbidden';
  end if;

  select jsonb_build_object(
    'posts_count', (select count(*) from public.posts where author_id = p_user_id and deleted_at is null),
    'comments_count', (select count(*) from public.comments where author_id = p_user_id),
    'love_count', (select count(*) from public.love_wall_posts where author_id = p_user_id),
    'song_count', (select count(*) from public.song_posts where author_id = p_user_id),
    'hits_total', (select count(*) from public.moderation_hits where author_id = p_user_id),
    'hits_unresolved', (select count(*) from public.moderation_hits where author_id = p_user_id and resolved_at is null),
    'reports_against', (
      select count(*) from public.reports r
      where (r.target_type = 'post' and r.target_id in (select id::text from public.posts where author_id = p_user_id))
         or (r.target_type = 'love' and r.target_id in (select id::text from public.love_wall_posts where author_id = p_user_id))
         or (r.target_type = 'song' and r.target_id in (select id::text from public.song_posts where author_id = p_user_id))
         or (r.target_type = 'comment' and r.target_id in (select id::text from public.comments where author_id = p_user_id))
    ),
    'reports_filed', (select count(*) from public.reports where reporter_id = p_user_id),
    'appeals_count', (select count(*) from public.appeals where profile_id = p_user_id),
    'last_sign_in_at', (select last_sign_in_at from auth.users where id = p_user_id),
    'presence_updated_at', (select updated_at from public.member_presence where profile_id = p_user_id),
    'email_confirmed', (select email_confirmed_at is not null from auth.users where id = p_user_id),
    'registered_at', (select created_at from auth.users where id = p_user_id)
  ) into v_result;

  return v_result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_todo_counts()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_role text;
  v_reports int;
  v_appeals int;
  v_feedbacks int;
  v_approvals int;
  v_contact int;
  v_hits int;
  v_hidden_posts int;
  v_love int;
  v_song int;
  v_game int;
begin
  v_role := coalesce(public.my_role(), '');
  if v_role not in ('admin', 'super_admin') then
    raise exception 'forbidden';
  end if;

  select count(*) into v_reports from public.reports where status = 'pending';
  select count(*) into v_appeals from public.appeals where status = 'pending';
  select count(*) into v_feedbacks from public.feedbacks where status = 'open';
  select count(*) into v_approvals from admin_private.sensitive_action_requests where status = 'pending';
  select count(*) into v_contact from public.authorized_request_queue where status = 'selected';
  select count(*) into v_hits from public.moderation_hits where resolved_at is null;
  select count(*) into v_hidden_posts from public.posts where moderation_status = 'hidden';
  select count(*) into v_love from public.love_wall_posts where status = 'pending';
  select count(*) into v_song from public.song_posts where status = 'pending';
  select count(*) into v_game from public.game_profiles where status = 'pending';

  return jsonb_build_object(
    'reports', v_reports,
    'appeals', v_appeals,
    'feedbacks', v_feedbacks,
    'approvals', v_approvals,
    'contact_requests', v_contact,
    'moderation_hits', v_hits,
    'hidden_posts', v_hidden_posts,
    'love_pending', v_love,
    'song_pending', v_song,
    'game_pending', v_game,
    'total', v_reports + v_appeals + v_feedbacks + v_approvals + v_contact
      + v_hits + v_hidden_posts + v_love + v_song + v_game
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_event_checkin(p_event_id bigint, p_profile_id uuid, p_checked boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_checked_at timestamptz;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  if coalesce(public.my_role(), '') not in ('admin', 'super_admin') then
    raise exception 'forbidden';
  end if;
  update public.event_regs
  set checked_in_at = case when p_checked then pg_catalog.now() else null end
  where event_id = p_event_id and profile_id = p_profile_id and status = 'registered'
  returning checked_in_at into v_checked_at;
  if not found then
    raise exception 'signup not found';
  end if;
  perform public.log_admin_action(
    'event_checkin',
    pg_catalog.jsonb_build_object(
      'event_id', p_event_id,
      'profile_id', p_profile_id,
      'checked', p_checked
    )::text
  );
  return pg_catalog.jsonb_build_object(
    'event_id', p_event_id,
    'profile_id', p_profile_id,
    'checked_in_at', v_checked_at
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_event_signups(p_event_id bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_result jsonb;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  if coalesce(public.my_role(), '') not in ('admin', 'super_admin') then
    raise exception 'forbidden';
  end if;
  if not exists (select 1 from public.events e where e.id = p_event_id) then
    raise exception 'event not found';
  end if;
  select pg_catalog.jsonb_build_object(
    'event_id', p_event_id,
    'stats', pg_catalog.jsonb_build_object(
      'registered', coalesce(s.registered, 0),
      'checked_in', coalesce(s.checked_in, 0),
      'cancelled', coalesce(s.cancelled, 0)
    ),
    'signups', coalesce(s.rows, '[]'::jsonb)
  )
  into v_result
  from (
    select
      pg_catalog.count(*) filter (where r.status = 'registered') as registered,
      pg_catalog.count(*) filter (where r.status = 'registered' and r.checked_in_at is not null) as checked_in,
      pg_catalog.count(*) filter (where r.status = 'cancelled') as cancelled,
      pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'profile_id', r.profile_id,
          'display_name', p.display_name,
          'username', p.username,
          'status', r.status,
          'created_at', r.created_at,
          'checked_in_at', r.checked_in_at
        ) order by r.created_at asc
      ) as rows
    from public.event_regs r
    join public.profiles p on p.id = r.profile_id
    where r.event_id = p_event_id
  ) s;
  return v_result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_handle_login_anomaly(p_event_id bigint, p_status text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_rows integer := 0;
begin
  if coalesce(public.my_role(), '') <> 'super_admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_status not in ('handled', 'dismissed') then
    return jsonb_build_object('ok', false, 'error', 'invalid_status');
  end if;

  update public.login_device_events
     set status = p_status, handled_by = auth.uid(),
         handled_at = pg_catalog.now()
   where id = p_event_id;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  insert into public.admin_audit_logs (actor, action, target, detail)
  values (auth.uid(), 'handle_login_anomaly', null,
          jsonb_build_object('event_id', p_event_id, 'status', p_status));

  return jsonb_build_object('ok', true);
end;
$function$;

CREATE OR REPLACE FUNCTION public.restore_record_version(p_version_id bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_ver public.record_versions%rowtype;
  v_table text;
  v_target_id text;
  v_before jsonb;
  v_diff jsonb;
  v_keys text[];
  v_set_cols text;
  v_id_type text;
  v_parent uuid;
  v_exists boolean;
  v_cur_before jsonb;
  v_cur_after jsonb;
  v_audit_id bigint;
  v_seq regclass;
  v_last bigint;
  v_max_id bigint;
  v_override text;
begin
  if auth.uid() is null or coalesce(public.my_role(), '') <> 'super_admin' then
    raise exception 'super administrator required' using errcode = '42501';
  end if;
  if p_version_id is null then
    raise exception 'version id is required' using errcode = '22023';
  end if;

  select * into v_ver from public.record_versions where id = p_version_id;
  if not found then
    raise exception 'version not found' using errcode = 'P0002';
  end if;

  v_table := v_ver.target_table;
  v_target_id := v_ver.target_id;
  v_before := v_ver.before_data;
  v_diff := coalesce(v_ver.diff, '{}'::jsonb);
  v_id_type := case when v_table = 'profiles' then 'uuid' else 'bigint' end;

  -- 关联检查（写回前统一做）：快照里引用的父记录还在不在。
  if v_table = 'profiles' and v_ver.operation = 'delete' then
    -- 删号即删 auth.users；账号没了，profile 行插回去会违反 profiles_id_fkey。
    raise exception 'cannot restore: member login account no longer exists; re-register instead' using errcode = '23503';
  end if;
  if v_table = 'board_messages' then
    v_parent := (v_before ->> 'author_id')::uuid;
    if v_parent is not null and not exists (select 1 from public.profiles where id = v_parent) then
      raise exception 'cannot restore: announcement author no longer exists' using errcode = '23503';
    end if;
  elsif v_table in ('app_announcements', 'events') then
    v_parent := (v_before ->> 'created_by')::uuid;
    if v_parent is not null and not exists (select 1 from public.profiles where id = v_parent) then
      raise exception 'cannot restore: creator no longer exists' using errcode = '23503';
    end if;
  end if;

  if v_ver.operation = 'delete' then
    -- 目标行必须已不在（还在说明没删过或已还原过）。
    execute format('select exists (select 1 from public.%I t where t.id = $1::%s)', v_table, v_id_type)
      into v_exists using v_target_id;
    if v_exists then
      raise exception 'record already exists; it may have been restored already' using errcode = 'P0001';
    end if;
    if v_before is null then
      raise exception 'delete version has no snapshot to restore from' using errcode = '22023';
    end if;

    perform pg_catalog.set_config('app.record_version_restoring', '1', true);
    v_override := case when v_table = 'profiles' then '' else ' overriding system value' end;
    execute format(
      'insert into public.%I%s select * from pg_catalog.jsonb_populate_record(null::public.%I, $1)',
      v_table, v_override, v_table
    ) using v_before;
    perform pg_catalog.set_config('app.record_version_restoring', '', true);

    -- 校准序列（只进不退）：插回显式 id 后，下一个 nextval 必须大于现存最大 id。
    if v_table in ('board_messages', 'app_announcements', 'events') then
      v_seq := pg_catalog.pg_get_serial_sequence('public.' || v_table, 'id');
      if v_seq is not null then
        execute format('select last_value from %s', v_seq) into v_last;
        execute format('select max(id) from public.%I', v_table) into v_max_id;
        perform pg_catalog.setval(v_seq, greatest(v_last, v_max_id), true);
      end if;
    end if;

    -- 还原本身记一版（before 为空、after 为快照）。
    perform public.record_version_insert(v_table, v_target_id, 'restore', null, v_before, auth.uid());
  else
    -- update / restore 版：目标行必须还在（已被删的请还原删除版）。
    execute format('select exists (select 1 from public.%I t where t.id = $1::%s)', v_table, v_id_type)
      into v_exists using v_target_id;
    if not v_exists then
      raise exception 'record no longer exists; restore its delete version instead' using errcode = 'P0002';
    end if;
    if v_diff = '{}'::jsonb then
      raise exception 'nothing to restore in this version' using errcode = '22023';
    end if;

    -- 只还原 diff 里的字段（排除身份类字段，且必须是该表真实列）。
    select coalesce(array_agg(k), '{}'::text[]) into v_keys
      from (select pg_catalog.jsonb_object_keys(v_diff) as k) s
     where k not in ('id', 'created_at', 'role', 'username', 'joined')
       and exists (
         select 1 from information_schema.columns
          where table_schema = 'public' and table_name = v_table and column_name = k
       );
    if coalesce(array_length(v_keys, 1), 0) = 0 then
      raise exception 'nothing restorable in this version' using errcode = '22023';
    end if;
    v_set_cols := (select pg_catalog.string_agg(pg_catalog.quote_ident(k), ', ') from unnest(v_keys) as k);

    -- 还原前当前态（记 restore 版用）。
    execute format('select pg_catalog.to_jsonb(t) from public.%I t where t.id = $1::%s', v_table, v_id_type)
      into v_cur_before using v_target_id;

    perform pg_catalog.set_config('app.record_version_restoring', '1', true);
    execute format(
      'update public.%I t set (%s) = (select %s from pg_catalog.jsonb_populate_record(null::public.%I, $1)) where t.id = $2::%s',
      v_table, v_set_cols, v_set_cols, v_table, v_id_type
    ) using v_before, v_target_id;
    perform pg_catalog.set_config('app.record_version_restoring', '', true);

    execute format('select pg_catalog.to_jsonb(t) from public.%I t where t.id = $1::%s', v_table, v_id_type)
      into v_cur_after using v_target_id;

    perform public.record_version_insert(v_table, v_target_id, 'restore', v_cur_before, v_cur_after, auth.uid());
  end if;

  -- 460：还原写审计（复用现有审计写路径 log_admin_action_id，不另建表）。
  v_audit_id := public.log_admin_action_id(
    'restore_record_version',
    pg_catalog.jsonb_build_object(
      'version_id', p_version_id,
      'target_table', v_table,
      'target_id', v_target_id,
      'operation', v_ver.operation
    )::text
  );

  return pg_catalog.jsonb_build_object(
    'ok', true,
    'version_id', p_version_id,
    'target_table', v_table,
    'target_id', v_target_id,
    'operation', v_ver.operation,
    'restored', true,
    'audit_id', v_audit_id
  );
end;
$function$;


-- ============ B1. 先限定表名再固定 search_path（5 个函数） ============

CREATE OR REPLACE FUNCTION public.bootstrap_super_admin(uname text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if exists (select 1 from public.profiles where role = 'super_admin') then raise exception 'already initialized'; end if;
  update public.profiles set role = 'super_admin', joined = true where username = uname;
  if not found then raise exception 'user not found'; end if;
  insert into public.admin_audit_logs(actor, action, target)
    select id, 'bootstrap_super_admin', id from public.profiles where username = uname;
end $function$;

CREATE OR REPLACE FUNCTION public.is_member()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ select coalesce((select joined from public.profiles where id = auth.uid()), false) $function$;

CREATE OR REPLACE FUNCTION public.member_directory(q text DEFAULT ''::text, lim integer DEFAULT 12, skip integer DEFAULT 0)
 RETURNS TABLE(id uuid, username text, display_name text, personality text, signature text, avatar_path text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select p.id, p.username::text,
    case when pr.show_name then p.display_name end,
    case when pr.show_personality then p.personality end,
    case when pr.show_signature then p.signature end,
    case when pr.show_avatar then p.avatar_path end
  from public.profiles p join public.profile_privacy pr on pr.profile_id = p.id
  where public.is_member() and p.joined
    and (q = '' or p.username ilike '%' || q || '%'
      or (pr.show_name and p.display_name ilike '%' || q || '%')
      or (pr.show_personality and p.personality ilike '%' || q || '%'))
  order by p.created_at limit least(lim, 50) offset greatest(skip, 0)
$function$;

CREATE OR REPLACE FUNCTION public.username_available(u text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ select not exists (select 1 from public.profiles where username = u) $function$;

CREATE OR REPLACE FUNCTION public.resolve_login_email(ident text)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with matched as (
    select distinct p.id as profile_id, e.email
    from public.profiles p
    join public.profile_emails e on e.profile_id = p.id
    where ident is not null
      and pg_catalog.lower(p.username::text) = pg_catalog.lower(pg_catalog.btrim(ident))
  )
  select case when count(*) = 1 then min(email) else null end
  from matched;
$function$;


-- ============ B2. 只改 search_path（ALTER FUNCTION，不动函数体） ============

ALTER FUNCTION public.admin_confirm_authorized_request(p_request_id uuid, p_confirm boolean, p_note text) SET search_path TO '';

ALTER FUNCTION public.admin_resolve_authorized_request(p_request_id uuid, p_found boolean, p_note text) SET search_path TO '';

ALTER FUNCTION public.my_authorized_request_queue() SET search_path TO '';

ALTER FUNCTION public.submit_authorized_request(p_request_type text, p_description text, p_contact text, p_confirmed boolean) SET search_path TO '';

ALTER FUNCTION public.consume_dev_feedback_attempt(p_profile_id uuid) SET search_path TO '';

ALTER FUNCTION public.admin_export_time_capsules() SET search_path TO '';

ALTER FUNCTION public.bump_hot_snippet_view(p_id bigint) SET search_path TO '';

ALTER FUNCTION public.clear_game_profile() SET search_path TO '';

ALTER FUNCTION public.handle_new_user() SET search_path TO '';

ALTER FUNCTION public.invite_nickname() SET search_path TO '';

ALTER FUNCTION public.list_time_capsules(p_trash boolean) SET search_path TO '';

ALTER FUNCTION public.love_wall_post_published(p_post_id uuid) SET search_path TO '';

ALTER FUNCTION public.member_detail(uid uuid, p_as_visitor boolean) SET search_path TO '';

ALTER FUNCTION public.read_time_capsule(p_id bigint) SET search_path TO '';

ALTER FUNCTION public.set_my_profile_title(p_title text) SET search_path TO '';

ALTER FUNCTION public.submit_game_profile(gname text, guid text, rnk text) SET search_path TO '';


-- ============ C. 监控线：服务器运行指标只读 RPC ============
CREATE OR REPLACE FUNCTION public.admin_server_metrics()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
declare
  v_role text;
  v_result jsonb;
begin
  v_role := coalesce(public.my_role(), '');
  if v_role <> 'super_admin' then
    raise exception 'forbidden';
  end if;

  select pg_catalog.jsonb_build_object(
    'generated_at', pg_catalog.now(),
    'database_size_bytes', pg_catalog.pg_database_size(pg_catalog.current_database()),
    'uptime_seconds', extract(epoch from (pg_catalog.now() - pg_catalog.pg_postmaster_start_time())),
    'active_connections', (select pg_catalog.count(*) from pg_catalog.pg_stat_activity),
    'max_connections', (select setting::integer from pg_catalog.pg_settings where name = 'max_connections'),
    'top_tables', (
      select coalesce(pg_catalog.jsonb_agg(t order by t.total_bytes desc), '[]'::jsonb)
      from (
        select c.relname::text as table_name,
               pg_catalog.pg_total_relation_size(c.oid) as total_bytes,
               pg_catalog.pg_relation_size(c.oid) as table_bytes
          from pg_catalog.pg_class c
          join pg_catalog.pg_namespace n on n.oid = c.relnamespace
         where n.nspname = 'public' and c.relkind = 'r'
         order by total_bytes desc
         limit 10
      ) t
    ),
    'counts', pg_catalog.jsonb_build_object(
      'profiles', (select pg_catalog.count(*) from public.profiles),
      'posts', (select pg_catalog.count(*) from public.posts where deleted_at is null),
      'reports_pending', (select pg_catalog.count(*) from public.reports where status = 'pending'),
      'feedbacks_open', (select pg_catalog.count(*) from public.feedbacks where status = 'open'),
      'maintenance_subscribers_confirmed',
        (select pg_catalog.count(*) from public.maintenance_notify_emails
          where confirmed_at is not null and unsubscribed_at is null)
    )
  ) into v_result;

  return v_result;
end;
$function$;

REVOKE EXECUTE ON FUNCTION public.admin_server_metrics() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_server_metrics() TO authenticated;
