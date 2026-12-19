-- 修复：admin_request_sensitive_action 只认普通 admin（my_role() <> 'admin' 即报 42501），
-- 超管发起改角色/删号申请也被拒；而生产库没有普通 admin 账号，只有超管，
-- 导致谁也发不起改角色申请，审批中心只能批、不能发起。
-- 改成 admin / super_admin 都可发起；其余校验与批准环节一字不动：
-- 目标不能是自己、目标角色只能是 member/admin、目标不能是 super_admin、
-- 理由 8~300 字、72 小时过期、写审计；批准仍是双人审批、申请人不能批自己的申请。
begin;

CREATE OR REPLACE FUNCTION public.admin_request_sensitive_action(p_action_type text, p_target_user_id uuid, p_requested_role text, p_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := auth.uid();
  v_target_role text;
  v_request_id uuid;
begin
  if v_actor is null or coalesce(public.my_role(), '') not in ('admin', 'super_admin') then
    raise exception 'super administrator required' using errcode = '42501';
  end if;

  if p_action_type is null
     or p_action_type not in ('delete_member_account', 'set_role')
     or p_target_user_id is null
     or p_target_user_id = v_actor
     or p_reason is null
     or pg_catalog.char_length(pg_catalog.btrim(p_reason)) < 8
     or pg_catalog.char_length(pg_catalog.btrim(p_reason)) > 300 then
    raise exception 'invalid approval request';
  end if;

  update admin_private.sensitive_action_requests
     set status = 'expired'
   where status = 'pending' and expires_at <= pg_catalog.now();

  select p.role into v_target_role
    from public.profiles p
   where p.id = p_target_user_id
   for update;

  if not found then
    raise exception 'target account not found';
  end if;

  if p_action_type = 'delete_member_account' then
    if v_target_role <> 'member' or p_requested_role is not null then
      raise exception 'only regular member accounts can be deleted';
    end if;
  elsif p_requested_role is null
        or p_requested_role not in ('member', 'admin')
        or v_target_role = 'super_admin'
        or p_requested_role = v_target_role then
    raise exception 'invalid role change target';
  end if;

  insert into admin_private.sensitive_action_requests (
    action_type, target_user_id, requested_role, requester_id, reason
  ) values (
    p_action_type, p_target_user_id, p_requested_role, v_actor, pg_catalog.btrim(p_reason)
  ) returning id into v_request_id;

  insert into public.admin_audit_logs(actor, action, target, detail)
  values (
    v_actor, 'sensitive_action_requested', p_target_user_id,
    pg_catalog.jsonb_build_object('request_id', v_request_id, 'action_type', p_action_type)
  );

  return v_request_id;
end;
$function$
;

revoke all on function public.admin_request_sensitive_action(text, uuid, text, text) from public, anon;
grant execute on function public.admin_request_sensitive_action(text, uuid, text, text) to authenticated;

commit;
