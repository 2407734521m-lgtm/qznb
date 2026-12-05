-- 批次1-C 内容盲区管理：相册照片 / 时间线 / 心愿 / 时光胶囊统一隐藏与软删除
--
-- 必要性：这四类内容此前管理员只能硬删（或完全管不了），没有「隐藏（可恢复）」与
--   「软删除（可撤销）」能力，违规内容只能删了了事、误删不可恢复。新增
--   hidden_at/hidden_reason/hidden_by/deleted_at 四列 + 统一 RPC admin_moderate_content，
--   让管理员可隐藏/恢复/删除/撤销删除，作者本人仍能看到自己的隐藏内容并收到提示。
-- 影响：只加列（默认 NULL）、收紧 4 条 SELECT 策略、改 2 个胶囊 RPC 的可见性判断、
--   新增 2 个管理员 RPC 与 1 个防篡改触发器。不改任何现有行数据；新列全为 NULL 时
--   成员端可见性与改前完全一致。胶囊 content/title 的列级收紧（PR #779）不动：
--   本迁移不给 content/title 新增任何 SELECT 授权，admin_list_time_capsules_meta
--   只回元数据、绝不回 content。
-- 回滚：drop 两个新 RPC 与触发器；4 条 SELECT 策略按迁移前原文重建（见 PR 说明）；
--   list_time_capsules/read_time_capsule 按迁移前定义重建；新列可保留（NULL 无副作用）
--   或 alter table drop column。审计日志 admin_audit_logs 的历史行不受影响。
--
-- 审计说明：admin_audit_logs.target 是 uuid 列，装不下 "kind:id" 文本，且现有
--   log_admin_action 本来就不写 target。本迁移走 log_admin_action('moderate_content', …)，
--   kind/id/action/reason/prev/new 全写进 detail jsonb，批次3 撤销读 detail 即可。

begin;

-- 1) 加列（幂等）。time_capsules 的 deleted_at 已存在，只补 hidden 三列。
alter table public.album_photos
  add column if not exists hidden_at timestamptz,
  add column if not exists hidden_reason text,
  add column if not exists hidden_by uuid,
  add column if not exists deleted_at timestamptz;

alter table public.timelines
  add column if not exists hidden_at timestamptz,
  add column if not exists hidden_reason text,
  add column if not exists hidden_by uuid,
  add column if not exists deleted_at timestamptz;

alter table public.wishes
  add column if not exists hidden_at timestamptz,
  add column if not exists hidden_reason text,
  add column if not exists hidden_by uuid,
  add column if not exists deleted_at timestamptz;

alter table public.time_capsules
  add column if not exists hidden_at timestamptz,
  add column if not exists hidden_reason text,
  add column if not exists hidden_by uuid;

-- 新列的 SELECT 授权（表级授权已存在时为无操作；胶囊是列级授权，必须显式给元数据列）。
-- 注意：绝不给 time_capsules.content / title 新增 SELECT（PR #779 红线）。
grant select (hidden_at, hidden_reason, hidden_by, deleted_at) on public.album_photos to authenticated;
grant select (hidden_at, hidden_reason, hidden_by, deleted_at) on public.timelines to authenticated;
grant select (hidden_at, hidden_reason, hidden_by, deleted_at) on public.wishes to authenticated, anon;
grant select (hidden_at, hidden_reason, hidden_by) on public.time_capsules to authenticated;

-- 2) RLS 收紧：隐藏/软删内容只对作者本人与管理员可见。
--    迁移前原文：ap_sel = is_member()；t_sel = 作者 OR (成员 AND 作者已入班)；
--    w_sel = true；tc_sel = 公开 OR 作者 OR 管理员。

drop policy if exists ap_sel on public.album_photos;
create policy ap_sel on public.album_photos for select using (
  is_member() and (
    (hidden_at is null and deleted_at is null)
    or uploaded_by = auth.uid()
    or my_role() = any (array['admin', 'super_admin'])
  )
);

drop policy if exists t_sel on public.timelines;
create policy t_sel on public.timelines for select using (
  profile_id = auth.uid()
  or my_role() = any (array['admin', 'super_admin'])
  or (
    is_member()
    and exists (select 1 from profiles p where p.id = timelines.profile_id and p.joined)
    and hidden_at is null
    and deleted_at is null
  )
);

