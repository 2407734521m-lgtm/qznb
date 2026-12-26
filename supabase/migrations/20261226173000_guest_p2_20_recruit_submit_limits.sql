-- 游客端整改第 2 批 D 线：P2-20 招聘提交无上限（进度查询部分已另解，见下）。
-- 背景（2026-12-26 核对，见 d-report.md）：
--   * 进度查询的“邮箱 + 一次性查询码”方案已经实现，无需再做：
--     20261129090000 把 recruit_my_applications 与 submit_recruit_application
--     收回为仅 service_role 可调，前端改走 recruit-progress Edge Function
--     （邮箱验证码 10 分钟有效、最多 5 次尝试、发码有每邮箱计数上限，
--     查不到也不透露邮箱是否存在申请）；JobStatus 页给已验证的本人展示
--     面试时间与说明，是 20261128170000 批 1  deliberately 做出的功能，
--     不是泄露——故本次不剥离 admin_note / interview_at / interview_note
--     字段，剥了会把已验证本人的面试通知功能砍掉。
--   * 剩余缺口只有提交端：submit_recruit_application 无提交上限。
--     提交现走 recruit-apply Edge Function（QQ 头像真实性校验是一道摩擦），
--     但 RPC 层仍无上界。
-- 本迁移（只进仓库，不执行生产库）：在原函数里、重复投递检查之后、insert
-- 之前加两道每日上限——同一邮箱每日最多 5 次提交（跨职位计）、全站每日
-- 最多 500 次；超限 raise exception '今日提交次数过多，请明天再试。'
-- （recruit-apply 原样透传 reason，前端直接显示这句中文；其余报错与
-- 校验一字未动）。两道上限都按 recruit_applications 表的 created_at 计，
-- 含头像校验不通过时 Edge Function 直接 insert 的自动驳回行。
-- 明确做不到的：函数内无法做“每 IP 每日上限”——PostgREST RPC 拿不到调用方
-- IP；逐 IP 上限须在 recruit-apply Edge Function 层做。
-- 回滚：用 20261128140000 原版重建（去掉本迁移加的两段计数检查即可，
-- 见文件末尾注释）；授权行不变（仍仅 service_role，20261129090000 版）。

create or replace function public.submit_recruit_application(
  p_position_id bigint, p_name text, p_qq_email text,
  p_phone text default '', p_intro text default '', p_experience text default ''
) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_quota integer;
  v_is_open boolean;
  v_approved bigint;
  v_id bigint;
  v_today_email bigint;
  v_today_total bigint;
begin
  if p_position_id is null then raise exception 'bad position'; end if;
  p_name := btrim(coalesce(p_name, ''));
  p_qq_email := lower(btrim(coalesce(p_qq_email, '')));
  p_phone := btrim(coalesce(p_phone, ''));
  p_intro := btrim(coalesce(p_intro, ''));
  p_experience := btrim(coalesce(p_experience, ''));
  if p_name = '' or length(p_name) > 20 then raise exception 'bad name'; end if;
  if p_qq_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or length(p_qq_email) > 254 then raise exception 'bad email'; end if;
  if length(p_phone) > 20 then raise exception 'bad phone'; end if;
  if length(p_intro) > 2000 or length(p_experience) > 2000 then raise exception 'bad text'; end if;
  select quota, is_open into v_quota, v_is_open
  from public.recruit_positions where id = p_position_id;
  if not found or not v_is_open then raise exception 'position closed'; end if;
  select count(*) into v_approved
  from public.recruit_applications
  where position_id = p_position_id and status = 'approved';
  if v_approved >= v_quota then raise exception 'position full'; end if;
  if exists (
    select 1 from public.recruit_applications
    where position_id = p_position_id and qq_email = p_qq_email and status in ('pending', 'approved')
  ) then raise exception 'already applied'; end if;

  -- P2-20：每日提交上限（同一邮箱 5 次 / 全站 500 次）。注意放在重复投递
  -- 检查之后：'already applied' 的报错与文案保持原样，不被限流报错盖住。
  select count(*) into v_today_email
  from public.recruit_applications
  where qq_email = p_qq_email
    and created_at >= pg_catalog.date_trunc('day', pg_catalog.now());
  if v_today_email >= 5 then raise exception '今日提交次数过多，请明天再试。'; end if;

  select count(*) into v_today_total
  from public.recruit_applications
  where created_at >= pg_catalog.date_trunc('day', pg_catalog.now());
  if v_today_total >= 500 then raise exception '今日提交次数过多，请明天再试。'; end if;

  insert into public.recruit_applications(position_id, name, qq_email, phone, intro, experience)
  values (p_position_id, p_name, p_qq_email, p_phone, p_intro, p_experience)
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.submit_recruit_application(bigint, text, text, text, text, text) from public;
grant execute on function public.submit_recruit_application(bigint, text, text, text, text, text) to service_role;

-- 回滚用原定义（20261128140000，仅注释，不执行）：与本版完全相同，
-- 只是没有 v_today_email / v_today_total 两个变量与上面“P2-20”标记的两段
-- 计数检查；授权行与本版相同（仅 service_role，20261129090000 版）。
