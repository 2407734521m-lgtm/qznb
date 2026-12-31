-- 20261231150001_recruit_quota_review_null_guard.sql
-- 扩招审核函数超管门控 NULL-不安全（2026-12-31）：
-- admin_review_recruit_quota_request（20261231060000）用
-- `my_role() <> 'super_admin'` 做守卫；my_role() 在调用者已登录但无
-- profiles 行时返回 NULL，NULL 比较结果为 NULL、IF 不触发，守卫被绕过。
-- 同款已在 admin_review_recruit_application 上用 20261231130000
--（reconcile）修过，照那个写法补 coalesce；同类 6 个函数已在
-- 20261231030000 用同一写法修过，本函数是那批之后新建的漏网。
-- 除守卫行外函数体与 20261231060000 版逐字一致；授权不变
--（CREATE OR REPLACE 保留现有 EXECUTE 授权）。
-- 回滚：把守卫行改回 `if public.my_role() <> 'super_admin'`。
begin;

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
  if coalesce(public.my_role(), '') <> 'super_admin' then raise exception 'forbidden'; end if;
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
