-- 游客端整改第 3 批 B 线：P3-20（record_auth_login_failure 全局 500/分钟桶可被 anon 占满）。
-- 本迁移（只进仓库，不执行生产库）：
--   原函数（20261115020000 版，生产 pg_get_functiondef 已核对一致）只有一个
--   全局分钟桶：单分钟全站失败遥测 >= 500 即静默丢弃，桶键只有分钟、无调用方
--   区分；任一 anon 循环调 RPC 即可占满桶，真实登录失败计数被压制（只影响
--   遥测，不影响登录本身——登录失败计数与登录流程无关）。
--   改为每 IP 每分钟上限 + 全局上限并行：
--     * 每 IP 每分钟 20 次（login_private.auth_login_failure_ip_rollups 新表，
--       与原 rollups 表同款：私有 schema、不对客户端开放、无 RLS、30 天清理）；
--     * 全局每分钟 500 次（原值不动）；
--     * 任一桶满即静默丢弃本次遥测（原行为：return，不报错、不阻断登录）。
--   IP 怎么拿——已核实，不是编造：PostgREST 会把请求头放进 request.headers
--   GUC，函数内 current_setting('request.headers', true) 可读；维护通行码
--   maintenance_redeem_code（20261031115849_031）就是这么拿的，且生产
--   maintenance_private.access_attempts 表里已有 1 条真实（非 0.0.0.0）IP
--   记录，证明该机制在生产 anon 可调 RPC 上真实跑通过。只信
--   cf-connecting-ip（Cloudflare 边缘改写，不可伪造），永不回落
--   X-Forwarded-For（031 已修的同款教训）。
--   遥测必须 fail-open：请求头缺失/解析失败时只跳过每 IP 桶，全局桶仍照常
--   记录——缺头不能导致失败遥测丢失（与维护兑换码 fail-closed 不同，那是鉴权）。
--   隐私：新表只存 client_ip + 分钟桶 + 计数，不存邮箱/用户名/密码/OTP/
--   user-agent，与原 rollups 表同款“聚合、不记身份”口径；30 天清理。
--   其余一字未动：method/failure_class 枚举校验、advisory 锁模式、
--   on conflict 500 封顶、授权 anon + authenticated。
-- 幂等：建表 IF NOT EXISTS、CREATE OR REPLACE，可重复执行。
-- 回滚：用 20261115020000 版 record_auth_login_failure 重建（见文件末尾注释）；
-- auth_login_failure_ip_rollups 表可保留（无害）或 drop（重跑本迁移会重建）。

begin;

create table if not exists login_private.auth_login_failure_ip_rollups (
  client_ip inet not null,
  bucket_minute timestamptz not null,
  attempts integer not null default 0 check (attempts between 0 and 20),
  primary key (client_ip, bucket_minute)
);
revoke all on table login_private.auth_login_failure_ip_rollups from public, anon, authenticated;

