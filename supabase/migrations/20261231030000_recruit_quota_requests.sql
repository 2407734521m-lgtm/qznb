-- 20261231030000_recruit_quota_requests.sql
-- 招聘页「申请增加名额（扩招）」：成员可以对已满员的职位提交扩招请求，
-- 后台审核通过后，该职位的名额（quota）按请求数加上；驳回只改状态。
--
-- 与「申请新增岗位」那套（recruit_position_requests）分开：这是另一张表、
-- 另一套 RPC、另一个后台入口，不共用状态机。区分点：
--   * recruit_position_requests：没有 position_id，存的是新岗位的标题/部门/薪资；
--     通过后在 recruit_positions 里新建一个职位（名额默认 1 人）。
--   * recruit_quota_requests：有 position_id + requested_additional + reason，
--     指向一个已存在的满员职位；通过后只改该职位的 quota，不建新职位。
--   * 两套请求的 qq_email 都是申请人邮箱，但审核入口、列表 RPC、邮件文案
--     各自独立，不会互相串。
--
-- 邮箱验证码：提交不走匿名直调 RPC。提交入口是公开 Edge Function
-- recruit-quota（verify_jwt=false），它先调 recruit-verify
-- {action:'verify_code', qq_email, code, purpose:'quota_increase'} 验码，
-- 验过才用 service_role 调 submit_recruit_quota_request；recruit-verify
-- 没部署或验码失败都直接拒绝、不落库（fail closed，不留口子）。
-- 本迁移不建 recruit_apply_challenges 表、不建 recruit-verify，那是邮箱
-- 验证码那条线（待用户点头实施）的范围；本线只对接它的约定。
-- 回滚：先 drop 三个新函数，再 drop table public.recruit_quota_requests。

begin;

create table if not exists public.recruit_quota_requests (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  position_id bigint not null references public.recruit_positions(id) on delete cascade,
  requested_additional integer not null check (requested_additional >= 1 and requested_additional <= 10),
  reason text not null default '',
  qq_email text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  admin_note text not null default '',
  reviewed_at timestamptz,
  reviewed_by uuid,
  quota_before integer,
  quota_after integer,
  check (length(reason) <= 500)
);

create index if not exists recruit_quota_requests_status_created_idx
  on public.recruit_quota_requests(status, created_at desc);
create index if not exists recruit_quota_requests_position_status_idx
  on public.recruit_quota_requests(position_id, status);

alter table public.recruit_quota_requests enable row level security;

revoke all on table public.recruit_quota_requests from public, anon, authenticated;

-- 提交扩招请求：只授 service_role，由 recruit-quota Edge Function 在验码
-- 通过后调用；客户端直调会被权限拦住（防绕过验证码）。
-- 校验：职位存在且开放、当前已满员（已通过申请数 + 任职人数 >= 名额）、
-- 增加数 1–10 人、同一邮箱同一职位没有待审请求；另有每日上限
-- （同一邮箱每天最多 5 次、全站每天最多 500 次，与应聘提交 P2-20 口径一致）。
create or replace function public.submit_recruit_quota_request(
  p_position_id bigint, p_requested_additional integer default 1,
  p_reason text default '', p_qq_email text default ''
) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_quota integer;
  v_is_open boolean;
  v_holders integer;
  v_approved bigint;
  v_email text;
  v_reason text;
  v_id bigint;
  v_today_email bigint;
  v_today_total bigint;
begin
  if p_position_id is null then raise exception 'bad position'; end if;
  v_email := lower(btrim(coalesce(p_qq_email, '')));
  v_reason := btrim(coalesce(p_reason, ''));
  if v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or length(v_email) > 254 then raise exception 'bad email'; end if;
  if p_requested_additional is null or p_requested_additional < 1 or p_requested_additional > 10 then raise exception 'bad count'; end if;
  if length(v_reason) > 500 then raise exception 'bad text'; end if;
  select p.quota, p.is_open, coalesce(array_length(p.holder_names, 1), 0)
  into v_quota, v_is_open, v_holders
  from public.recruit_positions p where p.id = p_position_id;
  if not found then raise exception 'bad position'; end if;
  if not v_is_open then raise exception 'position closed'; end if;
  select count(*) into v_approved
  from public.recruit_applications a
  where a.position_id = p_position_id and a.status = 'approved';
  -- 只有满员的职位才能申请扩招：已占名额 = 已通过申请数 + 任职人数。
  if v_approved + v_holders < v_quota then raise exception 'position not full'; end if;
  if exists (
    select 1 from public.recruit_quota_requests r
    where r.position_id = p_position_id and r.qq_email = v_email and r.status = 'pending'
  ) then raise exception 'already requested'; end if;
  select count(*) into v_today_email
  from public.recruit_quota_requests r
  where r.qq_email = v_email and r.created_at >= date_trunc('day', now());
  if v_today_email >= 5 then raise exception '今日提交次数过多，请明天再试。'; end if;
  select count(*) into v_today_total
  from public.recruit_quota_requests r
  where r.created_at >= date_trunc('day', now());
  if v_today_total >= 500 then raise exception '今日提交次数过多，请明天再试。'; end if;
  insert into public.recruit_quota_requests(position_id, requested_additional, reason, qq_email)
  values (p_position_id, p_requested_additional, v_reason, v_email)
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.submit_recruit_quota_request(bigint, integer, text, text) from public;
grant execute on function public.submit_recruit_quota_request(bigint, integer, text, text) to service_role;

