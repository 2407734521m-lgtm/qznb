-- 20261231023000_recruit_photo_avatar.sql
-- 入职照片当头像：申请表上可自愿传一张照片，审核通过后设为头像。
--
-- 口径（与 QQ 头像校验的关系）：
--   照片只是补充，QQ 头像校验照旧。QQ 头像校验是用来验证 QQ 邮箱真实
--   （没换过头像大概率是假号，直接拒绝）；上传的照片证明不了 QQ 号真实，
--   所以没 QQ 头像的申请即使传了照片，仍按原规则自动拒绝。照片只在
--   “QQ 头像校验通过 + 审核通过”之后才产生作用。
-- 流程：
--   1) 申请人（匿名）在申请表上自愿传照片，随申请一起以 multipart 发给
--      recruit-apply Edge Function；服务端验魔数与大小后存入 avatars 桶
--      recruit/<uuid>/… 路径（匿名直传 Storage 会被策略拦，必须走函数）。
--   2) submit_recruit_application 存 photo_path；admin_list 与
--      recruit_my_applications 一并返回，供后台与本人进度页读取。
--   3) 审核通过时 sync_recruit_photo_avatar 按 qq_email 找站内账号，只在
--      该账号还没头像（avatar_path 为空）时把照片设为头像；已有头像不覆盖，
--      没站内账号时什么都不做（照片仍留在申请记录里，管理员可在后台看到）。
-- 名额口径不动（仍是 已通过申请数 + holder_names 人数）。
-- 回滚：drop column photo_path；用各函数在本次迁移之前的版本重建
--   （submit 用 20261226173000 版；admin_review 单条与批量用
--   20261213190000 版；admin_list 与 recruit_my_applications 用
--   20261128170000 版，recruit_my_applications 授权保持仅 service_role）；
--   再 drop function public.sync_recruit_photo_avatar(bigint)。
-- 注意：本迁移只进仓库，不直接执行生产库。

begin;

alter table public.recruit_applications
  add column if not exists photo_path text not null default '';

-- ---------- 提交：收 photo_path（仅 service_role 可调，申请人走 recruit-apply） ----------
drop function if exists public.submit_recruit_application(bigint, text, text, text, text, text);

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
  if p_qq_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or length(p_qq_email) > 254 then raise exception 'bad email'; end if;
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

-- ---------- 入职照片同步为头像（仅供审核函数内部调用，不对外授权） ----------
-- 已通过的申请：按 qq_email 找到站内账号，只在该账号还没头像时把照片设为头像。
-- 已有头像不覆盖；没站内账号、没照片、未通过时返回 false，什么都不做。
create or replace function public.sync_recruit_photo_avatar(p_application_id bigint)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_photo text;
  v_email text;
  v_status text;
  v_user_id uuid;
begin
  select a.photo_path, a.qq_email, a.status into v_photo, v_email, v_status
  from public.recruit_applications a where a.id = p_application_id;
  if not found then return false; end if;
  if v_status <> 'approved' then return false; end if;
  if coalesce(v_photo, '') = '' then return false; end if;
  select u.id into v_user_id
  from auth.users u where lower(u.email) = lower(v_email)
  limit 1;
  if v_user_id is null then return false; end if;
  update public.profiles p
  set avatar_path = v_photo
  where p.id = v_user_id and (p.avatar_path is null or p.avatar_path = '');
  return found;
end $$;
revoke all on function public.sync_recruit_photo_avatar(bigint) from public;
-- 注意：不对 anon / authenticated 授权。SECURITY DEFINER 的审核函数在内部调用时
-- 以 postgres 身份执行，不受该授权限制；客户端直接调会报权限不足。

-- ---------- 审核通过（单条）：通过后同步照片为头像 ----------
create or replace function public.admin_review_recruit_application(
  p_id bigint, p_status text, p_note text default '',
  p_interview_at timestamptz default null, p_interview_note text default ''
)
returns table(id bigint, position_id bigint, position_title text, name text, qq_email text, status text)
language plpgsql security definer set search_path = '' as $$
declare
  v_position_id bigint;
  v_name text;
  v_email text;
  v_current text;
  v_quota integer;
  v_approved bigint;
  v_holders integer;
