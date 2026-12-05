-- 批次3-B 申诉与撤销：成员申诉通道 + 管理员操作撤销
--
-- 必要性：此前内容被隐藏/驳回、成员被纪律限制后，成员没有任何申诉通道，
--   只能私下找管理员；管理员误隐藏/误置顶后也没有「撤销上一步」能力，
--   只能手动再操作一次且审计链断裂。本迁移新增 appeals 表与 6 个 RPC：
--   成员对自己被隐藏/驳回/软删的内容与生效中纪律发起申诉，管理员在审核中心
--   通过（恢复内容/解除纪律）或驳回（带回复）；管理员可按审计记录撤销
--   moderate_content / post_pin_set 操作（恢复到操作前状态）。
-- 影响：新增 1 张表（appeals，初始为空）、1 个部分唯一索引、2 个触发器、
--   6 个新 RPC、1 个内部函数；admin_moderate_content 内部重构为调用内部函数
--   （行为不变，返回值新增 audit_id 字段，向后兼容）；admin_set_post_pin
--   返回值新增 audit_id、审计 detail 新增 prev/new 对象（旧字段保留）；
--   log_admin_action 改为委托 log_admin_action_id（签名与返回值不变）。
--   不改任何现有行数据；不放宽任何现有 RLS。胶囊申诉预览只回元数据，
--   绝不回 content（沿用 PR #779 红线）。
-- 回滚：drop 新 RPC/内部函数/触发器/索引与 appeals 表；admin_moderate_content
--   与 admin_set_post_pin 按迁移前定义重建（见 PR 说明）；log_admin_action
--   按迁移前定义重建并 drop log_admin_action_id。审计历史行不受影响。
--
-- 纪律申诉说明：纪律的施加/解除历来仅超管可为（admin_apply/revoke_member_
--   moderation 均要求 super_admin）。申诉通过解除纪律沿用同一权限口径：
--   只有超管能通过纪律申诉（内部逐条调用 admin_revoke_member_moderation），
--   普通管理员可驳回纪律申诉，但通过会明确报错提示需超管处理。

begin;

-- ---------------------------------------------------------------------------
-- 1) 审计写入返回 id：log_admin_action_id 做实际写入并返回新行 id；
--    log_admin_action 签名/返回值不变，改为委托它（旧调用点零改动）。
-- ---------------------------------------------------------------------------
create or replace function public.log_admin_action_id(p_action text, p_detail text default null)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_detail jsonb;
  v_action text := pg_catalog.btrim(coalesce(p_action, ''));
  v_id bigint;
begin
  if auth.uid() is null or coalesce(public.my_role(), '') not in ('admin', 'super_admin') then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  if v_action = '' or pg_catalog.char_length(v_action) > 100 then
    raise exception 'invalid audit action' using errcode = '22023';
  end if;

  if p_detail is null or p_detail = '' then
    v_detail := '{}'::jsonb;
  elsif pg_catalog.char_length(p_detail) > 16000 then
    v_detail := '{"_detail_omitted":"payload_too_large"}'::jsonb;
  else
    begin
      v_detail := p_detail::jsonb;
    exception when others then
      v_detail := '{"_detail_omitted":"invalid_json"}'::jsonb;
    end;
  end if;

  if pg_catalog.jsonb_typeof(v_detail) <> 'object' then
    v_detail := pg_catalog.jsonb_build_object('value', v_detail);
  end if;

  v_detail := v_detail || pg_catalog.jsonb_build_object(
    '_by', auth.uid()::text,
    '_at', pg_catalog.now()::text
  );

  insert into public.admin_audit_logs (actor, action, detail)
  values (auth.uid(), v_action, v_detail)
  returning id into v_id;
  return v_id;
end;
$$;

revoke execute on function public.log_admin_action_id(text, text) from public;
grant execute on function public.log_admin_action_id(text, text) to authenticated, service_role;

