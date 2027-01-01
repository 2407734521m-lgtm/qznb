-- 工单 #72（问卷调查改代码）后端：问卷定向受众——针对某一个人或几个人。
--
-- 新增 surveys.target_user_ids uuid[]：null = 全体成员（老行为不变）；
-- 非空 = 仅名单内成员可见、可答、可看结果；管理员与创建人始终可见。
-- 名单只存成员 id，不经任何成员 RPC 对外返回（列表/详情只返 target_count
-- 人数，管理员列表才返 id 数组）；定向不改变匿名口径——匿名问卷仍不存
-- member_id，去重仍走 dedup_key 哈希。
--
-- 权限口径（与 20261220130000 同款，SECURITY DEFINER、search_path ''）：
--   * 建 / 改问卷（含改名单）：仅 admin / super_admin（走 my_role()，
--     含二级 PIN 门）；名单 id 须在 public.profiles 里存在，最多 100 人，
--     空数组不合法（全体成员用 null）。
--   * 改名单的安全规则：已有提交后只能加人、不能减人——被减掉的人若已
--     提交会看不到自己答过的问卷；旧名单为 null（全体）时已有提交后
--     不许再改名单（只能加宽到 null，即不清掉也不改）。无提交时随便改。
--   * 读列表 / 详情 / 提交 / 看结果：名单外成员视同问卷不存在
--     （list 不出、get/submit 报 survey not found、results 报
--     results not published）；已截止的定向问卷只向名单内成员公示结果。
--   * close_expired_surveys 不动；survey_responses 表不动。
--
-- 回滚：drop 本批改动的 6 个 RPC（恢复为旧版函数体）+ 删 target_user_ids
-- 列；已有定向问卷的名单随列删除而丢失，问卷本身与回答不受影响。

begin;

alter table public.surveys
  add column if not exists target_user_ids uuid[];

