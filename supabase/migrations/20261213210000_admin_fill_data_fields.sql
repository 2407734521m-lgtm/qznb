-- 20261213210000_admin_fill_data_fields.sql
--
-- 补齐 PR #1077 前端改版里只标了「未接通」的四个数据字段（本 PR 的第 2 线）。
--
-- 为什么需要：
--   1) 开盒队列：管理员在处理申请时填的备注只存在前端 prompt 里，RPC
--      admin_resolve_authorized_request 没有备注参数，备注从未落库，刷新
--      即丢，申请人也看不到处理说明（前端文案却承诺「申请人可见」）。
--   2) 公告草稿：board_messages 没有草稿字段，新建公告只能立即发布或定时
--      发布，写到一半的公告无法先存着不公开。
--   3) 活动结束时间：events 只有开始时间 event_at，「已结束」只能按开始时间
--      推断；多日活动开始后就被判已结束，报名也被拦。
--   4) 邀请码：invite_codes.code 是明文、没有使用次数、没有绑定角色；
--      全局码 app_settings.invite_code 同样是明文。
--
-- 改什么：
--   1) authorized_request_queue 新增 resolution_note text（≤500 字）；
--      admin_resolve_authorized_request 增加 p_note 参数（默认 null，旧的两
--      参调用仍可用——Postgres 按参数列表区分，旧签名在迁移里显式删掉，
--      只留新实现）；备注写进通知正文；my_authorized_request_queue 回
--      resolution_note，申请人能在「开盒」看到。
--   2) board_messages 新增 is_draft boolean（默认 false）；bm_sel 收紧为
--      「草稿只有作者本人与管理员可读」；guard_board_publish_at 同步守住
--      is_draft（非管理员写公告时强制 false、改它直接拒绝）。
--   3) events 新增 ends_at timestamptz（check：为空，或不早于 event_at）；
--      list_events_with_signups 回 ends_at；member_event_signup 的报名截
--      止由 event_at 改为 coalesce(ends_at, event_at)，超期报错由
--      'event already started' 改为 'event ended'（前端友好文案同步改，
--      旧报错串仍保留映射做兼容）。
--   4) invite_codes 新增 code_hash（sha256 hex，唯一）、max_uses（空=
--      不限）、use_count（默认 0）、role（'member'|'admin'，默认 member）；
--      存量明文 code 回填哈希后删 code 列与旧唯一约束；create_invite_code
--      改为写哈希（新签名带 p_max_uses/p_role/p_expires_at，返回明文码仅供
--      创建时展示一次），审计不再记明文；join_with_code 按哈希核销、行锁串
--      行化扣次数、已入班者重复核销不重复扣次、role='admin' 的码给 member 升
--      admin（不降级、不动 super_admin）；join_class / set_invite_code /
--      set_invite_settings 同步改走 app_settings.invite_code_hash（新增
--      列，存量回填后把 invite_code 置空）。
--
-- 是否影响现有数据：
--   - 存量行全部保留：resolution_note/is_draft/ends_at/max_uses/use_count
--     均为可空或带默认值的新列，旧公告全部视为已发布、旧活动 end 为空时
--     回落到 event_at（不编造已结束状态）、旧邀请码次数从 0 起计、角色
--     默认为 member，行为不变。
--   - 唯一不可逆的是明文 invite_codes.code 列：回填哈希后删列，旧码明文
--     无法从库里恢复（哈希不可逆）。旧码本身继续可用（按哈希核销），
--     只是后台列表不再展示明文；新建的码只在创建成功后展示一次。
--   - admin_audit_logs 里的历史审计仍含旧明文码（历史记录不改写），新
--     审计只记哈希前 8 位。
--
-- 能否回滚：
--   - 结构可回滚：删新增列、bm_sel 按 20261205130000 原文重建、
--     guard_board_publish_at 按该迁移版重建、list_events_with_signups 与
--     member_event_signup 按 20261212150000 原文重建、join_with_code /
--     join_class / set_invite_code / set_invite_settings / create_invite_code
--     按 015 与 001 原文重建、admin_resolve_authorized_request 恢复两参
--     版、my_authorized_request_queue 恢复旧返回列。
--   - 数据不可全回滚：删掉的明文 code 列无法恢复；回滚后本迁移之后新建
--     的邀请码会失效（从未存过明文），需重新生成。执行前请先备份
--     invite_codes 全表。
--
-- 本迁移只放进 PR，不直接执行生产库；执行走迁移工作流 dry-run + 生产
-- 验证，等用户另外决定。
begin;

