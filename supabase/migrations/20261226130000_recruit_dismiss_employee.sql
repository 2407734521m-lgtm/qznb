-- 20261226130000_recruit_dismiss_employee.sql
-- 招聘开除员工：超管把在职人员移出职位，邮件通知对方。
-- 1) recruit_applications.status 增加 'dismissed'（离职）：申请记录留档不删，
--    已占名额随之释放（已通过数只计 approved；holder_names 另行移除）。
-- 2) 新增 admin_dismiss_employee(p_position_id, p_name, p_reason)：仅超管；
--    从 holder_names 移除该人，并把该职位下该姓名的已通过申请改成 dismissed。
-- 邮件不走本函数：前端拿到返回的 dismissed 申请 id 后，逐个调已有的
-- Edge Function recruit-notify（kind='dismissal'，见同批改动），
-- 走 recruit_notice / recruit-notify 白名单，不新增类别与来源。
-- 回滚：把 status 约束恢复为三值；drop function public.admin_dismiss_employee(bigint, text, text)。

begin;

alter table public.recruit_applications drop constraint if exists recruit_applications_status_check;
alter table public.recruit_applications add constraint recruit_applications_status_check
  check (status in ('pending', 'approved', 'rejected', 'dismissed')) not valid;
alter table public.recruit_applications validate constraint recruit_applications_status_check;

create or replace function public.admin_dismiss_employee(
  p_position_id bigint, p_name text, p_reason text default ''
)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_title text;
  v_removed boolean := false;
  v_dismissed jsonb := '[]'::jsonb;
  v_row record;
begin
  if public.my_role() <> 'super_admin' then raise exception 'forbidden'; end if;
  p_name := btrim(coalesce(p_name, ''));
  if p_name = '' or length(p_name) > 20 then raise exception 'bad name'; end if;
  if length(coalesce(p_reason, '')) > 500 then raise exception 'bad reason'; end if;
  select p.title into v_title
  from public.recruit_positions p where p.id = p_position_id for update;
  if not found then raise exception 'position not found'; end if;
  -- 任职人名单里移除（种子任职人没有申请记录，也可能只在名单里）。
  update public.recruit_positions p
    set holder_names = array_remove(p.holder_names, p_name), updated_at = now()
    where p.id = p_position_id and p_name = any(p.holder_names);
  if found then v_removed := true; end if;
  -- 该职位下该姓名的已通过申请改成离职，留档不删；原因记进 admin_note。
  for v_row in
    update public.recruit_applications a
      set status = 'dismissed',
        admin_note = case when btrim(coalesce(p_reason, '')) <> ''
          then btrim(p_reason) else a.admin_note end,
        reviewed_at = now(), reviewed_by = auth.uid()
      where a.position_id = p_position_id and btrim(a.name) = p_name and a.status = 'approved'
      returning a.id, a.qq_email
  loop
    v_dismissed := v_dismissed || jsonb_build_object('id', v_row.id, 'qq_email', v_row.qq_email);
  end loop;
  if not v_removed and jsonb_array_length(v_dismissed) = 0 then
    raise exception 'employee not found';
  end if;
  return jsonb_build_object(
    'position_id', p_position_id,
    'position_title', v_title,
    'name', p_name,
    'removed_from_holders', v_removed,
    'dismissed_applications', v_dismissed
  );
end $$;
revoke all on function public.admin_dismiss_employee(bigint, text, text) from public;
grant execute on function public.admin_dismiss_employee(bigint, text, text) to authenticated;

commit;
