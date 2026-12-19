-- 工单 #55 第 4 批：审批流可视化编辑器（wo55-435/436/440/441/442/444）后端
--
-- 内容：
--   435 approval_flows 表（流程图定义）+ approval_flow_progress 表（流程进度）
--   436 validate_approval_flow（流程图校验，返回 {valid, errors}）
--   440/441 流程引擎：admin_get_flow_current_node + admin_decide_sensitive_action
--       内接入流程分流（仅当动作类型存在已启用流程图时走流程路径，否则旧双人审批一字不动）
--   442 admin_set_approval_flow_enabled（启用一张图时自动停用同类型其他图；
--       另有部分唯一索引在库里兜底同一类型只有一张启用）
--   444 admin_list_approval_flow_types（动作类型去重列表）
--   管理 RPC：admin_list/create/update/delete_approval_flows
--
-- 约定（与前端线共用，不许擅自改字段名）：
--   nodes: [{id, type: 'submitter'|'approver'|'condition'|'action',
--            position:{x,y},
--            data:{label, approver_role?, action?, condition?}}]
--     approver 的 data.approver_role 为 'admin'|'super_admin'
--     action 的 data.action 为 'approve'|'reject'
--     condition 的 data.condition 为 {field: 'requested_role'|'action_type',
--                                     op: 'eq'|'ne', value: text}
--   edges: [{id, source, target, label?, data?:{branch?: 'true'|'false'}}]
--     从 condition 出来的边用 data.branch 区分真假分支
--   history（approval_flow_progress.history）条目：
--     {node_id, node_label, approver, decision: 'approve'|'reject', note, at}
--     或终点 {node_id, node_label, action: 'approve'|'reject', at}
--
-- 口径说明：
--   - 不预置、不启用任何流程图：启用的默认图会立刻改变线上删号审批行为，
--     须由管理员在界面上手动启用。
--   - sensitive_action_requests 表结构一字不动；进度只记在 approval_flow_progress。
--   - 自己不能批自己：流程路径下发起人仍不能批，且同一人不能在同一请求的
--     两个 approver 节点上都批（history 里记审批人，重复即拒）。
--   - approver_role='admin' 的节点允许 admin 与 super_admin 批，
--     'super_admin' 的节点只允许 super_admin 批；但本函数入口仍只认
--     super_admin（沿用既有 admin_decide_sensitive_action 口径），因此
--     admin 节点现阶段实际由超管审批。
--   - 流程中途被停用后，后续决定回落到旧双人审批路径（按“仅当存在已启用
--     流程图时走流程路径”的规则）。
--   - approver 节点有多条出边时取数组第一条；condition 节点按分支边选路。
--   - 终点 action 节点到达即落定原审批结果：'approve' 执行原批准执行块，
--     'reject' 执行原驳回块；驳回在任一 approver 节点点“拒绝”时立即落定。
--
-- 权限只认后端：全部管理 RPC 与校验函数只认 super_admin（my_role() 在函数内校验）；
-- 两张表 RLS 只放行 super_admin；函数均为 SECURITY DEFINER + 固定 search_path。

begin;

