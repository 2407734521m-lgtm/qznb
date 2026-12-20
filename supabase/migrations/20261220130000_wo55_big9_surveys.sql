-- 工单 #55 第 9 批（问卷调查 / 投票系统，481~490）后端：问卷与投票
--
-- 本轮只做后端（qznb 仓）；前端由下一任按文末契约与
-- docs/wo55-big9-survey-contract.md 写，不许自拟 RPC 契约。
-- 思路只借 Formbricks 的问卷模型（问题列表 + 跳转规则 + 匿名限答 +
-- 聚合统计），不抄任何 AGPL 代码；本批全部 SQL 与 Edge Function 均为
-- 本站自写。
--
-- 实查依据（2026-12-20 直接查生产库 information_schema / pg_proc /
-- pg_policies / pg_get_functiondef，不许凭空猜）：
--   * surveys / survey_responses / submit_survey_response /
--     survey_results / close_expired_surveys / create_survey /
--     update_survey / list_surveys / get_survey：生产库 0 个，全部新建，
--     无撞名。
--   * profiles、events 表存在；profiles 现行策略 p_sel / p_upd（仅
--     authenticated）；my_role() 为 SECURITY DEFINER、search_path '' 的
--     二级 PIN 门版本：admin / super_admin 未完成二级 PIN 验证时返回
--     'member'；log_admin_action_id(p_action text, p_detail text)
--     returns bigint，SECURITY DEFINER、search_path ''，同样先验
--     my_role() 在 admin / super_admin 内，写 public.admin_audit_logs。
--   * pgcrypto 已在生产库启用（迁移 20261031075937_022，
--     create extension if not exists pgcrypto with schema extensions），
--     匿名去重哈希走 extensions.digest(..., 'sha256') + encode(..., 'hex')
--     的现成写法；这里再声明一次以保证本迁移可独立重放。
--   * 定时触发照第 5 批 report-scheduler 的现成做法：Edge Function
--     survey-closer（verify_jwt=true，认网关验签过的 service_role JWT
--     或超管手动触发）+ ~/workspace/tools/survey-closer-tick.py
--     每小时 POST 一次 {"action":"run"}；不另起不受管的定时器，
--     不用 pg_cron。
--
-- 权限口径：
--   * 建 / 改问卷：仅 admin / super_admin（走 my_role()，含二级 PIN 门）。
--   * 读列表 / 详情 / 提交 / 看统计：只许登录成员（authenticated，
--     auth.uid() 非空）；游客一律 42501。
--   * 列表与详情只返进行中（open）与已截止（closed）的问卷，不返草稿；
--     草稿对成员不存在（get 报 survey not found，不泄露）。
--   * 统计绝不返回成员 id：匿名与非匿名一律只返聚合（计数 / 均分 /
--     分布），不返提交人列表、不返逐条答案；填空题只返作答数，不返原文。
--   * 统计公示门：问卷已截止（closed）才对全体成员公示；进行中只许
--     管理员与创建人看；草稿不给看。
--   * 新表 RLS 开启、无策略、无授权：一切读写只走 SECURITY DEFINER
--     函数；close_expired_surveys 只授 service_role，定时器以外谁也
--     调不动。
--   * 全部 SECURITY DEFINER 函数固定 search_path 为 ''；公开 RPC 只授
--     authenticated，内部函数不对 authenticated / anon 开放。
--
-- 匿名限答一次（482）：匿名问卷不存成员 id，但“每人限答一次”仍要守。
--   去重键 = sha256(问卷 id || ':' || 成员 id) 的 hex（单向哈希，不是
--   成员 id，凭值本身反查不到人）；唯一约束落在 (survey_id, dedup_key)
--   上。非匿名问卷同样存这份去重键、同一条唯一约束覆盖两种问卷，
--   member_id 只在非匿名时写。注意：哈希是单向但不是加盐密钥——拿到
--   完整成员清单的人可以逐个试算候选 id 去比对；因此 dedup_key 只在
--   库内做唯一约束用，绝不经任何 RPC 对外返回。
--
-- 契约（给前端下一任；完整版见 docs/wo55-big9-survey-contract.md）：
--   create_survey(p_title, p_description default '', p_questions,
--     p_kind default 'survey', p_is_anonymous default false,
--     p_ends_at default null, p_status default 'draft') -> bigint 问卷 id；
--     仅 admin/super_admin；p_status 只许 'draft' | 'open'。
--   update_survey(p_survey_id, p_title default null,
--     p_description default null, p_questions default null,
--     p_kind default null, p_is_anonymous default null,
--     p_ends_at default null, p_clear_ends_at default false,
--     p_status default null) -> boolean；仅 admin/super_admin；
--     已截止的问卷不可再改；已有提交后不可改问题 / 类型 / 匿名开关；
--     状态只许 draft->open、draft->closed、open->closed。
--   list_surveys() -> {surveys:[{id,title,description,kind,
--     is_anonymous,status,ends_at,created_at,response_count,
--     mine_submitted}]}；只返 open / closed，进行中在前。
--   get_survey(p_survey_id) -> {id,title,description,kind,is_anonymous,
--     status,ends_at,created_at,questions,response_count,
--     mine_submitted}；草稿报 survey not found。
--   submit_survey_response(p_survey_id, p_answers) -> bigint 提交 id；
--     只许登录成员；过期 / 已截止 / 重复提交 / 答案不合规一律 22023，
--     文案见函数内；匿名时 member_id 写 null。
--   survey_results(p_survey_id) -> {survey_id,title,kind,status,
--     total_responses,questions:[{id,prompt,type,total,options?,
--     average?,distribution?}]}；只返聚合，无成员 id；进行中只许
--     管理员与创建人看。
--   close_expired_surveys() -> integer 本轮截止的问卷数；只授
--     service_role，供 survey-closer 定时调用。
--   错误码：42501 未登录 / 无权限（含未完成二级 PIN）/ 统计未公示；
--     22023 参数或业务校验失败（问卷不存在、已截止、已过期、重复提交、
--     答案不合规、非法状态流转等）。
--
-- 问题 JSON 结构（p_questions 为数组，1~100 题）：
--   {"id":"q1","type":"single","prompt":"...","options":["A","B"],
--    "jumps":[{"answer":"A","target":"q3"}]}
--   type: single 单选 / multiple 多选 / text 填空 / rating 评分 /
--     ranking 排序；每题 id 唯一；single/multiple/ranking 的 options
--     为 2~20 个、每项 1~100 字；rating 用 "max"（3~10，默认 5），
--     分值 1..max；text 用 "max_length"（默认 2000，上限 2000）；
--     jumps 里 answer 须是该题 options 之一，target 须是已存在的问题
--     id 或 "end"。
--   答案 JSON 为 {问题 id: 答案}：single 为选项字符串；multiple 为
--     选项数组；text 为字符串；rating 为整数；ranking 为 options 的
--     全排列数组。提交时全部题目必填。
--
-- 回滚：drop 本批 7 个 RPC + 3 个内部函数 + survey_responses 表 +
--   surveys 表；admin_audit_logs 历史行不受影响；不改任何现有行数据；
--   不放宽任何现有 RLS。

