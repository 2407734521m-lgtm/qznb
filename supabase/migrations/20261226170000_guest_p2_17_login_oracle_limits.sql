-- 游客端整改第 2 批 D 线：P2-17 resolve_login_email + username_available 预言机限流。
-- 背景（2026-12-26 核对，见 d-report.md）：
--   * resolve_login_email 的 anon/authenticated 授权早在 20261031104452
--     （026 安全迁移）就已收回，其后没有任何迁移重授；前端登录也不再直调它，
--     而是走 username-login Edge Function（服务端解析 + 每标识 15 分钟 8 次
--     + 800–900ms 随机失败延迟）。PHASE1 的“anon 可调”是对 004/005 旧授权的
--     描述，代码现状已不是这样；生产 proacl 仍待只读核对确认无漂移。
--   * username_available 仍授 anon，且前端全站没有任何调用（注册走 signUp，
--     用户名唯一由 citext unique 约束保证）；它仍是可直接枚举的预言机。
-- 本迁移（只进仓库，不执行生产库）：
--   1. username_available 改 plpgsql：每查询名每分钟 20 次、全站每分钟 300 次，
--      超限返回 false（与“已被占用”不可区分）；原“用户名存在性”语义一字未动。
--   2. resolve_login_email 改 plpgsql：同款桶限流（每标识每分钟 10 次、全站
--      每分钟 120 次），超限返回 NULL（与“无此用户/歧义”不可区分）；原
--      大小写不敏感 + 多人同名回 NULL 的语义一字未动；search_path 由 'public'
--      收紧为 ''（SECURITY DEFINER 按仓库规矩 schema-qualify 引用）。
--   3. 防御性重申 revoke：即使生产 proacl 曾漂移也被拉回（CREATE OR REPLACE
--      本身不改授权，所以必须显式 revoke）。
--   4. 失败延迟不在函数内做 pg_sleep（占着连接睡会放大 DoS 面）；延迟由
--      username-login Edge Function 的随机失败延迟承担。
-- 限流桶：login_private.login_oracle_rollups（分钟桶 + sha256 标识哈希，
-- 不存任何明文标识；桶表不对客户端开放、无 RLS——同
-- login_private.auth_login_failure_rollups 前例）。
-- 注意：桶按“查询内容哈希”分，不按 IP 分——PostgREST RPC 拿不到调用方 IP；
-- 逐 IP 限流须在 Edge Function / 网关层做，本函数只给全站一个可审计的上界。
-- 回滚：用文件末尾注释里的两段原定义重建（username_available 取 001_init.sql，
-- resolve_login_email 取 20261206004000），再 drop table
-- login_private.login_oracle_rollups（重跑本迁移会重建；留着也无害）。

begin;

create schema if not exists login_private;

create table if not exists login_private.login_oracle_rollups (
  bucket_minute timestamptz not null,
  kind text not null check (kind in ('username_available', 'resolve_login_email')),
  key_hash text not null check (key_hash ~ '^[0-9a-f]{64}$'),
  attempts integer not null default 0 check (attempts >= 0),
  primary key (bucket_minute, kind, key_hash)
);
revoke all on table login_private.login_oracle_rollups from public, anon, authenticated;

-- 通用分钟桶：每标识上限 + 全局上限并行（record_auth_login_failure 的
-- advisory 锁 + 全局桶模式）。返回 true = 本次调用未超限且已计数。
create or replace function login_private.consume_login_oracle_attempt(
  p_kind text, p_key_hash text, p_per_key_limit integer, p_global_limit integer
) returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_bucket timestamptz := pg_catalog.date_trunc('minute', pg_catalog.now());
  v_key_attempts integer;
  v_global_attempts integer;
