-- 补档改名（审计第 9 批，2026-12-20）：原文件 20261205213000_couple_quiz.sql，
-- 内容即建 couple_quiz_sessions 表；改名对齐生产登记名 couple_quiz_sessions
-- （version 20261205131224，应用时间 2026-12-05 13:12 UTC）。内容一字未改。
-- 情侣问答站「小陈想问」：答题结果与每题停留时间。
--
-- 访问模型：
--   * 答题者（未登录，anon）只能通过 couple_quiz_submit 写入/更新自己的
--     一次答题会话（前端生成的 uuid 为主键，同一会话多次提交走 upsert）。
--   * 表本身对 anon / authenticated 不开放任何直接读写：RLS 开启且不设
--     策略，并显式 revoke 表权限，直连表一律被拒。
--   * 管理后台通过 couple_quiz_admin_list 读取，函数内校验 super_admin，
--     普通成员与 anon 都拿不到数据。
-- 校验：status 白名单、answers 必须是数组且 <=30 条、体积 <64KB、
-- to/from 长度 <=50、current_index 0..30、total_seconds 非负。

begin;

create table if not exists public.couple_quiz_sessions (
  id uuid primary key,
  to_name text not null default '',
  from_name text not null default '',
  status text not null default 'in_progress'
    check (status in ('in_progress', 'completed')),
  started_at timestamptz,
  finished_at timestamptz,
  total_seconds numeric check (total_seconds is null or total_seconds >= 0),
  current_index int not null default 0 check (current_index between 0 and 30),
  answers jsonb not null default '[]'::jsonb
    check (pg_catalog.jsonb_typeof(answers) = 'array' and pg_catalog.jsonb_array_length(answers) <= 30),
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

comment on table public.couple_quiz_sessions is
  '情侣问答「小陈想问」答题会话：answers 为 [{id,question,answer,dwellSeconds}]，含未答完进度；anon 只能经 couple_quiz_submit 写入，超管经 couple_quiz_admin_list 读取。';

create index if not exists couple_quiz_sessions_updated_idx
  on public.couple_quiz_sessions(updated_at desc);
create index if not exists couple_quiz_sessions_status_idx
  on public.couple_quiz_sessions(status, updated_at desc);

alter table public.couple_quiz_sessions enable row level security;

-- 不设任何策略，并显式收回表权限：直连表读写一律拒绝，只走下面的函数。
revoke all on table public.couple_quiz_sessions from public, anon, authenticated;

create or replace function public.couple_quiz_submit(
  p_id uuid,
  p_to text,
  p_from text,
  p_status text,
  p_started_at timestamptz,
  p_finished_at timestamptz,
  p_total_seconds numeric,
  p_current_index int,
  p_answers jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if p_id is null then
    raise exception 'invalid session id';
  end if;
  if p_status is null or p_status not in ('in_progress', 'completed') then
    raise exception 'invalid status';
  end if;
  if pg_catalog.char_length(coalesce(p_to, '')) > 50
     or pg_catalog.char_length(coalesce(p_from, '')) > 50 then
    raise exception 'name too long';
  end if;
  if p_current_index is null or p_current_index < 0 or p_current_index > 30 then
    raise exception 'invalid current index';
  end if;
  if p_total_seconds is not null and (p_total_seconds < 0 or p_total_seconds > 86400) then
    raise exception 'invalid total seconds';
  end if;
  if p_answers is null
     or pg_catalog.jsonb_typeof(p_answers) <> 'array'
     or pg_catalog.jsonb_array_length(p_answers) > 30
     or pg_catalog.pg_column_size(p_answers) >= 65536 then
    raise exception 'invalid answers';
  end if;

  insert into public.couple_quiz_sessions (
    id, to_name, from_name, status, started_at, finished_at,
    total_seconds, current_index, answers, updated_at
  ) values (
    p_id,
    coalesce(p_to, ''),
    coalesce(p_from, ''),
    p_status,
    p_started_at,
    p_finished_at,
    p_total_seconds,
    p_current_index,
    p_answers,
    pg_catalog.now()
  )
  on conflict (id) do update set
    to_name = excluded.to_name,
    from_name = excluded.from_name,
    status = excluded.status,
    started_at = excluded.started_at,
    finished_at = excluded.finished_at,
    total_seconds = excluded.total_seconds,
    current_index = excluded.current_index,
    answers = excluded.answers,
    updated_at = pg_catalog.now();
end;
$function$;

create or replace function public.couple_quiz_admin_list(
  p_limit int default 50
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_limit int := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_result jsonb;
begin
  if auth.uid() is null or coalesce(public.my_role(), '') <> 'super_admin' then
    raise exception 'super administrator required' using errcode = '42501';
  end if;

  select coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(s) order by s.updated_at desc), '[]'::jsonb)
    into v_result
    from (
      select id, to_name, from_name, status, started_at, finished_at,
             total_seconds, current_index, answers, created_at, updated_at
        from public.couple_quiz_sessions
       order by updated_at desc
       limit v_limit
    ) s;

  return v_result;
end;
$function$;

revoke all on function public.couple_quiz_submit(uuid, text, text, text, timestamptz, timestamptz, numeric, int, jsonb) from public;
grant execute on function public.couple_quiz_submit(uuid, text, text, text, timestamptz, timestamptz, numeric, int, jsonb) to anon, authenticated;
revoke all on function public.couple_quiz_admin_list(int) from public, anon;
grant execute on function public.couple_quiz_admin_list(int) to authenticated;

commit;
