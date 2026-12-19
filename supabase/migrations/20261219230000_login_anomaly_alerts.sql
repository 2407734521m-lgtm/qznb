-- 工单 #55 新后台大功能第 2 批：登录异常提醒（wo55-416~424）
-- 来源思路：PhoenixKit（MIT，见 qznb-admin 仓 THIRD_PARTY_NOTICES.md）的新设备
-- 登录提醒模型；只借模型与关键设计，已按本站 Postgres / Supabase 适配实现，
-- 没有照搬 PhoenixKit 的代码。
--
-- 做法：
--   416 新表 known_devices（只存 UA 哈希 + IP 网段，不存原始 IP 全文与原始 UA 全文）
--       + 事件表 login_device_events + 一键下线 token 表 login_revoke_tokens。
--   417 设备比对与提醒触发在 Edge Function report-login-device 里做（它能读到
--       请求头的真实 IP，算 /24 网段；PostgREST 调的 RPC 拿不到客户端 IP）。
--   418 新设备邮件走现有 email-dispatch（category security_notice，
--       source login-alert）；邮件里附一键下线链接，走 420 的 token 落地页。
--   419 管理员提醒 = 向全部超管逐人插 public.notifications 行（照抄
--       maintenance-notify 的写法）+ 事件表留痕。
--   420 revoke_all_sessions：删 auth.sessions（即吊销全部 refresh token）+
--       吊销 username-login 受信设备 + 记审计；本人只能吊销自己，超管可吊销他人。
--   421 admin_list_login_anomalies：超管读事件列表。422 admin_list_member_devices：
--       本人或超管读某成员的常用设备。423 注册 24 小时窗口内首次登录不触发
--       （在 Edge Function 里按 profiles.created_at 判断）。424 去重与静默同样在
--       Edge Function 里做：同一 UA 哈希 7 天内只提醒一次；被 mute 的设备不再提醒。
--
-- 顺带修一个已上线就坏着的邮件网关缺口（本批 418 必须过它）：
--   email-dispatch 的白名单有 7 个 source、9 个 category，但
--   email_delivery_logs 的 check 约束只放行 5 个 source、8 个 category。
--   其中 admin-account（后台账号安全通知，source admin-account）与
--   maintenance-subscribe（维护订阅确认邮件，source maintenance-subscribe +
--   category maintenance_confirm）从未成功写过一条日志（生产库 group by 验证：
--   只有 recruit-notify / friend-request-email / admin-bulk-email /
--   maintenance-notify 四种 source 有 accepted 行），即这两路邮件一直在
--   email-dispatch 的日志落库那步 503 失败。本迁移把约束补齐到与白名单一致，
--   并新增本批的 login-alert；不改白名单以外的任何行为。

begin;

-- 邮件网关约束补齐 -----------------------------------------------------------
alter table public.email_delivery_logs drop constraint if exists email_delivery_logs_source_check;
alter table public.email_delivery_logs
  add constraint email_delivery_logs_source_check
  check (source = any (array[
    'admin-bulk-email'::text, 'maintenance-notify'::text, 'dev-feedback'::text,
    'friend-request-email'::text, 'recruit-notify'::text,
    'admin-account'::text, 'maintenance-subscribe'::text, 'login-alert'::text
  ]));

alter table public.email_delivery_logs drop constraint if exists email_delivery_logs_category_check;
alter table public.email_delivery_logs
  add constraint email_delivery_logs_category_check
  check (category = any (array[
    'admin_broadcast'::text, 'maintenance_recovery'::text, 'maintenance_confirm'::text,
    'support_feedback'::text, 'security_notice'::text, 'friend_notification'::text,
    'product_update'::text, 'system_notice'::text, 'recruit_notice'::text
  ]));

-- wo55-416：已知设备表 -------------------------------------------------------
create table if not exists public.known_devices (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- 只存网段（如 203.0.113.0/24），不存原始 IP 全文；IPv6 存 /64。
  ip_network text,
  -- UA 的 SHA-256 hex，不存原始 UA 全文。
  ua_hash text not null,
  device_type text not null default 'other'
    check (device_type in ('desktop', 'mobile', 'tablet', 'other')),
  first_seen_at timestamptz not null default pg_catalog.now(),
  last_seen_at timestamptz not null default pg_catalog.now(),
  -- 424：成员点“一键下线”后，同设备不再提醒。
  muted boolean not null default false
);

create unique index if not exists known_devices_user_device_key
  on public.known_devices (user_id, ua_hash, coalesce(ip_network, ''));
create index if not exists known_devices_user_seen_idx
  on public.known_devices (user_id, last_seen_at desc);

alter table public.known_devices enable row level security;

drop policy if exists known_devices_sel_own on public.known_devices;
create policy known_devices_sel_own on public.known_devices
  for select to authenticated using (user_id = auth.uid());

