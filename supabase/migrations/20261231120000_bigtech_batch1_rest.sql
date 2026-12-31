-- 20261231120000_bigtech_batch1_rest.sql
--
-- 大厂差距第 1 批收尾（主站 qznb 仓一侧）。
-- 第 1 批前 4 项的后台 Vue 代码已随 qznb-admin PR #67~#70 合并；本迁移把其中
-- 需要落在主仓迁移历史里的服务端改动补齐，并收掉当时线上验证剩下的口径：
--
--   1) 批量驳回理由必填（招聘批量审核，站内唯一还在主仓的批量驳回面）：
--      admin_review_recruit_application / admin_review_recruit_applications_batch
--      此前驳回允许理由为空，与审核中心 admin_batch_review_decide（qznb-admin
--      20261226193000）的“批量驳回理由必填”方向不一致。本迁移在服务端先校验、
--      再动任何一行：驳回时理由去空白后不得为空（>500 字仍报 bad note）。
--      口径与审核中心一致：必填只要求非空，不另设最少字数。
--   2) 开盒全流程（移植 qznb-admin PR #70 的 20261226190000
--      authorized_request_dual_review.sql，函数体逐字一致，仅去掉外层
--      begin/commit、改写文件头说明）：披露理由必填（>=3 字）、不再直接完成
--      改为待复核（pending_confirm）、新增第二人复核
--      admin_confirm_authorized_request（复核人不得与提交人相同；驳回须填
--      理由 >=3 字，退回处理中）、跨日 selected/pending 惰性过期（expired）、
--      submit 把 pending_confirm 视同处理中。审计写进 RPC 体内
--      （authorized_request_resolve_submitted / _not_found /
--      _disclose_confirmed / _confirm_rejected）。
--   3) 群消息只限超管看（口径决定，2026-12-31）：admin_list_room_messages
--      的角色校验由 admin/super_admin 收紧为仅 super_admin；群列表
--      admin_list_rooms 不动（只列群、不含消息原文）。同时加 p_sender_id
--      参数做服务端按发送人筛选（此前后台只能筛已加载批次，全量筛选需后端
--      参数，见 qznb-admin gap1-4 回报）。审计仍由后台在打开查看时写一次
--      room_messages_view（只记群编号/群名/条数，不记正文），本函数内不重复
--      写（翻页每次调都会多记一条）。
--
-- 是否影响现有数据：
--   - 招聘审核：只加校验，不改已审核行；此前空理由驳回的行不追溯。
--   - 开盒队列：新增列全可空，旧行 resolved_by/confirmed_by 为空；status
--     旧值都在新 CHECK 范围内；生产现况仅 2 行且均为终态（closed/completed），
--     惰性过期扫不到它们。行为变化（有意）：p_found=true 不再直接完成，须第
--     二人复核；跨日未处理的 selected/pending 在下一次处理时变为 expired。
--   - 群消息：admin 调用 admin_list_room_messages 将报 42501；后台群消息页
--     须同步只向超管开放查看入口（另见本批回报，qznb-admin 一侧改动）。
--   - 前端须同步上线：旧前端没有复核入口，迁移先上、前端后上会让
--     pending_confirm 行无人可确认；先上前端、迁移后上则仍走旧单人流程。
--     顺序：迁移与前端同一发布窗口内先后上线。主站 KaiboxDialog 同批改
--     （新状态文案 + 仅当日有效说明）。
--
-- 能否回滚：
--   - 招聘两函数按 20261128170000 版重建（去掉驳回理由校验）。
--   - 开盒：删 resolved_by/resolved_at/confirmed_by/confirmed_at 四列、
--     status CHECK 恢复为 ('pending','selected','not_found','completed',
--     'closed')、admin_resolve_authorized_request 按 20261213210000 版重建
--     （直接完成）、drop admin_confirm_authorized_request、
--     submit_authorized_request 按 038 版重建。回滚前须先把 pending_confirm
--     行人工处理完（确认或退回）；库内审计行不删除。
--   - 群消息：admin_list_room_messages 角色校验恢复为 admin/super_admin，
--     可保留 p_sender_id 参数（向后兼容的加法）。
--
-- 本迁移只放进 PR，不直接执行生产库；执行走迁移工作流，等用户关维护后
--   再与前端同一窗口上线（主站维护中，不从主站造测试数据验证）。

