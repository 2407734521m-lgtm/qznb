-- 游客端整改第 2 批 D 线：P2-19 submit_maintenance_subscription 任意邮箱重激活 + 状态泄露。
-- 本迁移（只进仓库，不执行生产库）：
--   1. 已确认且未退订的行：直接回统一成功 {ok:true}，不动任何状态、不轮换
--      token、不区分 already——攻击者再也清不掉受害邮箱的确认态，返回值也不
--      再能枚举“某邮箱是否已订阅”。
--   2. 重新激活仅当行已退订或未确认：轮换 token、清退订标记；confirmed_at
--      保持 NULL，须点邮件里的确认链接才生效，本函数绝不直接写 confirmed_at。
--      （未确认行旧版直接回 already:true 且不补发确认邮件，用户会卡住；
--      新版同样走补发路径。）
--   3. 其余一字未动：邮箱格式校验、24 小时内最多 5 封确认邮件、同一邮箱
--      10 分钟内只发一次、FOUND 第一时间存变量的 2026-12-20 修复、
--      新邮箱 insert、错误返回 {ok:false, error:...}。
--   4. 行状态契约不变：重激活/新登记仍是“token 已轮换、confirmed_at 为 NULL”，
--      maintenance-subscribe Edge Function 按行状态发确认邮件的流程不受影响。
--      但返回值去掉了 already / reactivated 两个键：App.tsx 维护页读
--      payload.already 决定文案，缺键时走通用成功文案（仍显示“已登记，请去
--      邮箱点确认链接”）；部署前须确认 maintenance-subscribe Edge Function
--      （源码不在本仓库）不是按这两个键决定是否发确认邮件。
-- 回滚：用 20261219141656 原版重建（见文件末尾注释）。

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

  -- P2-19：已确认且未退订——统一成功，什么都不动（不轮换 token，
  -- 不清 confirmed_at，返回值不区分订阅状态）。
  if v_found and v_row.confirmed_at is not null and v_row.unsubscribed_at is null then
    return jsonb_build_object('ok', true);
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
    -- 仅已退订或未确认的行走到这里：轮换 token、清退订标记；
    -- confirmed_at 保持 NULL，须经邮件确认链接生效，本函数绝不直接确认。
    update public.maintenance_notify_emails
       set token = pg_catalog.gen_random_uuid()::text,
           confirmed_at = null,
           unsubscribed_at = null,
           created_at = pg_catalog.now()
     where id = v_row.id;
    return jsonb_build_object('ok', true);
  end if;

  insert into public.maintenance_notify_emails (email, token)
  values (v_email, pg_catalog.gen_random_uuid()::text);

  return jsonb_build_object('ok', true);
end;
$function$;

revoke all on function public.submit_maintenance_subscription(text) from public;
grant execute on function public.submit_maintenance_subscription(text) to anon, authenticated;

-- 回滚用原定义（20261219141656，仅注释，不执行）：
--   差别仅两处：① 已存在未退订行回 {ok:true, already:true}（不论是否已确认，
--   且不补发确认邮件）；② 重激活分支回 {ok:true, reactivated:true}。
--   其余行（格式校验、FOUND 修复、24h/5 封与 10 分钟限流、token 轮换与
--   confirmed_at=null 的 update、新邮箱 insert）与本版完全相同。
--   重建时把上面两个 return 改回原值即可；授权行不变。
