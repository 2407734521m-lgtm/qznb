-- 音乐下载 App 浏览器授权码（OAuth2 授权码 + PKCE S256，路线 B：不走 Supabase Admin API）。
--
-- 流程：浏览器（已登录本站）调 Worker POST /api/dl/authorize 换一次性授权码，
-- App 拿码 + code_verifier 调 Worker POST /api/dl/authorize/exchange 换本站会话。
-- 码明文只在 Worker 内存里出现一次；库里只存 SHA-256 hex（code_hash），
-- refresh_token 明文只在 Worker 内存里出现，库里只存 AES-GCM 密文（密钥在 Worker 端）。
--
-- pgcrypto 已在迁移 20261031075937_022 中启用（create extension if not exists
-- pgcrypto with schema extensions），这里再声明一次以保证本迁移可独立重放；
-- challenge 校验用 extensions.digest + encode + translate（base64 → base64url 去垫）。
--
-- 回滚：drop table public.app_auth_codes cascade;（删表即删其索引）
--       drop function public.app_auth_issue(...); drop function public.app_auth_exchange(...);
--       不影响任何已有数据；已发出的授权码随表一起失效（有效期本就只有 10 分钟）。
-- RLS：启用，不建任何 permissive policy，客户端直访默认拒绝；
--       只有 Worker 持 service_role 经 PostgREST 调两个 SECURITY DEFINER 函数读写。

begin;

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.app_auth_codes (
  id uuid primary key default gen_random_uuid(),
  code_hash text not null unique,
  user_id uuid not null references auth.users (id) on delete cascade,
  code_challenge text not null,
  redirect_uri text not null,
  client_id text not null default 'musicdl',
  state text not null,
  scope text not null default 'musicdl:read',
  enc_refresh_token text,
  enc_refresh_iv text,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists app_auth_codes_expires_at_idx
  on public.app_auth_codes (expires_at);

alter table public.app_auth_codes enable row level security;

-- 默认拒绝客户端直访；只有 service_role（Worker）经函数读写。
revoke all on table public.app_auth_codes from public, anon, authenticated;
grant all on table public.app_auth_codes to service_role;

-- 发码：只认白名单 redirect_uri 与 client_id 'musicdl'；长度逐项校验。
create or replace function public.app_auth_issue(
  p_user_id uuid,
  p_code_hash text,
  p_code_challenge text,
  p_redirect_uri text,
  p_client_id text,
  p_state text,
  p_scope text,
  p_enc_refresh_token text,
  p_enc_refresh_iv text,
  p_expires_at timestamptz
) returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if p_user_id is null
     or p_code_hash is null or p_code_hash !~ '^[0-9a-f]{64}$'
     or p_code_challenge is null or p_code_challenge !~ '^[A-Za-z0-9_-]{43}$'
     or p_redirect_uri is null or p_redirect_uri <> 'pw.qianzhi.musicdl://auth/callback'
     or p_client_id is null or p_client_id <> 'musicdl'
     or p_state is null or pg_catalog.char_length(p_state) not between 1 and 128
     or p_enc_refresh_token is null or p_enc_refresh_token = ''
     or pg_catalog.char_length(p_enc_refresh_token) > 8192
     or p_enc_refresh_iv is null or p_enc_refresh_iv = ''
     or pg_catalog.char_length(p_enc_refresh_iv) > 512
     or p_expires_at is null or p_expires_at <= pg_catalog.now()
     or p_expires_at > pg_catalog.now() + interval '1 hour'
     or not exists (select 1 from auth.users u where u.id = p_user_id) then
    raise exception 'invalid app auth code payload' using errcode = '22023';
  end if;

  insert into public.app_auth_codes (
    code_hash, user_id, code_challenge, redirect_uri, client_id, state,
    scope, enc_refresh_token, enc_refresh_iv, expires_at
  ) values (
    p_code_hash, p_user_id, p_code_challenge, p_redirect_uri, p_client_id, p_state,
    coalesce(nullif(p_scope, ''), 'musicdl:read'),
    p_enc_refresh_token, p_enc_refresh_iv, p_expires_at
  );
end;
$function$;

-- 换码：行级锁取行；未用、未过期、redirect_uri/client_id 一致、
-- code_challenge = BASE64URL(SHA256(code_verifier)) 全过才成功。
-- 任一失败返回空行集（不区分原因，防枚举）；成功则原子性置 used_at 并把
-- 密文置 NULL（一次性的码换完即焚），同时返回旧密文与 user_id。
create or replace function public.app_auth_exchange(
  p_code_hash text,
  p_code_verifier text,
  p_redirect_uri text,
  p_client_id text
) returns table (
  user_id uuid,
  enc_refresh_token text,
  enc_refresh_iv text
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_row public.app_auth_codes%rowtype;
  v_challenge text;
begin
  if p_code_hash is null or p_code_hash !~ '^[0-9a-f]{64}$'
     or p_code_verifier is null or p_code_verifier !~ '^[A-Za-z0-9_-]{43,128}$'
     or p_redirect_uri is null or p_client_id is null then
    return;
  end if;

  select * into v_row
  from public.app_auth_codes
  where code_hash = p_code_hash
  for update;

  if not found then
    return;
  end if;

  -- S256：SHA-256 → base64 → +/ 换 -_、去 = 垫（与 RFC 7636 附录 B 一致）。
  v_challenge := pg_catalog.rtrim(
    pg_catalog.translate(
      pg_catalog.encode(
        extensions.digest(pg_catalog.convert_to(p_code_verifier, 'UTF8'), 'sha256'),
        'base64'
      ),
      '+/', '-_'
    ),
    '='
  );

  if v_row.used_at is not null
     or v_row.expires_at <= pg_catalog.now()
     or v_row.redirect_uri <> p_redirect_uri
     or v_row.client_id <> p_client_id
     or v_row.code_challenge <> v_challenge then
    return;
  end if;

  update public.app_auth_codes
  set used_at = pg_catalog.now(),
      enc_refresh_token = null,
      enc_refresh_iv = null
  where id = v_row.id;

  user_id := v_row.user_id;
  enc_refresh_token := v_row.enc_refresh_token;
  enc_refresh_iv := v_row.enc_refresh_iv;
  return next;
  return;
end;
$function$;

-- 只给 Worker（service_role）调；anon/authenticated 一律不授执行权。
revoke all on function public.app_auth_issue(uuid, text, text, text, text, text, text, text, text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.app_auth_issue(uuid, text, text, text, text, text, text, text, text, timestamptz)
  to service_role;

revoke all on function public.app_auth_exchange(text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.app_auth_exchange(text, text, text, text)
  to service_role;

commit;
