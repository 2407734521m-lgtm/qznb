-- 工单 #55 第 6 批：审计时间线——前后值对比 + 一键还原（wo55-454~463）后端
-- 概念来源：PaperTrail（MIT）——只借“每次改动记改前/改后快照 + 可还原”的思路，
-- 没有抄上游代码；以下全部是本站自有的 Postgres / Supabase 实现。
--
-- 内容：
--   454 record_versions 表（目标表、目标 id、改前 JSONB、改后 JSONB、字段 diff、
--       操作人、时间）+ RLS（仅超管可读；写入只走 SECURITY DEFINER 函数与
--       服务端触发器，不给前端直插）
--   455 admin_update_profile 内记版本（改前值函数内 SELECT 一次；签名与返回值不变）
--   456 公告埋点：board_messages 走 AFTER UPDATE OR DELETE 触发器记版本；
--       app_announcements 走 admin_set_app_announcement_status 内记版本
--   457 record_version_diff：字段级 diff（改前/改后值对）
--   459 restore_record_version：一键还原 RPC（只许超管，关联检查 + 写审计）
--   460 还原审计复用 log_admin_action_id（现有审计写路径，不另建表）
--   461 admin_list_record_versions：按目标表/操作人/时间筛选，返回行 + 总数（分页）
--   462 删除埋点：admin_delete_member_account / delete_member 删前记版本
--       （operation='delete'）；board_messages / events 的 DELETE 由触发器记版本
--   463 活动埋点：events 走 AFTER UPDATE OR DELETE 触发器记版本
--
-- 口径说明（动手前实查生产库所得，与任务原假设有两处出入）：
--   - 生产库 pg_proc 实查：改公告、改活动没有 SECURITY DEFINER 函数。
--     公告在 BoardMgr.tsx 里直连 board_messages 表改（发布/置顶/弹窗/受众/
--     软删共 6 处 update），活动在 EventTab.tsx 里直连 events 表改
--     （ends_at / capacity 两处 update + insert / delete）；app_announcements
--     只有新建与上下架两个函数，没有改标题/正文的函数。触发器是唯一能覆盖
--     全部写路径又不改前端调用方式的做法，故 456（公告板侧）与 463 用触发器；
--     app_announcements 的上下架走函数内埋点。前端调用方式一字不动。
--   - target_id 用 text：profiles 是 uuid，其余三张是 bigint，混用只能用 text。
--   - 只记“真改动”：diff 为空（值没变）不写版本行。
--   - 还原只改 diff 里的字段（改前值写回），不动其他字段；删过的记录按快照整行
--     插回（id 是 GENERATED ALWAYS，用 OVERRIDING SYSTEM VALUE；插回后校准序列，
--     只进不退）。还原本身也记一版（operation='restore'），时间线完整、可反悔；
--     触发器在还原期间由会话级开关跳过，避免同一改动记两版。
--   - 还原前关联检查：profiles 要求 auth.users 还在（删号即删 auth.users，
--     账号没了，profile 行插回去会违反 profiles_id_fkey，直接拒绝并明说）；
--     board_messages 要求 author_id 的 profiles 还在；app_announcements /
--     events 要求 created_by 的 profiles 还在（为空不查）。关联没了抛 23503
--     明文，不硬恢复。
--   - 成员自改资料（profiles p_upd 直连）不在本次埋点内：任务只要求
--     admin_update_profile 函数埋点；直连自改如需覆盖，另立一项加触发器。
--   - 还原排除 id / created_at / role / username / joined：身份类字段不许
--     经由还原改动（role 有 guard_profile_role_change 触发器守着也不应碰）。

begin;

-- 454 新表 record_versions ----------------------------------------------------
create table public.record_versions (
  id bigint generated always as identity primary key,
  target_table text not null check (target_table in ('profiles', 'board_messages', 'app_announcements', 'events')),
  target_id text not null,
  operation text not null check (operation in ('update', 'delete', 'restore')),
  before_data jsonb,
  after_data jsonb,
  diff jsonb not null default '{}'::jsonb,
  actor uuid,
  created_at timestamptz not null default now()
);