create or replace function public.log_admin_action(p_action text, p_detail text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.log_admin_action_id(p_action, p_detail);
end;
$$;

-- ---------------------------------------------------------------------------
-- 2) 统一审核内部函数：admin_moderate_content 的 per-kind 更新逻辑抽到这里，
--    申诉通过时复用同一路径（审计 detail 额外标注 via/appeal_id）。
--    不对 authenticated 开放执行权限，只供 SECURITY DEFINER 函数内部调用。
-- ---------------------------------------------------------------------------
create or replace function public.internal_moderate_apply(
  p_kind text,
  p_id text,
  p_action text,
  p_reason text default null,
  p_extra_detail jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id bigint;
  v_uuid uuid;
  v_prev jsonb;
  v_new jsonb;
  v_prev_status text;
  v_audit_id bigint;
  v_now timestamptz := pg_catalog.now();
  v_reason text := nullif(pg_catalog.btrim(coalesce(p_reason, '')), '');
begin
  if p_action not in ('hide', 'restore', 'delete', 'undelete') then
    raise exception 'invalid action' using errcode = '22023';
  end if;
  if p_kind in ('album_photo', 'timeline', 'wish', 'capsule', 'post', 'comment') then
    begin
      v_id := p_id::bigint;
    exception when others then
      raise exception 'invalid id' using errcode = '22023';
    end;
  elsif p_kind in ('love', 'song') then
    begin
      v_uuid := p_id::uuid;
    exception when others then
      raise exception 'invalid id' using errcode = '22023';
    end;
  end if;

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

  elsif p_kind = 'post' then
    select pg_catalog.jsonb_build_object(
      'moderation_status', moderation_status, 'hidden_reason', hidden_reason,
      'hidden_at', hidden_at, 'hidden_by', hidden_by, 'deleted_at', deleted_at)
    into v_prev from public.posts where id = v_id;
    if not found then raise exception 'not found' using errcode = 'P0002'; end if;
    update public.posts set
      moderation_status = case when p_action = 'hide' then 'hidden' when p_action = 'restore' then 'visible' else moderation_status end,
      hidden_reason = case when p_action = 'hide' then coalesce(v_reason, '管理员隐藏') when p_action = 'restore' then null else hidden_reason end,
      hidden_at = case when p_action = 'hide' then v_now when p_action = 'restore' then null else hidden_at end,
      hidden_by = case when p_action = 'hide' then auth.uid() when p_action = 'restore' then null else hidden_by end,
      deleted_at = case when p_action = 'delete' then v_now when p_action = 'undelete' then null else deleted_at end
    where id = v_id
    returning pg_catalog.jsonb_build_object(
      'moderation_status', moderation_status, 'hidden_reason', hidden_reason,
      'hidden_at', hidden_at, 'hidden_by', hidden_by, 'deleted_at', deleted_at)
    into v_new;

  elsif p_kind = 'comment' then
    select pg_catalog.jsonb_build_object(
      'moderation_status', moderation_status, 'hidden_reason', hidden_reason,
      'hidden_at', hidden_at, 'hidden_by', hidden_by, 'deleted_at', deleted_at)
    into v_prev from public.comments where id = v_id;
    if not found then raise exception 'not found' using errcode = 'P0002'; end if;
    update public.comments set
      moderation_status = case when p_action = 'hide' then 'hidden' when p_action = 'restore' then 'visible' else moderation_status end,
      hidden_reason = case when p_action = 'hide' then coalesce(v_reason, '管理员隐藏') when p_action = 'restore' then null else hidden_reason end,
      hidden_at = case when p_action = 'hide' then v_now when p_action = 'restore' then null else hidden_at end,
      hidden_by = case when p_action = 'hide' then auth.uid() when p_action = 'restore' then null else hidden_by end,
      deleted_at = case when p_action = 'delete' then v_now when p_action = 'undelete' then null else deleted_at end
    where id = v_id
    returning pg_catalog.jsonb_build_object(
      'moderation_status', moderation_status, 'hidden_reason', hidden_reason,
      'hidden_at', hidden_at, 'hidden_by', hidden_by, 'deleted_at', deleted_at)
    into v_new;

  elsif p_kind = 'love' then
    select pg_catalog.jsonb_build_object('status', status)
    into v_prev from public.love_wall_posts where id = v_uuid;
    if not found then raise exception 'not found' using errcode = 'P0002'; end if;
    if p_action = 'restore' then
      select h.prev_status into v_prev_status
      from public.moderation_hits h
      where h.source_kind = 'love' and h.source_id = p_id and h.resolved_at is null
        and h.prev_status in ('published', 'pending')
      order by h.created_at desc limit 1;
      if v_prev_status is null then
        select a.detail -> 'prev' ->> 'status' into v_prev_status
        from public.admin_audit_logs a
        where a.action = 'moderate_content'
          and a.detail ->> 'kind' = 'love' and a.detail ->> 'id' = p_id
          and a.detail ->> 'action' = 'hide'
        order by a.created_at desc limit 1;
      end if;
      if v_prev_status not in ('published', 'pending') then
        v_prev_status := 'published';
      end if;
    elsif p_action = 'undelete' then
      select a.detail -> 'prev' ->> 'status' into v_prev_status
      from public.admin_audit_logs a
      where a.action = 'moderate_content'
        and a.detail ->> 'kind' = 'love' and a.detail ->> 'id' = p_id
        and a.detail ->> 'action' = 'delete'
      order by a.created_at desc limit 1;
      if v_prev_status not in ('published', 'pending', 'hidden') then
        v_prev_status := 'published';
      end if;
    end if;
    update public.love_wall_posts set
      status = case
        when p_action = 'hide' then 'hidden'
        when p_action = 'restore' then v_prev_status
        when p_action = 'delete' then 'rejected'
        when p_action = 'undelete' then v_prev_status
        else status end,
      updated_at = v_now
    where id = v_uuid
    returning pg_catalog.jsonb_build_object('status', status)
    into v_new;

  elsif p_kind = 'song' then
    select pg_catalog.jsonb_build_object('status', status)
    into v_prev from public.song_posts where id = v_uuid;
    if not found then raise exception 'not found' using errcode = 'P0002'; end if;
    if p_action = 'restore' then
      select h.prev_status into v_prev_status
      from public.moderation_hits h
      where h.source_kind = 'song' and h.source_id = p_id and h.resolved_at is null
        and h.prev_status in ('published', 'pending')
      order by h.created_at desc limit 1;
      if v_prev_status is null then
        select a.detail -> 'prev' ->> 'status' into v_prev_status
        from public.admin_audit_logs a
        where a.action = 'moderate_content'
          and a.detail ->> 'kind' = 'song' and a.detail ->> 'id' = p_id
          and a.detail ->> 'action' = 'hide'
        order by a.created_at desc limit 1;
      end if;
      if v_prev_status not in ('published', 'pending') then
        v_prev_status := 'published';
      end if;
    elsif p_action = 'undelete' then
      select a.detail -> 'prev' ->> 'status' into v_prev_status
      from public.admin_audit_logs a
      where a.action = 'moderate_content'
        and a.detail ->> 'kind' = 'song' and a.detail ->> 'id' = p_id
        and a.detail ->> 'action' = 'delete'
      order by a.created_at desc limit 1;
      if v_prev_status not in ('published', 'pending', 'hidden') then
        v_prev_status := 'published';
      end if;
    end if;
    update public.song_posts set
      status = case
        when p_action = 'hide' then 'hidden'
        when p_action = 'restore' then v_prev_status
        when p_action = 'delete' then 'rejected'
        when p_action = 'undelete' then v_prev_status
        else status end,
      updated_at = v_now
    where id = v_uuid
    returning pg_catalog.jsonb_build_object('status', status)
    into v_new;

  else
    raise exception 'invalid kind' using errcode = '22023';
  end if;

  if p_action = 'restore' and p_kind in ('post', 'comment', 'love', 'song') then
    update public.moderation_hits
    set resolved_at = v_now, resolved_by = auth.uid()
    where source_kind = p_kind and source_id = p_id and resolved_at is null;
  end if;

  v_audit_id := public.log_admin_action_id('moderate_content',
    (pg_catalog.jsonb_build_object(
      'kind', p_kind, 'id', p_id, 'action', p_action,
      'reason', v_reason, 'prev', v_prev, 'new', v_new)
     || coalesce(p_extra_detail, '{}'::jsonb))::text);

  return pg_catalog.jsonb_build_object(
    'kind', p_kind, 'id', p_id, 'action', p_action,
    'state', v_new, 'prev', v_prev, 'audit_id', v_audit_id);
end;
$$;

revoke execute on function public.internal_moderate_apply(text, text, text, text, jsonb) from public;
revoke execute on function public.internal_moderate_apply(text, text, text, text, jsonb) from authenticated, anon;

-- admin_moderate_content：权限校验后委托内部函数，返回值新增 audit_id。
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
  v_result jsonb;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  v_role := public.my_role();
  if v_role is null or v_role not in ('admin', 'super_admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v_result := public.internal_moderate_apply(p_kind, p_id, p_action, p_reason, '{}'::jsonb);
  return pg_catalog.jsonb_build_object(
    'kind', p_kind, 'id', p_id, 'action', p_action,
    'state', v_result -> 'state', 'audit_id', v_result -> 'audit_id');
end;
$$;

revoke execute on function public.admin_moderate_content(text, text, text, text) from public;
grant execute on function public.admin_moderate_content(text, text, text, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3) 置顶 RPC：审计 detail 新增 prev/new 对象（旧扁平字段保留），返回 audit_id。
-- ---------------------------------------------------------------------------
create or replace function public.admin_set_post_pin(p_id bigint, p_pinned boolean, p_featured boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_post public.posts%rowtype;
  v_count integer;
  v_prev_pinned timestamptz;
  v_prev_featured boolean;
  v_audit_id bigint;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  v_role := public.my_role();
  if v_role is null or v_role not in ('admin', 'super_admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('posts_pin_slots'));

  select * into v_post from public.posts where id = p_id for update;
  if not found then
    raise exception 'not found';
  end if;
  if v_post.deleted_at is not null then
    raise exception '帖子已删除，不能置顶或精选';
  end if;

  v_prev_pinned := v_post.pinned_at;
  v_prev_featured := v_post.is_featured;

  if coalesce(p_pinned, false) and v_post.pinned_at is null then
    if v_post.moderation_status = 'hidden' then
      raise exception '已隐藏的帖子不能置顶，请先恢复显示';
    end if;
    select count(*) into v_count
    from public.posts
    where pinned_at is not null
      and deleted_at is null
      and moderation_status = 'visible';
    if v_count >= 3 then
      raise exception '置顶已满 3 条，请先取消一条';
    end if;
  end if;

  update public.posts
  set pinned_at = case
        when coalesce(p_pinned, false) then coalesce(pinned_at, pg_catalog.now())
        else null
      end,
      is_featured = coalesce(p_featured, false)
  where id = p_id
  returning * into v_post;

  select count(*) into v_count
  from public.posts
  where pinned_at is not null
    and deleted_at is null
    and moderation_status = 'visible';

  v_audit_id := public.log_admin_action_id(
    'post_pin_set',
    pg_catalog.jsonb_build_object(
      'id', p_id,
      'prev_pinned_at', v_prev_pinned,
      'pinned_at', v_post.pinned_at,
      'prev_featured', v_prev_featured,
      'featured', v_post.is_featured,
      'pinned_count', v_count,
      'prev', pg_catalog.jsonb_build_object('pinned_at', v_prev_pinned, 'is_featured', v_prev_featured),
      'new', pg_catalog.jsonb_build_object('pinned_at', v_post.pinned_at, 'is_featured', v_post.is_featured)
    )::text
  );

  return pg_catalog.jsonb_build_object(
    'id', v_post.id,
    'pinned_at', v_post.pinned_at,
    'is_featured', v_post.is_featured,
    'pinned_count', v_count,
    'audit_id', v_audit_id
  );
end;
$$;

revoke execute on function public.admin_set_post_pin(bigint, boolean, boolean) from public;
grant execute on function public.admin_set_post_pin(bigint, boolean, boolean) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4) appeals 表 + 部分唯一索引 + RLS + 防篡改触发器
-- ---------------------------------------------------------------------------
create table if not exists public.appeals (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  target_type text not null check (target_type in (
    'post', 'comment', 'love', 'song', 'album_photo', 'timeline', 'wish', 'capsule', 'discipline')),
  target_id text not null,
  reason text not null check (pg_catalog.char_length(pg_catalog.btrim(reason)) between 1 and 500),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  admin_reply text check (admin_reply is null or pg_catalog.char_length(admin_reply) <= 500),
  handled_by uuid,
  handled_at timestamptz,
  created_at timestamptz not null default pg_catalog.now()
);

create unique index if not exists appeals_one_pending_idx
  on public.appeals (profile_id, target_type, target_id)
  where status = 'pending';

create index if not exists appeals_status_created_idx
  on public.appeals (status, created_at);

alter table public.appeals enable row level security;

grant select, insert, update on public.appeals to authenticated;

drop policy if exists appeals_sel on public.appeals;
create policy appeals_sel on public.appeals for select using (
  profile_id = auth.uid()
  or coalesce(public.my_role(), '') in ('admin', 'super_admin')
);

drop policy if exists appeals_ins on public.appeals;
create policy appeals_ins on public.appeals for insert with check (
  profile_id = auth.uid() and status = 'pending'
);

-- UPDATE 策略放行本人行，真正的防篡改由下方触发器执行（沿用既有 guard 模式：
-- 成员尝试改任何列都会收到明确的 42501，而不是静默更新 0 行）。
drop policy if exists appeals_upd on public.appeals;
create policy appeals_upd on public.appeals for update using (
  profile_id = auth.uid()
  or coalesce(public.my_role(), '') in ('admin', 'super_admin')
) with check (
  profile_id = auth.uid()
  or coalesce(public.my_role(), '') in ('admin', 'super_admin')
);

-- 申诉目标校验：目标存在、属申诉人、且当前确为被隐藏/驳回/软删/纪律生效状态。
-- member_create_appeal 与 INSERT 触发器共用，保证直插表也绕不过校验。
create or replace function public.appeal_validate_target(
  p_profile_id uuid,
  p_target_type text,
  p_target_id text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id bigint;
  v_uuid uuid;
  v_owner uuid;
  v_eligible boolean := false;
begin
  if p_target_type in ('post', 'comment', 'album_photo', 'timeline', 'wish', 'capsule') then
    begin
      v_id := p_target_id::bigint;
    exception when others then
      raise exception '申诉目标编号无效' using errcode = '22023';
    end;
  elsif p_target_type in ('love', 'song') then
    begin
      v_uuid := p_target_id::uuid;
    exception when others then
      raise exception '申诉目标编号无效' using errcode = '22023';
    end;
  elsif p_target_type <> 'discipline' then
    raise exception '申诉目标类型无效' using errcode = '22023';
  end if;

  if p_target_type = 'post' then
    select author_id, (moderation_status = 'hidden' or deleted_at is not null)
      into v_owner, v_eligible from public.posts where id = v_id;
  elsif p_target_type = 'comment' then
    select author_id, (moderation_status = 'hidden' or deleted_at is not null)
      into v_owner, v_eligible from public.comments where id = v_id;
  elsif p_target_type = 'love' then
    select author_id, (status in ('hidden', 'rejected'))
      into v_owner, v_eligible from public.love_wall_posts where id = v_uuid;
  elsif p_target_type = 'song' then
    select author_id, (status in ('hidden', 'rejected'))
      into v_owner, v_eligible from public.song_posts where id = v_uuid;
  elsif p_target_type = 'album_photo' then
    select uploaded_by, (hidden_at is not null or deleted_at is not null)
      into v_owner, v_eligible from public.album_photos where id = v_id;
  elsif p_target_type = 'timeline' then
    select profile_id, (hidden_at is not null or deleted_at is not null)
      into v_owner, v_eligible from public.timelines where id = v_id;
  elsif p_target_type = 'wish' then
    select author_id, (hidden_at is not null or deleted_at is not null)
      into v_owner, v_eligible from public.wishes where id = v_id;
  elsif p_target_type = 'capsule' then
    -- 胶囊：管理员删除会同时置 hidden_by；作者自己回收站软删 hidden_by 为空，
    -- 走原回收站通道，不走申诉。
    select author_id, (hidden_by is not null and (hidden_at is not null or deleted_at is not null))
      into v_owner, v_eligible from public.time_capsules where id = v_id;
  elsif p_target_type = 'discipline' then
    if p_target_id is distinct from p_profile_id::text then
      raise exception '只能申诉自己的纪律处理' using errcode = '42501';
    end if;
    select exists (
      select 1 from admin_private.member_moderation_actions a
      where a.target_user_id = p_profile_id
        and a.action_type <> 'warning'
        and a.revoked_at is null
        and (a.expires_at is null or a.expires_at > pg_catalog.now())
    ) into v_eligible;
    v_owner := p_profile_id;
  end if;

  if p_target_type <> 'discipline' and not found then
    raise exception '申诉目标不存在' using errcode = 'P0002';
  end if;
  if v_owner is distinct from p_profile_id then
    raise exception '只能申诉自己的内容' using errcode = '42501';
  end if;
  if not coalesce(v_eligible, false) then
    raise exception '该内容当前不在可申诉状态（未被隐藏或处理已结束）' using errcode = '22023';
  end if;
end;
$$;

revoke execute on function public.appeal_validate_target(uuid, text, text) from public;
revoke execute on function public.appeal_validate_target(uuid, text, text) from authenticated, anon;

create or replace function public.guard_appeals()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if coalesce(public.my_role(), '') in ('admin', 'super_admin') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.profile_id is distinct from auth.uid() then
      raise exception '只能为自己提交申诉' using errcode = '42501';
    end if;
    if new.status <> 'pending' or new.admin_reply is not null
       or new.handled_by is not null or new.handled_at is not null then
      raise exception '申诉的初始状态不合法' using errcode = '42501';
    end if;
    perform public.appeal_validate_target(new.profile_id, new.target_type, new.target_id);
    return new;
  end if;

  raise exception '申诉提交后不能修改，处理结果由管理员填写' using errcode = '42501';
end;
$$;

drop trigger if exists guard_appeals on public.appeals;
create trigger guard_appeals before insert or update on public.appeals
  for each row execute function public.guard_appeals();

-- ---------------------------------------------------------------------------
-- 5) 成员提交申诉
-- ---------------------------------------------------------------------------
create or replace function public.member_create_appeal(
  p_target_type text,
  p_target_id text,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
  v_id bigint;
begin
  if v_uid is null then
    raise exception '请先登录' using errcode = '42501';
  end if;
  if v_reason = '' then
    raise exception '申诉理由不能为空' using errcode = '22023';
  end if;
  if pg_catalog.char_length(v_reason) > 500 then
    raise exception '申诉理由不能超过 500 字' using errcode = '22023';
  end if;

  perform public.appeal_validate_target(v_uid, p_target_type, p_target_id);

  if exists (
    select 1 from public.appeals
    where profile_id = v_uid and target_type = p_target_type
      and target_id = p_target_id and status = 'pending'
  ) then
    raise exception '已有待处理的申诉，请等待处理结果' using errcode = '22023';
  end if;

  begin
    insert into public.appeals (profile_id, target_type, target_id, reason)
    values (v_uid, p_target_type, p_target_id, v_reason)
    returning id into v_id;
  exception when unique_violation then
    raise exception '已有待处理的申诉，请等待处理结果' using errcode = '22023';
  end;

  return pg_catalog.jsonb_build_object('id', v_id, 'status', 'pending');
end;
$$;

revoke execute on function public.member_create_appeal(text, text, text) from public;
grant execute on function public.member_create_appeal(text, text, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6) 成员查看自己生效中的纪律（成员侧展示点数据源）
-- ---------------------------------------------------------------------------
create or replace function public.member_my_discipline()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_active jsonb;
begin
  if v_uid is null then
    raise exception '请先登录' using errcode = '42501';
  end if;
  select coalesce(pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object(
      'action_type', a.action_type,
      'reason', a.reason,
      'created_at', a.created_at,
      'expires_at', a.expires_at)
    order by a.created_at desc), '[]'::jsonb)
  into v_active
  from admin_private.member_moderation_actions a
  where a.target_user_id = v_uid
    and a.action_type <> 'warning'
    and a.revoked_at is null
    and (a.expires_at is null or a.expires_at > pg_catalog.now());

  return pg_catalog.jsonb_build_object(
    'active', v_active,
    'has_active', pg_catalog.jsonb_array_length(v_active) > 0);
end;
$$;

revoke execute on function public.member_my_discipline() from public;
grant execute on function public.member_my_discipline() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 7) 管理员查看申诉目标预览（胶囊只回元数据，绝不回 content）
-- ---------------------------------------------------------------------------
create or replace function public.admin_appeal_target(
  p_target_type text,
  p_target_id text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_id bigint;
  v_uuid uuid;
  v_result jsonb;
begin
  if auth.uid() is null or coalesce(public.my_role(), '') not in ('admin', 'super_admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if p_target_type in ('post', 'comment', 'album_photo', 'timeline', 'wish', 'capsule') then
    begin
      v_id := p_target_id::bigint;
    exception when others then
      return pg_catalog.jsonb_build_object('exists', false, 'target_type', p_target_type, 'target_id', p_target_id);
    end;
  elsif p_target_type in ('love', 'song') then
    begin
      v_uuid := p_target_id::uuid;
    exception when others then
      return pg_catalog.jsonb_build_object('exists', false, 'target_type', p_target_type, 'target_id', p_target_id);
    end;
  end if;

  if p_target_type = 'post' then
    select pg_catalog.jsonb_build_object(
      'exists', true, 'target_type', 'post', 'target_id', p_target_id,
      'title', null, 'excerpt', pg_catalog.left(content, 200),
      'author_id', author_id,
      'author_name', (select coalesce(p.display_name, p.username::text) from public.profiles p where p.id = posts.author_id),
      'state', moderation_status,
      'deleted', deleted_at is not null,
      'hidden_reason', hidden_reason, 'created_at', created_at)
    into v_result from public.posts where id = v_id;
  elsif p_target_type = 'comment' then
    select pg_catalog.jsonb_build_object(
      'exists', true, 'target_type', 'comment', 'target_id', p_target_id,
      'title', null, 'excerpt', pg_catalog.left(content, 200),
      'author_id', author_id,
      'author_name', (select coalesce(p.display_name, p.username::text) from public.profiles p where p.id = comments.author_id),
      'state', moderation_status,
      'deleted', deleted_at is not null,
      'hidden_reason', hidden_reason, 'created_at', created_at)
    into v_result from public.comments where id = v_id;
  elsif p_target_type = 'love' then
    select pg_catalog.jsonb_build_object(
      'exists', true, 'target_type', 'love', 'target_id', p_target_id,
      'title', recipient_name, 'excerpt', pg_catalog.left(content, 200),
      'author_id', author_id,
      'author_name', (select coalesce(p.display_name, p.username::text) from public.profiles p where p.id = love_wall_posts.author_id),
      'state', status,
      'deleted', status = 'rejected',
      'hidden_reason', null, 'created_at', created_at)
    into v_result from public.love_wall_posts where id = v_uuid;
  elsif p_target_type = 'song' then
    select pg_catalog.jsonb_build_object(
      'exists', true, 'target_type', 'song', 'target_id', p_target_id,
      'title', title, 'excerpt', pg_catalog.left(coalesce(description, ''), 200),
      'author_id', author_id,
      'author_name', (select coalesce(p.display_name, p.username::text) from public.profiles p where p.id = song_posts.author_id),
      'state', status,
      'deleted', status = 'rejected',
      'hidden_reason', null, 'created_at', created_at)
    into v_result from public.song_posts where id = v_uuid;
  elsif p_target_type = 'album_photo' then
    select pg_catalog.jsonb_build_object(
      'exists', true, 'target_type', 'album_photo', 'target_id', p_target_id,
      'title', caption, 'excerpt', pg_catalog.left(coalesce(caption, ''), 200),
      'author_id', uploaded_by,
      'author_name', (select coalesce(p.display_name, p.username::text) from public.profiles p where p.id = album_photos.uploaded_by),
      'state', case when deleted_at is not null then 'deleted' when hidden_at is not null then 'hidden' else 'visible' end,
      'deleted', deleted_at is not null,
      'hidden_reason', hidden_reason, 'created_at', created_at)
    into v_result from public.album_photos where id = v_id;
  elsif p_target_type = 'timeline' then
    select pg_catalog.jsonb_build_object(
      'exists', true, 'target_type', 'timeline', 'target_id', p_target_id,
      'title', title, 'excerpt', pg_catalog.left(coalesce(content, ''), 200),
      'author_id', profile_id,
      'author_name', (select coalesce(p.display_name, p.username::text) from public.profiles p where p.id = timelines.profile_id),
      'state', case when deleted_at is not null then 'deleted' when hidden_at is not null then 'hidden' else 'visible' end,
      'deleted', deleted_at is not null,
      'hidden_reason', hidden_reason, 'created_at', created_at)
    into v_result from public.timelines where id = v_id;
  elsif p_target_type = 'wish' then
    select pg_catalog.jsonb_build_object(
      'exists', true, 'target_type', 'wish', 'target_id', p_target_id,
      'title', null, 'excerpt', pg_catalog.left(content, 200),
      'author_id', author_id,
      'author_name', (select coalesce(p.display_name, p.username::text) from public.profiles p where p.id = wishes.author_id),
      'state', case when deleted_at is not null then 'deleted' when hidden_at is not null then 'hidden' else 'visible' end,
      'deleted', deleted_at is not null,
      'hidden_reason', hidden_reason, 'created_at', created_at)
    into v_result from public.wishes where id = v_id;
  elsif p_target_type = 'capsule' then
    select pg_catalog.jsonb_build_object(
      'exists', true, 'target_type', 'capsule', 'target_id', p_target_id,
      'title', title, 'excerpt', null,
      'open_at', open_at, 'is_public', is_public,
      'author_id', author_id,
      'author_name', (select coalesce(p.display_name, p.username::text) from public.profiles p where p.id = time_capsules.author_id),
      'state', case when deleted_at is not null then 'deleted' when hidden_at is not null then 'hidden' else 'visible' end,
      'deleted', deleted_at is not null,
      'hidden_reason', hidden_reason, 'created_at', created_at)
    into v_result from public.time_capsules where id = v_id;
  elsif p_target_type = 'discipline' then
    if p_target_id !~ '^[0-9a-fA-F-]{36}$' then
      return pg_catalog.jsonb_build_object('exists', false, 'target_type', p_target_type, 'target_id', p_target_id);
    end if;
    select pg_catalog.jsonb_build_object(
      'exists', true, 'target_type', 'discipline', 'target_id', p_target_id,
      'title', pg_catalog.string_agg(a.action_type, '、' order by a.created_at desc),
      'excerpt', pg_catalog.left(pg_catalog.max(a.reason), 200),
      'author_id', p_target_id::uuid,
      'author_name', (select coalesce(p.display_name, p.username::text) from public.profiles p where p.id = p_target_id::uuid),
      'state', 'active',
      'deleted', false,
      'hidden_reason', pg_catalog.max(a.reason),
      'created_at', pg_catalog.min(a.created_at))
    into v_result
    from admin_private.member_moderation_actions a
    where a.target_user_id = p_target_id::uuid
      and a.action_type <> 'warning'
      and a.revoked_at is null
      and (a.expires_at is null or a.expires_at > pg_catalog.now())
    having pg_catalog.count(*) > 0;
  else
    raise exception 'invalid target type' using errcode = '22023';
  end if;

  if v_result is null then
    return pg_catalog.jsonb_build_object(
      'exists', false, 'target_type', p_target_type, 'target_id', p_target_id);
  end if;
  return v_result;
end;
$$;

revoke execute on function public.admin_appeal_target(text, text) from public;
grant execute on function public.admin_appeal_target(text, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 8) 管理员处理申诉：通过 → 恢复内容 / 解除纪律；驳回 → 只记回复。
-- ---------------------------------------------------------------------------
create or replace function public.admin_decide_appeal(
  p_id bigint,
  p_approve boolean,
  p_reply text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_appeal public.appeals%rowtype;
  v_reply text := nullif(pg_catalog.btrim(coalesce(p_reply, '')), '');
  v_target_prev jsonb;
  v_audit_id bigint;
  v_revoke_reason text;
  r record;
  v_deleted boolean;
  v_hidden boolean;
  v_status text;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  v_role := public.my_role();
  if v_role is null or v_role not in ('admin', 'super_admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_reply is not null and pg_catalog.char_length(v_reply) > 500 then
    raise exception '回复不能超过 500 字' using errcode = '22023';
  end if;

  select * into v_appeal from public.appeals where id = p_id for update;
  if not found then
    raise exception '申诉不存在' using errcode = 'P0002';
  end if;
  if v_appeal.status <> 'pending' then
    raise exception '这条申诉已经处理过了' using errcode = '22023';
  end if;

  v_target_prev := public.admin_appeal_target(v_appeal.target_type, v_appeal.target_id);

  if coalesce(p_approve, false) then
    if v_appeal.target_type = 'discipline' then
      if v_role <> 'super_admin' then
        raise exception '纪律申诉的通过需要超级管理员处理' using errcode = '42501';
      end if;
      v_revoke_reason := case
        when v_reply is not null and pg_catalog.char_length(v_reply) >= 8
          then pg_catalog.left(v_reply, 300)
        else '申诉通过，解除限制' end;
      for r in
        select a.id from admin_private.member_moderation_actions a
        where a.target_user_id = v_appeal.profile_id
          and a.action_type <> 'warning'
          and a.revoked_at is null
          and (a.expires_at is null or a.expires_at > pg_catalog.now())
        order by a.created_at
      loop
        perform public.admin_revoke_member_moderation(r.id, v_revoke_reason);
      end loop;
    else
      -- 按目标当前状态决定恢复动作：软删先撤销删除，隐藏再恢复显示。
      if v_appeal.target_type = 'post' then
        select deleted_at is not null, moderation_status = 'hidden' into v_deleted, v_hidden
          from public.posts where id = v_appeal.target_id::bigint;
      elsif v_appeal.target_type = 'comment' then
        select deleted_at is not null, moderation_status = 'hidden' into v_deleted, v_hidden
          from public.comments where id = v_appeal.target_id::bigint;
      elsif v_appeal.target_type = 'album_photo' then
        select deleted_at is not null, hidden_at is not null into v_deleted, v_hidden
          from public.album_photos where id = v_appeal.target_id::bigint;
      elsif v_appeal.target_type = 'timeline' then
        select deleted_at is not null, hidden_at is not null into v_deleted, v_hidden
          from public.timelines where id = v_appeal.target_id::bigint;
      elsif v_appeal.target_type = 'wish' then
        select deleted_at is not null, hidden_at is not null into v_deleted, v_hidden
          from public.wishes where id = v_appeal.target_id::bigint;
      elsif v_appeal.target_type = 'capsule' then
        select deleted_at is not null, hidden_at is not null into v_deleted, v_hidden
          from public.time_capsules where id = v_appeal.target_id::bigint;
      elsif v_appeal.target_type = 'love' then
        select status into v_status from public.love_wall_posts where id = v_appeal.target_id::uuid;
        v_deleted := v_status = 'rejected';
        v_hidden := v_status = 'hidden';
      elsif v_appeal.target_type = 'song' then
        select status into v_status from public.song_posts where id = v_appeal.target_id::uuid;
        v_deleted := v_status = 'rejected';
        v_hidden := v_status = 'hidden';
      end if;

      if coalesce(v_deleted, false) then
        perform public.internal_moderate_apply(
          v_appeal.target_type, v_appeal.target_id, 'undelete', null,
          pg_catalog.jsonb_build_object('via', 'appeal', 'appeal_id', v_appeal.id));
      end if;
      if coalesce(v_hidden, false) then
        perform public.internal_moderate_apply(
          v_appeal.target_type, v_appeal.target_id, 'restore', null,
          pg_catalog.jsonb_build_object('via', 'appeal', 'appeal_id', v_appeal.id));
      end if;
    end if;
  end if;

  update public.appeals
  set status = case when coalesce(p_approve, false) then 'approved' else 'rejected' end,
      admin_reply = v_reply,
      handled_by = auth.uid(),
      handled_at = pg_catalog.now()
  where id = p_id;

  v_audit_id := public.log_admin_action_id('appeal_decide',
    pg_catalog.jsonb_build_object(
      'appeal_id', v_appeal.id,
      'decision', case when coalesce(p_approve, false) then 'approved' else 'rejected' end,
      'target_type', v_appeal.target_type,
      'target_id', v_appeal.target_id,
      'profile_id', v_appeal.profile_id,
      'prev_status', v_appeal.status,
      'target_prev', v_target_prev,
      'reply', v_reply)::text);

  -- 纪律通过时 admin_revoke_member_moderation 已逐条通知成员，这里不再重复发。
  if not (coalesce(p_approve, false) and v_appeal.target_type = 'discipline') then
    insert into public.notifications (profile_id, type, title, body, link, is_read)
    values (
      v_appeal.profile_id,
      'moderation',
      '申诉处理结果',
      case when coalesce(p_approve, false)
        then '你的申诉已通过，相关内容已恢复显示。'
        else '你的申诉未通过。' end
        || case when v_reply is not null then E'\n管理员回复：' || v_reply else '' end,
      null,
      false
    );
  end if;

  return pg_catalog.jsonb_build_object(
    'id', v_appeal.id,
    'status', case when coalesce(p_approve, false) then 'approved' else 'rejected' end,
    'audit_id', v_audit_id);
end;
$$;

revoke execute on function public.admin_decide_appeal(bigint, boolean, text) from public;
grant execute on function public.admin_decide_appeal(bigint, boolean, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 9) 管理员撤销操作：按审计 detail.prev 把目标恢复到操作前状态。
-- ---------------------------------------------------------------------------
create or replace function public.admin_undo_moderation(p_audit_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_audit public.admin_audit_logs%rowtype;
  v_kind text;
  v_target_id text;
  v_prev jsonb;
  v_before jsonb;
  v_after jsonb;
  v_id bigint;
  v_uuid uuid;
  v_rows integer;
  v_new_audit_id bigint;
  v_prev_pinned timestamptz;
  v_prev_featured boolean;
  v_post public.posts%rowtype;
  v_count integer;
  v_status text;
  v_now timestamptz := pg_catalog.now();
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  v_role := public.my_role();
  if v_role is null or v_role not in ('admin', 'super_admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select * into v_audit from public.admin_audit_logs where id = p_audit_id;
  if not found then
    raise exception '审计记录不存在' using errcode = 'P0002';
  end if;

  if exists (
    select 1 from public.admin_audit_logs u
    where u.action = 'moderate_undo' and u.detail ->> 'undo_of' = p_audit_id::text
  ) then
    raise exception '这条操作已经撤销过了' using errcode = '22023';
  end if;

  if v_audit.action = 'moderate_content' then
    v_kind := v_audit.detail ->> 'kind';
    v_target_id := v_audit.detail ->> 'id';
    v_prev := v_audit.detail -> 'prev';
    if v_kind is null or v_target_id is null or v_prev is null
       or pg_catalog.jsonb_typeof(v_prev) <> 'object' then
      raise exception '这条操作缺少操作前状态，无法撤销' using errcode = '22023';
    end if;

    if v_kind in ('album_photo', 'timeline', 'wish', 'capsule', 'post', 'comment') then
      begin
        v_id := v_target_id::bigint;
      exception when others then
        raise exception '审计记录的目标编号无效，无法撤销' using errcode = '22023';
      end;
    elsif v_kind in ('love', 'song') then
      begin
        v_uuid := v_target_id::uuid;
      exception when others then
        raise exception '审计记录的目标编号无效，无法撤销' using errcode = '22023';
      end;
    else
      raise exception '这条操作的类型不可撤销' using errcode = '22023';
    end if;

    if v_kind = 'album_photo' then
      select pg_catalog.jsonb_build_object('hidden_at', hidden_at, 'hidden_reason', hidden_reason, 'hidden_by', hidden_by, 'deleted_at', deleted_at)
        into v_before from public.album_photos where id = v_id;
      if not found then raise exception '目标已被彻底删除，无法撤销' using errcode = '22023'; end if;
      update public.album_photos set
        hidden_at = (v_prev ->> 'hidden_at')::timestamptz,
        hidden_reason = v_prev ->> 'hidden_reason',
        hidden_by = (v_prev ->> 'hidden_by')::uuid,
        deleted_at = (v_prev ->> 'deleted_at')::timestamptz
      where id = v_id
      returning pg_catalog.jsonb_build_object('hidden_at', hidden_at, 'hidden_reason', hidden_reason, 'hidden_by', hidden_by, 'deleted_at', deleted_at)
      into v_after;

    elsif v_kind = 'timeline' then
      select pg_catalog.jsonb_build_object('hidden_at', hidden_at, 'hidden_reason', hidden_reason, 'hidden_by', hidden_by, 'deleted_at', deleted_at)
        into v_before from public.timelines where id = v_id;
      if not found then raise exception '目标已被彻底删除，无法撤销' using errcode = '22023'; end if;
      update public.timelines set
        hidden_at = (v_prev ->> 'hidden_at')::timestamptz,
        hidden_reason = v_prev ->> 'hidden_reason',
        hidden_by = (v_prev ->> 'hidden_by')::uuid,
        deleted_at = (v_prev ->> 'deleted_at')::timestamptz
      where id = v_id
      returning pg_catalog.jsonb_build_object('hidden_at', hidden_at, 'hidden_reason', hidden_reason, 'hidden_by', hidden_by, 'deleted_at', deleted_at)
      into v_after;

    elsif v_kind = 'wish' then
      select pg_catalog.jsonb_build_object('hidden_at', hidden_at, 'hidden_reason', hidden_reason, 'hidden_by', hidden_by, 'deleted_at', deleted_at)
        into v_before from public.wishes where id = v_id;
      if not found then raise exception '目标已被彻底删除，无法撤销' using errcode = '22023'; end if;
      update public.wishes set
        hidden_at = (v_prev ->> 'hidden_at')::timestamptz,
        hidden_reason = v_prev ->> 'hidden_reason',
        hidden_by = (v_prev ->> 'hidden_by')::uuid,
        deleted_at = (v_prev ->> 'deleted_at')::timestamptz
      where id = v_id
      returning pg_catalog.jsonb_build_object('hidden_at', hidden_at, 'hidden_reason', hidden_reason, 'hidden_by', hidden_by, 'deleted_at', deleted_at)
      into v_after;

    elsif v_kind = 'capsule' then
      select pg_catalog.jsonb_build_object('hidden_at', hidden_at, 'hidden_reason', hidden_reason, 'hidden_by', hidden_by, 'deleted_at', deleted_at)
        into v_before from public.time_capsules where id = v_id;
      if not found then raise exception '目标已被彻底删除，无法撤销' using errcode = '22023'; end if;
      update public.time_capsules set
        hidden_at = (v_prev ->> 'hidden_at')::timestamptz,
        hidden_reason = v_prev ->> 'hidden_reason',
        hidden_by = (v_prev ->> 'hidden_by')::uuid,
        deleted_at = (v_prev ->> 'deleted_at')::timestamptz
      where id = v_id
      returning pg_catalog.jsonb_build_object('hidden_at', hidden_at, 'hidden_reason', hidden_reason, 'hidden_by', hidden_by, 'deleted_at', deleted_at)
      into v_after;

    elsif v_kind = 'post' then
      select pg_catalog.jsonb_build_object('moderation_status', moderation_status, 'hidden_reason', hidden_reason, 'hidden_at', hidden_at, 'hidden_by', hidden_by, 'deleted_at', deleted_at)
        into v_before from public.posts where id = v_id;
      if not found then raise exception '目标已被彻底删除，无法撤销' using errcode = '22023'; end if;
      if coalesce(v_prev ->> 'moderation_status', '') not in ('visible', 'hidden') then
        raise exception '审计记录的操作前状态无效，无法撤销' using errcode = '22023';
      end if;
      update public.posts set
        moderation_status = v_prev ->> 'moderation_status',
        hidden_reason = v_prev ->> 'hidden_reason',
        hidden_at = (v_prev ->> 'hidden_at')::timestamptz,
        hidden_by = (v_prev ->> 'hidden_by')::uuid,
        deleted_at = (v_prev ->> 'deleted_at')::timestamptz
      where id = v_id
      returning pg_catalog.jsonb_build_object('moderation_status', moderation_status, 'hidden_reason', hidden_reason, 'hidden_at', hidden_at, 'hidden_by', hidden_by, 'deleted_at', deleted_at)
      into v_after;

    elsif v_kind = 'comment' then
      select pg_catalog.jsonb_build_object('moderation_status', moderation_status, 'hidden_reason', hidden_reason, 'hidden_at', hidden_at, 'hidden_by', hidden_by, 'deleted_at', deleted_at)
        into v_before from public.comments where id = v_id;
      if not found then raise exception '目标已被彻底删除，无法撤销' using errcode = '22023'; end if;
      if coalesce(v_prev ->> 'moderation_status', '') not in ('visible', 'hidden') then
        raise exception '审计记录的操作前状态无效，无法撤销' using errcode = '22023';
      end if;
      update public.comments set
        moderation_status = v_prev ->> 'moderation_status',
        hidden_reason = v_prev ->> 'hidden_reason',
        hidden_at = (v_prev ->> 'hidden_at')::timestamptz,
        hidden_by = (v_prev ->> 'hidden_by')::uuid,
        deleted_at = (v_prev ->> 'deleted_at')::timestamptz
      where id = v_id
      returning pg_catalog.jsonb_build_object('moderation_status', moderation_status, 'hidden_reason', hidden_reason, 'hidden_at', hidden_at, 'hidden_by', hidden_by, 'deleted_at', deleted_at)
      into v_after;

    elsif v_kind = 'love' then
      v_status := v_prev ->> 'status';
      if coalesce(v_status, '') not in ('published', 'pending', 'hidden', 'rejected') then
        raise exception '审计记录的操作前状态无效，无法撤销' using errcode = '22023';
      end if;
      select pg_catalog.jsonb_build_object('status', status) into v_before
        from public.love_wall_posts where id = v_uuid;
      if not found then raise exception '目标已被彻底删除，无法撤销' using errcode = '22023'; end if;
      update public.love_wall_posts set status = v_status, updated_at = v_now
      where id = v_uuid
      returning pg_catalog.jsonb_build_object('status', status) into v_after;

    elsif v_kind = 'song' then
      v_status := v_prev ->> 'status';
      if coalesce(v_status, '') not in ('published', 'pending', 'hidden', 'rejected') then
        raise exception '审计记录的操作前状态无效，无法撤销' using errcode = '22023';
      end if;
      select pg_catalog.jsonb_build_object('status', status) into v_before
        from public.song_posts where id = v_uuid;
      if not found then raise exception '目标已被彻底删除，无法撤销' using errcode = '22023'; end if;
      update public.song_posts set status = v_status, updated_at = v_now
      where id = v_uuid
      returning pg_catalog.jsonb_build_object('status', status) into v_after;
    end if;

    -- 撤销后目标回到可见状态时，与 restore 一致地把未解决命中标记为已解决。
    if v_kind in ('post', 'comment') and (v_after ->> 'moderation_status') = 'visible'
       and (v_after ->> 'deleted_at') is null then
      update public.moderation_hits
      set resolved_at = v_now, resolved_by = auth.uid()
      where source_kind = v_kind and source_id = v_target_id and resolved_at is null;
    elsif v_kind in ('love', 'song') and (v_after ->> 'status') in ('published', 'pending') then
      update public.moderation_hits
      set resolved_at = v_now, resolved_by = auth.uid()
      where source_kind = v_kind and source_id = v_target_id and resolved_at is null;
    end if;

  elsif v_audit.action = 'post_pin_set' then
    v_target_id := v_audit.detail ->> 'id';
    if v_target_id is null or v_target_id !~ '^[0-9]+$' then
      raise exception '审计记录的目标编号无效，无法撤销' using errcode = '22023';
    end if;
    v_id := v_target_id::bigint;
    if v_audit.detail -> 'prev' is not null
       and pg_catalog.jsonb_typeof(v_audit.detail -> 'prev') = 'object' then
      v_prev_pinned := (v_audit.detail -> 'prev' ->> 'pinned_at')::timestamptz;
      v_prev_featured := coalesce((v_audit.detail -> 'prev' ->> 'is_featured')::boolean, false);
    elsif v_audit.detail ? 'prev_pinned_at' then
      v_prev_pinned := (v_audit.detail ->> 'prev_pinned_at')::timestamptz;
      v_prev_featured := coalesce((v_audit.detail ->> 'prev_featured')::boolean, false);
    else
      raise exception '这条操作缺少操作前状态，无法撤销' using errcode = '22023';
    end if;

    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('posts_pin_slots'));
    select * into v_post from public.posts where id = v_id for update;
    if not found then
      raise exception '目标已被彻底删除，无法撤销' using errcode = '22023';
    end if;
    v_before := pg_catalog.jsonb_build_object('pinned_at', v_post.pinned_at, 'is_featured', v_post.is_featured);

    if v_prev_pinned is not null and v_post.pinned_at is null then
      if v_post.deleted_at is not null then
        raise exception '帖子已删除，无法恢复置顶' using errcode = '22023';
      end if;
      if v_post.moderation_status = 'hidden' then
        raise exception '帖子当前已被隐藏，无法恢复置顶，请先恢复显示' using errcode = '22023';
      end if;
      select count(*) into v_count
      from public.posts
      where pinned_at is not null and deleted_at is null and moderation_status = 'visible';
      if v_count >= 3 then
        raise exception '置顶已满 3 条，无法恢复置顶，请先取消一条' using errcode = '22023';
      end if;
    end if;

    update public.posts
    set pinned_at = v_prev_pinned, is_featured = v_prev_featured
    where id = v_id
    returning pg_catalog.jsonb_build_object('pinned_at', pinned_at, 'is_featured', is_featured)
    into v_after;
    v_kind := 'post';

  else
    raise exception '这条操作的类型不可撤销' using errcode = '22023';
  end if;

  v_new_audit_id := public.log_admin_action_id('moderate_undo',
    pg_catalog.jsonb_build_object(
      'undo_of', p_audit_id,
      'undone_action', v_audit.action,
      'kind', v_kind,
      'id', v_target_id,
      'prev', v_before,
      'new', v_after)::text);

  return pg_catalog.jsonb_build_object(
    'audit_id', v_new_audit_id,
    'undo_of', p_audit_id,
    'kind', v_kind,
    'id', v_target_id,
    'state', v_after);
end;
$$;

revoke execute on function public.admin_undo_moderation(bigint) from public;
grant execute on function public.admin_undo_moderation(bigint) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 10) 近期操作列表（审核中心「近期操作」区数据源，含可逆判定）
-- ---------------------------------------------------------------------------
create or replace function public.admin_recent_moderation_ops(p_limit integer default 20)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 100);
  v_result jsonb;
begin
  if auth.uid() is null or coalesce(public.my_role(), '') not in ('admin', 'super_admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select coalesce(pg_catalog.jsonb_agg(op order by (op ->> 'audit_id')::bigint desc), '[]'::jsonb)
  into v_result
  from (
    select pg_catalog.jsonb_build_object(
      'audit_id', a.id,
      'action', a.action,
      'actor', a.actor,
      'actor_name', coalesce(p.display_name, p.username::text, '管理员'),
      'created_at', a.created_at,
      'kind', case when a.action = 'post_pin_set' then 'post' else a.detail ->> 'kind' end,
      'target_id', a.detail ->> 'id',
      'mod_action', a.detail ->> 'action',
      'reason', a.detail ->> 'reason',
      'via', a.detail ->> 'via',
      'undo_of', a.detail ->> 'undo_of',
      'undone', exists (
        select 1 from public.admin_audit_logs u
        where u.action = 'moderate_undo' and u.detail ->> 'undo_of' = a.id::text),
      'reversible', (
        a.action in ('moderate_content', 'post_pin_set')
        and not exists (
          select 1 from public.admin_audit_logs u
          where u.action = 'moderate_undo' and u.detail ->> 'undo_of' = a.id::text)
        and (
          (a.action = 'moderate_content'
            and pg_catalog.jsonb_typeof(a.detail -> 'prev') = 'object'
            and case a.detail ->> 'kind'
              when 'post' then case when a.detail ->> 'id' ~ '^[0-9]+$' then exists (select 1 from public.posts where id = (a.detail ->> 'id')::bigint) else false end
              when 'comment' then case when a.detail ->> 'id' ~ '^[0-9]+$' then exists (select 1 from public.comments where id = (a.detail ->> 'id')::bigint) else false end
              when 'album_photo' then case when a.detail ->> 'id' ~ '^[0-9]+$' then exists (select 1 from public.album_photos where id = (a.detail ->> 'id')::bigint) else false end
              when 'timeline' then case when a.detail ->> 'id' ~ '^[0-9]+$' then exists (select 1 from public.timelines where id = (a.detail ->> 'id')::bigint) else false end
              when 'wish' then case when a.detail ->> 'id' ~ '^[0-9]+$' then exists (select 1 from public.wishes where id = (a.detail ->> 'id')::bigint) else false end
              when 'capsule' then case when a.detail ->> 'id' ~ '^[0-9]+$' then exists (select 1 from public.time_capsules where id = (a.detail ->> 'id')::bigint) else false end
              when 'love' then case when a.detail ->> 'id' ~ '^[0-9a-fA-F-]{36}$' then exists (select 1 from public.love_wall_posts where id = (a.detail ->> 'id')::uuid) else false end
              when 'song' then case when a.detail ->> 'id' ~ '^[0-9a-fA-F-]{36}$' then exists (select 1 from public.song_posts where id = (a.detail ->> 'id')::uuid) else false end
              else false
            end)
          or
          (a.action = 'post_pin_set'
            and (pg_catalog.jsonb_typeof(a.detail -> 'prev') = 'object' or a.detail ? 'prev_pinned_at')
            and case when a.detail ->> 'id' ~ '^[0-9]+$' then exists (select 1 from public.posts where id = (a.detail ->> 'id')::bigint) else false end)
        )
      ),
      'irreversible_reason', case
        when a.action = 'moderate_undo' then '撤销记录本身不可再撤销'
        when exists (
          select 1 from public.admin_audit_logs u
          where u.action = 'moderate_undo' and u.detail ->> 'undo_of' = a.id::text) then '已被撤销'
        when a.action = 'moderate_content'
          and pg_catalog.jsonb_typeof(a.detail -> 'prev') is distinct from 'object' then '缺少操作前状态'
        when a.action = 'post_pin_set'
          and not (pg_catalog.jsonb_typeof(a.detail -> 'prev') = 'object' or a.detail ? 'prev_pinned_at') then '缺少操作前状态'
        else '目标已不存在'
      end
    ) as op
    from public.admin_audit_logs a
    left join public.profiles p on p.id = a.actor
    where a.action in ('moderate_content', 'post_pin_set', 'moderate_undo')
    order by a.id desc
    limit v_limit
  ) ops;

  return v_result;
end;
$$;

revoke execute on function public.admin_recent_moderation_ops(integer) from public;
grant execute on function public.admin_recent_moderation_ops(integer) to authenticated, service_role;

commit;