-- ============ 1) 招聘审核：驳回理由必填 ============

-- 单个审核：函数体与 20261128170000 版一致，只加驳回理由校验。
drop function if exists public.admin_review_recruit_application(bigint, text, text, timestamptz, text);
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
begin
  if public.my_role() <> 'super_admin' then raise exception 'forbidden'; end if;
  if p_status not in ('approved', 'rejected') then raise exception 'bad status'; end if;
  if length(coalesce(p_note, '')) > 500 then raise exception 'bad note'; end if;
  if length(coalesce(p_interview_note, '')) > 500 then raise exception 'bad note'; end if;
  -- 批量驳回同口径：驳回必须填理由（去空白后非空），先校验再动行。
  if p_status = 'rejected' and btrim(coalesce(p_note, '')) = '' then
    raise exception 'reject reason required' using errcode = '22023';
  end if;
  select a.position_id, a.name, a.qq_email, a.status
  into v_position_id, v_name, v_email, v_current
  from public.recruit_applications a where a.id = p_id for update;
  if not found then raise exception 'application not found'; end if;
  if v_current <> 'pending' then raise exception 'already reviewed'; end if;
  if p_status = 'approved' then
    -- 注意：本函数 RETURNS TABLE 里有 id / status 输出列，与表列同名，
    -- 下面所有列引用必须加表别名限定，否则 PL/pgSQL 报 42702 歧义。
    select p.quota into v_quota from public.recruit_positions p where p.id = v_position_id for update;
    if not found then raise exception 'position not found'; end if;
    select count(*) into v_approved
    from public.recruit_applications a
    where a.position_id = v_position_id and a.status = 'approved';
    if v_approved >= v_quota then raise exception 'position full'; end if;
  end if;
  update public.recruit_applications a
  set status = p_status, admin_note = btrim(coalesce(p_note, '')),
    reviewed_at = now(), reviewed_by = auth.uid(),
    interview_at = case when p_status = 'approved' then p_interview_at else a.interview_at end,
    interview_note = case when p_status = 'approved' then btrim(coalesce(p_interview_note, '')) else a.interview_note end
  where a.id = p_id;
  return query select p_id, v_position_id,
    (select r.title from public.recruit_positions r where r.id = v_position_id),
    v_name, v_email, p_status;
end $$;
revoke all on function public.admin_review_recruit_application(bigint, text, text, timestamptz, text) from public;
grant execute on function public.admin_review_recruit_application(bigint, text, text, timestamptz, text) to authenticated;

-- 批量审核：函数体与 20261128170000 版一致，只加驳回理由校验（先校验，再动任何一行）。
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
  v_processed integer := 0;
  v_skipped integer := 0;
  v_full_positions bigint[] := '{}';
  v_results jsonb := '[]'::jsonb;
begin
  if public.my_role() <> 'super_admin' then raise exception 'forbidden'; end if;
  if p_status not in ('approved', 'rejected') then raise exception 'bad status'; end if;
  if length(coalesce(p_note, '')) > 500 then raise exception 'bad note'; end if;
  -- 批量驳回理由必填（与审核中心 admin_batch_review_decide 同口径）：
  -- 理由为空直接报错、整批不执行；理由过长同样先拦。
  if p_status = 'rejected' then
    if btrim(coalesce(p_note, '')) = '' then
      raise exception 'reject reason required' using errcode = '22023';
    end if;
    if char_length(btrim(coalesce(p_note, ''))) > 500 then
      raise exception 'reject reason too long' using errcode = '22023';
    end if;
  end if;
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
      select p.quota into v_quota from public.recruit_positions p where p.id = v_position_id for update;
      if not found then
        v_skipped := v_skipped + 1;
        v_results := v_results || jsonb_build_object('id', v_id, 'result', 'skipped');
        continue;
      end if;
      select count(*) into v_approved
      from public.recruit_applications a
      where a.position_id = v_position_id and a.status = 'approved';
      if v_approved >= v_quota then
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