-- wo55-435：流程图表 ------------------------------------------------------------
create table if not exists public.approval_flows (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  name text not null
    check (pg_catalog.char_length(name) between 1 and 60),
  flow_type text not null
    check (pg_catalog.char_length(flow_type) between 1 and 80),
  nodes jsonb not null default '[]'::jsonb,
  edges jsonb not null default '[]'::jsonb,
  is_enabled boolean not null default false,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

create index if not exists approval_flows_type_enabled_idx
  on public.approval_flows (flow_type, is_enabled);
-- 同一类型只有一张启用：函数层先停用同类型其他图，此处再加库级兜底。
create unique index if not exists approval_flows_one_enabled_per_type_idx
  on public.approval_flows (flow_type)
  where is_enabled;

alter table public.approval_flows enable row level security;

revoke all on table public.approval_flows from public, anon;
grant select, insert, update, delete on table public.approval_flows to authenticated;

drop policy if exists approval_flows_sel_super on public.approval_flows;
create policy approval_flows_sel_super on public.approval_flows
  for select to authenticated
  using (public.my_role() = 'super_admin');

drop policy if exists approval_flows_ins_super on public.approval_flows;
create policy approval_flows_ins_super on public.approval_flows
  for insert to authenticated
  with check (public.my_role() = 'super_admin');

drop policy if exists approval_flows_upd_super on public.approval_flows;
create policy approval_flows_upd_super on public.approval_flows
  for update to authenticated
  using (public.my_role() = 'super_admin')
  with check (public.my_role() = 'super_admin');

drop policy if exists approval_flows_del_super on public.approval_flows;
create policy approval_flows_del_super on public.approval_flows
  for delete to authenticated
  using (public.my_role() = 'super_admin');

-- wo55-440：流程进度表（现有审批记录表不动）--------------------------------------
create table if not exists public.approval_flow_progress (
  request_id uuid primary key
    references admin_private.sensitive_action_requests (id) on delete cascade,
  flow_id uuid references public.approval_flows (id) on delete set null,
  current_node_id text,
  history jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

alter table public.approval_flow_progress enable row level security;

revoke all on table public.approval_flow_progress from public, anon;
grant select, insert, update, delete on table public.approval_flow_progress to authenticated;

drop policy if exists approval_flow_progress_sel_super on public.approval_flow_progress;
create policy approval_flow_progress_sel_super on public.approval_flow_progress
  for select to authenticated
  using (public.my_role() = 'super_admin');

drop policy if exists approval_flow_progress_ins_super on public.approval_flow_progress;
create policy approval_flow_progress_ins_super on public.approval_flow_progress
  for insert to authenticated
  with check (public.my_role() = 'super_admin');

drop policy if exists approval_flow_progress_upd_super on public.approval_flow_progress;
create policy approval_flow_progress_upd_super on public.approval_flow_progress
  for update to authenticated
  using (public.my_role() = 'super_admin')
  with check (public.my_role() = 'super_admin');

drop policy if exists approval_flow_progress_del_super on public.approval_flow_progress;
create policy approval_flow_progress_del_super on public.approval_flow_progress
  for delete to authenticated
  using (public.my_role() = 'super_admin');

-- wo55-436：流程图校验 ------------------------------------------------------------
create or replace function public.validate_approval_flow(p_nodes jsonb, p_edges jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_errors text[] := '{}';
  v_node_ids text[] := '{}';
  v_submitter_id text;
  v_submitter_count int := 0;
  v_action_count int := 0;
  v_node jsonb;
  v_edge jsonb;
  v_id text;
  v_type text;
  v_role text;
  v_action text;
  v_cond jsonb;
  v_src text;
  v_tgt text;
  v_reachable text[] := '{}';
  v_frontier text[] := '{}';
  v_next text[] := '{}';
  v_seen text[] := '{}';
  v_has_cycle boolean;
  v_i int;
  v_j int;
begin
  if auth.uid() is null or coalesce(public.my_role(), '') <> 'super_admin' then
    raise exception 'super administrator required' using errcode = '42501';
  end if;

  if p_nodes is null or pg_catalog.jsonb_typeof(p_nodes) <> 'array' then
    return pg_catalog.jsonb_build_object('valid', false, 'errors', pg_catalog.to_jsonb(array['节点必须是数组']));
  end if;
  if p_edges is null or pg_catalog.jsonb_typeof(p_edges) <> 'array' then
    return pg_catalog.jsonb_build_object('valid', false, 'errors', pg_catalog.to_jsonb(array['边必须是数组']));
  end if;

  for v_node in select value from pg_catalog.jsonb_array_elements(p_nodes) as t(value) loop
    v_id := v_node ->> 'id';
    v_type := v_node ->> 'type';
    if v_id is null or pg_catalog.btrim(v_id) = '' then
      v_errors := v_errors || '节点缺少 id';
      continue;
    end if;
    if v_id = any(v_node_ids) then
      v_errors := v_errors || ('节点 id 重复：' || v_id);
    end if;
    v_node_ids := v_node_ids || v_id;
    if v_type not in ('submitter', 'approver', 'condition', 'action') then
      v_errors := v_errors || ('节点类型无效：' || v_id || '（' || coalesce(v_type, '') || '）');
      continue;
    end if;
    if v_type = 'submitter' then
      v_submitter_count := v_submitter_count + 1;
      v_submitter_id := v_id;
    elsif v_type = 'action' then
      v_action_count := v_action_count + 1;
      v_action := v_node -> 'data' ->> 'action';
      if v_action not in ('approve', 'reject') then
        v_errors := v_errors || ('终点节点的动作无效：' || v_id || '（应为 approve 或 reject）');
      end if;
    elsif v_type = 'approver' then
      v_role := v_node -> 'data' ->> 'approver_role';
      if v_role not in ('admin', 'super_admin') then
        v_errors := v_errors || ('审批节点的审批角色无效：' || v_id || '（应为 admin 或 super_admin）');
      end if;
    elsif v_type = 'condition' then
      v_cond := v_node -> 'data' -> 'condition';
      if v_cond is null
         or (v_cond ->> 'field') not in ('requested_role', 'action_type')
         or (v_cond ->> 'op') not in ('eq', 'ne')
         or (v_cond ->> 'value') is null then
        v_errors := v_errors || ('条件节点的条件无效：' || v_id || '（field 应为 requested_role 或 action_type，op 应为 eq 或 ne，value 不能为空）');
      end if;
    end if;
  end loop;

  for v_edge in select value from pg_catalog.jsonb_array_elements(p_edges) as t(value) loop
    v_src := v_edge ->> 'source';
    v_tgt := v_edge ->> 'target';
    if v_src is null or not (v_src = any(v_node_ids)) then
      v_errors := v_errors || ('边引用了不存在的起点节点：' || coalesce(v_src, ''));
    end if;
    if v_tgt is null or not (v_tgt = any(v_node_ids)) then
      v_errors := v_errors || ('边引用了不存在的终点节点：' || coalesce(v_tgt, ''));
    end if;
  end loop;

  if v_submitter_count = 0 then
    v_errors := v_errors || '缺少提交起点节点（submitter）';
  elsif v_submitter_count > 1 then
    v_errors := v_errors || '只能有一个提交起点节点（submitter）';
  end if;
  if v_action_count = 0 then
    v_errors := v_errors || '至少需要一个终点节点（action）';
  end if;

  -- 可达性：所有节点都从起点可达（BFS）
  if v_submitter_count = 1 then
    v_reachable := array[v_submitter_id];
    v_frontier := array[v_submitter_id];
    while pg_catalog.array_length(v_frontier, 1) > 0 loop
      v_next := '{}';
      for v_edge in select value from pg_catalog.jsonb_array_elements(p_edges) as t(value) loop
        if (v_edge ->> 'source') = any(v_frontier)
           and not ((v_edge ->> 'target') = any(v_reachable)) then
          v_next := v_next || (v_edge ->> 'target');
          v_reachable := v_reachable || (v_edge ->> 'target');
        end if;
      end loop;
      v_frontier := v_next;
    end loop;
    if pg_catalog.array_length(v_node_ids, 1) > 0 then
      for v_i in 1 .. pg_catalog.array_length(v_node_ids, 1) loop
        if not (v_node_ids[v_i] = any(v_reachable)) then
          v_errors := v_errors || ('节点无法从起点到达：' || v_node_ids[v_i]);
        end if;
      end loop;
    end if;

    -- 无环：任一节点出发沿边走都回不到自己（BFS 判回路）
    if pg_catalog.array_length(v_node_ids, 1) > 0 then
      for v_i in 1 .. pg_catalog.array_length(v_node_ids, 1) loop
        v_has_cycle := false;
        v_seen := '{}';
        v_frontier := '{}';
        for v_edge in select value from pg_catalog.jsonb_array_elements(p_edges) as t(value) loop
          if (v_edge ->> 'source') = v_node_ids[v_i] then
            v_frontier := v_frontier || (v_edge ->> 'target');
          end if;
        end loop;
        while pg_catalog.array_length(v_frontier, 1) > 0 and not v_has_cycle loop
          v_next := '{}';
          for v_j in 1 .. pg_catalog.array_length(v_frontier, 1) loop
            if v_frontier[v_j] = v_node_ids[v_i] then
              v_has_cycle := true;
              exit;
            end if;
            if not (v_frontier[v_j] = any(v_seen)) then
              v_seen := v_seen || v_frontier[v_j];
              for v_edge in select value from pg_catalog.jsonb_array_elements(p_edges) as t(value) loop
                if (v_edge ->> 'source') = v_frontier[v_j] then
                  v_next := v_next || (v_edge ->> 'target');
                end if;
              end loop;
            end if;
          end loop;
          v_frontier := v_next;
        end loop;
        if v_has_cycle then
          v_errors := v_errors || ('流程存在环路，涉及节点：' || v_node_ids[v_i]);
          exit;
        end if;
      end loop;
    end if;
  end if;

  return pg_catalog.jsonb_build_object(
    'valid', pg_catalog.array_length(v_errors, 1) is null,
    'errors', pg_catalog.to_jsonb(v_errors)
  );
end;
$function$;

revoke all on function public.validate_approval_flow(jsonb, jsonb) from public, anon;
grant execute on function public.validate_approval_flow(jsonb, jsonb) to authenticated;

-- 管理 RPC：列表 ------------------------------------------------------------------
create or replace function public.admin_list_approval_flows()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_result jsonb;
begin
  if auth.uid() is null or coalesce(public.my_role(), '') <> 'super_admin' then
    raise exception 'super administrator required' using errcode = '42501';
  end if;

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', f.id,
        'name', f.name,
        'flow_type', f.flow_type,
        'nodes', f.nodes,
        'edges', f.edges,
        'is_enabled', f.is_enabled,
        'created_by', f.created_by,
        'created_at', f.created_at,
        'updated_at', f.updated_at
      ) order by f.created_at desc
    ),
    '[]'::jsonb
  )
  into v_result
  from public.approval_flows f;

  return v_result;
