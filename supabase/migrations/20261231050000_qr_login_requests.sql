-- 扫码登录（网站支持扫码，2026-12-31）：一次性扫码请求。
--
-- 流程（Route A，二选一里只做这一条；App 扫码跳网页授权那条不做）：
-- 扫码端建请求（qr_login_create）→ 展示真二维码 → 确认端在手机上点
-- 「允许」（qr_login_approve 生成一次性授权码）→ 扫码端轮询到 approved
-- 后凭授权码 + PKCE challenge 调 qr_login_exchange，一次兑换即删行，
-- 换回确认端账号的 refresh_token，再由前端 refreshSession 完成登录。
--
-- 表只给 service_role 用（Edge Function qr-login 经 service_role 读写）：
-- RLS 开启，不给 anon / authenticated 任何授权；refresh_token 与一次性
-- 授权码只在行里短暂存放（批准后 120 秒内一次兑换即删），不要用它做别的用途。
-- 速率限制：同一 IP 哈希 1 小时内最多建 10 个请求，防二维码刷屏。
--
-- 回滚：drop function public.qr_login_create(text, text);
--   drop function public.qr_login_status(uuid);
--   drop function public.qr_login_approve(uuid, uuid, text, text);
--   drop function public.qr_login_deny(uuid, uuid);
--   drop function public.qr_login_exchange(uuid, text, text);
--   drop function public.purge_expired_qr_login_requests();
--   drop table public.qr_login_requests;
-- 回滚后扫码登录入口还在页面上，但建请求会失败（前端会显示重试），密码登录不受影响。
begin;

create table if not exists public.qr_login_requests (
  id uuid primary key default gen_random_uuid(),
  code_challenge text not null,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'denied', 'expired')),
  user_id uuid,
  auth_code text,
  refresh_token text,
  ip_hash text not null default '',
  expires_at timestamptz not null default (now() + interval '120 seconds'),
  created_at timestamptz not null default now()
);

alter table public.qr_login_requests enable row level security;
revoke all on table public.qr_login_requests from anon, authenticated;

create index if not exists qr_login_requests_ip_created_idx
  on public.qr_login_requests (ip_hash, created_at desc);
create index if not exists qr_login_requests_expires_idx
  on public.qr_login_requests (expires_at);