begin;

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- 481 surveys：标题、说明、问题 JSONB、截止时间、是否匿名、创建人、
-- 问卷类型（'survey' 问卷 / 'vote' 投票）、状态（draft 草稿 / open
-- 进行中 / closed 已截止）。
-- ---------------------------------------------------------------------------
create table public.surveys (
  id bigint generated by default as identity primary key,
  title text not null,
  description text not null default '',
  questions jsonb not null default '[]'::jsonb,
  kind text not null default 'survey'
    check (kind in ('survey', 'vote')),
  is_anonymous boolean not null default false,
  status text not null default 'draft'
    check (status in ('draft', 'open', 'closed')),
  ends_at timestamptz,
  created_by uuid not null,
  created_at timestamptz not null default pg_catalog.now(),
  closed_at timestamptz
);

alter table public.surveys enable row level security;
revoke all on table public.surveys from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 482 survey_responses：问卷 id、成员 id（匿名时 null）、答案 JSONB、
-- 提交时间、去重键（见文件头匿名限答一次说明）。
-- ---------------------------------------------------------------------------
create table public.survey_responses (
  id bigint generated by default as identity primary key,
  survey_id bigint not null references public.surveys (id) on delete cascade,
  member_id uuid,
  dedup_key text not null,
  answers jsonb not null default '{}'::jsonb,
  submitted_at timestamptz not null default pg_catalog.now(),
  unique (survey_id, dedup_key)
);