-- 仅超管：扩招请求列表（按状态筛选；非超管返回空）。
-- 带职位标题与当前名额，方便后台一眼看到“哪个职位、现在几人、想加几人”。
create or replace function public.admin_list_recruit_quota_requests(p_status text default null)
returns table(
  id bigint, created_at timestamptz, position_id bigint, position_title text,
  department text, current_quota integer, requested_additional integer,
  reason text, qq_email text, status text, admin_note text,
  reviewed_at timestamptz, quota_before integer, quota_after integer
)
language sql stable security definer set search_path = '' as $$
  select r.id, r.created_at, r.position_id, p.title,
    p.department, p.quota, r.requested_additional,
    r.reason, r.qq_email, r.status, r.admin_note,
    r.reviewed_at, r.quota_before, r.quota_after
  from public.recruit_quota_requests r
  left join public.recruit_positions p on p.id = r.position_id
  where public.my_role() = 'super_admin'
    and (p_status is null or p_status = '' or p_status = 'all' or r.status = p_status)
  order by r.created_at desc
  limit 100;
$$;
revoke all on function public.admin_list_recruit_quota_requests(text) from public;
grant execute on function public.admin_list_recruit_quota_requests(text) to authenticated;

-- 仅超管：审核扩招请求。通过时把该职位的 quota 加上请求的人数
-- （同一事务内锁行读 quota、改 quota、记 quota_before/quota_after），
-- 驳回只改状态与备注，不动名额。已审核过的不能再审。
create or replace function public.admin_review_recruit_quota_request(
  p_id bigint, p_status text, p_note text default ''
)
returns table(id bigint, position_id bigint, position_title text, status text, quota_before integer, quota_after integer)
language plpgsql security definer set search_path = '' as $$
declare
  v_position_id bigint;
  v_requested integer;
  v_current text;
  v_title text;
  v_quota integer;
  v_new_quota integer;
begin
  if public.my_role() <> 'super_admin' then raise exception 'forbidden'; end if;
  if p_status not in ('approved', 'rejected') then raise exception 'bad status'; end if;
  if length(coalesce(p_note, '')) > 500 then raise exception 'bad note'; end if;
  select r.position_id, r.requested_additional, r.status
  into v_position_id, v_requested, v_current
  from public.recruit_quota_requests r where r.id = p_id for update;
  if not found then raise exception 'request not found'; end if;
  if v_current <> 'pending' then raise exception 'already reviewed'; end if;
  if p_status = 'approved' then
    select p.quota, p.title into v_quota, v_title
    from public.recruit_positions p where p.id = v_position_id for update;
    if not found then raise exception 'position not found'; end if;
    v_new_quota := v_quota + v_requested;
    update public.recruit_positions p set quota = v_new_quota where p.id = v_position_id;
  else
    select p.title into v_title
    from public.recruit_positions p where p.id = v_position_id;
    v_quota := null;
    v_new_quota := null;
  end if;
  update public.recruit_quota_requests r
  set status = p_status, admin_note = btrim(coalesce(p_note, '')),
    reviewed_at = now(), reviewed_by = auth.uid(),
    quota_before = case when p_status = 'approved' then v_quota else r.quota_before end,
    quota_after = case when p_status = 'approved' then v_new_quota else r.quota_after end
  where r.id = p_id;
  return query select p_id, v_position_id, v_title, p_status, v_quota, v_new_quota;
end $$;
revoke all on function public.admin_review_recruit_quota_request(bigint, text, text) from public;
grant execute on function public.admin_review_recruit_quota_request(bigint, text, text) to authenticated;

commit;