create extension if not exists pgcrypto with schema extensions;

-- ============ 1) 开盒队列备注落库 ============
alter table public.authorized_request_queue
  add column if not exists resolution_note text;

do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conname = 'authorized_request_queue_resolution_note_check'
      and conrelid = 'public.authorized_request_queue'::regclass
  ) then
    alter table public.authorized_request_queue
      add constraint authorized_request_queue_resolution_note_check
      check (resolution_note is null or char_length(resolution_note) <= 500);
  end if;
end $$;

-- 旧的两参签名删掉，只留带备注的新实现（同名不同参是两个函数，不删会留两套逻辑）。
drop function if exists public.admin_resolve_authorized_request(uuid, boolean);

create or replace function public.admin_resolve_authorized_request(p_request_id uuid, p_found boolean, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_day date;
  v_next uuid;
  v_note text := nullif(pg_catalog.btrim(coalesce(p_note, '')), '');
begin
  if coalesce(public.my_role(),'') not in ('admin','super_admin') then
    raise exception 'forbidden';
  end if;
  if v_note is not null and char_length(v_note) > 500 then
    raise exception '备注不能超过 500 字';
  end if;

  -- Always acquire the per-day advisory lock before locking queue rows.
  -- This consistent lock order prevents two admins resolving different rows
  -- from deadlocking while one of them attempts to promote the next candidate.
  select request_date into v_day
  from public.authorized_request_queue
  where id = p_request_id;
  if v_day is null then
    raise exception '申请不存在';
  end if;

  perform pg_advisory_xact_lock(hashtext('authorized-request-' || v_day::text));

  -- Re-read and lock only after obtaining the day lock; another resolver may
  -- have changed this row while this transaction was waiting.
  select request_date into v_day
  from public.authorized_request_queue
  where id = p_request_id
  for update;
  if not found then
    raise exception '申请不存在';
  end if;

  update public.authorized_request_queue
  set status = case when p_found then 'completed' else 'not_found' end,
      resolution_note = v_note,
      updated_at = now()
  where id = p_request_id and status = 'selected';
  if not found then
    raise exception '该申请当前不是处理中状态';
  end if;

  if not p_found then
    insert into public.notifications(profile_id,type,title,body,link)
      select profile_id,'authorized_request','申请结果通知',
        '本次申请未能找到符合条件的结果。你可以在「开盒」查看进度。'
        || case when v_note is not null then ' 处理备注：' || v_note else '' end,
        '/board'
      from public.authorized_request_queue where id = p_request_id;

    select id into v_next
    from public.authorized_request_queue
    where request_date = v_day and status = 'pending'
    order by created_at,id
    limit 1
    for update;

    if v_next is not null then
      update public.authorized_request_queue
      set status = 'selected',updated_at = now()
      where id = v_next;

      insert into public.notifications(profile_id,type,title,body,link)
        select profile_id,'authorized_request','轮到你了','前一项申请未能完成，你已递补为今日优先候选。','/board'
        from public.authorized_request_queue where id = v_next;
    end if;
  else
    insert into public.notifications(profile_id,type,title,body,link)
      select profile_id,'authorized_request','申请已完成',
        '你的申请已完成处理。'
        || case when v_note is not null then ' 处理备注：' || v_note else '' end,
        '/board'
      from public.authorized_request_queue where id = p_request_id;

    insert into public.notifications(profile_id,type,title,body,link)
      select profile_id,'authorized_request','今日名额已用完','今日优先名额已完成处理，你的候选申请已结束。','/board'
      from public.authorized_request_queue
      where request_date = v_day and status = 'pending';

    update public.authorized_request_queue
    set status = 'closed', updated_at = now()
    where request_date = v_day and status = 'pending';
  end if;

  return jsonb_build_object('ok',true,'next_request_id',v_next);
end $$;

revoke all on function public.admin_resolve_authorized_request(uuid,boolean,text) from public,anon;
grant execute on function public.admin_resolve_authorized_request(uuid,boolean,text) to authenticated;

-- 申请人侧：返回处理备注（返回列变了，Postgres 不许 CREATE OR REPLACE 改
-- 返回类型，先删后建；授权与 038 版一致）。
drop function if exists public.my_authorized_request_queue();
create function public.my_authorized_request_queue()
returns table(id uuid, request_date date, request_type text, status text, created_at timestamptz, resolution_note text)
language sql stable security definer set search_path = public, pg_temp as $$
  select q.id,q.request_date,q.request_type,q.status,q.created_at,q.resolution_note from public.authorized_request_queue q
  where q.profile_id = auth.uid() order by q.created_at desc limit 20
$$;

revoke all on function public.my_authorized_request_queue() from public,anon;
grant execute on function public.my_authorized_request_queue() to authenticated;

-- ============ 2) 公告草稿态 ============
alter table public.board_messages
  add column if not exists is_draft boolean not null default false;