drop policy if exists w_sel on public.wishes;
create policy w_sel on public.wishes for select using (
  (hidden_at is null and deleted_at is null)
  or author_id = auth.uid()
  or my_role() = any (array['admin', 'super_admin'])
);

drop policy if exists tc_sel on public.time_capsules;
create policy tc_sel on public.time_capsules for select using (
  (is_public = true or auth.uid() = author_id or my_role() = any (array['admin', 'super_admin']))
  and (hidden_at is null or auth.uid() = author_id or my_role() = any (array['admin', 'super_admin']))
  and (deleted_at is null or auth.uid() = author_id or my_role() = any (array['admin', 'super_admin']))
);

-- 3) 防篡改触发器：普通成员不能改审核列。
--    胶囊例外：作者自己的回收站软删/恢复（deleted_at）在未被隐藏时放行；
--    管理员删除胶囊时会同时置 hidden_at（见下方 RPC），作者因此无法自行撤销管理员的删除。
create or replace function public.guard_moderation_columns()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- 直接数据库 / service_role 上下文（auth.uid() 为空）放行：PostgREST 登录请求必有 uid。
  if auth.uid() is null then
    return new;
  end if;
  if coalesce(public.my_role(), '') in ('admin', 'super_admin') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.hidden_at := null;
    new.hidden_reason := null;
    new.hidden_by := null;
    new.deleted_at := null;
    return new;
  end if;

  if new.hidden_at is distinct from old.hidden_at
     or new.hidden_reason is distinct from old.hidden_reason
     or new.hidden_by is distinct from old.hidden_by then
    raise exception 'moderation columns are admin-only' using errcode = '42501';
  end if;

  if tg_table_name = 'time_capsules' then
    if old.hidden_at is not null and new.deleted_at is distinct from old.deleted_at then
      raise exception 'moderated capsule cannot be restored by author' using errcode = '42501';
    end if;
  elsif new.deleted_at is distinct from old.deleted_at then
    raise exception 'moderation columns are admin-only' using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists guard_moderation_columns on public.album_photos;
create trigger guard_moderation_columns before insert or update on public.album_photos
  for each row execute function public.guard_moderation_columns();

drop trigger if exists guard_moderation_columns on public.timelines;
create trigger guard_moderation_columns before insert or update on public.timelines
  for each row execute function public.guard_moderation_columns();

drop trigger if exists guard_moderation_columns on public.wishes;
create trigger guard_moderation_columns before insert or update on public.wishes
  for each row execute function public.guard_moderation_columns();

drop trigger if exists guard_moderation_columns on public.time_capsules;
create trigger guard_moderation_columns before insert or update on public.time_capsules
  for each row execute function public.guard_moderation_columns();