drop policy if exists known_devices_sel_super on public.known_devices;
create policy known_devices_sel_super on public.known_devices
  for select to authenticated using (public.my_role() = 'super_admin');

revoke all on table public.known_devices from public, anon, authenticated;
grant select on table public.known_devices to authenticated;

-- wo55-419/421：新设备事件表 -------------------------------------------------
create table if not exists public.login_device_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  device_id uuid references public.known_devices (id) on delete set null,
  ua_hash text not null,
  ip_network text,
  device_type text not null default 'other'
    check (device_type in ('desktop', 'mobile', 'tablet', 'other')),
  status text not null default 'pending'
    check (status in ('pending', 'handled', 'dismissed')),
  handled_by uuid references auth.users (id) on delete set null,
  handled_at timestamptz,
  handled_note text,
  email_sent boolean not null default false,
  created_at timestamptz not null default pg_catalog.now()
);

create index if not exists login_device_events_user_created_idx
  on public.login_device_events (user_id, created_at desc);
create index if not exists login_device_events_status_created_idx
  on public.login_device_events (status, created_at desc);
create index if not exists login_device_events_ua_created_idx
  on public.login_device_events (user_id, ua_hash, created_at desc);

alter table public.login_device_events enable row level security;

drop policy if exists login_device_events_sel_super on public.login_device_events;
create policy login_device_events_sel_super on public.login_device_events
  for select to authenticated using (public.my_role() = 'super_admin');

revoke all on table public.login_device_events from public, anon, authenticated;
grant select on table public.login_device_events to authenticated;

-- wo55-418/420：一键下线 token 表 ---------------------------------------------
-- 邮件里的一键下线链接带 token（随机 UUID）；库里只存 token 的 SHA-256，
-- token 明文只在邮件链接里出现一次。单次有效，24 小时过期。
create table if not exists public.login_revoke_tokens (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  token_hash text not null unique,
  user_id uuid not null references auth.users (id) on delete cascade,
  event_id bigint references public.login_device_events (id) on delete set null,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default pg_catalog.now()
);

create index if not exists login_revoke_tokens_user_idx
  on public.login_revoke_tokens (user_id, created_at desc);

alter table public.login_revoke_tokens enable row level security;

revoke all on table public.login_revoke_tokens from public, anon, authenticated;

-- wo55-421：超管读登录异常列表 ------------------------------------------------
create or replace function public.admin_list_login_anomalies(
  p_status text default 'all',
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_total bigint;
  v_rows jsonb;
begin
  if public.my_role() <> 'super_admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_status not in ('all', 'pending', 'handled', 'dismissed') then
    p_status := 'all';
  end if;
  p_limit := greatest(1, least(coalesce(p_limit, 50), 100));
  p_offset := greatest(0, coalesce(p_offset, 0));

  select count(*) into v_total
    from public.login_device_events e
   where (p_status = 'all' or e.status = p_status);

  select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) into v_rows
    from (
      select e.id, e.user_id,
             coalesce(p.display_name, p.username, '成员') as member_name,
             p.username, e.device_type, e.ip_network, e.ua_hash,
             e.status, e.email_sent, e.created_at, e.handled_by, e.handled_at
        from public.login_device_events e
        left join public.profiles p on p.id = e.user_id
       where (p_status = 'all' or e.status = p_status)
       order by e.created_at desc
       limit p_limit offset p_offset
    ) t;

  return jsonb_build_object('total', v_total, 'rows', v_rows);
end;
$function$;

revoke all on function public.admin_list_login_anomalies(text, integer, integer) from public, anon, authenticated;
grant execute on function public.admin_list_login_anomalies(text, integer, integer) to authenticated;

