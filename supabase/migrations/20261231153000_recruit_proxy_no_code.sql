-- 代填（为别人聘请）不用验证码：候选人 QQ 邮箱改为选填。
-- recruit_applications.qq_email 放宽为可空；无邮箱的代填申请以 NULL 落库，
-- 不用空串占位。submit_recruit_application 接受空邮箱：空串归一为 NULL，
-- 跳过邮箱格式校验；重复投递与每日同一邮箱上限对 NULL 不生效
-- （NULL 永远不等于任何值），全站每日 500 次上限仍生效。
-- 自己应聘仍走 recruit-apply 的验码，不受影响。

alter table public.recruit_applications alter column qq_email drop not null;

drop function if exists public.submit_recruit_application(bigint, text, text, text, text, text, text);

create or replace function public.submit_recruit_application(
  p_position_id bigint, p_name text, p_qq_email text,
  p_phone text default '', p_intro text default '', p_experience text default '',
  p_photo_path text default ''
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
  p_photo_path := btrim(coalesce(p_photo_path, ''));
  if p_name = '' or length(p_name) > 20 then raise exception 'bad name'; end if;
  -- 候选人邮箱可空（仅代填无邮箱时）：空串归一为 NULL，跳过格式校验；
  -- 重复投递与每日同一邮箱上限对 NULL 不生效（NULL 永远不等于任何值）。
  if p_qq_email = '' then p_qq_email := null; end if;
  if p_qq_email is not null and (p_qq_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or length(p_qq_email) > 254) then raise exception 'bad email'; end if;
  if length(p_phone) > 20 then raise exception 'bad phone'; end if;
  if length(p_intro) > 2000 or length(p_experience) > 2000 then raise exception 'bad text'; end if;
  -- 照片路径只接受 recruit-apply 函数写入的 avatars 桶内路径，不接受外链与任意路径。
  if p_photo_path <> '' and (length(p_photo_path) > 500 or p_photo_path !~ '^recruit/[0-9a-f-]{36}/[0-9a-f-]{36}(_128)?\.(jpg|png|webp)$') then raise exception 'bad photo path'; end if;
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

  insert into public.recruit_applications(position_id, name, qq_email, phone, intro, experience, photo_path)
  values (p_position_id, p_name, p_qq_email, p_phone, p_intro, p_experience, p_photo_path)
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.submit_recruit_application(bigint, text, text, text, text, text, text) from public;
grant execute on function public.submit_recruit_application(bigint, text, text, text, text, text, text) to service_role;
