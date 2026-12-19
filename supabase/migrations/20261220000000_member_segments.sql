-- 工单 #55 第 3 批：成员分群 + 分群消息（wo55-425/426/432/433/434）
-- 概念来源：PostHog（MIT）——只借“按规则实时匹配成员分群”的思路，
-- 没有抄上游代码；以下全部是本站自有的 Postgres / Supabase 实现。
--
-- 内容：
--   425 member_segments 表 + 管理 RPC（建/改/删，规则 JSON 见下）
--   426 match_member_segment / match_member_segment_by_id（规则实时算人）
--   432 三条预置分群种子（默认停用）
--   433 segment_send_logs 表（分群发送记录）
--   434 admin_send_notification_to_segment（分群站内通知发送）
--       + admin_resolve_segment_email_recipients（分群邮件收件人解析）
--
-- 规则 JSON 契约（与前端共用，不许擅自改字段名）：
--   {"logic":"and"|"or","conditions":[{"field":...,"op":...,"value":...}]}
--   conditions 1~10 条；字段只用 profiles 已有列 + 登录/心跳：
--     created_days_ago       距 profiles.created_at 的天数
--     last_active_days_ago   距最后上线（max(auth.users.last_sign_in_at,
--                            public.member_presence.updated_at)）的天数，
--                            null = 从未上线
--     role / has_avatar / joined / age
--   匹配只算 joined = true 的成员（与通知发送口径一致）。
--   注意：last_active_days_ago 的数值比较遇 null 结果为 null，不命中；
--   「从未上线」须用 op = 'is_null' 显式表达。
--
-- 权限只认后端：匹配/列表认 admin 与 super_admin；
-- 建/改/删分群只认 super_admin；发送与邮件收件人解析认 admin 与 super_admin。

begin;