begin
  if coalesce(public.my_role(), '') <> 'super_admin' then raise exception 'forbidden'; end if;
  if p_status not in ('approved', 'rejected') then raise exception 'bad status'; end if;
  if length(coalesce(p_note, '')) > 500 then raise exception 'bad note'; end if;
  if length(coalesce(p_interview_note, '')) > 500 then raise exception 'bad note'; end if;
  select a.position_id, a.name, a.qq_email, a.status
  into v_position_id, v_name, v_email, v_current
  from public.recruit_applications a where a.id = p_id for update;
  if not found then raise exception 'application not found'; end if;
  if v_current <> 'pending' then raise exception 'already reviewed'; end if;
  if p_status = 'approved' then
    -- 注意：本函数 RETURNS TABLE 里有 id / status 输出列，与表列同名，
    -- 下面所有列引用必须加表别名限定，否则 PL/pgSQL 报 42702 歧义。
    select p.quota, coalesce(array_length(p.holder_names, 1), 0)
      into v_quota, v_holders
    from public.recruit_positions p where p.id = v_position_id for update;
    if not found then raise exception 'position not found'; end if;
    select count(*) into v_approved
    from public.recruit_applications a
    where a.position_id = v_position_id and a.status = 'approved';
    if v_approved + v_holders >= v_quota then raise exception 'position full'; end if;
  end if;
  update public.recruit_applications a
  set status = p_status, admin_note = btrim(coalesce(p_note, '')),
    reviewed_at = now(), reviewed_by = auth.uid(),
    interview_at = case when p_status = 'approved' then p_interview_at else a.interview_at end,
    interview_note = case when p_status = 'approved' then btrim(coalesce(p_interview_note, '')) else a.interview_note end
  where a.id = p_id;
  if p_status = 'approved' then
    perform public.sync_recruit_photo_avatar(p_id);
  end if;
  return query select p_id, v_position_id,
    (select r.title from public.recruit_positions r where r.id = v_position_id),
    v_name, v_email, p_status;
end $$;
revoke all on function public.admin_review_recruit_application(bigint, text, text, timestamptz, text) from public;
grant execute on function public.admin_review_recruit_application(bigint, text, text, timestamptz, text) to authenticated;

-- ---------- 审核通过（批量）：通过的每一份都同步照片为头像 ----------
create or replace function public.admin_review_recruit_applications_batch(
  p_ids bigint[], p_status text, p_note text default ''
)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id bigint;
  v_position_id bigint;
  v_current text;
  v_quota integer;
  v_approved bigint;
  v_holders integer;
  v_processed integer := 0;
  v_skipped integer := 0;
  v_full_positions bigint[] := '{}';
  v_results jsonb := '[]'::jsonb;
