-- 补档（审计第 9 批，2026-12-20）：生产已应用迁移 member_account_deletion_request_fix
-- （version 20261205161638，应用时间 2026-12-05 16:16 UTC）的仓库记录。
-- 原始 SQL 未提交进仓库，不可考；本文件按生产库 2026-12-20 的函数定义重述
-- post-fix 形态，与仓库文件 20261206003000_member_account_deletion_request.sql
-- （2026-12-06 00:30 著，晚于本次修复、已折入修复效果）的 2 个函数定义逐字一致
-- （仅格式与尾部 grant 写法差异已抹平）。
-- 本文件只补仓库记录，绝不在已应用的生产库上重跑。
--
-- 成员自助申请删除账号（GPT 后台审查第二批，2026-12-06）：
-- 成员在隐私页提交申请 → 进入既有审批中心（sensitive_action_requests），超管批准后走既有删除执行流程。
-- 成员只能为自己申请；同时只允许一条待处理申请。

create or replace function public.member_request_account_deletion(p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_reason text := btrim(coalesce(p_reason, ''));
  v_existing uuid;
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'not_signed_in';
  end if;
  if char_length(v_reason) < 8 or char_length(v_reason) > 300 then
    raise exception 'reason_length';
  end if;

  select id into v_existing
  from admin_private.sensitive_action_requests
  where target_user_id = v_uid and action_type = 'delete_member_account' and status = 'pending'
  limit 1;
  if v_existing is not null then
    return jsonb_build_object('status', 'already_pending', 'id', v_existing);
  end if;

  insert into admin_private.sensitive_action_requests
    (action_type, target_user_id, requested_role, requester_id, reason, status, expires_at)
  values
    ('delete_member_account', v_uid, null, v_uid, v_reason, 'pending', now() + interval '14 days')
  returning id into v_id;

  return jsonb_build_object('status', 'created', 'id', v_id);
end;
$$;

revoke all on function public.member_request_account_deletion(text) from public;
revoke all on function public.member_request_account_deletion(text) from anon;
grant execute on function public.member_request_account_deletion(text) to authenticated;

create or replace function public.member_my_deletion_request()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_result jsonb;
begin
  if v_uid is null then
    raise exception 'not_signed_in';
  end if;
  select jsonb_build_object('status', status, 'created_at', created_at, 'decision_note', decision_note)
  into v_result
  from admin_private.sensitive_action_requests
  where target_user_id = v_uid and action_type = 'delete_member_account'
  order by created_at desc
  limit 1;
  return v_result;
end;
$$;

revoke all on function public.member_my_deletion_request() from public;
revoke all on function public.member_my_deletion_request() from anon;
grant execute on function public.member_my_deletion_request() to authenticated;
