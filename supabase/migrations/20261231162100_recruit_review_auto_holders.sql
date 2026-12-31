-- 20261231162100_recruit_review_auto_holders.sql
-- 招聘通过自动进名单 + 计数口径按人去重 + 开除鉴权口子（2026-12-31）：
-- 1) 根因：admin_review_recruit_application 只改申请状态，不把名字加进
--    holder_names；现任团队栏读 holder_names，所以通过后页面上看不到人
--    （2026-12-31 15:57 通过的沈潇、赵怡欣就是这样漏掉的，已由主代理
--    手动补进会计 holder_names）。
--    修法：通过时把申请人名字追加进该职位的 holder_names（去重，已在
--    就不重复加；驳回不加）。批量审核 admin_review_recruit_applications_batch
--    是同一条审批路径，同款改法一起修，否则批量通过仍会漏。
-- 2) 计数口径：原来“已招”= 已通过申请数 + 任职人数，同一人既 approved
--    又在 holder_names 里会被算两次——自动加人后两边收敛到同一批人，
--    不修计数的话会计这种招 2 人的职位通过 1 人后就显示超员/后续全被
--    'position full' 拦住。修法：已占 = 已通过申请与任职名单按人名
--    （btrim 后）去重后的并集人数。recruit_position_counts 的返回列
--    由 approved_count 改名 occupied_count（含义变了，旧名会误导人）；
--    前端 getPositionCounts / positionOccupied / positionRemaining /
--    isPositionFull 同步改成直接用已占人数，不再另加 holder_names。
--    注意 admin_list_recruit_positions 的 approved_count 是另一个 RPC，
--    本批不动（它的展示口径在 qznb-admin 仓，另行核查）。
-- 3) admin_dismiss_employee 鉴权口子：守卫写的是
--    `my_role() <> 'super_admin'`；my_role() 在调用者已登录但无
--    profiles 行时返回 NULL，NULL 比较结果为 NULL、IF 不触发，守卫被
--    绕过（20261231030000 / 20261231150001 已修过同类 6+1 个函数，
--    dismiss 是漏网）。改成跟 admin_upsert_recruit_position 同款
--    coalesce 写法。PostgREST 暴露面实查：anon 没有 EXECUTE 授权
--    （调了回 401 permission denied），authenticated 有授权——所以
--    能利用这个口子的就是已登录但无 profiles 行的账号，修完函数体内
--    直接拦。授权不变（CREATE OR REPLACE 保留现有授权）。
-- 除上述三处外函数体与生产现行版逐字一致。
-- 回滚：把本文件的四个函数恢复为上一版定义（见 git 历史）。

begin;

-- ---------- 1) 单条审核：通过自动进名单 + 去重满员判断 ----------
create or replace function public.admin_review_recruit_application(
  p_id bigint, p_status text, p_note text default ''::text,
  p_interview_at timestamp with time zone default null::timestamp with time zone,
  p_interview_note text default ''::text
)
returns table(id bigint, position_id bigint, position_title text, name text, qq_email text, status text)
language plpgsql security definer set search_path = '' as $$
declare
  v_position_id bigint;
  v_name text;
  v_email text;
  v_current text;
  v_quota integer;
  v_holder_names text[];
  v_occupied bigint;
begin
  if coalesce(public.my_role(), '') <> 'super_admin' then raise exception 'forbidden'; end if;
  if p_status not in ('approved', 'rejected') then raise exception 'bad status'; end if;
  if length(coalesce(p_note, '')) > 500 then raise exception 'bad note'; end if;
  if length(coalesce(p_interview_note, '')) > 500 then raise exception 'bad note'; end if;
  if p_status = 'rejected' and btrim(coalesce(p_note, '')) = '' then
    raise exception 'reject reason required' using errcode = '22023';
  end if;
  select a.position_id, a.name, a.qq_email, a.status
  into v_position_id, v_name, v_email, v_current
  from public.recruit_applications a where a.id = p_id for update;
  if not found then raise exception 'application not found'; end if;
  if v_current <> 'pending' then raise exception 'already reviewed'; end if;
  if p_status = 'approved' then
    select p.quota, coalesce(p.holder_names, '{}')
      into v_quota, v_holder_names
    from public.recruit_positions p where p.id = v_position_id for update;
    if not found then raise exception 'position not found'; end if;
    -- 已占 = 已通过申请与任职名单按人名去重后的并集人数（同一人既 approved
    -- 又在 holder_names 里只算一次；通过后自动进名单，两边会收敛到同一批人）。
    select count(*) into v_occupied
    from (
      select btrim(a.name) as n
      from public.recruit_applications a
      where a.position_id = v_position_id and a.status = 'approved'
      union
      select btrim(v) from unnest(v_holder_names) v where btrim(v) <> ''
    ) s;
    if v_occupied >= v_quota then raise exception 'position full'; end if;
  end if;
  update public.recruit_applications a
  set status = p_status, admin_note = btrim(coalesce(p_note, '')),
    reviewed_at = now(), reviewed_by = auth.uid(),
    interview_at = case when p_status = 'approved' then p_interview_at else a.interview_at end,
    interview_note = case when p_status = 'approved' then btrim(coalesce(p_interview_note, '')) else a.interview_note end
  where a.id = p_id;
  if p_status = 'approved' then
    perform public.sync_recruit_photo_avatar(p_id);
    -- 通过自动进名单：名字不在 holder_names 里才追加（两边按 btrim 比对去重；
    -- 种子任职人 / 手动加过的人不再重复加；空名字不加）。
    update public.recruit_positions p
    set holder_names = coalesce(p.holder_names, '{}') || btrim(v_name),
      updated_at = now()
    where p.id = v_position_id
      and btrim(v_name) <> ''
      and not exists (
        select 1 from unnest(p.holder_names) h where btrim(h) = btrim(v_name)
      );
  end if;
  return query select p_id, v_position_id,
    (select r.title from public.recruit_positions r where r.id = v_position_id),
    v_name, v_email, p_status;