-- ============ 2) 开盒队列：披露理由必填 + 双人复核 + 跨日过期 ============
-- 移植 qznb-admin PR #70（20261226190000_authorized_request_dual_review.sql），
-- 函数体逐字一致；仅去掉外层 begin/commit（主仓迁移由执行器包事务）。

alter table public.authorized_request_queue
  add column if not exists resolved_by uuid references public.profiles(id) on delete set null,
  add column if not exists resolved_at timestamptz,
  add column if not exists confirmed_by uuid references public.profiles(id) on delete set null,
  add column if not exists confirmed_at timestamptz;

do $$
declare
  v_con name;
begin
  select conname into v_con
  from pg_catalog.pg_constraint
  where conrelid = 'public.authorized_request_queue'::regclass
    and contype = 'c'
    and pg_catalog.pg_get_constraintdef(oid) like '%not_found%';
  if v_con is not null then
    execute 'alter table public.authorized_request_queue drop constraint ' || quote_ident(v_con);
  end if;
  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conname = 'authorized_request_queue_status_check'
      and conrelid = 'public.authorized_request_queue'::regclass
  ) then
    alter table public.authorized_request_queue
      add constraint authorized_request_queue_status_check
      check (status in ('pending','selected','pending_confirm','not_found','completed','closed','expired'));
  end if;
end $$;