create index if not exists board_messages_draft_idx
  on public.board_messages (created_at desc)
  where is_draft and deleted_at is null;

-- 草稿只有作者本人与管理员可读；其余成员的可见条件与 20261205130000 版一致
-- （publish_at 为空或已到时），只是前面多一道「非草稿」门。
drop policy if exists bm_sel on public.board_messages;
create policy bm_sel on public.board_messages for select using (
  public.is_member() and (
    (not coalesce(is_draft, false) and (publish_at is null or publish_at <= now()))
    or author_id = (select auth.uid())
    or public.my_role() in ('admin', 'super_admin')
  )
);

-- 非管理员写公告时 is_draft 强制归 false、改它直接拒绝（与 publish_at 同模式）。
create or replace function public.guard_board_publish_at()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if coalesce(public.my_role(), '') in ('admin', 'super_admin') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.publish_at := null;
    new.is_draft := false;
    return new;
  end if;
  if new.publish_at is distinct from old.publish_at then
    raise exception 'publish_at is admin-only' using errcode = '42501';
  end if;
  if new.is_draft is distinct from old.is_draft then
    raise exception 'is_draft is admin-only' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- ============ 3) 活动结束时间 ============
alter table public.events
  add column if not exists ends_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conname = 'events_ends_at_check'
      and conrelid = 'public.events'::regclass
  ) then
    alter table public.events
      add constraint events_ends_at_check
      check (ends_at is null or event_at is null or ends_at >= event_at);
  end if;
end $$;

-- 成员端活动列表：新增 ends_at 字段，其余字段/排序/权限不变。
create or replace function public.list_events_with_signups()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_result jsonb;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;
  select coalesce(pg_catalog.jsonb_agg(item order by item_event_at nulls last, item_id), '[]'::jsonb)
  into v_result
  from (
    select
      e.event_at as item_event_at,
      e.id as item_id,
      pg_catalog.jsonb_build_object(
        'id', e.id,
        'title', e.title,
        'description', e.description,
        'event_at', e.event_at,
        'ends_at', e.ends_at,
        'location', e.location,
        'capacity', e.capacity,
        'created_by', e.created_by,
        'created_at', e.created_at,
        'signup_count', coalesce(c.cnt, 0),
        'my_status', mine.status,
        'my_checked_in_at', mine.checked_in_at
      ) as item
    from public.events e
    left join (
      select r.event_id, pg_catalog.count(*) as cnt
      from public.event_regs r
      where r.status = 'registered'
      group by r.event_id
    ) c on c.event_id = e.id
    left join public.event_regs mine
      on mine.event_id = e.id and mine.profile_id = v_uid
    order by e.event_at asc nulls last, e.id asc
    limit 30
  ) s;
  return v_result;