-- ---------------------------------------------------------------------------
-- 内部：名单可见性。null = 全体；否则名单内成员、创建人、管理员可见。
-- ---------------------------------------------------------------------------
create or replace function public.internal_survey_visible_to(
  p_row public.surveys, p_uid uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select p_row.target_user_ids is null
    or p_uid = any (p_row.target_user_ids)
    or p_row.created_by = p_uid
    or coalesce(public.my_role(), '') in ('admin', 'super_admin')
$function$;

revoke all on function public.internal_survey_visible_to(public.surveys, uuid)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 内部：名单校验（建 / 改共用）。不合规报 22023。
-- ---------------------------------------------------------------------------
create or replace function public.internal_survey_validate_targets(
  p_target_user_ids uuid[])
returns uuid[]
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_targets uuid[];
  v_missing integer;
begin
  if p_target_user_ids is null then
    return null;
  end if;
  if pg_catalog.cardinality(p_target_user_ids) = 0 then
    raise exception 'target list must not be empty' using errcode = '22023';
  end if;
  if pg_catalog.cardinality(p_target_user_ids) > 100 then
    raise exception 'target list must contain at most 100 members' using errcode = '22023';
  end if;
  select pg_catalog.array_agg(distinct t) into v_targets
  from pg_catalog.unnest(p_target_user_ids) as t;
  select pg_catalog.count(*) into v_missing
  from pg_catalog.unnest(v_targets) as t(id)
  left join public.profiles p on p.id = t.id
  where p.id is null;
  if v_missing > 0 then
    raise exception 'target member not found' using errcode = '22023';
  end if;
  return v_targets;
end;
$function$;

revoke all on function public.internal_survey_validate_targets(uuid[])
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 486 create_survey：新增 p_target_user_ids（默认 null = 全体成员）。
-- 签名变了（多一个参数），create or replace 换不了签名，先 drop 旧版。
-- ---------------------------------------------------------------------------
drop function if exists public.create_survey(text, text, jsonb, text, boolean, timestamptz, text);

create function public.create_survey(
  p_title text,
  p_description text default '',
  p_questions jsonb default '[]'::jsonb,
  p_kind text default 'survey',
  p_is_anonymous boolean default false,
  p_ends_at timestamptz default null,
  p_status text default 'draft',
  p_target_user_ids uuid[] default null)
returns bigint
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_title text := pg_catalog.btrim(coalesce(p_title, ''));
  v_description text := coalesce(p_description, '');
  v_kind text := coalesce(p_kind, 'survey');
  v_status text := coalesce(p_status, 'draft');
  v_targets uuid[];
  v_id bigint;
begin
  if auth.uid() is null
    or coalesce(public.my_role(), '') not in ('admin', 'super_admin') then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  if v_title = '' or pg_catalog.char_length(v_title) > 200 then
    raise exception 'title must be 1 to 200 characters' using errcode = '22023';
  end if;
  if pg_catalog.char_length(v_description) > 2000 then
    raise exception 'description must be at most 2000 characters' using errcode = '22023';
  end if;
  if v_kind not in ('survey', 'vote') then
    raise exception 'invalid survey kind' using errcode = '22023';
  end if;
  if v_status not in ('draft', 'open') then
    raise exception 'new survey must be draft or open' using errcode = '22023';
  end if;
  if p_ends_at is not null and p_ends_at <= pg_catalog.now() then
    raise exception 'ends_at must be in the future' using errcode = '22023';
  end if;

  perform public.internal_survey_validate_questions(p_questions);
  v_targets := public.internal_survey_validate_targets(p_target_user_ids);

  insert into public.surveys
    (title, description, questions, kind, is_anonymous, status, ends_at, created_by,
     target_user_ids)
  values
    (v_title, v_description, p_questions, v_kind,
     coalesce(p_is_anonymous, false), v_status, p_ends_at, auth.uid(),
     v_targets)
  returning id into v_id;

  perform public.log_admin_action_id('survey_create',
    pg_catalog.jsonb_build_object(
      'survey_id', v_id, 'title', v_title, 'kind', v_kind,
      'is_anonymous', coalesce(p_is_anonymous, false),
      'status', v_status,
      'target_count', coalesce(pg_catalog.cardinality(v_targets), 0))::text);
  return v_id;
end;
$function$;

revoke all on function public.create_survey(text, text, jsonb, text, boolean, timestamptz, text, uuid[])
  from public, anon;
grant execute on function public.create_survey(text, text, jsonb, text, boolean, timestamptz, text, uuid[])
  to authenticated;

-- ---------------------------------------------------------------------------
-- 487 update_survey：新增 p_target_user_ids / p_clear_target_user_ids。
-- 已有提交后只许加人（新名单须包含旧名单全部 id），不许减人；旧名单为
-- null 时已有提交后不许再改名单。无提交时随便改；p_clear 改回全体成员
-- 是加宽，任何时候都允许。
-- 签名变了，先 drop 旧版（同 create_survey）。
-- ---------------------------------------------------------------------------
drop function if exists public.update_survey(bigint, text, text, jsonb, text, boolean, timestamptz, boolean, text);

create function public.update_survey(
  p_survey_id bigint,
  p_title text default null,
  p_description text default null,
  p_questions jsonb default null,
  p_kind text default null,
  p_is_anonymous boolean default null,
  p_ends_at timestamptz default null,
  p_clear_ends_at boolean default false,
  p_status text default null,
  p_target_user_ids uuid[] default null,
  p_clear_target_user_ids boolean default false)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_row public.surveys%rowtype;
  v_has_responses boolean;
  v_title text;
  v_description text;
  v_questions jsonb;
  v_kind text;
  v_is_anonymous boolean;
  v_status text;
  v_ends_at timestamptz;
  v_targets uuid[];
  v_new_targets uuid[];
  v_removed_id uuid;
  v_removed_submitted boolean;
begin
  if auth.uid() is null
    or coalesce(public.my_role(), '') not in ('admin', 'super_admin') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_survey_id is null then
    raise exception 'survey id is required' using errcode = '22023';
  end if;

  select * into v_row from public.surveys where id = p_survey_id;
  if not found then
    raise exception 'survey not found' using errcode = '22023';
  end if;
  if v_row.status = 'closed' then
    raise exception 'closed survey cannot be changed' using errcode = '22023';
  end if;

  select exists (
    select 1 from public.survey_responses r where r.survey_id = p_survey_id
  ) into v_has_responses;

  v_title := v_row.title;
  v_description := v_row.description;
  v_questions := v_row.questions;
  v_kind := v_row.kind;
  v_is_anonymous := v_row.is_anonymous;
  v_status := v_row.status;
  v_ends_at := v_row.ends_at;
  v_targets := v_row.target_user_ids;

  if p_title is not null then
    v_title := pg_catalog.btrim(p_title);
    if v_title = '' or pg_catalog.char_length(v_title) > 200 then
      raise exception 'title must be 1 to 200 characters' using errcode = '22023';
    end if;
  end if;
  if p_description is not null then
    v_description := p_description;
    if pg_catalog.char_length(v_description) > 2000 then
      raise exception 'description must be at most 2000 characters' using errcode = '22023';
    end if;
  end if;
  if p_questions is not null then
    if v_has_responses then
      raise exception 'questions cannot be changed after responses' using errcode = '22023';
    end if;
    perform public.internal_survey_validate_questions(p_questions);
    v_questions := p_questions;
  end if;
  if p_kind is not null then
    if v_has_responses then
      raise exception 'kind cannot be changed after responses' using errcode = '22023';
    end if;
    if p_kind not in ('survey', 'vote') then
      raise exception 'invalid survey kind' using errcode = '22023';
    end if;
    v_kind := p_kind;
  end if;
  if p_is_anonymous is not null then
    if v_has_responses then
      raise exception 'anonymity cannot be changed after responses' using errcode = '22023';
    end if;
    v_is_anonymous := p_is_anonymous;
  end if;
  if coalesce(p_clear_ends_at, false) then
    v_ends_at := null;
  elsif p_ends_at is not null then
    if p_ends_at <= pg_catalog.now() then
      raise exception 'ends_at must be in the future' using errcode = '22023';
    end if;
    v_ends_at := p_ends_at;
  end if;
  if p_status is not null then
    if p_status not in ('draft', 'open', 'closed') then
      raise exception 'invalid survey status' using errcode = '22023';
    end if;
    if not ((v_row.status = 'draft' and p_status in ('open', 'closed'))
        or (v_row.status = 'open' and p_status = 'closed')) then
      raise exception 'invalid status transition' using errcode = '22023';
    end if;
    v_status := p_status;
  end if;
  if coalesce(p_clear_target_user_ids, false) then
    -- 改回全体成员是加宽，不会让已提交的人看不到问卷，任何时候都允许。
    v_targets := null;
  elsif p_target_user_ids is not null then
    v_new_targets := public.internal_survey_validate_targets(p_target_user_ids);
    if v_has_responses then
      if v_row.target_user_ids is null then
        raise exception 'targets cannot be changed after responses' using errcode = '22023';
      end if;
      -- 已有提交后只许加人：逐个核对被减掉的人有没有提交过。
      for v_removed_id in
        select t from pg_catalog.unnest(v_row.target_user_ids) as t
        where not (t = any (v_new_targets))
      loop
        select exists (
          select 1 from public.survey_responses r
          where r.survey_id = p_survey_id
            and r.dedup_key = public.internal_survey_dedup_key(p_survey_id, v_removed_id)
        ) into v_removed_submitted;
        if v_removed_submitted then
          raise exception 'target with responses cannot be removed' using errcode = '22023';
        end if;
      end loop;
    end if;
    v_targets := v_new_targets;
  end if;

  update public.surveys
    set title = v_title,
        description = v_description,
        questions = v_questions,
        kind = v_kind,
        is_anonymous = v_is_anonymous,
        status = v_status,
        ends_at = v_ends_at,
        target_user_ids = v_targets,
        closed_at = case when v_status = 'closed' then pg_catalog.now() else closed_at end
  where id = p_survey_id;

  perform public.log_admin_action_id('survey_update',
    pg_catalog.jsonb_build_object(
      'survey_id', p_survey_id, 'status', v_status,
      'target_count', coalesce(pg_catalog.cardinality(v_targets), 0))::text);
  return true;
end;
$function$;

revoke all on function public.update_survey(bigint, text, text, jsonb, text, boolean, timestamptz, boolean, text, uuid[], boolean)
  from public, anon;
grant execute on function public.update_survey(bigint, text, text, jsonb, text, boolean, timestamptz, boolean, text, uuid[], boolean)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 487 list_surveys：只返名单内可见的问卷；每条加 target_count（0 = 全体），
-- 名单 id 本身不对外返回。
-- ---------------------------------------------------------------------------
create or replace function public.list_surveys()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_list jsonb;
begin
  if v_uid is null then
    raise exception 'not logged in' using errcode = '42501';
  end if;

  select pg_catalog.jsonb_agg(item order by ord) into v_list
  from (
    select pg_catalog.jsonb_build_object(
        'id', s.id,
        'title', s.title,
        'description', s.description,
        'kind', s.kind,
        'is_anonymous', s.is_anonymous,
        'status', s.status,
        'ends_at', s.ends_at,
        'created_at', s.created_at,
        'target_count', coalesce(pg_catalog.cardinality(s.target_user_ids), 0),
        'response_count', (
          select pg_catalog.count(*)
          from public.survey_responses r where r.survey_id = s.id),
        'mine_submitted', exists (
          select 1 from public.survey_responses r
          where r.survey_id = s.id
            and r.dedup_key = public.internal_survey_dedup_key(s.id, v_uid))
      ) as item,
      case when s.status = 'open' then 0 else 1 end as ord,
      s.created_at as created_ord
    from public.surveys s
    where s.status in ('open', 'closed')
      and public.internal_survey_visible_to(s, v_uid)
    order by ord, created_ord desc
  ) t;

  return pg_catalog.jsonb_build_object(
    'surveys', coalesce(v_list, '[]'::jsonb));
end;
$function$;

revoke all on function public.list_surveys() from public, anon;
grant execute on function public.list_surveys() to authenticated;

-- ---------------------------------------------------------------------------
-- 487 get_survey：名单外成员视同问卷不存在；加 target_count。
-- ---------------------------------------------------------------------------
create or replace function public.get_survey(p_survey_id bigint)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_row public.surveys%rowtype;
begin
  if v_uid is null then
    raise exception 'not logged in' using errcode = '42501';
  end if;
  if p_survey_id is null then
    raise exception 'survey id is required' using errcode = '22023';
  end if;

  select * into v_row from public.surveys where id = p_survey_id;
  if not found or v_row.status = 'draft' then
    raise exception 'survey not found' using errcode = '22023';
  end if;
  if not public.internal_survey_visible_to(v_row, v_uid) then
    raise exception 'survey not found' using errcode = '22023';
  end if;

  return pg_catalog.jsonb_build_object(
    'id', v_row.id,
    'title', v_row.title,
    'description', v_row.description,
    'kind', v_row.kind,
    'is_anonymous', v_row.is_anonymous,
    'status', v_row.status,
    'ends_at', v_row.ends_at,
    'created_at', v_row.created_at,
    'target_count', coalesce(pg_catalog.cardinality(v_row.target_user_ids), 0),
    'questions', v_row.questions,
    'response_count', (
      select pg_catalog.count(*)
      from public.survey_responses r where r.survey_id = v_row.id),
    'mine_submitted', exists (
      select 1 from public.survey_responses r
      where r.survey_id = v_row.id
        and r.dedup_key = public.internal_survey_dedup_key(v_row.id, v_uid)));
end;
$function$;

revoke all on function public.get_survey(bigint) from public, anon;
grant execute on function public.get_survey(bigint) to authenticated;

-- ---------------------------------------------------------------------------
-- 483 submit_survey_response：名单外成员视同问卷不存在。
-- ---------------------------------------------------------------------------
create or replace function public.submit_survey_response(
  p_survey_id bigint, p_answers jsonb)
returns bigint
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_row public.surveys%rowtype;
  v_dedup text;
  v_id bigint;
begin
  if v_uid is null then
    raise exception 'not logged in' using errcode = '42501';
  end if;
  if p_survey_id is null then
    raise exception 'survey id is required' using errcode = '22023';
  end if;

  select * into v_row from public.surveys where id = p_survey_id;
  if not found or v_row.status = 'draft' then
    raise exception 'survey not found' using errcode = '22023';
  end if;
  if not public.internal_survey_visible_to(v_row, v_uid) then
    raise exception 'survey not found' using errcode = '22023';
  end if;
  if v_row.status = 'closed' then
    raise exception 'survey closed' using errcode = '22023';
  end if;
  if v_row.ends_at is not null and v_row.ends_at <= pg_catalog.now() then
    raise exception 'survey expired' using errcode = '22023';
  end if;

  perform public.internal_survey_validate_answers(v_row.questions, p_answers);

  v_dedup := public.internal_survey_dedup_key(p_survey_id, v_uid);

  begin
    insert into public.survey_responses
      (survey_id, member_id, dedup_key, answers)
    values
      (p_survey_id,
       case when v_row.is_anonymous then null else v_uid end,
       v_dedup, p_answers)
    returning id into v_id;
  exception when unique_violation then
    raise exception 'already submitted' using errcode = '22023';
  end;
  return v_id;
end;
$function$;

revoke all on function public.submit_survey_response(bigint, jsonb)
  from public, anon;
grant execute on function public.submit_survey_response(bigint, jsonb)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 484 survey_results：名单外成员看不到结果；已截止的定向问卷只向名单内
-- 成员公示（管理员与创建人照旧）。
-- ---------------------------------------------------------------------------
create or replace function public.survey_results(p_survey_id bigint)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_row public.surveys%rowtype;
  v_total bigint;
  v_q jsonb;
  v_qid text;
  v_qtype text;
  v_options jsonb;
  v_max integer;
  v_qtotal bigint;
  v_qres jsonb;
  v_list jsonb := '[]'::jsonb;
  v_opt text;
  v_cnt bigint;
  v_avg numeric;
  v_dist jsonb;
  v_i integer;
  v_rank_avg numeric;
  v_firsts bigint;
begin
  if v_uid is null then
    raise exception 'not logged in' using errcode = '42501';
  end if;
  if p_survey_id is null then
    raise exception 'survey id is required' using errcode = '22023';
  end if;

  select * into v_row from public.surveys where id = p_survey_id;
  if not found or v_row.status = 'draft' then
    raise exception 'survey not found' using errcode = '22023';
  end if;
  if not public.internal_survey_visible_to(v_row, v_uid) then
    raise exception 'results not published' using errcode = '42501';
  end if;
  if v_row.status <> 'closed'
    and coalesce(public.my_role(), '') not in ('admin', 'super_admin')
    and v_row.created_by <> v_uid then
    raise exception 'results not published' using errcode = '42501';
  end if;

  select pg_catalog.count(*) into v_total
  from public.survey_responses r where r.survey_id = p_survey_id;

  for v_q in select * from pg_catalog.jsonb_array_elements(v_row.questions)
  loop
    v_qid := v_q ->> 'id';
    v_qtype := v_q ->> 'type';
    v_options := v_q -> 'options';
    v_qtotal := v_total;

    if v_qtype = 'single' then
      v_dist := '[]'::jsonb;
      for v_opt in select * from pg_catalog.jsonb_array_elements_text(v_options)
      loop
        select pg_catalog.count(*) into v_cnt
        from public.survey_responses r
        where r.survey_id = p_survey_id
          and (r.answers ->> v_qid) = v_opt;
        v_dist := v_dist || pg_catalog.jsonb_build_object(
          'option', v_opt, 'count', v_cnt);
      end loop;
      v_qres := pg_catalog.jsonb_build_object(
        'id', v_qid, 'prompt', v_q ->> 'prompt', 'type', v_qtype,
        'total', v_qtotal, 'distribution', v_dist);

    elsif v_qtype = 'multiple' then
      v_dist := '[]'::jsonb;
      for v_opt in select * from pg_catalog.jsonb_array_elements_text(v_options)
      loop
        select pg_catalog.count(*) into v_cnt
        from public.survey_responses r
        where r.survey_id = p_survey_id
          and r.answers ? v_qid
          and exists (
            select 1
            from pg_catalog.jsonb_array_elements_text(r.answers -> v_qid) a
            where a = v_opt);
        v_dist := v_dist || pg_catalog.jsonb_build_object(
          'option', v_opt, 'count', v_cnt);
      end loop;
      v_qres := pg_catalog.jsonb_build_object(
        'id', v_qid, 'prompt', v_q ->> 'prompt', 'type', v_qtype,
        'total', v_qtotal, 'distribution', v_dist);

    elsif v_qtype = 'rating' then
      v_max := coalesce((v_q ->> 'max')::integer, 5);
      select pg_catalog.round(pg_catalog.avg((r.answers ->> v_qid)::numeric), 2)
        into v_avg
      from public.survey_responses r
      where r.survey_id = p_survey_id and r.answers ? v_qid;
      v_dist := '[]'::jsonb;
      for v_i in 1..v_max
      loop
        select pg_catalog.count(*) into v_cnt
        from public.survey_responses r
        where r.survey_id = p_survey_id
          and (r.answers ->> v_qid)::integer = v_i;
        v_dist := v_dist || pg_catalog.jsonb_build_object(
          'value', v_i, 'count', v_cnt);
      end loop;
      v_qres := pg_catalog.jsonb_build_object(
        'id', v_qid, 'prompt', v_q ->> 'prompt', 'type', v_qtype,
        'total', v_qtotal, 'average', coalesce(v_avg, 0),
        'distribution', v_dist);

    elsif v_qtype = 'ranking' then
      v_dist := '[]'::jsonb;
      for v_opt in select * from pg_catalog.jsonb_array_elements_text(v_options)
      loop
        select pg_catalog.round(pg_catalog.avg(sub.pos), 2)
          into v_rank_avg
        from public.survey_responses r,
          lateral (
            select t.ordinality as pos
            from pg_catalog.jsonb_array_elements_text(r.answers -> v_qid)
              with ordinality as t(elem, ordinality)
            where t.elem = v_opt
          ) sub
        where r.survey_id = p_survey_id and r.answers ? v_qid;
        select pg_catalog.count(*) into v_firsts
        from public.survey_responses r
        where r.survey_id = p_survey_id
          and (r.answers -> v_qid ->> 0) = v_opt;
        v_dist := v_dist || pg_catalog.jsonb_build_object(
          'option', v_opt, 'average_rank', coalesce(v_rank_avg, 0),
          'first_place_count', v_firsts);
      end loop;
      v_qres := pg_catalog.jsonb_build_object(
        'id', v_qid, 'prompt', v_q ->> 'prompt', 'type', v_qtype,
        'total', v_qtotal, 'distribution', v_dist);

    else -- text：只返作答数，不返原文（防通过自由文本认人）。
      select pg_catalog.count(*) into v_cnt
      from public.survey_responses r
      where r.survey_id = p_survey_id and r.answers ? v_qid;
      v_qres := pg_catalog.jsonb_build_object(
        'id', v_qid, 'prompt', v_q ->> 'prompt', 'type', v_qtype,
        'total', v_qtotal, 'answered_count', v_cnt);
    end if;

    v_list := v_list || v_qres;
  end loop;

  return pg_catalog.jsonb_build_object(
    'survey_id', v_row.id,
    'title', v_row.title,
    'kind', v_row.kind,
    'status', v_row.status,
    'total_responses', v_total,
    'questions', v_list);
end;
$function$;

revoke all on function public.survey_results(bigint) from public, anon;
grant execute on function public.survey_results(bigint) to authenticated;

-- ---------------------------------------------------------------------------
-- 486 admin_list_surveys：加 target_user_ids（仅管理员可见）与 target_count。
-- ---------------------------------------------------------------------------
create or replace function public.admin_list_surveys()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_list jsonb;
begin
  if v_uid is null
    or coalesce(public.my_role(), '') not in ('admin', 'super_admin') then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select pg_catalog.jsonb_agg(item order by ord) into v_list
  from (
    select pg_catalog.jsonb_build_object(
        'id', s.id,
        'title', s.title,
        'description', s.description,
        'kind', s.kind,
        'is_anonymous', s.is_anonymous,
        'status', s.status,
        'ends_at', s.ends_at,
        'created_at', s.created_at,
        'created_by', s.created_by,
        'target_user_ids', s.target_user_ids,
        'target_count', coalesce(pg_catalog.cardinality(s.target_user_ids), 0),
        'response_count', (
          select pg_catalog.count(*)
          from public.survey_responses r where r.survey_id = s.id),
        'mine_submitted', exists (
          select 1 from public.survey_responses r
          where r.survey_id = s.id
            and r.dedup_key = public.internal_survey_dedup_key(s.id, v_uid))
      ) as item,
      case when s.status = 'draft' then 0
           when s.status = 'open' then 1
           else 2 end as ord,
      s.created_at as created_ord
    from public.surveys s
    order by ord, created_ord desc
  ) t;

  return pg_catalog.jsonb_build_object(
    'surveys', coalesce(v_list, '[]'::jsonb));
end;
$function$;

revoke all on function public.admin_list_surveys() from public, anon;
grant execute on function public.admin_list_surveys() to authenticated;

commit;