begin
  if coalesce(public.my_role(), '') <> 'super_admin' then raise exception 'forbidden'; end if;
  if p_status not in ('approved', 'rejected') then raise exception 'bad status'; end if;
  if length(coalesce(p_note, '')) > 500 then raise exception 'bad note'; end if;
  if p_ids is null or cardinality(p_ids) = 0 then raise exception 'bad ids'; end if;
  if cardinality(p_ids) > 100 then raise exception 'bad ids'; end if;

  foreach v_id in array p_ids loop
    select a.position_id, a.status into v_position_id, v_current
    from public.recruit_applications a where a.id = v_id for update;
    if not found or v_current <> 'pending' then
      v_skipped := v_skipped + 1;
      v_results := v_results || jsonb_build_object('id', v_id, 'result', 'skipped');
      continue;
    end if;
    if p_status = 'approved' then
      if v_position_id = any (v_full_positions) then
        v_skipped := v_skipped + 1;
        v_results := v_results || jsonb_build_object('id', v_id, 'result', 'full');
        continue;
      end if;
      select p.quota, coalesce(array_length(p.holder_names, 1), 0)
        into v_quota, v_holders
      from public.recruit_positions p where p.id = v_position_id for update;
      if not found then
        v_skipped := v_skipped + 1;
        v_results := v_results || jsonb_build_object('id', v_id, 'result', 'skipped');
        continue;
      end if;
      select count(*) into v_approved
      from public.recruit_applications a
      where a.position_id = v_position_id and a.status = 'approved';
      if v_approved + v_holders >= v_quota then
        v_full_positions := array_append(v_full_positions, v_position_id);
        v_skipped := v_skipped + 1;
        v_results := v_results || jsonb_build_object('id', v_id, 'result', 'full');
        continue;
      end if;
    end if;
    update public.recruit_applications a
    set status = p_status, admin_note = btrim(coalesce(p_note, '')),
      reviewed_at = now(), reviewed_by = auth.uid()
    where a.id = v_id;
    if p_status = 'approved' then
      perform public.sync_recruit_photo_avatar(v_id);
    end if;
    v_processed := v_processed + 1;
    v_results := v_results || jsonb_build_object('id', v_id, 'result', 'done');
  end loop;

  return jsonb_build_object(
    'processed', v_processed,
    'skipped', v_skipped,
    'stopped_full', cardinality(v_full_positions) > 0,
    'results', v_results
  );
end $$;
revoke all on function public.admin_review_recruit_applications_batch(bigint[], text, text) from public;
grant execute on function public.admin_review_recruit_applications_batch(bigint[], text, text) to authenticated;

-- ---------- 后台申请列表：返回 photo_path（供后台展示入职照片） ----------
drop function if exists public.admin_list_recruit_applications(bigint, text, integer);
create or replace function public.admin_list_recruit_applications(
  p_position_id bigint default null, p_status text default null, p_limit integer default 100
)
returns table(
  id bigint, created_at timestamptz, position_id bigint, position_title text,
  name text, qq_email text, phone text, intro text, experience text,
  status text, admin_note text, reviewed_at timestamptz,
  email_sent_at timestamptz, email_status text,
  interview_at timestamptz, interview_note text, photo_path text
)
language sql stable security definer set search_path = '' as $$
  select a.id, a.created_at, a.position_id, p.title,
    a.name, a.qq_email, a.phone, a.intro, a.experience,
    a.status, a.admin_note, a.reviewed_at, a.email_sent_at, a.email_status,
    a.interview_at, a.interview_note, a.photo_path
  from public.recruit_applications a
  join public.recruit_positions p on p.id = a.position_id
  where public.my_role() = 'super_admin'
    and (p_position_id is null or a.position_id = p_position_id)
    and (p_status is null or p_status = '' or a.status = p_status)
  order by a.created_at desc
  limit greatest(1, least(coalesce(p_limit, 100), 200));
$$;
revoke all on function public.admin_list_recruit_applications(bigint, text, integer) from public;
grant execute on function public.admin_list_recruit_applications(bigint, text, integer) to authenticated;

-- ---------- 本人进度查询：返回 photo_path ----------
-- 授权保持 20261129090000 版：仅 service_role 可调，前端走 recruit-progress 函数。
drop function if exists public.recruit_my_applications(text);
create or replace function public.recruit_my_applications(p_qq_email text)
returns table(id bigint, position_id bigint, position_title text, status text, created_at timestamptz, reviewed_at timestamptz, admin_note text, interview_at timestamptz, interview_note text, photo_path text)
language sql stable security definer set search_path = '' as $$
  select a.id, a.position_id, p.title, a.status, a.created_at, a.reviewed_at, a.admin_note, a.interview_at, a.interview_note, a.photo_path
  from public.recruit_applications a
  join public.recruit_positions p on p.id = a.position_id
  where a.qq_email = lower(btrim(coalesce(p_qq_email, '')))
  order by a.created_at desc
  limit 50;
$$;
revoke all on function public.recruit_my_applications(text) from public, anon, authenticated;
grant execute on function public.recruit_my_applications(text) to service_role;

commit;