begin
  if p_kind not in ('username_available', 'resolve_login_email')
     or p_key_hash is null or p_key_hash !~ '^[0-9a-f]{64}$'
     or p_per_key_limit is null or p_per_key_limit < 1
     or p_global_limit is null or p_global_limit < 1 then
    return false;
  end if;

  -- 只留 30 天桶，避免无限增长（同 record_auth_login_failure）。
  delete from login_private.login_oracle_rollups
   where bucket_minute < pg_catalog.now() - interval '30 days';

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('login-oracle:' || p_kind || ':' || v_bucket::text, 0));

  select coalesce(sum(attempts), 0)::integer
    into v_global_attempts
    from login_private.login_oracle_rollups
   where bucket_minute = v_bucket and kind = p_kind;

  if v_global_attempts >= p_global_limit then
    return false;
  end if;

  insert into login_private.login_oracle_rollups(bucket_minute, kind, key_hash, attempts)
  values (v_bucket, p_kind, p_key_hash, 1)
  on conflict (bucket_minute, kind, key_hash)
  do update set attempts = login_private.login_oracle_rollups.attempts + 1
  returning attempts into v_key_attempts;

  return v_key_attempts <= p_per_key_limit;
end;
$function$;
revoke all on function login_private.consume_login_oracle_attempt(text, text, integer, integer)
  from public, anon, authenticated;

create or replace function public.username_available(u text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_key text := pg_catalog.btrim(coalesce(u, ''));
  v_hash text;
begin
  if v_key = '' then
    return false;
  end if;
  -- profiles.username 是 citext：比较本身不区分大小写；桶键同样归一化，
  -- 大小写变体共用一个每标识桶。
  v_hash := pg_catalog.encode(
    pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.lower(v_key), 'UTF8')), 'hex');
  if not login_private.consume_login_oracle_attempt('username_available', v_hash, 20, 300) then
    return false;
  end if;
  return not exists (select 1 from public.profiles where username = u);
end;
$function$;
revoke all on function public.username_available(text) from public;
grant execute on function public.username_available(text) to anon, authenticated;

create or replace function public.resolve_login_email(ident text)
returns text
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_key text := pg_catalog.btrim(coalesce(ident, ''));
  v_hash text;
  v_email text;
begin
  if v_key = '' then
    return null;
  end if;
  v_hash := pg_catalog.encode(
    pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.lower(v_key), 'UTF8')), 'hex');
  if not login_private.consume_login_oracle_attempt('resolve_login_email', v_hash, 10, 120) then
    return null;
  end if;
  -- 原 20261206004000 语义：大小写不敏感；多人同名回 NULL，不猜账号。
  with matched as (
    select distinct p.id as profile_id, e.email
    from public.profiles p
    join public.profile_emails e on e.profile_id = p.id
    where pg_catalog.lower(p.username::text) = pg_catalog.lower(v_key)
  )
  select case when count(*) = 1 then min(email) else null end
    into v_email
    from matched;
  return v_email;
end;
$function$;
-- 026 已收回浏览器授权；此处再断言一次，防生产 proacl 漂移。
revoke all on function public.resolve_login_email(text) from public, anon, authenticated;

commit;

-- 回滚用原定义（仅注释，不执行）：
-- username_available（001_init.sql）：
--   create or replace function public.username_available(u text) returns boolean
--   language sql stable security definer set search_path = public as $$
--     select not exists (select 1 from profiles where username = u) $$;
--   revoke execute on function public.username_available from public, anon, authenticated;
--   grant execute on function public.username_available to anon, authenticated;
-- resolve_login_email（20261206004000）：
--   create or replace function public.resolve_login_email(ident text)
--    returns text language sql stable security definer set search_path to 'public'
--   as $function$
--     with matched as (
--       select distinct p.id as profile_id, e.email
--       from public.profiles p
--       join public.profile_emails e on e.profile_id = p.id
--       where ident is not null
--         and pg_catalog.lower(p.username::text) = pg_catalog.lower(pg_catalog.btrim(ident))
--     )
--     select case when count(*) = 1 then min(email) else null end
--     from matched;
--   $function$;
--   revoke all on function public.resolve_login_email(text) from public, anon, authenticated;
-- 另可 drop function login_private.consume_login_oracle_attempt(text, text, integer, integer);
-- 与 drop table login_private.login_oracle_rollups;（重跑本迁移会重建）。