create index record_versions_target_idx on public.record_versions (target_table, target_id, created_at desc, id desc);
create index record_versions_actor_idx on public.record_versions (actor, created_at desc, id desc);
create index record_versions_created_idx on public.record_versions (created_at desc, id desc);

alter table public.record_versions enable row level security;

create policy rv_sel on public.record_versions
  for select to authenticated
  using (public.my_role() = 'super_admin');

grant select on public.record_versions to authenticated;

-- 457 字段级 diff 生成 ---------------------------------------------------------
-- 返回 {字段名: {"before": 改前值, "after": 改后值}}；无变化返回 {}。
-- JSON null 用 'null'::jsonb 显式保留，避免 jsonb_build_object 丢掉 null 值键。
create or replace function public.record_version_diff(p_before jsonb, p_after jsonb)
returns jsonb
language sql
immutable
set search_path to ''
as $function$
  select coalesce(
    pg_catalog.jsonb_object_agg(
      k,
      pg_catalog.jsonb_build_object(
        'before', coalesce(b, 'null'::jsonb),
        'after', coalesce(a, 'null'::jsonb)
      )
    ),
    '{}'::jsonb
  )
  from (
    select k, b.val as b, a.val as a
      from (select key as k, value as val from pg_catalog.jsonb_each(coalesce(p_before, '{}'::jsonb))) b
      full outer join (select key as k, value as val from pg_catalog.jsonb_each(coalesce(p_after, '{}'::jsonb))) a using (k)
     where b.val is distinct from a.val
  ) s;
$function$;

revoke all on function public.record_version_diff(jsonb, jsonb) from public, anon;

-- 454/457 内部唯一写路径 -------------------------------------------------------
-- 只给 SECURITY DEFINER 函数与触发器内部调用，不授 authenticated/anon。
-- operation='update' 且 diff 为空时不写行（值没变不算一次改动）。
create or replace function public.record_version_insert(
  p_target_table text,
  p_target_id text,
  p_operation text,
  p_before jsonb,
  p_after jsonb,
  p_actor uuid
)
returns bigint
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_diff jsonb;
  v_id bigint;
begin
  if p_target_table is null or p_target_table not in ('profiles', 'board_messages', 'app_announcements', 'events') then
    raise exception 'invalid record version target table' using errcode = '22023';
  end if;
  if p_target_id is null or p_target_id = '' then
    raise exception 'invalid record version target id' using errcode = '22023';
  end if;
  if p_operation is null or p_operation not in ('update', 'delete', 'restore') then
    raise exception 'invalid record version operation' using errcode = '22023';
  end if;

  v_diff := public.record_version_diff(p_before, p_after);
  if p_operation = 'update' and v_diff = '{}'::jsonb then
    return null;
  end if;

  insert into public.record_versions (target_table, target_id, operation, before_data, after_data, diff, actor)
  values (p_target_table, p_target_id, p_operation, p_before, p_after, v_diff, p_actor)
  returning id into v_id;
  return v_id;
end;
$function$;

revoke all on function public.record_version_insert(text, text, text, jsonb, jsonb, uuid) from public, anon;

-- 456/463 触发器：board_messages / events 的全部直连写路径 ----------------------
-- 还原期间由会话级开关 app.record_version_restoring='1' 跳过（还原函数自己
-- 记一版 operation='restore'，避免双记）。
create or replace function public.record_version_trigger()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_before jsonb;
  v_after jsonb;
  v_op text;
begin
  if pg_catalog.current_setting('app.record_version_restoring', true) = '1' then
    return null; -- AFTER 触发器返回值被忽略；还原函数自己记一版
  end if;

  if tg_op = 'DELETE' then
    v_before := pg_catalog.to_jsonb(old);
    v_after := null;
    v_op := 'delete';
  else
    v_before := pg_catalog.to_jsonb(old);
    v_after := pg_catalog.to_jsonb(new);
    v_op := 'update';
  end if;

  perform public.record_version_insert(
    tg_table_name, (old.id)::text, v_op, v_before, v_after, auth.uid()
  );
  return null; -- AFTER 触发器返回值被忽略