create or replace function public.admin_resolve_authorized_request(p_request_id uuid, p_found boolean, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_day date;
  v_status text;
  v_next uuid;
  v_note text := nullif(pg_catalog.btrim(coalesce(p_note, '')), '');
  v_profile uuid;
begin
  if coalesce(public.my_role(),'') not in ('admin','super_admin') then
    raise exception 'forbidden';
  end if;
  if v_note is not null and char_length(v_note) > 500 then
    raise exception '备注不能超过 500 字';
  end if;
  -- 披露理由必填：只有真正披露（p_found=true）才强制，至少 3 个字。
  if p_found and (v_note is null or char_length(v_note) < 3) then
    raise exception '请填写披露理由（至少 3 个字）';
  end if;

  -- 过期失效：申请仅当日有效；跨日的 selected/pending 在任何一次处理时整批过期。
  update public.authorized_request_queue
  set status = 'expired', updated_at = now()
  where request_date < timezone('Asia/Shanghai', now())::date
    and status in ('selected', 'pending');

  -- Always acquire the per-day advisory lock before locking queue rows.
  -- This consistent lock order prevents two admins resolving different rows
  -- from deadlocking while one of them attempts to promote the next candidate.
  select request_date into v_day
  from public.authorized_request_queue
  where id = p_request_id;
  if v_day is null then
    raise exception '申请不存在';
  end if;

  perform pg_advisory_xact_lock(hashtext('authorized-request-' || v_day::text));

  -- Re-read and lock only after obtaining the day lock; another resolver may
  -- have changed this row while this transaction was waiting.
  select request_date, status, profile_id into v_day, v_status, v_profile
  from public.authorized_request_queue
  where id = p_request_id
  for update;
  if not found then
    raise exception '申请不存在';
  end if;
  if v_status = 'expired' then
    raise exception '申请已过期';
  end if;

  if p_found then
    -- 披露不再直接完成：先进入待复核，须第二位管理员确认后才正式完成。
    update public.authorized_request_queue
    set status = 'pending_confirm',
        resolution_note = v_note,
        resolved_by = auth.uid(),
        resolved_at = now(),
        updated_at = now()
    where id = p_request_id and status = 'selected';
    if not found then
      raise exception '该申请当前不是处理中状态';
    end if;

    insert into public.admin_audit_logs(actor, action, target, detail)
    values (
      auth.uid(), 'authorized_request_resolve_submitted', v_profile,
      pg_catalog.jsonb_build_object(
        'request_id', p_request_id,
        'resolved_by', auth.uid(),
        'note', v_note
      )
    );

    return jsonb_build_object('ok', true, 'status', 'pending_confirm', 'next_request_id', null);
  end if;

  update public.authorized_request_queue
  set status = 'not_found',
      resolution_note = v_note,
      updated_at = now()
  where id = p_request_id and status = 'selected';
  if not found then
    raise exception '该申请当前不是处理中状态';
  end if;

  insert into public.admin_audit_logs(actor, action, target, detail)
  values (
    auth.uid(), 'authorized_request_not_found', v_profile,
    pg_catalog.jsonb_build_object(
      'request_id', p_request_id,
      'resolved_by', auth.uid(),
      'note', v_note
    )
  );

  insert into public.notifications(profile_id,type,title,body,link)
    select profile_id,'authorized_request','申请结果通知',
      '本次申请未能找到符合条件的结果。你可以在「开盒」查看进度。'
      || case when v_note is not null then ' 处理备注：' || v_note else '' end,
      '/board'
    from public.authorized_request_queue where id = p_request_id;

  select id into v_next
  from public.authorized_request_queue
  where request_date = v_day and status = 'pending'
  order by created_at,id
  limit 1
  for update;

  if v_next is not null then
    update public.authorized_request_queue
    set status = 'selected',updated_at = now()
    where id = v_next;

    insert into public.notifications(profile_id,type,title,body,link)
      select profile_id,'authorized_request','轮到你了','前一项申请未能完成，你已递补为今日优先候选。','/board'
      from public.authorized_request_queue where id = v_next;
  end if;

  return jsonb_build_object('ok',true,'next_request_id',v_next);
end $$;

revoke all on function public.admin_resolve_authorized_request(uuid,boolean,text) from public,anon;
grant execute on function public.admin_resolve_authorized_request(uuid,boolean,text) to authenticated;

create or replace function public.admin_confirm_authorized_request(p_request_id uuid, p_confirm boolean, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_day date;
  v_status text;
  v_resolved_by uuid;
  v_profile uuid;
  v_old_note text;
  v_final_note text;
  v_note text := nullif(pg_catalog.btrim(coalesce(p_note, '')), '');
begin
  if coalesce(public.my_role(),'') not in ('admin','super_admin') then
    raise exception 'forbidden';
  end if;
  if p_confirm is null then
    raise exception '复核决定必填';
  end if;
  if v_note is not null and char_length(v_note) > 500 then
    raise exception '备注不能超过 500 字';
  end if;
  -- 驳回复核须填理由，至少 3 个字。
  if not p_confirm and (v_note is null or char_length(v_note) < 3) then
    raise exception '请填写驳回理由（至少 3 个字）';
  end if;

  -- 过期失效：与 resolve 同口径，跨日的 selected/pending 在处理时整批过期。
  update public.authorized_request_queue
  set status = 'expired', updated_at = now()
  where request_date < timezone('Asia/Shanghai', now())::date
    and status in ('selected', 'pending');

  select request_date into v_day
  from public.authorized_request_queue
  where id = p_request_id;
  if v_day is null then
    raise exception '申请不存在';
  end if;

  perform pg_advisory_xact_lock(hashtext('authorized-request-' || v_day::text));

  select request_date, status, resolved_by, profile_id, resolution_note
    into v_day, v_status, v_resolved_by, v_profile, v_old_note
  from public.authorized_request_queue
  where id = p_request_id
  for update;
  if not found then
    raise exception '申请不存在';
  end if;
  if v_status = 'expired' then
    raise exception '申请已过期';
  end if;
  if v_status <> 'pending_confirm' then
    raise exception '该申请当前不是待复核状态';
  end if;
  -- 双人复核：复核人不得与提交人相同。
  if v_resolved_by is not null and v_resolved_by = auth.uid() then
    raise exception '复核人不能与提交人相同，需由另一位管理员复核';
  end if;

  if p_confirm then
    v_final_note := coalesce(v_note, v_old_note);
    update public.authorized_request_queue
    set status = 'completed',
        resolution_note = v_final_note,
        confirmed_by = auth.uid(),
        confirmed_at = now(),
        updated_at = now()
    where id = p_request_id and status = 'pending_confirm';
    if not found then
      raise exception '该申请当前不是待复核状态';
    end if;

    insert into public.admin_audit_logs(actor, action, target, detail)
    values (
      auth.uid(), 'authorized_request_disclose_confirmed', v_profile,
      pg_catalog.jsonb_build_object(
        'request_id', p_request_id,
        'resolved_by', v_resolved_by,
        'confirmed_by', auth.uid(),
        'note', v_final_note
      )
    );

    insert into public.notifications(profile_id,type,title,body,link)
      select profile_id,'authorized_request','申请已完成',
        '你的申请已完成处理。'
        || case when v_final_note is not null then ' 处理备注：' || v_final_note else '' end,
        '/board'
      from public.authorized_request_queue where id = p_request_id;

    insert into public.notifications(profile_id,type,title,body,link)
      select profile_id,'authorized_request','今日名额已用完','今日优先名额已完成处理，你的候选申请已结束。','/board'
      from public.authorized_request_queue
      where request_date = v_day and status = 'pending';

    update public.authorized_request_queue
    set status = 'closed', updated_at = now()
    where request_date = v_day and status = 'pending';

    return jsonb_build_object('ok', true, 'status', 'completed');
  end if;

  -- 驳回：退回处理中，清空提交人，驳回理由写入处理备注（申请人可见）。
  update public.authorized_request_queue
  set status = 'selected',
      resolution_note = v_note,
      resolved_by = null,
      resolved_at = null,
      confirmed_by = null,
      confirmed_at = null,
      updated_at = now()
  where id = p_request_id and status = 'pending_confirm';
  if not found then
    raise exception '该申请当前不是待复核状态';
  end if;

  insert into public.admin_audit_logs(actor, action, target, detail)
  values (
    auth.uid(), 'authorized_request_confirm_rejected', v_profile,
    pg_catalog.jsonb_build_object(
      'request_id', p_request_id,
      'resolved_by', v_resolved_by,
      'rejected_by', auth.uid(),
      'note', v_note
    )
  );

  return jsonb_build_object('ok', true, 'status', 'selected');
end $$;

revoke all on function public.admin_confirm_authorized_request(uuid,boolean,text) from public,anon;
grant execute on function public.admin_confirm_authorized_request(uuid,boolean,text) to authenticated;

-- submit：pending_confirm 视同处理中（与 038 版一致，只改这一处判断，
-- 防止同日出现「待复核 + 新 selected」、绕过每日最多完成一项）。
create or replace function public.submit_authorized_request(p_request_type text, p_description text, p_contact text default null, p_confirmed boolean default false)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_lock_day date := timezone('Asia/Shanghai', clock_timestamp())::date;
  v_day date;
  v_status text;
  v_id uuid;
begin
  if v_uid is null then raise exception '请先登录'; end if;
  if p_confirmed is distinct from true then raise exception '请先确认资料归属或授权情况'; end if;
  if p_request_type is null or p_request_type not in ('本人资料核验','授权资料核验','公开资料整理') then raise exception '申请类型无效'; end if;
  if char_length(trim(coalesce(p_description,''))) not between 5 and 500 then raise exception '申请说明长度须为 5 至 500 字'; end if;
  if p_description ~ '([0-9]{11}|[0-9]{15}|[0-9]{17}[0-9Xx])' then raise exception '请勿在申请说明中填写身份证号或完整手机号'; end if;
  if p_contact is not null and char_length(p_contact) > 100 then raise exception '联系方式过长'; end if;

  -- Serialize all submissions and admin resolutions for the same China-local calendar day.
  perform pg_advisory_xact_lock(hashtext('authorized-request-' || v_lock_day::text));
  v_day := timezone('Asia/Shanghai', clock_timestamp())::date;
  if v_day <> v_lock_day then
    perform pg_advisory_xact_lock(hashtext('authorized-request-' || v_day::text));
  end if;

  if exists (select 1 from public.authorized_request_queue where profile_id = v_uid and request_date = v_day) then
    raise exception '你今天已经提交过申请，请查看申请进度';
  end if;

  -- Once a request has completed, the day's queue is closed. Later submissions
  -- are retained as closed (and notified), never left waiting without a resolver.
  if exists (
    select 1 from public.authorized_request_queue
    where request_date = v_day and status = 'completed'
  ) then
    v_status := 'closed';
  elsif exists (
    select 1 from public.authorized_request_queue
    where request_date = v_day and status in ('selected', 'pending_confirm')
  ) then
    v_status := 'pending';
  else
    v_status := 'selected';
  end if;

  insert into public.authorized_request_queue(profile_id, request_date, request_type, description, contact, status, created_at)
  values (v_uid, v_day, p_request_type, trim(p_description), nullif(trim(coalesce(p_contact,'')),''), v_status, clock_timestamp())
  returning id into v_id;

  if v_status = 'closed' then
    insert into public.notifications(profile_id,type,title,body,link)
    values (v_uid,'authorized_request','今日名额已用完','今日优先名额已完成处理，本次申请未进入候选队列。','/board');
  end if;

  return jsonb_build_object(
    'ok',true,
    'id',v_id,
    'status',v_status,
    'message',case
      when v_status = 'selected' then '已获得今日优先处理资格。'
      when v_status = 'pending' then '今日已有申请正在处理，已按提交时间加入候选队列。'
      else '今日名额已完成，本次申请未进入候选队列。'
    end
  );
end $$;

revoke all on function public.submit_authorized_request(text,text,text,boolean) from public,anon;
grant execute on function public.submit_authorized_request(text,text,text,boolean) to authenticated;

-- ============ 3) 群消息只限超管看 + 服务端按发送人筛选 ============
-- 口径决定（2026-12-31）：群消息原文只有超管能看。群消息是群成员之间的对话，
-- 内容管理员（admin）没有业务上必须读原文的理由；只留超管，符合最小权限。
-- 1v1 私信不受影响：本来就没有管理员查看入口，messages 表 RLS 只放会话成员读。
-- 旧的三参签名先删后建（加带默认值的 p_sender_id 参数必须 DROP 再建）；
-- 三参调用仍可工作（第四个参数有默认值）。

drop function if exists public.admin_list_room_messages(bigint, integer, bigint);

-- 499 备查（2026-12-31 修订）：管理员可读任意群（含已解散）的消息原文，
-- 仅限 super_admin。撤回过的消息 body 已按 delete_chat_message 同款清空，
-- 原文摘要只在 admin_audit_logs 里。查看审计仍由后台在打开查看时写一次
-- room_messages_view（只记群编号/群名/条数，不记正文），本函数内不重复写。
create or replace function public.admin_list_room_messages(
  p_room_id bigint,
  p_limit integer default 50,
  p_before_id bigint default null,
  p_sender_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_list jsonb;
begin
  if auth.uid() is null or coalesce(public.my_role(), '') <> 'super_admin' then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.conversations c
    where c.id = p_room_id and c.conversation_type = 'group'
  ) then
    raise exception 'group not found' using errcode = '42501';
  end if;

  select pg_catalog.jsonb_agg(item order by id desc) into v_list
  from (
    select pg_catalog.jsonb_build_object(
        'id', m.id,
        'sender_id', m.sender_id,
        'sender_username', p.username::text,
        'body', m.body,
        'created_at', m.created_at,
        'deleted_at', m.deleted_at,
        'recalled_by', m.recalled_by,
        'recalled_at', m.recalled_at,
        'reply_to_id', m.reply_to_id,
        'forwarded_from_message_id', m.forwarded_from_message_id
      ) as item,
      m.id as id
    from public.messages m
    left join public.profiles p on p.id = m.sender_id
    where m.conversation_id = p_room_id
      and (p_before_id is null or m.id < p_before_id)
      and (p_sender_id is null or m.sender_id = p_sender_id)
    order by m.id desc
    limit v_limit
  ) t;

  return pg_catalog.jsonb_build_object('messages', coalesce(v_list, '[]'::jsonb));
end;
$function$;

revoke all on function public.admin_list_room_messages(bigint, integer, bigint, uuid) from public, anon;
grant execute on function public.admin_list_room_messages(bigint, integer, bigint, uuid) to authenticated;