create index survey_responses_survey_id_idx
  on public.survey_responses (survey_id);

alter table public.survey_responses enable row level security;
revoke all on table public.survey_responses from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 内部：问题结构校验（create / update 共用）。不合规报 22023。
-- ---------------------------------------------------------------------------
create or replace function public.internal_survey_validate_questions(
  p_questions jsonb)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_count integer;
  v_q jsonb;
  v_id text;
  v_type text;
  v_prompt text;
  v_options jsonb;
  v_opt text;
  v_max integer;
  v_max_length integer;
  v_jump jsonb;
  v_answer text;
  v_target text;
  v_seen_ids text[] := '{}';
  v_seen_opts text[];
begin
  if p_questions is null or pg_catalog.jsonb_typeof(p_questions) <> 'array' then
    raise exception 'questions must be an array' using errcode = '22023';
  end if;
  v_count := pg_catalog.jsonb_array_length(p_questions);
  if v_count < 1 or v_count > 100 then
    raise exception 'questions must contain 1 to 100 items' using errcode = '22023';
  end if;

  for v_q in select * from pg_catalog.jsonb_array_elements(p_questions)
  loop
    if pg_catalog.jsonb_typeof(v_q) <> 'object' then
      raise exception 'each question must be an object' using errcode = '22023';
    end if;
    v_id := pg_catalog.btrim(coalesce(v_q ->> 'id', ''));
    if v_id = '' or pg_catalog.char_length(v_id) > 64 then
      raise exception 'question id is required' using errcode = '22023';
    end if;
    if v_id = any (v_seen_ids) then
      raise exception 'duplicate question id' using errcode = '22023';
    end if;
    v_seen_ids := pg_catalog.array_append(v_seen_ids, v_id);

    v_type := coalesce(v_q ->> 'type', '');
    if v_type not in ('single', 'multiple', 'text', 'rating', 'ranking') then
      raise exception 'invalid question type' using errcode = '22023';
    end if;

    v_prompt := pg_catalog.btrim(coalesce(v_q ->> 'prompt', ''));
    if v_prompt = '' or pg_catalog.char_length(v_prompt) > 500 then
      raise exception 'question prompt is required' using errcode = '22023';
    end if;

    v_options := v_q -> 'options';
    if v_type in ('single', 'multiple', 'ranking') then
      if v_options is null or pg_catalog.jsonb_typeof(v_options) <> 'array'
        or pg_catalog.jsonb_array_length(v_options) < 2
        or pg_catalog.jsonb_array_length(v_options) > 20 then
        raise exception 'choice questions need 2 to 20 options' using errcode = '22023';
      end if;
      v_seen_opts := '{}';
      for v_opt in select * from pg_catalog.jsonb_array_elements_text(v_options)
      loop
        v_opt := pg_catalog.btrim(coalesce(v_opt, ''));
        if v_opt = '' or pg_catalog.char_length(v_opt) > 100 then
          raise exception 'option text is required' using errcode = '22023';
        end if;
        if v_opt = any (v_seen_opts) then
          raise exception 'duplicate option' using errcode = '22023';
        end if;
        v_seen_opts := pg_catalog.array_append(v_seen_opts, v_opt);
      end loop;
    end if;

    if v_type = 'rating' then
      if (v_q ->> 'max') is not null and (v_q ->> 'max') !~ '^[0-9]+$' then
        raise exception 'rating max must be 3 to 10' using errcode = '22023';
      end if;
      v_max := coalesce((v_q ->> 'max')::integer, 5);
      if v_max < 3 or v_max > 10 then
        raise exception 'rating max must be 3 to 10' using errcode = '22023';
      end if;
    end if;

    if v_type = 'text' then
      if (v_q ->> 'max_length') is not null
        and (v_q ->> 'max_length') !~ '^[0-9]+$' then
        raise exception 'text max_length must be 1 to 2000' using errcode = '22023';
      end if;
      v_max_length := coalesce((v_q ->> 'max_length')::integer, 2000);
      if v_max_length < 1 or v_max_length > 2000 then
        raise exception 'text max_length must be 1 to 2000' using errcode = '22023';
      end if;
    end if;

    if v_q ? 'jumps' then
      if pg_catalog.jsonb_typeof(v_q -> 'jumps') <> 'array' then
        raise exception 'jumps must be an array' using errcode = '22023';
      end if;
      for v_jump in select * from pg_catalog.jsonb_array_elements(v_q -> 'jumps')
      loop
        if pg_catalog.jsonb_typeof(v_jump) <> 'object' then
          raise exception 'each jump must be an object' using errcode = '22023';
        end if;
        v_answer := coalesce(v_jump ->> 'answer', '');
        v_target := coalesce(v_jump ->> 'target', '');
        if v_type in ('single', 'multiple', 'ranking') then
          if not exists (
            select 1 from pg_catalog.jsonb_array_elements_text(v_options) o
            where o = v_answer
          ) then
            raise exception 'jump answer must be one of the options' using errcode = '22023';
          end if;
        elsif v_answer = '' then
          raise exception 'jump answer is required' using errcode = '22023';
        end if;
        if v_target = '' then
          raise exception 'jump target is required' using errcode = '22023';
        end if;
        -- target 在全部题目 id 收集完之前无法全量核对：这里先放过
        -- 'end' 与看似 id 的值，全量核对由调用方在循环后用 v_seen_ids
        -- 补做——见本函数末尾。
        if v_target <> 'end' and v_target = v_id then
          raise exception 'jump target must not be itself' using errcode = '22023';
        end if;
      end loop;
    end if;
  end loop;

  -- 跳转目标全量核对：target 须是已存在的问题 id 或 'end'。
  for v_q in select * from pg_catalog.jsonb_array_elements(p_questions)
  loop
    if v_q ? 'jumps' then
      for v_jump in select * from pg_catalog.jsonb_array_elements(v_q -> 'jumps')
      loop
        v_target := coalesce(v_jump ->> 'target', '');
        if v_target <> 'end' and not (v_target = any (v_seen_ids)) then
          raise exception 'jump target must be a question id or end' using errcode = '22023';
        end if;
      end loop;
    end if;
  end loop;