end;
$function$;

revoke all on function public.record_version_trigger() from public, anon;

drop trigger if exists record_version_on_board_message_change on public.board_messages;
create trigger record_version_on_board_message_change
  after update or delete on public.board_messages
  for each row execute function public.record_version_trigger();

drop trigger if exists record_version_on_event_change on public.events;
create trigger record_version_on_event_change
  after update or delete on public.events
  for each row execute function public.record_version_trigger();

-- 455 写路径埋点（成员资料）-----------------------------------------------------
-- 以下函数体与生产库现行定义一字相同，只在 UPDATE 前后加了快照与记版本两行；
-- 签名、返回值、权限校验、审计写入一字不动，前端调用方式不变。
create or replace function public.admin_update_profile(
  target uuid,
  p_display_name text default null,
  p_real_name text default null,
  p_signature text default null,
  p_bio text default null,
  p_personality text default null,
  p_hobbies text default null,
  p_age integer default null,
  p_video_status text default null
)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_target uuid := target;
  v_role text;
  v_target_role text;
  v_before jsonb;
  v_after jsonb;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;

  v_role := public.my_role();
  if v_role is null or v_role not in ('admin', 'super_admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select p.role
    into v_target_role
    from public.profiles p
   where p.id = v_target
   for update;

  if not found then
    raise exception 'profile not found' using errcode = 'P0002';
  end if;

  if v_role <> 'super_admin' and v_target_role is distinct from 'member' then
    raise exception 'super administrator required to edit administrator profiles'
      using errcode = '42501';
  end if;

  if p_video_status is not null
     and p_video_status not in ('none', 'pending', 'approved', 'rejected') then
    raise exception 'bad video status' using errcode = '22023';
  end if;

  -- wo55-455：改前快照（函数内 SELECT 一次）。
  select pg_catalog.to_jsonb(p) into v_before
    from public.profiles p
   where p.id = v_target;

  update public.profiles
     set display_name = coalesce(p_display_name, display_name),
         real_name = coalesce(p_real_name, real_name),
         signature = coalesce(p_signature, signature),
         bio = coalesce(p_bio, bio),
         personality = coalesce(p_personality, personality),
         hobbies = coalesce(p_hobbies, hobbies),
         age = coalesce(p_age, age),
         intro_video_status = coalesce(p_video_status, intro_video_status)
   where id = v_target;

  select pg_catalog.to_jsonb(p) into v_after
    from public.profiles p
   where p.id = v_target;

  -- wo55-455：记版本（值没变时 record_version_insert 内部直接返回 null，不写行）。
  perform public.record_version_insert('profiles', v_target::text, 'update', v_before, v_after, auth.uid());

  insert into public.admin_audit_logs (actor, action, target, detail)
  values (
    auth.uid(),
    'admin_update_profile',
    v_target,
    pg_catalog.jsonb_build_object('target', v_target)
  );
end;
$function$;

-- 456 写路径埋点（App 公告上下架）----------------------------------------------
-- 以下函数体与生产库现行定义一字相同，只在 UPDATE 前后加了快照与记版本两行；
-- 签名、返回值、权限校验、通知、审计写入一字不动。
create or replace function public.admin_set_app_announcement_status(p_announcement_id bigint, p_is_published boolean)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_before jsonb;
  v_after jsonb;
begin
  if v_actor is null or coalesce(public.my_role(), '') not in ('admin', 'super_admin') then
    raise exception 'administrator required' using errcode = '42501';
  end if;
  if p_announcement_id is null then
    raise exception 'announcement id is required' using errcode = '22023';
  end if;

  -- wo55-456：改前快照。
  select pg_catalog.to_jsonb(a) into v_before
    from public.app_announcements a
   where a.id = p_announcement_id;

  update public.app_announcements
     set is_published = coalesce(p_is_published, false),
         published_at = case
           when coalesce(p_is_published, false) then coalesce(published_at, now())
           else published_at
         end
   where id = p_announcement_id;

  if not found then
    raise exception 'announcement not found' using errcode = 'P0002';
  end if;

  select pg_catalog.to_jsonb(a) into v_after
    from public.app_announcements a
   where a.id = p_announcement_id;

  -- wo55-456：记版本（同值上下架不写行）。
  perform public.record_version_insert('app_announcements', p_announcement_id::text, 'update', v_before, v_after, v_actor);

  if coalesce(p_is_published, false) then
    insert into public.notifications(profile_id, type, title, body, link, is_read)
    select p.id, 'app_announcement', a.title, a.body,
           '/me/notifications?app_announcement=' || a.id::text, false
      from public.app_announcements a
      join public.profiles p on p.joined = true and p.role = 'member'
      join public.member_presence mp on mp.profile_id = p.id and mp.client_platform = 'mobile'
     where a.id = p_announcement_id;
  else
    delete from public.notifications
     where type = 'app_announcement'
       and link = '/me/notifications?app_announcement=' || p_announcement_id::text;
  end if;

  insert into public.admin_audit_logs(actor, action, detail)
  values (
    v_actor,
    'app_announcement_status_changed',
    pg_catalog.jsonb_build_object('announcement_id', p_announcement_id, 'is_published', p_is_published)
  );
end;
$function$;

-- 462 删除埋点（删成员账号）-----------------------------------------------------
-- 两条删号路径函数体与生产库现行定义一字相同，只在删 auth.users 之前加了
-- 快照与记版本（operation='delete'，before 有值、after 为空）；权限校验、
-- 审计写入、删除顺序一字不动。
create or replace function public.admin_delete_member_account(target uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_actor uuid;
  v_actor_role text;
  v_target_role text;
  v_target_username text;
  v_before jsonb;
begin
  v_actor := auth.uid();
  if v_actor is null then
    raise exception 'not authenticated';
  end if;

  v_actor_role := public.my_role();
  if v_actor_role is null or v_actor_role <> 'super_admin' then
    raise exception 'forbidden: super_admin only';
  end if;

  if target is null then
    raise exception 'invalid target';
  end if;
  if target = v_actor then
    raise exception 'cannot delete own account';
  end if;

  select p.role, p.username::text
    into v_target_role, v_target_username
    from public.profiles p
    where p.id = target;

  if not found then
    raise exception 'account not found';
  end if;

  if v_target_role is distinct from 'member' then
    raise exception 'only regular member accounts can be deleted';
  end if;

  -- wo55-462：删前快照（auth.users 一删，profiles 行随 FK 级联消失，快照是唯一留存）。
  select pg_catalog.to_jsonb(p) into v_before
    from public.profiles p
   where p.id = target;

  perform public.record_version_insert('profiles', target::text, 'delete', v_before, null, v_actor);

  insert into public.admin_audit_logs(actor, action, target, detail)
  values (
    v_actor,
    'delete_member_account',
    target,
    pg_catalog.jsonb_build_object(
      'username', v_target_username,
      'note', 'Deleted by super_admin; authored records may be removed by existing cascade constraints.'
    )
  );

  delete from auth.users where id = target;
  if not found then
    raise exception 'auth account not found';
  end if;
end;
$function$;

create or replace function public.delete_member(target uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  uname text;
  v_before jsonb;
begin
  if auth.uid() is null or coalesce(public.my_role(), '') <> 'super_admin' then
    raise exception 'forbidden';
  end if;
  if target = auth.uid() then raise exception 'cannot delete yourself'; end if;
  select username into uname from public.profiles where id = target;
  if not found then raise exception 'not found'; end if;

  -- wo55-462：删前快照。
  select pg_catalog.to_jsonb(p) into v_before
    from public.profiles p
   where p.id = target;

  perform public.record_version_insert('profiles', target::text, 'delete', v_before, null, auth.uid());

  delete from auth.users where id = target;
  insert into public.admin_audit_logs(actor, action, detail)
  values (auth.uid(), 'delete_member',
          pg_catalog.jsonb_build_object('target', target, 'username', uname));
end;
$function$;

-- 459/460/462 一键还原 ----------------------------------------------------------
-- 只许超管（my_role() 校验；未完成二级 PIN 的管理员会话 my_role() 返回 member，
-- 同样会被拦）。还原前检查关联数据，关联没了抛 23503 明文、不硬恢复。
-- update/restore 版：只把 diff 里的字段写回改前值；delete 版：按快照整行插回。
-- 还原本身记一版 operation='restore'（触发器在还原期间由会话开关跳过），
-- 并经 log_admin_action_id 写 admin_audit_logs（复用现有审计写路径）。
-- 返回：{"ok":true,"version_id":..,"target_table":..,"target_id":..,
--        "operation":..,"restored":true,"audit_id":..}
-- 常见错误：42501 非超管；P0002 版本不存在 / 记录已被删（改回请还原删除版）；
--           22023 无可还原内容；23503 关联数据缺失（文案写明缺了什么）；
--           P0001 记录已存在（可能已还原过）。
create or replace function public.restore_record_version(p_version_id bigint)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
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
  if auth.uid() is null or public.my_role() <> 'super_admin' then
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

revoke all on function public.restore_record_version(bigint) from public, anon;
grant execute on function public.restore_record_version(bigint) to authenticated;

-- 461 版本列表筛选 -------------------------------------------------------------
-- 按目标表 / 操作人 / 时间筛选，返回 {"total":总数,"rows":[...],"limit":..,"offset":..}。
-- p_to 为开区间上界（created_at < p_to）；p_limit 夹在 1~200，默认 50。
-- rows 行：id, target_table, target_id, operation, before_data, after_data,
-- diff, actor, actor_display_name, created_at（按时间倒序）。
create or replace function public.admin_list_record_versions(
  p_target_table text default null,
  p_actor uuid default null,
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_total bigint;
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_rows jsonb;
begin
  if auth.uid() is null or public.my_role() <> 'super_admin' then
    raise exception 'super administrator required' using errcode = '42501';
  end if;
  if p_target_table is not null and p_target_table not in ('profiles', 'board_messages', 'app_announcements', 'events') then
    raise exception 'invalid target table' using errcode = '22023';
  end if;

  select count(*) into v_total
    from public.record_versions v
   where (p_target_table is null or v.target_table = p_target_table)
     and (p_actor is null or v.actor = p_actor)
     and (p_from is null or v.created_at >= p_from)
     and (p_to is null or v.created_at < p_to);

  select coalesce(pg_catalog.jsonb_agg(t.r), '[]'::jsonb) into v_rows
    from (
      select pg_catalog.jsonb_build_object(
        'id', v.id,
        'target_table', v.target_table,
        'target_id', v.target_id,
        'operation', v.operation,
        'before_data', v.before_data,
        'after_data', v.after_data,
        'diff', v.diff,
        'actor', v.actor,
        'actor_display_name', p.display_name,
        'created_at', v.created_at
      ) as r
        from public.record_versions v
        left join public.profiles p on p.id = v.actor
       where (p_target_table is null or v.target_table = p_target_table)
         and (p_actor is null or v.actor = p_actor)
         and (p_from is null or v.created_at >= p_from)
         and (p_to is null or v.created_at < p_to)
       order by v.created_at desc, v.id desc
       limit v_limit offset v_offset
    ) t;

  return pg_catalog.jsonb_build_object(
    'total', v_total,
    'rows', v_rows,
    'limit', v_limit,
    'offset', v_offset
  );
end;
$function$;

revoke all on function public.admin_list_record_versions(text, uuid, timestamptz, timestamptz, integer, integer) from public, anon;
grant execute on function public.admin_list_record_versions(text, uuid, timestamptz, timestamptz, integer, integer) to authenticated;

commit;
