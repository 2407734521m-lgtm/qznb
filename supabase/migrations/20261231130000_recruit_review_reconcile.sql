-- 20261231130000_recruit_review_reconcile.sql
-- 招聘审核函数合并补丁（2026-12-31）：
-- 入职照片迁移（20261231023000_recruit_photo_avatar）与大厂剩 3 项迁移
-- （20261231120000_bigtech_batch1_rest）都用 CREATE OR REPLACE 重写了同一对函数
-- admin_review_recruit_application / admin_review_recruit_applications_batch，
-- 各自只带了自己那条线的逻辑。哪份后上库，就会把另一份的逻辑悄悄盖掉：
--   * 先上照片、后上大厂 → 丢掉“按 holder_names 计名额”与“通过后把入职照片设为头像”；
--   * 先上大厂、后上照片 → 丢掉“驳回理由必填”。
-- 本文件在两份之后再上，把两边的逻辑合并成一份，两边都不丢：
--   * 角色校验用 coalesce(my_role(), '')（NULL 安全；大厂版的 my_role() <> 'super_admin'
--     在 my_role() 返回 NULL 时整个判断为 NULL、等于没校验）；
--   * 驳回理由必填（大厂版，errcode 22023；大厂版里 “reject reason too long” 那支
--     前面已有 length(p_note) > 500 先拦，走不到，故不抄）；
--   * 通过时按“已通过申请数 + 任职人数”计名额（照片版）；
--   * 通过后调 sync_recruit_photo_avatar（照片版，单条与批量都调）。
-- 只重写这两个函数体，不改任何现有数据、不动其他表与函数。
-- 回滚：用照片版或大厂版的函数体重建（两者各缺一边的逻辑，仅作应急回滚）。
begin;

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
  v_holders integer;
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
    select p.quota, coalesce(array_length(p.holder_names, 1), 0)
      into v_quota, v_holders
    from public.recruit_positions p where p.id = v_position_id for update;
    if not found then raise exception 'position not found'; end if;
    select count(*) into v_approved
    from public.recruit_applications a
    where a.position_id = v_position_id and a.status = 'approved';
    if v_approved + v_holders >= v_quota then raise exception 'position full'; end if;
  end if;
  update public.recruit_applications a
  set status = p_status, admin_note = btrim(coalesce(p_note, '')),
    reviewed_at = now(), reviewed_by = auth.uid(),
    interview_at = case when p_status = 'approved' then p_interview_at else a.interview_at end,
    interview_note = case when p_status = 'approved' then btrim(coalesce(p_interview_note, '')) else a.interview_note end
  where a.id = p_id;
  if p_status = 'approved' then
    perform public.sync_recruit_photo_avatar(p_id);
  end if;
  return query select p_id, v_position_id,
    (select r.title from public.recruit_positions r where r.id = v_position_id),
    v_name, v_email, p_status;
end $$;
revoke all on function public.admin_review_recruit_application(bigint, text, text, timestamptz, text) from public;
grant execute on function public.admin_review_recruit_application(bigint, text, text, timestamptz, text) to authenticated;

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
  v_holders integer;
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
      select p.quota, coalesce(array_length(p.holder_names, 1), 0)
        into v_quota, v_holders
      from public.recruit_positions p where p.id = v_position_id for update;
      if not found then
        v_skipped := v_skipped + 1;
        v_results := v_results || jsonb_build_object('id', v_id, 'result', 'skipped');
        continue;
      end if;
      select count(*) into v_approved
      from public.recruit_applications a
      where a.position_id = v_position_id and a.status = 'approved';
      if v_approved + v_holders >= v_quota then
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
end $$;
revoke all on function public.admin_review_recruit_applications_batch(bigint[], text, text) from public;
grant execute on function public.admin_review_recruit_applications_batch(bigint[], text, text) to authenticated;

commit;