end
$$;

revoke all on function public.admin_review_recruit_application(bigint, text, text, timestamptz, text) from public;
grant execute on function public.admin_review_recruit_application(bigint, text, text, timestamptz, text) to authenticated;

-- ---------- 2) 批量审核：同款改法 ----------
create or replace function public.admin_review_recruit_applications_batch(
  p_ids bigint[], p_status text, p_note text default ''::text
)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id bigint;
  v_position_id bigint;
  v_name text;
  v_current text;
  v_quota integer;
  v_holder_names text[];
  v_occupied bigint;
  v_processed integer := 0;
  v_skipped integer := 0;
  v_full_positions bigint[] := '{}';
  v_results jsonb := '[]'::jsonb;
begin
  if coalesce(public.my_role(), '') <> 'super_admin' then raise exception 'forbidden'; end if;
  if p_status not in ('approved', 'rejected') then raise exception 'bad status'; end if;
  if length(coalesce(p_note, '')) > 500 then raise exception 'bad note'; end if;
  if p_status = 'rejected' and btrim(coalesce(p_note, '')) = '' then
    raise exception 'reject reason required' using errcode = '22023';
  end if;
  if p_ids is null or cardinality(p_ids) = 0 then raise exception 'bad ids'; end if;
  if cardinality(p_ids) > 100 then raise exception 'bad ids'; end if;

  foreach v_id in array p_ids loop
    select a.position_id, a.name, a.status into v_position_id, v_name, v_current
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
      select p.quota, coalesce(p.holder_names, '{}')
        into v_quota, v_holder_names
      from public.recruit_positions p where p.id = v_position_id for update;
      if not found then
        v_skipped := v_skipped + 1;
        v_results := v_results || jsonb_build_object('id', v_id, 'result', 'skipped');
        continue;
      end if;
      -- 已占按人名去重（与单条审核同一口径；同一批里先通过的会实时进名单，
      -- 下一条重算时已算进去，不会超招）。
      select count(*) into v_occupied
      from (
        select btrim(a.name) as n
        from public.recruit_applications a
        where a.position_id = v_position_id and a.status = 'approved'
        union
        select btrim(v) from unnest(v_holder_names) v where btrim(v) <> ''
      ) s;
      if v_occupied >= v_quota then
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
      update public.recruit_positions p
      set holder_names = coalesce(p.holder_names, '{}') || btrim(v_name),
        updated_at = now()
      where p.id = v_position_id
        and btrim(v_name) <> ''
        and not exists (
          select 1 from unnest(p.holder_names) h where btrim(h) = btrim(v_name)
        );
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
end
$$;

revoke all on function public.admin_review_recruit_applications_batch(bigint[], text, text) from public;
grant execute on function public.admin_review_recruit_applications_batch(bigint[], text, text) to authenticated;

-- ---------- 3) 计数口径：返回按人名去重后的已占人数 ----------
-- 注意：返回列由 approved_count 改名 occupied_count，CREATE OR REPLACE
-- 改不了返回类型（2026-12-31 首次派发因此在 220 行报
-- cannot change return type of existing function、整段回滚），
-- 必须先 DROP 再 CREATE。本函数无其他依赖对象（pg_depend 查过为空）。
drop function if exists public.recruit_position_counts();
create or replace function public.recruit_position_counts()
returns table(position_id bigint, occupied_count bigint)
language sql stable security definer set search_path = '' as $$
  select p.id,
    (select count(*) from (
      select btrim(a.name) as n
      from public.recruit_applications a
      where a.position_id = p.id and a.status = 'approved'
      union
      select btrim(v) from unnest(coalesce(p.holder_names, '{}')) v where btrim(v) <> ''
    ) s)
  from public.recruit_positions p
  where p.is_open;
$$;

revoke all on function public.recruit_position_counts() from public;
grant execute on function public.recruit_position_counts() to anon, authenticated;

-- ---------- 4) 开除鉴权口子：补 coalesce（与 upsert / review 同款） ----------
create or replace function public.admin_dismiss_employee(p_position_id bigint, p_name text, p_reason text default ''::text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_title text;
  v_removed boolean := false;
  v_dismissed jsonb := '[]'::jsonb;
  v_row record;
begin
  if coalesce(public.my_role(), '') <> 'super_admin' then raise exception 'forbidden'; end if;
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
end
$$;

revoke all on function public.admin_dismiss_employee(bigint, text, text) from public;
grant execute on function public.admin_dismiss_employee(bigint, text, text) to authenticated;

commit;