end;
$function$;

revoke all on function public.admin_list_approval_flows() from public, anon;
grant execute on function public.admin_list_approval_flows() to authenticated;

-- 管理 RPC：新建（先校验，不合法报 400）--------------------------------------------
create or replace function public.admin_create_approval_flow(
  p_name text,
  p_flow_type text,
  p_nodes jsonb,
  p_edges jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_check jsonb;
  v_detail text;
  v_id uuid;
begin
  if auth.uid() is null or coalesce(public.my_role(), '') <> 'super_admin' then
    raise exception 'super administrator required' using errcode = '42501';
  end if;

  if p_name is null
     or pg_catalog.char_length(pg_catalog.btrim(p_name)) < 1
     or pg_catalog.char_length(pg_catalog.btrim(p_name)) > 60 then
    raise exception '流程名称长度应为 1~60 字' using errcode = '22023';
  end if;
  if p_flow_type is null
     or pg_catalog.char_length(pg_catalog.btrim(p_flow_type)) < 1
     or pg_catalog.char_length(pg_catalog.btrim(p_flow_type)) > 80 then
    raise exception '流程适用类型不能为空' using errcode = '22023';
  end if;

  v_check := public.validate_approval_flow(p_nodes, p_edges);
  if not (v_check ->> 'valid')::boolean then
    select pg_catalog.string_agg(e, '；') into v_detail
      from pg_catalog.jsonb_array_elements_text(v_check -> 'errors') e;
    raise exception '审批流程无效：%', v_detail using errcode = '22023';
  end if;

  insert into public.approval_flows (name, flow_type, nodes, edges, created_by)
  values (pg_catalog.btrim(p_name), pg_catalog.btrim(p_flow_type), p_nodes, p_edges, auth.uid())
  returning id into v_id;

  return v_id;
end;
$function$;

revoke all on function public.admin_create_approval_flow(text, text, jsonb, jsonb) from public, anon;
grant execute on function public.admin_create_approval_flow(text, text, jsonb, jsonb) to authenticated;

-- 管理 RPC：修改（同法校验）---------------------------------------------------------
create or replace function public.admin_update_approval_flow(
  p_flow_id uuid,
  p_name text,
  p_flow_type text,
  p_nodes jsonb,
  p_edges jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_check jsonb;
  v_detail text;
begin
  if auth.uid() is null or coalesce(public.my_role(), '') <> 'super_admin' then
    raise exception 'super administrator required' using errcode = '42501';
  end if;

  if p_name is null
     or pg_catalog.char_length(pg_catalog.btrim(p_name)) < 1
     or pg_catalog.char_length(pg_catalog.btrim(p_name)) > 60 then
    raise exception '流程名称长度应为 1~60 字' using errcode = '22023';
  end if;
  if p_flow_type is null
     or pg_catalog.char_length(pg_catalog.btrim(p_flow_type)) < 1
     or pg_catalog.char_length(pg_catalog.btrim(p_flow_type)) > 80 then
    raise exception '流程适用类型不能为空' using errcode = '22023';
  end if;

  v_check := public.validate_approval_flow(p_nodes, p_edges);
  if not (v_check ->> 'valid')::boolean then
    select pg_catalog.string_agg(e, '；') into v_detail
      from pg_catalog.jsonb_array_elements_text(v_check -> 'errors') e;
    raise exception '审批流程无效：%', v_detail using errcode = '22023';
  end if;

  update public.approval_flows
     set name = pg_catalog.btrim(p_name),
         flow_type = pg_catalog.btrim(p_flow_type),
         nodes = p_nodes,
         edges = p_edges,
         updated_at = pg_catalog.now()
   where id = p_flow_id;

  if not found then
    raise exception '审批流程不存在' using errcode = '22023';
  end if;
end;
$function$;

revoke all on function public.admin_update_approval_flow(uuid, text, text, jsonb, jsonb) from public, anon;
grant execute on function public.admin_update_approval_flow(uuid, text, text, jsonb, jsonb) to authenticated;

-- 管理 RPC：删除 ------------------------------------------------------------------
create or replace function public.admin_delete_approval_flow(p_flow_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null or coalesce(public.my_role(), '') <> 'super_admin' then
    raise exception 'super administrator required' using errcode = '42501';
  end if;

  delete from public.approval_flows where id = p_flow_id;

  if not found then
    raise exception '审批流程不存在' using errcode = '22023';
  end if;
end;
$function$;

revoke all on function public.admin_delete_approval_flow(uuid) from public, anon;
grant execute on function public.admin_delete_approval_flow(uuid) to authenticated;

-- wo55-442：启用开关（同一类型只有一张启用）----------------------------------------
create or replace function public.admin_set_approval_flow_enabled(p_flow_id uuid, p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_type text;
begin
  if auth.uid() is null or coalesce(public.my_role(), '') <> 'super_admin' then
    raise exception 'super administrator required' using errcode = '42501';
  end if;
  if p_enabled is null then
    raise exception '启用状态必填' using errcode = '22023';
  end if;

  select flow_type into v_type
    from public.approval_flows
   where id = p_flow_id
   for update;

  if not found then
    raise exception '审批流程不存在' using errcode = '22023';
  end if;

  if p_enabled then
    update public.approval_flows
       set is_enabled = false, updated_at = pg_catalog.now()
     where flow_type = v_type and id <> p_flow_id and is_enabled;
  end if;

  update public.approval_flows
     set is_enabled = p_enabled, updated_at = pg_catalog.now()
   where id = p_flow_id;
end;
$function$;

revoke all on function public.admin_set_approval_flow_enabled(uuid, boolean) from public, anon;
grant execute on function public.admin_set_approval_flow_enabled(uuid, boolean) to authenticated;

-- wo55-444：动作类型去重列表 ---------------------------------------------------------
create or replace function public.admin_list_approval_flow_types()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_result jsonb;
begin
  if auth.uid() is null or coalesce(public.my_role(), '') <> 'super_admin' then
    raise exception 'super administrator required' using errcode = '42501';
  end if;

  select coalesce(pg_catalog.jsonb_agg(t order by t), '[]'::jsonb)
    into v_result
    from (
      select distinct action_type as t
        from admin_private.sensitive_action_requests
       union
      select 'delete_member_account'
       union
      select 'set_role'
    ) s;

  return v_result;
end;
$function$;

revoke all on function public.admin_list_approval_flow_types() from public, anon;
grant execute on function public.admin_list_approval_flow_types() to authenticated;

-- wo55-440/441：当前节点查询 ---------------------------------------------------------
create or replace function public.admin_get_flow_current_node(p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_progress public.approval_flow_progress%rowtype;
  v_flow public.approval_flows%rowtype;
  v_node jsonb;
begin
  if auth.uid() is null or coalesce(public.my_role(), '') <> 'super_admin' then
    raise exception 'super administrator required' using errcode = '42501';
  end if;

  select * into v_progress
    from public.approval_flow_progress
   where request_id = p_request_id;

  if not found or v_progress.flow_id is null then
    return pg_catalog.jsonb_build_object('flow_id', null);
  end if;

  select * into v_flow
    from public.approval_flows
   where id = v_progress.flow_id;

  if not found then
    return pg_catalog.jsonb_build_object('flow_id', null);
  end if;

  select * into v_node
    from pg_catalog.jsonb_array_elements(v_flow.nodes) as n
   where n.value ->> 'id' = v_progress.current_node_id
   limit 1;

  return pg_catalog.jsonb_build_object(
    'flow_id', v_flow.id,
    'flow_name', v_flow.name,
    'node_id', v_progress.current_node_id,
    'node_type', v_node ->> 'type',
    'node_label', v_node -> 'data' ->> 'label'
  );
end;
$function$;

revoke all on function public.admin_get_flow_current_node(uuid) from public, anon;
grant execute on function public.admin_get_flow_current_node(uuid) to authenticated;

-- wo55-440/441：决定函数接入流程分流 ----------------------------------------------
-- 以下为 20261101150500 版 admin_decide_sensitive_action 的全文，
-- 仅在“目标加载完成”与“旧双人审批执行块”之间插入流程分流；
-- 无已启用流程时，旧路径一字不动。
CREATE OR REPLACE FUNCTION public.admin_decide_sensitive_action(p_request_id uuid, p_approve boolean, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := auth.uid();
  v_request admin_private.sensitive_action_requests%rowtype;
  v_target_role text;
  v_target_username text;
  -- 流程分流用变量
  v_flow public.approval_flows%rowtype;
  v_has_flow boolean := false;
  v_progress public.approval_flow_progress%rowtype;
  v_has_progress boolean := false;
  v_current_node_id text;
  v_current_node jsonb;
  v_next_node_id text;
  v_edge jsonb;
  v_cond jsonb;
  v_field_value text;
  v_branch boolean;
  v_history jsonb;
  v_approver_role text;
  v_actor_role text;
  v_already boolean;
  v_consumed boolean := false;
  v_iter int;
  v_terminal_action text;
begin
  if v_actor is null or coalesce(public.my_role(), '') <> 'super_admin' then
    raise exception 'super administrator required' using errcode = '42501';
  end if;

  select * into v_request
    from admin_private.sensitive_action_requests
   where id = p_request_id
   for update;

  if not found then
    raise exception 'approval request not found';
  end if;
  if p_approve is null then
    raise exception 'approval decision is required';
  end if;
  if v_request.status <> 'pending' then
    raise exception 'approval request is no longer pending';
  end if;
  if v_request.requester_id = v_actor then
    raise exception 'requester cannot approve their own request';
  end if;
  if v_request.expires_at <= pg_catalog.now() then
    update admin_private.sensitive_action_requests
       set status = 'expired'
     where id = p_request_id;
    raise exception 'approval request expired';
  end if;
  if p_note is not null and pg_catalog.char_length(pg_catalog.btrim(p_note)) > 300 then
    raise exception 'decision note too long';
  end if;

  select p.role, p.username::text
    into v_target_role, v_target_username
    from public.profiles p
   where p.id = v_request.target_user_id
   for update;

  if not found then
    raise exception 'target account no longer exists';
  end if;

  -- ---- 流程分流：仅当该动作类型存在已启用的流程图时走流程路径 ----
  select * into v_flow
    from public.approval_flows
   where flow_type = v_request.action_type and is_enabled
   order by updated_at desc
   limit 1;
  v_has_flow := found;

  if v_has_flow then
    -- 取或初始化进度
    select * into v_progress
      from public.approval_flow_progress
     where request_id = p_request_id
     for update;
    v_has_progress := found;

    if v_has_progress then
      v_current_node_id := v_progress.current_node_id;
      v_history := coalesce(v_progress.history, '[]'::jsonb);
    else
      select n.value ->> 'id' into v_current_node_id
        from pg_catalog.jsonb_array_elements(v_flow.nodes) as n
       where n.value ->> 'type' = 'submitter'
       limit 1;
      if v_current_node_id is null then
        raise exception '流程图缺少提交起点节点' using errcode = '22023';
      end if;
      v_history := '[]'::jsonb;
    end if;

    -- 流程主循环：每轮先沿边推进到 approver/action 节点，再处理本次决定
    loop
      -- 沿边推进：跳过 submitter / condition 节点，停在 approver 或 action 节点
      v_iter := 0;
      loop
        v_iter := v_iter + 1;
        if v_iter > 100 then
          raise exception '流程推进步数超限' using errcode = '22023';
        end if;

        select * into v_current_node
          from pg_catalog.jsonb_array_elements(v_flow.nodes) as n
         where n.value ->> 'id' = v_current_node_id
         limit 1;
        if v_current_node is null then
          raise exception '流程节点不存在：%' , v_current_node_id using errcode = '22023';
        end if;
        if (v_current_node ->> 'type') in ('approver', 'action') then
          exit;
        end if;

        if (v_current_node ->> 'type') = 'condition' then
          v_cond := v_current_node -> 'data' -> 'condition';
          v_field_value := case
            when v_cond ->> 'field' = 'requested_role' then coalesce(v_request.requested_role, '')
            when v_cond ->> 'field' = 'action_type' then v_request.action_type
            else '' end;
          v_branch := case
            when v_cond ->> 'op' = 'eq' then v_field_value = (v_cond ->> 'value')
            when v_cond ->> 'op' = 'ne' then v_field_value <> (v_cond ->> 'value')
            else false end;
          select * into v_edge
            from pg_catalog.jsonb_array_elements(v_flow.edges) as e
           where e.value ->> 'source' = v_current_node_id
             and (e.value -> 'data' ->> 'branch') = (case when v_branch then 'true' else 'false' end)
           limit 1;
          if v_edge is null then
            raise exception '条件节点缺少 % 分支：%' , (case when v_branch then 'true' else 'false' end), v_current_node_id using errcode = '22023';
          end if;
          v_current_node_id := v_edge ->> 'target';
        else
          -- submitter：取第一条出边
          select * into v_edge
            from pg_catalog.jsonb_array_elements(v_flow.edges) as e
           where e.value ->> 'source' = v_current_node_id
           limit 1;
          if v_edge is null then
            raise exception '流程起点缺少出边' using errcode = '22023';
          end if;
          v_current_node_id := v_edge ->> 'target';
        end if;
      end loop;

      -- 落在终点 action 节点：按其 data.action 落定原审批结果
      if (v_current_node ->> 'type') = 'action' then
        v_terminal_action := v_current_node -> 'data' ->> 'action';
        v_history := v_history || pg_catalog.jsonb_build_object(
          'node_id', v_current_node_id,
          'node_label', v_current_node -> 'data' ->> 'label',
          'action', v_terminal_action,
          'at', pg_catalog.now()
        );

        if v_terminal_action = 'approve' then
          if v_request.action_type = 'delete_member_account' then
            if v_target_role <> 'member' then
              raise exception 'target is no longer a regular member';
            end if;

            insert into public.admin_audit_logs(actor, action, target, detail)
            values (
              v_actor, 'delete_member_account_approved', v_request.target_user_id,
              pg_catalog.jsonb_build_object(
                'request_id', v_request.id,
                'requested_by', v_request.requester_id,
                'approved_by', v_actor,
                'username', v_target_username,
                'reason', v_request.reason,
                'flow_id', v_flow.id
              )
            );

            delete from auth.users where id = v_request.target_user_id;
            if not found then
              raise exception 'auth account not found';
            end if;
          elsif v_request.action_type = 'set_role' then
            if v_target_role = 'super_admin'
               or v_request.requested_role not in ('member', 'admin')
               or v_request.requested_role = v_target_role then
              raise exception 'role change is no longer valid';
            end if;

            update public.profiles
               set role = v_request.requested_role
             where id = v_request.target_user_id;

            insert into public.admin_audit_logs(actor, action, target, detail)
            values (
              v_actor, 'set_role_approved', v_request.target_user_id,
              pg_catalog.jsonb_build_object(
                'request_id', v_request.id,
                'requested_by', v_request.requester_id,
                'approved_by', v_actor,
                'from', v_target_role,
                'to', v_request.requested_role,
                'reason', v_request.reason,
                'flow_id', v_flow.id
              )
            );
          else
            raise exception 'unsupported action type';
          end if;

          update admin_private.sensitive_action_requests
             set status = 'approved',
                 decided_by = v_actor,
                 decided_at = pg_catalog.now(),
                 decision_note = nullif(pg_catalog.btrim(p_note), '')
           where id = p_request_id;
        elsif v_terminal_action = 'reject' then
          update admin_private.sensitive_action_requests
             set status = 'rejected',
                 decided_by = v_actor,
                 decided_at = pg_catalog.now(),
                 decision_note = nullif(pg_catalog.btrim(p_note), '')
           where id = p_request_id;

          insert into public.admin_audit_logs(actor, action, target, detail)
          values (
            v_actor, 'sensitive_action_rejected', v_request.target_user_id,
            pg_catalog.jsonb_build_object(
              'request_id', v_request.id,
              'requested_by', v_request.requester_id,
              'rejected_by', v_actor,
              'action_type', v_request.action_type,
              'note', nullif(pg_catalog.btrim(p_note), ''),
              'flow_id', v_flow.id
            )
          );
        else
          raise exception '终点节点的动作无效：%' , v_current_node_id using errcode = '22023';
        end if;

        if v_has_progress then
          update public.approval_flow_progress
             set current_node_id = v_current_node_id,
                 history = v_history,
                 updated_at = pg_catalog.now()
           where request_id = p_request_id;
        else
          insert into public.approval_flow_progress (request_id, flow_id, current_node_id, history)
          values (p_request_id, v_flow.id, v_current_node_id, v_history);
        end if;
        return;
      end if;

      -- 落在 approver 节点
      if v_consumed then
        -- 本次调用已在上一节点记过决定，停在下一审批节点，请求保持 pending
        if v_has_progress then
          update public.approval_flow_progress
             set current_node_id = v_current_node_id,
                 history = v_history,
                 updated_at = pg_catalog.now()
           where request_id = p_request_id;
        else
          insert into public.approval_flow_progress (request_id, flow_id, current_node_id, history)
          values (p_request_id, v_flow.id, v_current_node_id, v_history);
        end if;
        return;
      end if;

      -- 本次调用的决定就落在这个审批节点上
      v_approver_role := v_current_node -> 'data' ->> 'approver_role';
      v_actor_role := coalesce(public.my_role(), '');
      if v_approver_role = 'super_admin' and v_actor_role <> 'super_admin' then
        raise exception '该审批节点需要超管审批' using errcode = '42501';
      elsif v_approver_role = 'admin' and v_actor_role not in ('admin', 'super_admin') then
        raise exception '该审批节点需要管理员审批' using errcode = '42501';
      end if;

      -- 同一人不能在同一请求的两个 approver 节点上都批
      select exists(
        select 1 from pg_catalog.jsonb_array_elements(v_history) as h
         where h.value ->> 'approver' = v_actor::text
      ) into v_already;
      if v_already then
        raise exception '同一审批人不能在同一请求上重复审批' using errcode = '42501';
      end if;

      if not p_approve then
        -- 任一节点点“拒绝”立即驳回
        v_history := v_history || pg_catalog.jsonb_build_object(
          'node_id', v_current_node_id,
          'node_label', v_current_node -> 'data' ->> 'label',
          'approver', v_actor,
          'decision', 'reject',
          'note', nullif(pg_catalog.btrim(p_note), ''),
          'at', pg_catalog.now()
        );

        if v_has_progress then
          update public.approval_flow_progress
             set current_node_id = v_current_node_id,
                 history = v_history,
                 updated_at = pg_catalog.now()
           where request_id = p_request_id;
        else
          insert into public.approval_flow_progress (request_id, flow_id, current_node_id, history)
          values (p_request_id, v_flow.id, v_current_node_id, v_history);
        end if;

        update admin_private.sensitive_action_requests
           set status = 'rejected',
               decided_by = v_actor,
               decided_at = pg_catalog.now(),
               decision_note = nullif(pg_catalog.btrim(p_note), '')
         where id = p_request_id;

        insert into public.admin_audit_logs(actor, action, target, detail)
        values (
          v_actor, 'sensitive_action_rejected', v_request.target_user_id,
          pg_catalog.jsonb_build_object(
            'request_id', v_request.id,
            'requested_by', v_request.requester_id,
            'rejected_by', v_actor,
            'action_type', v_request.action_type,
            'note', nullif(pg_catalog.btrim(p_note), ''),
            'flow_id', v_flow.id
          )
        );
        return;
      end if;

      -- 通过：记入 history，沿第一条出边走到下一节点继续循环
      v_history := v_history || pg_catalog.jsonb_build_object(
        'node_id', v_current_node_id,
        'node_label', v_current_node -> 'data' ->> 'label',
        'approver', v_actor,
        'decision', 'approve',
        'note', nullif(pg_catalog.btrim(p_note), ''),
        'at', pg_catalog.now()
      );
      v_consumed := true;

      select * into v_edge
        from pg_catalog.jsonb_array_elements(v_flow.edges) as e
       where e.value ->> 'source' = v_current_node_id
       limit 1;
      if v_edge is null then
        raise exception '审批节点缺少出边：%' , v_current_node_id using errcode = '22023';
      end if;
      v_current_node_id := v_edge ->> 'target';
    end loop;
  end if;

  -- ---- 无已启用流程：旧双人审批路径，一字不动 ----
  if p_approve then
    if v_request.action_type = 'delete_member_account' then
      if v_target_role <> 'member' then
        raise exception 'target is no longer a regular member';
      end if;

      insert into public.admin_audit_logs(actor, action, target, detail)
      values (
        v_actor, 'delete_member_account_approved', v_request.target_user_id,
        pg_catalog.jsonb_build_object(
          'request_id', v_request.id,
          'requested_by', v_request.requester_id,
          'approved_by', v_actor,
          'username', v_target_username,
          'reason', v_request.reason
        )
      );

      delete from auth.users where id = v_request.target_user_id;
      if not found then
        raise exception 'auth account not found';
      end if;
    elsif v_request.action_type = 'set_role' then
      if v_target_role = 'super_admin'
         or v_request.requested_role not in ('member', 'admin')
         or v_request.requested_role = v_target_role then
        raise exception 'role change is no longer valid';
      end if;

      update public.profiles
         set role = v_request.requested_role
       where id = v_request.target_user_id;

      insert into public.admin_audit_logs(actor, action, target, detail)
      values (
        v_actor, 'set_role_approved', v_request.target_user_id,
        pg_catalog.jsonb_build_object(
          'request_id', v_request.id,
          'requested_by', v_request.requester_id,
          'approved_by', v_actor,
          'from', v_target_role,
          'to', v_request.requested_role,
          'reason', v_request.reason
        )
      );
    else
      raise exception 'unsupported action type';
    end if;

    update admin_private.sensitive_action_requests
       set status = 'approved',
           decided_by = v_actor,
           decided_at = pg_catalog.now(),
           decision_note = nullif(pg_catalog.btrim(p_note), '')
     where id = p_request_id;
  else
    update admin_private.sensitive_action_requests
       set status = 'rejected',
           decided_by = v_actor,
           decided_at = pg_catalog.now(),
           decision_note = nullif(pg_catalog.btrim(p_note), '')
     where id = p_request_id;

    insert into public.admin_audit_logs(actor, action, target, detail)
    values (
      v_actor, 'sensitive_action_rejected', v_request.target_user_id,
      pg_catalog.jsonb_build_object(
        'request_id', v_request.id,
        'requested_by', v_request.requester_id,
        'rejected_by', v_actor,
        'action_type', v_request.action_type,
        'note', nullif(pg_catalog.btrim(p_note), '')
      )
    );
  end if;
end;
$function$
;

revoke all on function public.admin_decide_sensitive_action(uuid, boolean, text) from public, anon;
grant execute on function public.admin_decide_sensitive_action(uuid, boolean, text) to authenticated;

commit;