-- wo55-422：读某成员的常用设备（本人或超管）----------------------------------
create or replace function public.admin_list_member_devices(
  p_target uuid,
  p_current_ua_hash text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_rows jsonb;
begin
  if auth.uid() is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if auth.uid() <> p_target and public.my_role() <> 'super_admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) into v_rows
    from (
      select d.id, d.device_type, d.ip_network,
             d.first_seen_at, d.last_seen_at, d.muted,
             (p_current_ua_hash is not null and d.ua_hash = p_current_ua_hash) as is_current
        from public.known_devices d
       where d.user_id = p_target
       order by d.last_seen_at desc
    ) t;

  return jsonb_build_object('rows', v_rows);
end;
$function$;

revoke all on function public.admin_list_member_devices(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_list_member_devices(uuid, text) to authenticated;

-- wo55-420：一键下线全部会话 --------------------------------------------------
-- 删 auth.sessions 即吊销该账号全部 refresh token（access token 最长残留
-- 到本身过期，一般 1 小时内失效，与 Supabase Admin API signOut 同语义）；
-- 同时吊销 username-login 的受信设备。p_event_id 有值时只处理该事件并把
-- 对应设备 mute（424：点一键下线后同设备不再提醒）；无值时把该成员全部
-- 待处理事件标为已处理。
create or replace function public.revoke_all_sessions(
  p_target uuid,
  p_event_id bigint default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_sessions integer := 0;
  v_username_devices integer := 0;
  v_device_id uuid;
begin
  if auth.uid() is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if auth.uid() <> p_target and public.my_role() <> 'super_admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_target is null then
    return jsonb_build_object('ok', false, 'error', 'invalid_target');
  end if;

  delete from auth.sessions where user_id = p_target;
  get diagnostics v_sessions = row_count;

  update login_private.username_login_devices
     set revoked_at = pg_catalog.now()
   where user_id = p_target and revoked_at is null;
  get diagnostics v_username_devices = row_count;

  if p_event_id is not null then
    select device_id into v_device_id
      from public.login_device_events
     where id = p_event_id and user_id = p_target;
    if v_device_id is not null then
      update public.known_devices set muted = true where id = v_device_id;
    end if;
    update public.login_device_events
       set status = 'handled', handled_by = auth.uid(),
           handled_at = pg_catalog.now(), handled_note = 'revoked'
     where id = p_event_id and user_id = p_target;
  else
    update public.login_device_events
       set status = 'handled', handled_by = auth.uid(),
           handled_at = pg_catalog.now(), handled_note = 'revoked'
     where user_id = p_target and status = 'pending';
  end if;

  insert into public.admin_audit_logs (actor, action, target, detail)
  values (auth.uid(), 'revoke_all_sessions', p_target,
          jsonb_build_object(
            'revoked_sessions', v_sessions,
            'revoked_username_devices', v_username_devices,
            'event_id', p_event_id));

  return jsonb_build_object(
    'ok', true,
    'revoked_sessions', v_sessions,
    'revoked_username_devices', v_username_devices);
end;
$function$;

revoke all on function public.revoke_all_sessions(uuid, bigint) from public, anon, authenticated;
grant execute on function public.revoke_all_sessions(uuid, bigint) to authenticated;

-- wo55-424：异常事件标为已处理 / 忽略 -----------------------------------------
create or replace function public.admin_handle_login_anomaly(
  p_event_id bigint,
  p_status text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_rows integer := 0;
begin
  if public.my_role() <> 'super_admin' then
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

revoke all on function public.admin_handle_login_anomaly(bigint, text) from public, anon, authenticated;
grant execute on function public.admin_handle_login_anomaly(bigint, text) to authenticated;

-- wo55-418/420：邮件一键下线链接的 token 兑换 ---------------------------------
-- 公开 RPC（邮件链接不带登录态）：token 是 128 位随机 UUID，单次有效，
-- 24 小时过期；兑换成功即吊销该账号全部会话，并把对应事件标为已处理、
-- 对应设备 mute（424）。失败不区分“不存在 / 已用 / 已过期”，防枚举。
create or replace function public.public_revoke_sessions_with_token(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_row public.login_revoke_tokens%rowtype;
  v_sessions integer := 0;
  v_username_devices integer := 0;
  v_device_id uuid;
begin
  if p_token is null or length(p_token) > 128 then
    return jsonb_build_object('ok', false, 'error', 'invalid_token');
  end if;

  select * into v_row
    from public.login_revoke_tokens
   where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');

  if v_row.id is null or v_row.used_at is not null
     or v_row.expires_at <= pg_catalog.now() then
    return jsonb_build_object('ok', false, 'error', 'invalid_token');
  end if;

  delete from auth.sessions where user_id = v_row.user_id;
  get diagnostics v_sessions = row_count;

  update login_private.username_login_devices
     set revoked_at = pg_catalog.now()
   where user_id = v_row.user_id and revoked_at is null;
  get diagnostics v_username_devices = row_count;

  if v_row.event_id is not null then
    select device_id into v_device_id
      from public.login_device_events where id = v_row.event_id;
    if v_device_id is not null then
      update public.known_devices set muted = true where id = v_device_id;
    end if;
    update public.login_device_events
       set status = 'handled', handled_by = v_row.user_id,
           handled_at = pg_catalog.now(), handled_note = 'revoked_by_email_link'
     where id = v_row.event_id;
  end if;

  update public.login_revoke_tokens
     set used_at = pg_catalog.now()
   where id = v_row.id;

  insert into public.admin_audit_logs (actor, action, target, detail)
  values (v_row.user_id, 'revoke_all_sessions_by_email_link', v_row.user_id,
          jsonb_build_object(
            'revoked_sessions', v_sessions,
            'revoked_username_devices', v_username_devices,
            'event_id', v_row.event_id));

  return jsonb_build_object(
    'ok', true,
    'revoked_sessions', v_sessions,
    'revoked_username_devices', v_username_devices);
end;
$function$;

revoke all on function public.public_revoke_sessions_with_token(text) from public, anon, authenticated;
grant execute on function public.public_revoke_sessions_with_token(text) to anon, authenticated;

commit;