-- 建一次性扫码请求：同一 IP 哈希 1 小时内超过 10 个就限流。
create or replace function public.qr_login_create(
  p_ip_hash text,
  p_code_challenge text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_count bigint;
  v_id uuid;
begin
  if p_ip_hash is null or p_ip_hash !~ '^[0-9a-f]{64}$'
    or p_code_challenge is null or p_code_challenge !~ '^[A-Za-z0-9_-]{43}$' then
    return jsonb_build_object('ok', false, 'code', 'invalid_request');
  end if;
  select count(*) into v_count
    from public.qr_login_requests
    where ip_hash = p_ip_hash
      and created_at > now() - interval '1 hour';
  if v_count >= 10 then
    return jsonb_build_object('ok', false, 'code', 'rate_limited');
  end if;
  insert into public.qr_login_requests (code_challenge, ip_hash)
    values (p_code_challenge, p_ip_hash)
    returning id into v_id;
  return jsonb_build_object('ok', true, 'req_id', v_id, 'expires_in', 120);
end;
$function$;

revoke all on function public.qr_login_create(text, text) from public;
grant execute on function public.qr_login_create(text, text) to service_role;

-- 查请求状态：approved 时带回一次性授权码（扫码端凭它 + PKCE 换会话）。
-- pending 但已过期的行在这里顺手标成 expired。
create or replace function public.qr_login_status(
  p_req_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_status text;
  v_expires_at timestamptz;
  v_auth_code text;
  v_remain integer;
begin
  if p_req_id is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_request');
  end if;
  select status, expires_at, auth_code
    into v_status, v_expires_at, v_auth_code
    from public.qr_login_requests
    where id = p_req_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'invalid_request');
  end if;
  if v_status = 'pending' and v_expires_at <= now() then
    update public.qr_login_requests
      set status = 'expired'
      where id = p_req_id and status = 'pending';
    v_status := 'expired';
  end if;
  v_remain := greatest(0, extract(epoch from (v_expires_at - now()))::integer);
  if v_status = 'approved' then
    return jsonb_build_object('ok', true, 'status', 'approved',
      'auth_code', v_auth_code, 'expires_in', v_remain);
  end if;
  return jsonb_build_object('ok', true, 'status', v_status, 'expires_in', v_remain);
end;
$function$;

revoke all on function public.qr_login_status(uuid) from public;
grant execute on function public.qr_login_status(uuid) to service_role;

-- 确认端点「允许」：只有 pending 且未过期的请求能批；批准即生成 120 秒
-- 有效的一次性授权码（调用方生成后传进来，这里只存），同时把确认端账号
-- 的 refresh_token 存下来，供扫码端一次兑换。返回 false = 请求已不在
-- 可批状态（过期、已批、已拒、不存在一律不区分，避免探活）。
create or replace function public.qr_login_approve(
  p_req_id uuid,
  p_user_id uuid,
  p_auth_code text,
  p_refresh_token text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if p_req_id is null or p_user_id is null
    or p_auth_code is null or p_auth_code !~ '^[A-Za-z0-9_-]{43}$'
    or p_refresh_token is null
    or char_length(p_refresh_token) < 10 or char_length(p_refresh_token) > 512 then
    return false;
  end if;
  update public.qr_login_requests
    set status = 'approved',
      user_id = p_user_id,
      auth_code = p_auth_code,
      refresh_token = p_refresh_token,
      expires_at = now() + interval '120 seconds'
    where id = p_req_id
      and status = 'pending'
      and expires_at > now();
  return found;
end;
$function$;

revoke all on function public.qr_login_approve(uuid, uuid, text, text) from public;
grant execute on function public.qr_login_approve(uuid, uuid, text, text) to service_role;

-- 确认端点「拒绝」：只有 pending 的请求能拒；返回 false 也不区分原因。
create or replace function public.qr_login_deny(
  p_req_id uuid,
  p_user_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if p_req_id is null or p_user_id is null then
    return false;
  end if;
  update public.qr_login_requests
    set status = 'denied',
      user_id = p_user_id
    where id = p_req_id
      and status = 'pending';
  return found;
end;
$function$;

revoke all on function public.qr_login_deny(uuid, uuid) from public;
grant execute on function public.qr_login_deny(uuid, uuid) to service_role;

-- 一次兑换：授权码 + PKCE challenge 两项都对上才放行；整条 DELETE 是
-- 原子操作，并发兑换只有一行能删到、只会有一个调用方拿到 refresh_token，
-- 删完行即失效，不存在第二次兑换。
create or replace function public.qr_login_exchange(
  p_req_id uuid,
  p_auth_code text,
  p_code_challenge text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_token text;
begin
  if p_req_id is null
    or p_auth_code is null or p_auth_code !~ '^[A-Za-z0-9_-]{43}$'
    or p_code_challenge is null or p_code_challenge !~ '^[A-Za-z0-9_-]{43}$' then
    return jsonb_build_object('ok', false, 'code', 'invalid_request');
  end if;
  delete from public.qr_login_requests
    where id = p_req_id
      and status = 'approved'
      and expires_at > now()
      and auth_code = p_auth_code
      and code_challenge = p_code_challenge
    returning refresh_token into v_token;
  if v_token is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_request');
  end if;
  return jsonb_build_object('ok', true, 'refresh_token', v_token);
end;
$function$;

revoke all on function public.qr_login_exchange(uuid, text, text) from public;
grant execute on function public.qr_login_exchange(uuid, text, text) to service_role;

-- 过期清理：供以后定时任务调用，不自动跑；兑换成功与拒绝时行已删/已标态，
-- 这里只清过期的残留行，避免 refresh_token 在库里久留。
create or replace function public.purge_expired_qr_login_requests()
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_count integer;
begin
  delete from public.qr_login_requests where expires_at < now();
  get diagnostics v_count = row_count;
  return v_count;
end;
$function$;

revoke all on function public.purge_expired_qr_login_requests() from public;
grant execute on function public.purge_expired_qr_login_requests() to service_role;

commit;
