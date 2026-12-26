-- 游客端整改第 2 批 D 线：P2-18 log_app_click 匿名无限写入 + 自由文本无长度校验。
-- 本迁移（只进仓库，不执行生产库）：
--   1. 四个自由文本字段加 char_length 上限：source ≤200、client_platform ≤200、
--      device_label ≤200、user_agent ≤500；超限 raise exception（与原有
--      'bad app' / 'bad event' 同款报错风格；前端埋点失败静默，不影响原功能）。
--   2. 全局分钟桶：每分钟最多 300 次写入，超限静默返回 NULL 不入库
--      （record_auth_login_failure 的 advisory 锁 + 全局桶模式；埋点丢失可接受）。
--   3. 桶表 app_private.app_click_rollups 不对客户端开放、无 RLS——同
--      login_private.auth_login_failure_rollups 前例。
-- 明确做不到的：函数内无法做“每 IP 每分钟上限”——PostgREST RPC 拿不到调用方
-- IP；逐 IP 限流须在 Edge Function / 网关层做。全局桶只给存储滥用一个上界。
-- 其余语义一字未动：app/event 枚举、profile_id 取 auth.uid()、授权
-- anon + authenticated、管理员读函数不动。
-- 回滚：用 20261122160000 原版 log_app_click 重建（见文件末尾注释）；
-- app_private 桶表可保留（无害）或 drop（重跑本迁移会重建）。

begin;

create schema if not exists app_private;

create table if not exists app_private.app_click_rollups (
  bucket_minute timestamptz not null,
  attempts integer not null default 0 check (attempts >= 0),
  primary key (bucket_minute)
);
revoke all on table app_private.app_click_rollups from public, anon, authenticated;

create or replace function public.log_app_click(
  p_app text, p_event text, p_source text default '',
  p_app_version_name text default null, p_app_version_code integer default null,
  p_client_platform text default '', p_device_label text default '', p_user_agent text default ''
) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_id bigint;
  v_bucket timestamptz := pg_catalog.date_trunc('minute', pg_catalog.now());
  v_total integer;
begin
  -- P2-18：自由文本字段长度上限（超长直接拒绝，不截断入库——截断会静默改写埋点原值）。
  if pg_catalog.char_length(coalesce(p_source, '')) > 200 then
    raise exception 'bad source';
  end if;
  if pg_catalog.char_length(coalesce(p_client_platform, '')) > 200 then
    raise exception 'bad client_platform';
  end if;
  if pg_catalog.char_length(coalesce(p_device_label, '')) > 200 then
    raise exception 'bad device_label';
  end if;
  if pg_catalog.char_length(coalesce(p_user_agent, '')) > 500 then
    raise exception 'bad user_agent';
  end if;
  if p_app not in ('main', 'admin', 'musicdl', 'radio', 'realworld', 'music', 'signature') then
    raise exception 'bad app';
  end if;
  if p_event not in ('entry_click', 'download_click', 'update_prompt_shown', 'update_click', 'update_ignored', 'copy_link', 'qr_view') then
    raise exception 'bad event';
  end if;

  -- 全局分钟桶：每分钟最多 300 次写入，超限静默丢弃（埋点丢失可接受）。
  delete from app_private.app_click_rollups
   where bucket_minute < pg_catalog.now() - interval '30 days';

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('app-click-rollup:' || v_bucket::text, 0));

  select coalesce(sum(attempts), 0)::integer
    into v_total
    from app_private.app_click_rollups
   where bucket_minute = v_bucket;

  if v_total >= 300 then
    return null;
  end if;

  insert into app_private.app_click_rollups(bucket_minute, attempts)
  values (v_bucket, 1)
  on conflict (bucket_minute)
  do update set attempts = app_private.app_click_rollups.attempts + 1;

  insert into public.app_click_events(app, event, source, app_version_name, app_version_code, client_platform, device_label, user_agent, profile_id)
  values (p_app, p_event, nullif(p_source, ''), nullif(p_app_version_name, ''), p_app_version_code,
    coalesce(p_client_platform, ''), coalesce(p_device_label, ''), coalesce(p_user_agent, ''), auth.uid())
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.log_app_click(text, text, text, text, integer, text, text, text) from public;
grant execute on function public.log_app_click(text, text, text, text, integer, text, text, text) to anon, authenticated;

commit;

-- 回滚用原定义（20261122160000，仅注释，不执行）：
--   create or replace function public.log_app_click(
--     p_app text, p_event text, p_source text default '',
--     p_app_version_name text default null, p_app_version_code integer default null,
--     p_client_platform text default '', p_device_label text default '', p_user_agent text default ''
--   ) returns bigint
--   language plpgsql security definer set search_path = '' as $$
--   declare v_id bigint;
--   begin
--     if p_app not in ('main', 'admin', 'musicdl', 'radio', 'realworld', 'music', 'signature') then
--       raise exception 'bad app';
--     end if;
--     if p_event not in ('entry_click', 'download_click', 'update_prompt_shown', 'update_click', 'update_ignored', 'copy_link', 'qr_view') then
--       raise exception 'bad event';
--     end if;
--     insert into public.app_click_events(app, event, source, app_version_name, app_version_code, client_platform, device_label, user_agent, profile_id)
--     values (p_app, p_event, nullif(p_source, ''), nullif(p_app_version_name, ''), p_app_version_code,
--       coalesce(p_client_platform, ''), coalesce(p_device_label, ''), coalesce(p_user_agent, ''), auth.uid())
--     returning id into v_id;
--     return v_id;
--   end $$;
--   revoke all on function public.log_app_click(text, text, text, text, integer, text, text, text) from public;
--   grant execute on function public.log_app_click(text, text, text, text, integer, text, text, text) to anon, authenticated;
-- 另可 drop table app_private.app_click_rollups;（重跑本迁移会重建）。