end;
$function$;

revoke execute on function public.list_events_with_signups() from public;
grant execute on function public.list_events_with_signups() to authenticated, service_role;

-- 成员报名：截止时间由开始时间改为有效结束时间 coalesce(ends_at, event_at)；
-- ends_at 为空的旧活动与 20261212150000 版行为一致。超期报错改为 'event ended'。
create or replace function public.member_event_signup(p_event_id bigint)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_event_at timestamptz;
  v_ends_at timestamptz;
  v_capacity integer;
  v_my_status text;
  v_count bigint;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;
  if not (public.is_member() or public.my_role() in ('admin', 'super_admin')) then
    raise exception 'forbidden';
  end if;
  -- 锁活动行：同一活动的并发报名在此串行化，满员判定与写入不竞态。
  select e.event_at, e.ends_at, e.capacity into v_event_at, v_ends_at, v_capacity
  from public.events e where e.id = p_event_id
  for update;
  if not found then
    raise exception 'event not found';
  end if;
  if coalesce(v_ends_at, v_event_at) is not null and coalesce(v_ends_at, v_event_at) < pg_catalog.now() then
    raise exception 'event ended';
  end if;
  if v_capacity is not null then
    select r.status into v_my_status
    from public.event_regs r
    where r.event_id = p_event_id and r.profile_id = v_uid;
    if coalesce(v_my_status, '') <> 'registered' then
      select pg_catalog.count(*) into v_count
      from public.event_regs r
      where r.event_id = p_event_id and r.status = 'registered';
      if v_count >= v_capacity then
        raise exception 'event full';
      end if;
    end if;
  end if;
  insert into public.event_regs (event_id, profile_id, status, checked_in_at)
  values (p_event_id, v_uid, 'registered', null)
  on conflict (event_id, profile_id) do update
    set status = 'registered',
        checked_in_at = null,
        created_at = case
          when public.event_regs.status = 'cancelled' then pg_catalog.now()
          else public.event_regs.created_at
        end;
  select pg_catalog.count(*) into v_count
  from public.event_regs r
  where r.event_id = p_event_id and r.status = 'registered';
  return pg_catalog.jsonb_build_object(
    'event_id', p_event_id,
    'signup_count', v_count,
    'my_status', 'registered',
    'my_checked_in_at', null
  );
end;
$function$;

revoke execute on function public.member_event_signup(bigint) from public;
grant execute on function public.member_event_signup(bigint) to authenticated, service_role;

-- ============ 4) 邀请码：哈希存储、使用次数、绑定角色 ============
alter table public.invite_codes
  add column if not exists code_hash text,
  add column if not exists max_uses integer,
  add column if not exists use_count integer not null default 0,
  add column if not exists role text not null default 'member';

do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conname = 'invite_codes_max_uses_check'
      and conrelid = 'public.invite_codes'::regclass
  ) then
    alter table public.invite_codes
      add constraint invite_codes_max_uses_check
      check (max_uses is null or max_uses > 0);
  end if;
  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conname = 'invite_codes_use_count_check'
      and conrelid = 'public.invite_codes'::regclass
  ) then
    alter table public.invite_codes
      add constraint invite_codes_use_count_check
      check (use_count >= 0);
  end if;
  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conname = 'invite_codes_role_check'
      and conrelid = 'public.invite_codes'::regclass
  ) then
    alter table public.invite_codes
      add constraint invite_codes_role_check
      check (role in ('member', 'admin'));
  end if;
end $$;

-- 存量明文码回填哈希（sha256 hex），再把哈希列收紧为必填 + 唯一。
update public.invite_codes
set code_hash = pg_catalog.encode(extensions.digest(code, 'sha256'), 'hex')
where code_hash is null and code is not null;