create or replace function public.record_auth_login_failure(
  p_method text,
  p_failure_class text
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_bucket timestamptz := pg_catalog.date_trunc('minute', pg_catalog.now());
  v_total integer;
  v_ip_total integer;
  v_ip inet;
  v_headers jsonb;
  v_ip_text text;
begin
  if p_method is null
     or p_method not in ('email', 'username', 'admin')
     or p_failure_class is null
     or p_failure_class not in (
       'invalid_credentials', 'email_not_confirmed', 'rate_limited', 'network', 'other'
     ) then
    return;
  end if;

  -- P3-20: caller IP via the PostgREST request.headers GUC, same mechanism
  -- as maintenance_redeem_code (031). Only cf-connecting-ip is trusted
  -- (rewritten by Cloudflare at the edge); never fall back to X-Forwarded-For.
  -- Telemetry fails open: a missing/unparseable header only skips the
  -- per-IP bucket; the global bucket below still records the failure.
  v_ip := null;
  begin
    v_headers := coalesce(nullif(pg_catalog.current_setting('request.headers', true), '')::jsonb, '{}'::jsonb);
    v_ip_text := nullif(pg_catalog.btrim(v_headers->>'cf-connecting-ip'), '');
    if v_ip_text is not null then
      v_ip := pg_catalog.split_part(v_ip_text, ',', 1)::inet;
    end if;
  exception when others then
    v_ip := null;
  end;

  delete from login_private.auth_login_failure_rollups
   where bucket_minute < pg_catalog.now() - interval '30 days';
  delete from login_private.auth_login_failure_ip_rollups
   where bucket_minute < pg_catalog.now() - interval '30 days';

  -- Per-IP minute bucket (20/min/IP) in parallel with the global bucket.
  -- Either bucket full => drop this telemetry row (login itself unaffected).
  if v_ip is not null then
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('auth-login-failure-ip-rollup:' || v_ip::text || ':' || v_bucket::text, 0)
    );

    select coalesce(sum(ip.attempts), 0)::integer
      into v_ip_total
      from login_private.auth_login_failure_ip_rollups ip
     where ip.client_ip = v_ip
       and ip.bucket_minute = v_bucket;

    if v_ip_total >= 20 then
      return;
    end if;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('auth-login-failure-rollup:' || v_bucket::text, 0)
  );

  select coalesce(sum(r.attempts), 0)::integer
    into v_total
    from login_private.auth_login_failure_rollups r
   where r.bucket_minute = v_bucket;

  if v_total >= 500 then
    return;
  end if;

  if v_ip is not null then
    insert into login_private.auth_login_failure_ip_rollups(client_ip, bucket_minute, attempts)
    values (v_ip, v_bucket, 1)
    on conflict (client_ip, bucket_minute)
    do update set attempts = least(login_private.auth_login_failure_ip_rollups.attempts + 1, 20);
  end if;

  insert into login_private.auth_login_failure_rollups(bucket_minute, method, failure_class, attempts)
  values (v_bucket, p_method, p_failure_class, 1)
  on conflict (bucket_minute, method, failure_class)
  do update set attempts = least(login_private.auth_login_failure_rollups.attempts + 1, 500);
end;
$function$;

revoke all on function public.record_auth_login_failure(text, text) from public;
grant execute on function public.record_auth_login_failure(text, text) to anon, authenticated;

commit;

-- 回滚用原定义（20261115020000，仅注释，不执行）：
--   create or replace function public.record_auth_login_failure(
--     p_method text,
--     p_failure_class text
--   )
--   returns void
--   language plpgsql
--   security definer
--   set search_path = ''
--   as $function$
--   declare
--     v_bucket timestamptz := pg_catalog.date_trunc('minute', pg_catalog.now());
--     v_total integer;
--   begin
--     if p_method is null
--        or p_method not in ('email', 'username', 'admin')
--        or p_failure_class is null
--        or p_failure_class not in (
--          'invalid_credentials', 'email_not_confirmed', 'rate_limited', 'network', 'other'
--        ) then
--       return;
--     end if;
--     delete from login_private.auth_login_failure_rollups
--      where bucket_minute < pg_catalog.now() - interval '30 days';
--     perform pg_catalog.pg_advisory_xact_lock(
--       pg_catalog.hashtextextended('auth-login-failure-rollup:' || v_bucket::text, 0)
--     );
--     select coalesce(sum(r.attempts), 0)::integer
--       into v_total
--       from login_private.auth_login_failure_rollups r
--      where r.bucket_minute = v_bucket;
--     if v_total >= 500 then
--       return;
--     end if;
--     insert into login_private.auth_login_failure_rollups(bucket_minute, method, failure_class, attempts)
--     values (v_bucket, p_method, p_failure_class, 1)
--     on conflict (bucket_minute, method, failure_class)
--     do update set attempts = least(login_private.auth_login_failure_rollups.attempts + 1, 500);
--   end;
--   $function$;
--   revoke all on function public.record_auth_login_failure(text, text) from public;
--   grant execute on function public.record_auth_login_failure(text, text) to anon, authenticated;
-- 另可 drop table login_private.auth_login_failure_ip_rollups;（重跑本迁移会重建）。
