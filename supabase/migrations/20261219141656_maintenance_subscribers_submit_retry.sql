-- 补档（审计第 9 批，2026-12-20）：生产已应用迁移 maintenance_subscribers_submit_retry
-- （version 20261219141656，应用时间 2026-12-19 14:16 UTC）的仓库记录。
-- 原始 SQL 未提交进仓库，不可考；本文件按生产库 2026-12-20 的现行函数定义重建
-- （CREATE OR REPLACE，幂等）。
-- 函数名沿用历史叫法，实际操作的表是 public.maintenance_notify_emails（生产库
-- 并无 maintenance_subscribers 表）。本次迁移引入的逻辑：24 小时内最多 5 次确认
-- 邮件、同一邮箱 10 分钟内只发一次；已登记邮箱再次提交走“重新激活”路径。
-- 注意：函数体内 `v_found := found;` 这一行是 2026-12-20 09:57 的直接修复（PL/pgSQL
-- 的 FOUND 被中间 COUNT 聚合冲掉的 bug，修后用户邮箱 2407734521@qq.com 登记成功），
-- 当时未走迁移；本文件含该行，目的是与生产现状一致，行文见审计记录。
-- 执行权限（生产实测 proacl）：anon 与 authenticated 可执行（维护登记页游客可用）。
-- 本文件只补仓库记录，绝不在已应用的生产库上重跑。

create or replace function public.submit_maintenance_subscription(p_email text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_row public.maintenance_notify_emails%rowtype;
  v_found boolean := false;
  v_count bigint;
  v_last timestamptz;
begin
  if v_email = '' or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    return jsonb_build_object('ok', false, 'error', '邮箱格式不正确');
  end if;

  select * into v_row
    from public.maintenance_notify_emails
   where email = v_email
   order by id
   limit 1;
  v_found := found;

  if v_found and v_row.unsubscribed_at is null then
    return jsonb_build_object('ok', true, 'already', true);
  end if;

  select count(*), max(l.created_at)
    into v_count, v_last
    from public.maintenance_notification_logs l
   where l.subscriber_email = v_email
     and l.kind = 'confirm'
     and l.created_at >= pg_catalog.now() - interval '24 hours';

  if v_count >= 5
     or (v_last is not null and v_last >= pg_catalog.now() - interval '10 minutes') then
    return jsonb_build_object('ok', false, 'error', '请求太频繁，请稍后再试');
  end if;

  if v_found then
    update public.maintenance_notify_emails
       set token = pg_catalog.gen_random_uuid()::text,
           confirmed_at = null,
           unsubscribed_at = null,
           created_at = pg_catalog.now()
     where id = v_row.id;
    return jsonb_build_object('ok', true, 'reactivated', true);
  end if;

  insert into public.maintenance_notify_emails (email, token)
  values (v_email, pg_catalog.gen_random_uuid()::text);

  return jsonb_build_object('ok', true);
end;
$function$;

revoke all on function public.submit_maintenance_subscription(text) from public;
grant execute on function public.submit_maintenance_subscription(text) to anon, authenticated;