alter table public.invite_codes
  alter column code_hash set not null;

create unique index if not exists invite_codes_code_hash_key
  on public.invite_codes (code_hash);

-- 明文列连同旧唯一约束一起删掉（审计历史里的旧明文不改写，见文件头）。
alter table public.invite_codes
  drop constraint if exists invite_codes_code_key;
alter table public.invite_codes
  drop column if exists code;

-- 全局码同样改走哈希：新增 invite_code_hash，存量回填后把明文置空。
alter table public.app_settings
  add column if not exists invite_code_hash text;

update public.app_settings
set invite_code_hash = pg_catalog.encode(extensions.digest(invite_code, 'sha256'), 'hex')
where invite_code_hash is null and invite_code is not null;

update public.app_settings
set invite_code = null
where invite_code is not null;

-- 建码：只写哈希；返回明文码仅供创建者当场展示一次（调用方是刚填码的超管）。
-- 旧的两参签名删掉，避免明文写入路径残留。
drop function if exists public.create_invite_code(text, text);

create or replace function public.create_invite_code(new_code text, nick text, p_max_uses integer default null, p_role text default 'member', p_expires_at timestamptz default null)
returns text language plpgsql security definer set search_path to ''
as $function$
declare
  v_code text := pg_catalog.btrim(coalesce(new_code, ''));
  v_hash text;
  v_role text := coalesce(p_role, 'member');
begin
  if auth.uid() is null or coalesce(public.my_role(), '') <> 'super_admin' then
    raise exception 'forbidden';
  end if;
  if v_code = '' then
    raise exception 'code required';
  end if;
  if pg_catalog.char_length(v_code) > 40 then
    raise exception 'code too long';
  end if;
  if p_max_uses is not null and p_max_uses <= 0 then
    raise exception 'max_uses must be positive';
  end if;
  if v_role not in ('member', 'admin') then
    raise exception 'invalid role';
  end if;
  v_hash := pg_catalog.encode(extensions.digest(v_code, 'sha256'), 'hex');
  begin
    insert into public.invite_codes (code_hash, nickname, active, created_by, max_uses, role, expires_at)
    values (v_hash, nullif(pg_catalog.btrim(coalesce(nick, '')), ''), true, auth.uid(), p_max_uses, v_role, p_expires_at);
  exception when unique_violation then
    raise exception '邀请码已存在';
  end;
  insert into public.admin_audit_logs(actor, action, detail)
  values (auth.uid(), 'create_invite_code',
          pg_catalog.jsonb_build_object('code_hash_prefix', pg_catalog.left(v_hash, 8), 'nickname', nick, 'max_uses', p_max_uses, 'role', v_role, 'expires_at', p_expires_at));
  return v_code;
end;
$function$;

revoke execute on function public.create_invite_code(text,text,integer,text,timestamptz) from public, anon;
grant execute on function public.create_invite_code(text,text,integer,text,timestamptz) to authenticated, service_role;