-- wo55-425：分群表 ------------------------------------------------------------
create table if not exists public.member_segments (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  name text not null
    check (pg_catalog.char_length(name) between 1 and 60),
  rules jsonb not null,
  is_preset boolean not null default false,
  is_enabled boolean not null default true,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

create index if not exists member_segments_enabled_created_idx
  on public.member_segments (is_enabled, created_at desc);

alter table public.member_segments enable row level security;

drop policy if exists member_segments_sel_admin on public.member_segments;
create policy member_segments_sel_admin on public.member_segments
  for select to authenticated
  using (public.my_role() in ('admin', 'super_admin'));

drop policy if exists member_segments_ins_super on public.member_segments;
create policy member_segments_ins_super on public.member_segments
  for insert to authenticated
  with check (public.my_role() = 'super_admin');

drop policy if exists member_segments_upd_super on public.member_segments;
create policy member_segments_upd_super on public.member_segments
  for update to authenticated
  using (public.my_role() = 'super_admin')
  with check (public.my_role() = 'super_admin');

drop policy if exists member_segments_del_super on public.member_segments;
create policy member_segments_del_super on public.member_segments
  for delete to authenticated
  using (public.my_role() = 'super_admin');

revoke all on table public.member_segments from public, anon, authenticated;
grant select, insert, update, delete on table public.member_segments to authenticated;

-- wo55-433：分群发送记录表 ----------------------------------------------------
create table if not exists public.segment_send_logs (
  id bigint generated always as identity primary key,
  segment_id uuid references public.member_segments (id) on delete set null,
  channel text
    check (channel in ('notification', 'email')),
  recipient_count integer not null
    check (recipient_count >= 0),
  sent_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default pg_catalog.now()
);

alter table public.segment_send_logs enable row level security;

drop policy if exists segment_send_logs_sel_super on public.segment_send_logs;
create policy segment_send_logs_sel_super on public.segment_send_logs
  for select to authenticated
  using (public.my_role() = 'super_admin');

revoke all on table public.segment_send_logs from public, anon, authenticated;
grant select on table public.segment_send_logs to authenticated;

-- 规则校验 helper（私有，不授执行权限）：非法规则直接 raise exception -------
create or replace function public._validate_segment_rules(p_rules jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_logic text;
  v_conditions jsonb;
  v_n integer;
  v_i integer;
  v_cond jsonb;
  v_field text;
  v_op text;
  v_value jsonb;
  v_num numeric;
begin
  if p_rules is null or pg_catalog.jsonb_typeof(p_rules) <> 'object' then
    raise exception 'invalid segment rules: rules must be a JSON object';
  end if;

  v_logic := p_rules ->> 'logic';
  if v_logic is null or v_logic not in ('and', 'or') then
    raise exception 'invalid segment rules: logic must be "and" or "or"';
  end if;

  v_conditions := p_rules -> 'conditions';
  if v_conditions is null or pg_catalog.jsonb_typeof(v_conditions) <> 'array' then
    raise exception 'invalid segment rules: conditions must be an array';
  end if;

  v_n := pg_catalog.jsonb_array_length(v_conditions);
  if v_n < 1 or v_n > 10 then
    raise exception 'invalid segment rules: conditions must contain 1 to 10 items';
  end if;

  for v_i in 0 .. v_n - 1 loop
    v_cond := v_conditions -> v_i;
    if v_cond is null or pg_catalog.jsonb_typeof(v_cond) <> 'object' then
      raise exception 'invalid segment rules: condition % must be an object', v_i + 1;
    end if;

    v_field := v_cond ->> 'field';
    v_op := v_cond ->> 'op';
    v_value := v_cond -> 'value';

    if v_field is null
       or v_field not in ('created_days_ago', 'last_active_days_ago', 'role',
                          'has_avatar', 'joined', 'age') then
      raise exception 'invalid segment rules: unknown field %',
        coalesce(v_field, '(missing)');
    end if;

    if v_field in ('created_days_ago', 'age') then
      if v_op is null or v_op not in ('eq', 'ne', 'lt', 'lte', 'gt', 'gte') then
        raise exception 'invalid segment rules: unknown op % for field %',
          coalesce(v_op, '(missing)'), v_field;
      end if;
      if v_value is null or pg_catalog.jsonb_typeof(v_value) <> 'number' then
        raise exception 'invalid segment rules: value for % must be a number', v_field;
      end if;
      v_num := (v_value::text)::numeric;
      if v_num <> pg_catalog.trunc(v_num) then
        raise exception 'invalid segment rules: value for % must be an integer', v_field;
      end if;
    elsif v_field = 'last_active_days_ago' then
      if v_op is null
         or v_op not in ('eq', 'ne', 'lt', 'lte', 'gt', 'gte',
                         'is_null', 'is_not_null') then
        raise exception 'invalid segment rules: unknown op % for field %',
          coalesce(v_op, '(missing)'), v_field;
      end if;
      if v_op not in ('is_null', 'is_not_null') then
        if v_value is null or pg_catalog.jsonb_typeof(v_value) <> 'number' then
          raise exception 'invalid segment rules: value for % must be a number', v_field;
        end if;
        v_num := (v_value::text)::numeric;
        if v_num <> pg_catalog.trunc(v_num) then
          raise exception 'invalid segment rules: value for % must be an integer', v_field;
        end if;
      end if;
    elsif v_field = 'role' then
      if v_op is null or v_op not in ('eq', 'ne') then
        raise exception 'invalid segment rules: unknown op % for field %',
          coalesce(v_op, '(missing)'), v_field;
      end if;
      if v_value is null or pg_catalog.jsonb_typeof(v_value) <> 'string'
         or (v_value #>> '{}') not in ('member', 'admin', 'super_admin') then
        raise exception 'invalid segment rules: value for role must be member, admin or super_admin';
      end if;
    elsif v_field in ('has_avatar', 'joined') then
      if v_op is null or v_op not in ('eq', 'ne') then
        raise exception 'invalid segment rules: unknown op % for field %',
          coalesce(v_op, '(missing)'), v_field;
      end if;
      if v_value is null or pg_catalog.jsonb_typeof(v_value) <> 'boolean' then
        raise exception 'invalid segment rules: value for % must be a boolean', v_field;
      end if;
    end if;
  end loop;
end;
$function$;

revoke all on function public._validate_segment_rules(jsonb) from public, anon, authenticated;

-- 规则匹配 helper（私有，不授执行权限）：只写一份，match 与 list 共用 -------
-- 假定规则已通过 _validate_segment_rules 校验。conditions 展开成行，
-- CASE 按 field/op 生成布尔表达式，bool_and / bool_or 按 logic 聚合；
-- 不用动态 SQL 拼接用户输入，字段只映射到白名单内的固定表达式。
-- 最后上线口径照抄 src/lib/lastSeen.ts：登录时间与在线心跳两者中较晚者，
-- 两者都空 = 从未上线（NULL）；数值比较遇 NULL 结果为 NULL，不命中。
create or replace function public._segment_matched_members(p_rules jsonb)
returns table(
  id uuid,
  username text,
  display_name text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $function$
  select p.id, p.username, p.display_name, p.created_at
    from public.profiles p
    left join auth.users u
      on u.id = p.id
    left join public.member_presence mp
      on mp.profile_id = p.id
   cross join lateral (
     select
       (pg_catalog.now()::date - p.created_at::date) as created_days,
       case
         when u.last_sign_in_at is null then mp.updated_at
         when mp.updated_at is null then u.last_sign_in_at
         when u.last_sign_in_at > mp.updated_at then u.last_sign_in_at
         else mp.updated_at
       end as last_seen
   ) d
   cross join lateral (
     select
       case (p_rules ->> 'logic')
         when 'and' then pg_catalog.bool_and(c.ok)
         when 'or' then pg_catalog.bool_or(c.ok)
       end as matched
       from (
         select
           case (e.cond ->> 'field')
             when 'created_days_ago' then
               case (e.cond ->> 'op')
                 when 'eq' then d.created_days = ((e.cond -> 'value')::text)::numeric
                 when 'ne' then d.created_days <> ((e.cond -> 'value')::text)::numeric
                 when 'lt' then d.created_days < ((e.cond -> 'value')::text)::numeric
                 when 'lte' then d.created_days <= ((e.cond -> 'value')::text)::numeric
                 when 'gt' then d.created_days > ((e.cond -> 'value')::text)::numeric
                 when 'gte' then d.created_days >= ((e.cond -> 'value')::text)::numeric
               end
             when 'last_active_days_ago' then
               case (e.cond ->> 'op')
                 when 'eq' then (pg_catalog.now()::date - d.last_seen::date) = ((e.cond -> 'value')::text)::numeric
                 when 'ne' then (pg_catalog.now()::date - d.last_seen::date) <> ((e.cond -> 'value')::text)::numeric
                 when 'lt' then (pg_catalog.now()::date - d.last_seen::date) < ((e.cond -> 'value')::text)::numeric
                 when 'lte' then (pg_catalog.now()::date - d.last_seen::date) <= ((e.cond -> 'value')::text)::numeric
                 when 'gt' then (pg_catalog.now()::date - d.last_seen::date) > ((e.cond -> 'value')::text)::numeric
                 when 'gte' then (pg_catalog.now()::date - d.last_seen::date) >= ((e.cond -> 'value')::text)::numeric
                 when 'is_null' then d.last_seen is null
                 when 'is_not_null' then d.last_seen is not null
               end
             when 'role' then
               case (e.cond ->> 'op')
                 when 'eq' then p.role = (e.cond ->> 'value')
                 when 'ne' then p.role <> (e.cond ->> 'value')
               end
             when 'has_avatar' then
               case (e.cond ->> 'op')
                 when 'eq' then (p.avatar_path is not null and p.avatar_path <> '') = ((e.cond -> 'value')::text)::boolean
                 when 'ne' then (p.avatar_path is not null and p.avatar_path <> '') <> ((e.cond -> 'value')::text)::boolean
               end
             when 'joined' then
               case (e.cond ->> 'op')
                 when 'eq' then p.joined = ((e.cond -> 'value')::text)::boolean
                 when 'ne' then p.joined <> ((e.cond -> 'value')::text)::boolean
               end
             when 'age' then
               case (e.cond ->> 'op')
                 when 'eq' then p.age = ((e.cond -> 'value')::text)::numeric
                 when 'ne' then p.age <> ((e.cond -> 'value')::text)::numeric
                 when 'lt' then p.age < ((e.cond -> 'value')::text)::numeric
                 when 'lte' then p.age <= ((e.cond -> 'value')::text)::numeric
                 when 'gt' then p.age > ((e.cond -> 'value')::text)::numeric
                 when 'gte' then p.age >= ((e.cond -> 'value')::text)::numeric
               end
           end as ok
           from pg_catalog.jsonb_array_elements(p_rules -> 'conditions')
             with ordinality as e(cond, idx)
       ) c
   ) m
  where p.joined = true
    and m.matched is true
  order by p.created_at desc
$function$;

revoke all on function public._segment_matched_members(jsonb) from public, anon, authenticated;

-- wo55-426：按规则实时算人 ----------------------------------------------------
-- admin / super_admin 可调。返回 {"count": N, "members": [...]}，
-- members 为命中者按 created_at desc 的前 5 名。
create or replace function public.match_member_segment(p_rules jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_count bigint;
  v_members jsonb;
begin
  if coalesce(public.my_role(), '') not in ('admin', 'super_admin') then
    raise exception 'administrator required' using errcode = '42501';
  end if;

  perform public._validate_segment_rules(p_rules);

  select count(*) into v_count
    from public._segment_matched_members(p_rules);

  select coalesce(
           pg_catalog.jsonb_agg(
             pg_catalog.jsonb_build_object(
               'id', m.id, 'username', m.username, 'display_name', m.display_name)
             order by m.created_at desc),
           '[]'::jsonb)
    into v_members
    from (select * from public._segment_matched_members(p_rules) limit 5) m;

  return pg_catalog.jsonb_build_object('count', v_count, 'members', v_members);
end;
$function$;

revoke all on function public.match_member_segment(jsonb) from public, anon, authenticated;
grant execute on function public.match_member_segment(jsonb) to authenticated;

-- wo55-426：按分群 id 实时算人 ------------------------------------------------
-- admin / super_admin 可调；分群不存在 raise exception。
create or replace function public.match_member_segment_by_id(p_segment_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_rules jsonb;
begin
  if coalesce(public.my_role(), '') not in ('admin', 'super_admin') then
    raise exception 'administrator required' using errcode = '42501';
  end if;

  select s.rules into v_rules
    from public.member_segments s
   where s.id = p_segment_id;
  if not found then
    raise exception 'segment not found';
  end if;

  return public.match_member_segment(v_rules);
end;
$function$;

revoke all on function public.match_member_segment_by_id(uuid) from public, anon, authenticated;
grant execute on function public.match_member_segment_by_id(uuid) to authenticated;

-- wo55-425：列出全部分群，member_count 实时算 --------------------------------
-- admin / super_admin 可调。
create or replace function public.admin_list_member_segments()
returns table(
  id uuid,
  name text,
  rules jsonb,
  is_preset boolean,
  is_enabled boolean,
  created_by uuid,
  created_at timestamptz,
  updated_at timestamptz,
  member_count bigint
)
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if coalesce(public.my_role(), '') not in ('admin', 'super_admin') then
    raise exception 'administrator required' using errcode = '42501';
  end if;

  return query
    select s.id, s.name, s.rules, s.is_preset, s.is_enabled,
           s.created_by, s.created_at, s.updated_at,
           (select count(*) from public._segment_matched_members(s.rules))
      from public.member_segments s
     order by s.is_preset desc, s.created_at asc;
end;
$function$;

revoke all on function public.admin_list_member_segments() from public, anon, authenticated;
grant execute on function public.admin_list_member_segments() to authenticated;

-- wo55-425：新建分群 -----------------------------------------------------------
-- 仅 super_admin；返回新分群 id。
create or replace function public.admin_create_member_segment(p_name text, p_rules jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_id uuid;
begin
  if coalesce(public.my_role(), '') <> 'super_admin' then
    raise exception 'administrator required' using errcode = '42501';
  end if;
  if p_name is null
     or pg_catalog.char_length(pg_catalog.btrim(p_name)) < 1
     or pg_catalog.char_length(pg_catalog.btrim(p_name)) > 60 then
    raise exception 'invalid segment name';
  end if;

  perform public._validate_segment_rules(p_rules);

  insert into public.member_segments (name, rules, created_by)
  values (pg_catalog.btrim(p_name), p_rules, auth.uid())
  returning id into v_id;

  return v_id;
end;
$function$;

revoke all on function public.admin_create_member_segment(text, jsonb) from public, anon, authenticated;
grant execute on function public.admin_create_member_segment(text, jsonb) to authenticated;

-- wo55-425：改分群 --------------------------------------------------------------
-- 仅 super_admin；分群不存在返回 false。
create or replace function public.admin_update_member_segment(
  p_segment_id uuid,
  p_name text,
  p_rules jsonb,
  p_is_enabled boolean
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if coalesce(public.my_role(), '') <> 'super_admin' then
    raise exception 'administrator required' using errcode = '42501';
  end if;
  if p_name is null
     or pg_catalog.char_length(pg_catalog.btrim(p_name)) < 1
     or pg_catalog.char_length(pg_catalog.btrim(p_name)) > 60 then
    raise exception 'invalid segment name';
  end if;

  perform public._validate_segment_rules(p_rules);

  update public.member_segments
     set name = pg_catalog.btrim(p_name),
         rules = p_rules,
         is_enabled = p_is_enabled,
         updated_at = pg_catalog.now()
   where id = p_segment_id;
  if not found then
    return false;
  end if;
  return true;
end;
$function$;

revoke all on function public.admin_update_member_segment(uuid, text, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.admin_update_member_segment(uuid, text, jsonb, boolean) to authenticated;

-- wo55-425：删分群 --------------------------------------------------------------
-- 仅 super_admin；分群不存在返回 false。
create or replace function public.admin_delete_member_segment(p_segment_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if coalesce(public.my_role(), '') <> 'super_admin' then
    raise exception 'administrator required' using errcode = '42501';
  end if;

  delete from public.member_segments
   where id = p_segment_id;
  if not found then
    return false;
  end if;
  return true;
end;
$function$;

revoke all on function public.admin_delete_member_segment(uuid) from public, anon, authenticated;
grant execute on function public.admin_delete_member_segment(uuid) to authenticated;

-- wo55-434：向分群发站内通知 -----------------------------------------------------
-- admin / super_admin 可调。分群不存在或未启用 raise exception。
-- 标题/正文/link 校验与每小时 audit 限流照抄 admin_send_notification_campaign
-- 的口径（标题 1~120 字、正文 1~2000 字、link 以 / 开头且 ≤300 字、
-- 每小时 notification_campaign_sent 审计 ≤20 次）。
-- 直接插 notifications 行（type='notice'），不调 admin_send_notification_campaign
-- （它对指定收件人限 100 个，分群可能超 100 人）。
-- 同时写 admin_audit_logs（scope='segment'）与 segment_send_logs；
-- 0 人时 raise 'no eligible recipients'；返回实发数。
create or replace function public.admin_send_notification_to_segment(
  p_segment_id uuid,
  p_title text,
  p_body text,
  p_link text default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_rules jsonb;
  v_enabled boolean;
  v_ids uuid[];
  v_count integer;
  v_sent integer;
  v_link text := nullif(pg_catalog.btrim(p_link), '');
begin
  if v_actor is null
     or coalesce(public.my_role(), '') not in ('admin', 'super_admin') then
    raise exception 'administrator required' using errcode = '42501';
  end if;

  select s.rules, s.is_enabled into v_rules, v_enabled
    from public.member_segments s
   where s.id = p_segment_id;
  if not found then
    raise exception 'segment not found';
  end if;
  if not v_enabled then
    raise exception 'segment is disabled';
  end if;

  if p_title is null or pg_catalog.char_length(pg_catalog.btrim(p_title)) < 1
     or pg_catalog.char_length(pg_catalog.btrim(p_title)) > 120
     or p_body is null or pg_catalog.char_length(pg_catalog.btrim(p_body)) < 1
     or pg_catalog.char_length(pg_catalog.btrim(p_body)) > 2000
     or (v_link is not null and (
       pg_catalog.char_length(v_link) > 300
       or left(v_link, 1) <> '/'
       or left(v_link, 2) = '//'
     )) then
    raise exception 'invalid notification content or link';
  end if;

  if (
    select count(*) from public.admin_audit_logs l
    where l.actor = v_actor
      and l.action = 'notification_campaign_sent'
      and l.created_at >= pg_catalog.now() - interval '1 hour'
  ) >= 20 then
    raise exception 'notification campaign rate limit reached';
  end if;

  select array_agg(m.id order by m.created_at desc)
    into v_ids
    from public._segment_matched_members(v_rules) m;

  v_count := coalesce(cardinality(v_ids), 0);
  if v_count < 1 then
    raise exception 'no eligible recipients';
  end if;

  insert into public.notifications(profile_id, type, title, body, link)
  select
    x.id,
    'notice',
    pg_catalog.btrim(p_title),
    pg_catalog.btrim(p_body),
    coalesce(v_link, '/me/notifications')
  from unnest(v_ids) as x(id);

  get diagnostics v_sent = row_count;

  insert into public.admin_audit_logs(actor, action, detail)
  values (
    v_actor,
    'notification_campaign_sent',
    pg_catalog.jsonb_build_object(
      'recipient_count', v_sent,
      'title', pg_catalog.btrim(p_title),
      'scope', 'segment',
      'segment_id', p_segment_id
    )
  );

  insert into public.segment_send_logs(segment_id, channel, recipient_count, sent_by)
  values (p_segment_id, 'notification', v_sent, v_actor);

  return v_sent;
end;
$function$;

revoke all on function public.admin_send_notification_to_segment(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.admin_send_notification_to_segment(uuid, text, text, text) to authenticated;

-- wo55-434：解析分群的邮件收件人 ------------------------------------------------
-- admin / super_admin 可调；分群须存在且启用。
-- 返回 {"user_ids":[...],"total":N,"with_email":M,"no_email":K}，
-- user_ids 是命中且 auth.users.email 非空的成员 id（按 created_at desc，
-- 最多 100 个）；total/with_email 按全部命中算。
create or replace function public.admin_resolve_segment_email_recipients(p_segment_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_rules jsonb;
  v_enabled boolean;
  v_total bigint;
  v_with_email bigint;
  v_ids jsonb;
begin
  if coalesce(public.my_role(), '') not in ('admin', 'super_admin') then
    raise exception 'administrator required' using errcode = '42501';
  end if;

  select s.rules, s.is_enabled into v_rules, v_enabled
    from public.member_segments s
   where s.id = p_segment_id;
  if not found then
    raise exception 'segment not found';
  end if;
  if not v_enabled then
    raise exception 'segment is disabled';
  end if;

  select count(*) into v_total
    from public._segment_matched_members(v_rules);

  select count(*) into v_with_email
    from public._segment_matched_members(v_rules) m
    join auth.users u on u.id = m.id
   where u.email is not null and u.email <> '';

  select coalesce(
           pg_catalog.jsonb_agg(m.id order by m.created_at desc),
           '[]'::jsonb)
    into v_ids
    from (
      select mm.id, mm.created_at
        from public._segment_matched_members(v_rules) mm
        join auth.users u on u.id = mm.id
       where u.email is not null and u.email <> ''
       order by mm.created_at desc
       limit 100
    ) m;

  return pg_catalog.jsonb_build_object(
    'user_ids', v_ids,
    'total', v_total,
    'with_email', v_with_email,
    'no_email', v_total - v_with_email
  );
end;
$function$;

revoke all on function public.admin_resolve_segment_email_recipients(uuid) from public, anon, authenticated;
grant execute on function public.admin_resolve_segment_email_recipients(uuid) to authenticated;

-- wo55-432：预置分群种子三条（默认停用，created_by NULL）-----------------------
-- 重跑不报错、不重复（按 name 判存在）。
insert into public.member_segments (name, rules, is_preset, is_enabled, created_by)
select '30 天没上线',
       '{"logic":"and","conditions":[{"field":"last_active_days_ago","op":"gt","value":30}]}'::jsonb,
       true, false, null
 where not exists (select 1 from public.member_segments where name = '30 天没上线');

insert into public.member_segments (name, rules, is_preset, is_enabled, created_by)
select '没填头像的新成员',
       '{"logic":"and","conditions":[{"field":"has_avatar","op":"eq","value":false},{"field":"created_days_ago","op":"lte","value":30}]}'::jsonb,
       true, false, null
 where not exists (select 1 from public.member_segments where name = '没填头像的新成员');

insert into public.member_segments (name, rules, is_preset, is_enabled, created_by)
select '从未上线',
       '{"logic":"and","conditions":[{"field":"last_active_days_ago","op":"is_null"}]}'::jsonb,
       true, false, null
 where not exists (select 1 from public.member_segments where name = '从未上线');

commit;