-- 4) 统一审核 RPC。批次1-B 将在此函数上扩展 post/comment/love/song 分支：
--    在下方 if/elsif 链中加新分支即可，权限校验与审计写入已统一处理。
--    p_id 用 text 以兼容 bigint 与 uuid 两种主键。
create or replace function public.admin_moderate_content(
  p_kind text,
  p_id text,
  p_action text,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_id bigint;
  v_prev jsonb;
  v_new jsonb;
  v_now timestamptz := pg_catalog.now();
  v_reason text := nullif(pg_catalog.btrim(coalesce(p_reason, '')), '');
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  v_role := public.my_role();
  if v_role is null or v_role not in ('admin', 'super_admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_action not in ('hide', 'restore', 'delete', 'undelete') then
    raise exception 'invalid action' using errcode = '22023';
  end if;
  begin
    v_id := p_id::bigint;
  exception when others then
    raise exception 'invalid id' using errcode = '22023';
  end;

  if p_kind = 'album_photo' then
    select pg_catalog.jsonb_build_object(
      'hidden_at', hidden_at, 'hidden_reason', hidden_reason,
      'hidden_by', hidden_by, 'deleted_at', deleted_at)
    into v_prev from public.album_photos where id = v_id;
    if not found then raise exception 'not found' using errcode = 'P0002'; end if;
    update public.album_photos set
      hidden_at = case when p_action = 'hide' then v_now when p_action = 'restore' then null else hidden_at end,
      hidden_reason = case when p_action = 'hide' then v_reason when p_action = 'restore' then null else hidden_reason end,
      hidden_by = case when p_action = 'hide' then auth.uid() when p_action = 'restore' then null else hidden_by end,
      deleted_at = case when p_action = 'delete' then v_now when p_action = 'undelete' then null else deleted_at end
    where id = v_id
    returning pg_catalog.jsonb_build_object(
      'hidden_at', hidden_at, 'hidden_reason', hidden_reason,
      'hidden_by', hidden_by, 'deleted_at', deleted_at)
    into v_new;

  elsif p_kind = 'timeline' then
    select pg_catalog.jsonb_build_object(
      'hidden_at', hidden_at, 'hidden_reason', hidden_reason,
      'hidden_by', hidden_by, 'deleted_at', deleted_at)
    into v_prev from public.timelines where id = v_id;
    if not found then raise exception 'not found' using errcode = 'P0002'; end if;
    update public.timelines set
      hidden_at = case when p_action = 'hide' then v_now when p_action = 'restore' then null else hidden_at end,
      hidden_reason = case when p_action = 'hide' then v_reason when p_action = 'restore' then null else hidden_reason end,
      hidden_by = case when p_action = 'hide' then auth.uid() when p_action = 'restore' then null else hidden_by end,
      deleted_at = case when p_action = 'delete' then v_now when p_action = 'undelete' then null else deleted_at end
    where id = v_id
    returning pg_catalog.jsonb_build_object(
      'hidden_at', hidden_at, 'hidden_reason', hidden_reason,
      'hidden_by', hidden_by, 'deleted_at', deleted_at)
    into v_new;

  elsif p_kind = 'wish' then
    select pg_catalog.jsonb_build_object(
      'hidden_at', hidden_at, 'hidden_reason', hidden_reason,
      'hidden_by', hidden_by, 'deleted_at', deleted_at)
    into v_prev from public.wishes where id = v_id;
    if not found then raise exception 'not found' using errcode = 'P0002'; end if;
    update public.wishes set
      hidden_at = case when p_action = 'hide' then v_now when p_action = 'restore' then null else hidden_at end,
      hidden_reason = case when p_action = 'hide' then v_reason when p_action = 'restore' then null else hidden_reason end,
      hidden_by = case when p_action = 'hide' then auth.uid() when p_action = 'restore' then null else hidden_by end,
      deleted_at = case when p_action = 'delete' then v_now when p_action = 'undelete' then null else deleted_at end
    where id = v_id
    returning pg_catalog.jsonb_build_object(
      'hidden_at', hidden_at, 'hidden_reason', hidden_reason,
      'hidden_by', hidden_by, 'deleted_at', deleted_at)
    into v_new;

  elsif p_kind = 'capsule' then
    select pg_catalog.jsonb_build_object(
      'hidden_at', hidden_at, 'hidden_reason', hidden_reason,
      'hidden_by', hidden_by, 'deleted_at', deleted_at)
    into v_prev from public.time_capsules where id = v_id;
    if not found then raise exception 'not found' using errcode = 'P0002'; end if;
    -- 胶囊删除同时置隐藏：作者有回收站自助恢复通道，若只写 deleted_at，
    -- 作者可自行撤销管理员的删除。撤销删除后仍为隐藏状态，管理员再点「恢复」才完全可见。
    update public.time_capsules set
      hidden_at = case
        when p_action = 'hide' then v_now
        when p_action = 'restore' then null
        when p_action = 'delete' then coalesce(hidden_at, v_now)
        else hidden_at end,
      hidden_reason = case
        when p_action = 'hide' then v_reason
        when p_action = 'restore' then null
        when p_action = 'delete' then coalesce(hidden_reason, v_reason, '管理员删除')
        else hidden_reason end,
      hidden_by = case
        when p_action = 'hide' then auth.uid()
        when p_action = 'restore' then null
        when p_action = 'delete' then coalesce(hidden_by, auth.uid())
        else hidden_by end,
      deleted_at = case when p_action = 'delete' then v_now when p_action = 'undelete' then null else deleted_at end
    where id = v_id
    returning pg_catalog.jsonb_build_object(
      'hidden_at', hidden_at, 'hidden_reason', hidden_reason,
      'hidden_by', hidden_by, 'deleted_at', deleted_at)
    into v_new;

  else
    raise exception 'invalid kind' using errcode = '22023';
  end if;

  perform public.log_admin_action('moderate_content',
    pg_catalog.jsonb_build_object(
      'kind', p_kind, 'id', p_id, 'action', p_action,
      'reason', v_reason, 'prev', v_prev, 'new', v_new)::text);

  return pg_catalog.jsonb_build_object(
    'kind', p_kind, 'id', p_id, 'action', p_action, 'state', v_new);
end;
$$;

revoke execute on function public.admin_moderate_content(text, text, text, text) from public;
grant execute on function public.admin_moderate_content(text, text, text, text) to authenticated, service_role;

-- 5) 胶囊元数据 RPC：仅管理员，只回元数据，绝不回 content。
--    hidden_reason 是管理员自己写的审核备注（元数据），一并回给后台展示。
create or replace function public.admin_list_time_capsules_meta()
returns table (
  id bigint,
  title text,
  author_id uuid,
  open_at date,
  is_public boolean,
  created_at timestamptz,
  deleted_at timestamptz,
  hidden_at timestamptz,
  hidden_reason text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or coalesce(public.my_role(), '') not in ('admin', 'super_admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    select c.id, c.title, c.author_id, c.open_at, c.is_public,
           c.created_at, c.deleted_at, c.hidden_at, c.hidden_reason
    from public.time_capsules c
    order by c.created_at desc
    limit 500;
end;
$$;

revoke execute on function public.admin_list_time_capsules_meta() from public;
grant execute on function public.admin_list_time_capsules_meta() to authenticated, service_role;

-- 6) 胶囊成员端 RPC 尊重 hidden_at。
--    list_time_capsules 返回类型新增 hidden_at/hidden_reason（原因仅作者与管理员可见），
--    须先 drop 再建；标题遮蔽与开启日期判断与改前一致（PR #779 红线不动）。

drop function if exists public.list_time_capsules(boolean);
create function public.list_time_capsules(p_trash boolean default false)
returns table (
  id bigint,
  author_id uuid,
  title text,
  open_at date,
  is_public boolean,
  created_at timestamp with time zone,
  deleted_at timestamp with time zone,
  hidden_at timestamp with time zone,
  hidden_reason text
)
language sql
stable
security definer
set search_path to 'public'
as $$
  select
    c.id,
    c.author_id,
    case
      when c.open_at <= current_date
        or c.author_id = (select auth.uid())
        or public.my_role() = any (array['admin', 'super_admin'])
      then c.title
      else null
    end,
    c.open_at,
    c.is_public,
    c.created_at,
    c.deleted_at,
    c.hidden_at,
    case
      when c.author_id = (select auth.uid())
        or public.my_role() = any (array['admin', 'super_admin'])
      then c.hidden_reason
      else null
    end
  from public.time_capsules c
  where
    (
      (not p_trash and c.deleted_at is null)
      or (p_trash and c.deleted_at is not null and c.author_id = (select auth.uid()))
    )
    and (
      c.is_public = true
      or c.author_id = (select auth.uid())
      or public.my_role() = any (array['admin', 'super_admin'])
    )
    and (
      c.hidden_at is null
      or c.author_id = (select auth.uid())
      or public.my_role() = any (array['admin', 'super_admin'])
    )
  order by
    (case when p_trash then c.deleted_at end) desc nulls last,
    c.open_at asc,
    c.id asc
  limit 50;
$$;

revoke execute on function public.list_time_capsules(boolean) from public;
grant execute on function public.list_time_capsules(boolean) to authenticated, service_role;

create or replace function public.read_time_capsule(p_id bigint)
returns table (
  id bigint,
  author_id uuid,
  title text,
  content text,
  open_at date,
  is_public boolean,
  created_at timestamp with time zone,
  deleted_at timestamp with time zone
)
language sql
stable
security definer
set search_path to 'public'
as $$
  select c.id, c.author_id, c.title, c.content, c.open_at, c.is_public, c.created_at, c.deleted_at
  from public.time_capsules c
  where c.id = p_id
    and c.deleted_at is null
    and (
      c.is_public = true
      or c.author_id = (select auth.uid())
      or public.my_role() = any (array['admin', 'super_admin'])
    )
    and (
      c.open_at <= current_date
      or c.author_id = (select auth.uid())
      or public.my_role() = any (array['admin', 'super_admin'])
    )
    and (
      c.hidden_at is null
      or c.author_id = (select auth.uid())
      or public.my_role() = any (array['admin', 'super_admin'])
    );
$$;

commit;