-- 核销：按哈希找码，锁行串行化扣次数；已入班者重复核销不重复扣次；
-- role='admin' 的码只把 member 升 admin，不降级、不动 super_admin。
-- 全局码兜底同样按哈希比对，不限次、只入班不给角色。
create or replace function public.join_with_code(code text)
returns text
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_hash text;
  v_id bigint;
  v_nickname text;
  v_role text;
  v_max_uses integer;
  v_use_count integer;
  v_joined boolean;
  v_my_role text;
  v_global_hash text;
  v_global_nick text;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  if code is null or pg_catalog.btrim(code) = '' then return null; end if;
  v_hash := pg_catalog.encode(extensions.digest(pg_catalog.btrim(code), 'sha256'), 'hex');

  select ic.id, ic.nickname, ic.role, ic.max_uses, ic.use_count
    into v_id, v_nickname, v_role, v_max_uses, v_use_count
  from public.invite_codes ic
  where ic.code_hash = v_hash
    and ic.active = true
    and (ic.expires_at is null or ic.expires_at > now())
  limit 1
  for update;
  if found then
    select p.joined, p.role into v_joined, v_my_role
    from public.profiles p where p.id = v_uid;
    if coalesce(v_joined, false) then
      return coalesce(v_nickname, '');
    end if;
    if v_max_uses is not null and v_use_count >= v_max_uses then
      return null;
    end if;
    update public.invite_codes set use_count = use_count + 1 where id = v_id;
    update public.profiles
    set joined = true,
        role = case when v_role = 'admin' and v_my_role = 'member' then 'admin' else v_my_role end
    where id = v_uid;
    insert into public.admin_audit_logs(actor, action, detail)
    values (v_uid, 'join_with_code',
            pg_catalog.jsonb_build_object('code_hash_prefix', pg_catalog.left(v_hash, 8), 'role', v_role));
    return coalesce(v_nickname, '');
  end if;

  select s.invite_code_hash, s.invite_nickname into v_global_hash, v_global_nick
  from public.app_settings s where s.id = 1;
  if v_global_hash is not null and v_global_hash = v_hash then
    update public.profiles set joined = true where id = v_uid;
    return coalesce(v_global_nick, '');
  end if;
  return null;
end;
$function$;

-- 旧的入班码核销（001_init）：只认全局码，改走哈希比对。
create or replace function public.join_class(code text) returns boolean language plpgsql
security definer set search_path to '' as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if code is null or pg_catalog.btrim(code) = '' then return false; end if;
  if exists (select 1 from public.app_settings where invite_code_hash is not null and invite_code_hash = pg_catalog.encode(extensions.digest(pg_catalog.btrim(code), 'sha256'), 'hex')) then
    update public.profiles set joined = true where id = auth.uid();
    return true;
  end if;
  return false;
end $$;

-- 全局码设置：只存哈希，明文列置空；审计不再记明文。
create or replace function public.set_invite_code(new_code text)
returns void language plpgsql security definer set search_path to ''
as $function$
declare
  v_hash text;
begin
  if auth.uid() is null or coalesce(public.my_role(), '') <> 'super_admin' then
    raise exception 'forbidden';
  end if;
  if new_code is null or pg_catalog.char_length(pg_catalog.btrim(new_code)) < 4 then
    raise exception 'invalid code';
  end if;
  v_hash := pg_catalog.encode(extensions.digest(pg_catalog.btrim(new_code), 'sha256'), 'hex');
  insert into public.app_settings(id, invite_code_hash, invite_code) values (1, v_hash, null)
  on conflict (id) do update set invite_code_hash = excluded.invite_code_hash, invite_code = null;
  insert into public.admin_audit_logs(actor, action, detail)
  values (auth.uid(), 'set_invite_code', pg_catalog.jsonb_build_object('code_hash_prefix', pg_catalog.left(v_hash, 8)));
end;
$function$;

create or replace function public.set_invite_settings(new_code text, nick text)
returns void language plpgsql security definer set search_path to ''
as $function$
declare
  v_hash text;
begin
  if auth.uid() is null or coalesce(public.my_role(), '') <> 'super_admin' then
    raise exception 'forbidden';
  end if;
  if new_code is null or pg_catalog.btrim(new_code) = '' then
    update public.app_settings
    set invite_code_hash = null,
        invite_code = null,
        invite_nickname = nullif(pg_catalog.btrim(nick), '')
    where id = 1;
  else
    v_hash := pg_catalog.encode(extensions.digest(pg_catalog.btrim(new_code), 'sha256'), 'hex');
    update public.app_settings
    set invite_code_hash = v_hash,
        invite_code = null,
        invite_nickname = nullif(pg_catalog.btrim(nick), '')
    where id = 1;
  end if;
  insert into public.admin_audit_logs(actor, action, detail)
  values (auth.uid(), 'set_invite_settings', pg_catalog.jsonb_build_object('nickname', nick));
end;
$function$;

commit;