end;
$function$;

revoke all on function public.internal_survey_validate_questions(jsonb)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 内部：匿名去重键。sha256(问卷 id || ':' || 成员 id) 的 hex。
-- ---------------------------------------------------------------------------
create or replace function public.internal_survey_dedup_key(
  p_survey_id bigint, p_member_id uuid)
returns text
language sql
stable
security definer
set search_path to ''
as $function$
  select pg_catalog.encode(
    extensions.digest(
      pg_catalog.convert_to(p_survey_id::text || ':' || p_member_id::text, 'UTF8'),
      'sha256'),
    'hex')
$function$;

revoke all on function public.internal_survey_dedup_key(bigint, uuid)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 内部：答案校验（submit 共用）。不合规报 22023。
-- ---------------------------------------------------------------------------
create or replace function public.internal_survey_validate_answers(
  p_questions jsonb, p_answers jsonb)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_q jsonb;
  v_id text;
  v_type text;
  v_options jsonb;
  v_answer jsonb;
  v_max integer;
  v_max_length integer;
  v_elem text;
  v_seen_opts text[] := '{}';
begin
  if p_answers is null or pg_catalog.jsonb_typeof(p_answers) <> 'object' then
    raise exception 'answers must be an object' using errcode = '22023';
  end if;

  for v_q in select * from pg_catalog.jsonb_array_elements(p_questions)
  loop
    v_id := v_q ->> 'id';
    v_type := v_q ->> 'type';
    v_options := v_q -> 'options';
    v_answer := p_answers -> v_id;
    if v_answer is null or v_answer = 'null'::jsonb then
      raise exception 'missing answer for question' using errcode = '22023';
    end if;

    if v_type = 'single' then
      if pg_catalog.jsonb_typeof(v_answer) <> 'string'
        or not exists (
          select 1 from pg_catalog.jsonb_array_elements_text(v_options) o
          where o = (v_answer #>> '{}')
        ) then
        raise exception 'invalid single choice answer' using errcode = '22023';
      end if;
    elsif v_type = 'multiple' then
      if pg_catalog.jsonb_typeof(v_answer) <> 'array'
        or pg_catalog.jsonb_array_length(v_answer) < 1
        or pg_catalog.jsonb_array_length(v_answer)
             > pg_catalog.jsonb_array_length(v_options) then
        raise exception 'invalid multiple choice answer' using errcode = '22023';
      end if;
      v_seen_opts := '{}';
      for v_elem in select * from pg_catalog.jsonb_array_elements_text(v_answer)
      loop
        if not exists (
          select 1 from pg_catalog.jsonb_array_elements_text(v_options) o
          where o = v_elem
        ) then
          raise exception 'invalid multiple choice answer' using errcode = '22023';
        end if;
        if v_elem = any (v_seen_opts) then
          raise exception 'duplicate option in answer' using errcode = '22023';
        end if;
        v_seen_opts := pg_catalog.array_append(v_seen_opts, v_elem);
      end loop;
    elsif v_type = 'text' then
      v_max_length := coalesce((v_q ->> 'max_length')::integer, 2000);
      if pg_catalog.jsonb_typeof(v_answer) <> 'string'
        or pg_catalog.char_length(v_answer #>> '{}') < 1
        or pg_catalog.char_length(v_answer #>> '{}') > v_max_length then
        raise exception 'invalid text answer' using errcode = '22023';
      end if;
    elsif v_type = 'rating' then
      v_max := coalesce((v_q ->> 'max')::integer, 5);
      if pg_catalog.jsonb_typeof(v_answer) <> 'number'
        or (v_answer #>> '{}') !~ '^[0-9]+$'
        or (v_answer #>> '{}')::integer < 1
        or (v_answer #>> '{}')::integer > v_max then
        raise exception 'invalid rating answer' using errcode = '22023';
      end if;
    elsif v_type = 'ranking' then
      if pg_catalog.jsonb_typeof(v_answer) <> 'array'
        or pg_catalog.jsonb_array_length(v_answer)
             <> pg_catalog.jsonb_array_length(v_options) then
        raise exception 'ranking must list all options once' using errcode = '22023';
      end if;
      v_seen_opts := '{}';
      for v_elem in select * from pg_catalog.jsonb_array_elements_text(v_answer)
      loop
        if not exists (
          select 1 from pg_catalog.jsonb_array_elements_text(v_options) o
          where o = v_elem
        ) then
          raise exception 'invalid ranking answer' using errcode = '22023';
        end if;
        if v_elem = any (v_seen_opts) then
          raise exception 'duplicate option in ranking' using errcode = '22023';
        end if;
        v_seen_opts := pg_catalog.array_append(v_seen_opts, v_elem);
      end loop;
    end if;
  end loop;
end;
$function$;

revoke all on function public.internal_survey_validate_answers(jsonb, jsonb)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 486 create_survey：管理员建问卷 / 投票。仅 admin / super_admin。
-- ---------------------------------------------------------------------------
create or replace function public.create_survey(
  p_title text,
  p_description text default '',
  p_questions jsonb default '[]'::jsonb,
  p_kind text default 'survey',
  p_is_anonymous boolean default false,
  p_ends_at timestamptz default null,
  p_status text default 'draft')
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

  insert into public.surveys
    (title, description, questions, kind, is_anonymous, status, ends_at, created_by)
  values
    (v_title, v_description, p_questions, v_kind,
     coalesce(p_is_anonymous, false), v_status, p_ends_at, auth.uid())
  returning id into v_id;

  perform public.log_admin_action_id('survey_create',
    pg_catalog.jsonb_build_object(
      'survey_id', v_id, 'title', v_title, 'kind', v_kind,
      'is_anonymous', coalesce(p_is_anonymous, false),
      'status', v_status)::text);
  return v_id;
end;
$function$;

revoke all on function public.create_survey(text, text, jsonb, text, boolean, timestamptz, text)
  from public, anon;
grant execute on function public.create_survey(text, text, jsonb, text, boolean, timestamptz, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 487 update_survey：管理员改问卷。仅 admin / super_admin。
-- 已截止的问卷不可再改；已有提交后不可改问题 / 类型 / 匿名开关；
-- 状态只许 draft->open、draft->closed、open->closed。
-- ---------------------------------------------------------------------------
create or replace function public.update_survey(
  p_survey_id bigint,
  p_title text default null,
  p_description text default null,
  p_questions jsonb default null,
  p_kind text default null,
  p_is_anonymous boolean default null,
  p_ends_at timestamptz default null,
  p_clear_ends_at boolean default false,
  p_status text default null)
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

  update public.surveys
    set title = v_title,
        description = v_description,
        questions = v_questions,
        kind = v_kind,
        is_anonymous = v_is_anonymous,
        status = v_status,
        ends_at = v_ends_at,
        closed_at = case when v_status = 'closed' then pg_catalog.now() else closed_at end
  where id = p_survey_id;

  perform public.log_admin_action_id('survey_update',
    pg_catalog.jsonb_build_object('survey_id', p_survey_id, 'status', v_status)::text);
  return true;
end;
$function$;

revoke all on function public.update_survey(bigint, text, text, jsonb, text, boolean, timestamptz, boolean, text)
  from public, anon;
grant execute on function public.update_survey(bigint, text, text, jsonb, text, boolean, timestamptz, boolean, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 487 list_surveys：成员读问卷列表。只返 open / closed，不返草稿。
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
    order by ord, created_ord desc
  ) t;

  return pg_catalog.jsonb_build_object(
    'surveys', coalesce(v_list, '[]'::jsonb));
end;
$function$;

revoke all on function public.list_surveys() from public, anon;
grant execute on function public.list_surveys() to authenticated;

-- ---------------------------------------------------------------------------
-- 487 get_survey：成员读问卷详情。草稿报 survey not found，不泄露。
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

  return pg_catalog.jsonb_build_object(
    'id', v_row.id,
    'title', v_row.title,
    'description', v_row.description,
    'kind', v_row.kind,
    'is_anonymous', v_row.is_anonymous,
    'status', v_row.status,
    'ends_at', v_row.ends_at,
    'created_at', v_row.created_at,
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
-- 483 submit_survey_response：成员提交答案。只许登录成员。
-- 校验截止时间（过期拒绝）、每人限答一次、匿名时不记成员 id。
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
-- 484 survey_results：按题聚合计数 / 均分，返回分布。
-- 490 硬要求：绝不返回成员 id——匿名与非匿名一律只返聚合，不返提交人
-- 列表、不返逐条答案；填空题只返作答数，不返原文。
-- 公示门：已截止才对全体成员公示；进行中只许管理员与创建人看。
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
-- 485 close_expired_surveys：把过截止时间的问卷标已截止。
-- 只授 service_role，供 survey-closer Edge Function 定时调用。
-- ---------------------------------------------------------------------------
create or replace function public.close_expired_surveys()
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_count integer;
begin
  update public.surveys
    set status = 'closed', closed_at = pg_catalog.now()
  where status = 'open'
    and ends_at is not null
    and ends_at <= pg_catalog.now();
  get diagnostics v_count = row_count;
  return v_count;
end;
$function$;

revoke all on function public.close_expired_surveys()
  from public, anon, authenticated;
grant execute on function public.close_expired_surveys() to service_role;

commit;
