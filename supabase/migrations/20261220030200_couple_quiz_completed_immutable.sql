-- 审计第 3 批 C-08：已完成问答不可再覆盖。
--
-- 原 upsert 的 where 是 `status <> 'completed' or excluded.status = 'completed'`，
-- 已完成会话仍可被以 completed 状态再次提交覆盖（答案、停留时间、契合度全改）。
-- 修法（审计底稿选项 b）：删掉 `or excluded.status = 'completed'` 分支，
-- 已完成会话的后续提交不再更新任何列（静默 no-op，不报错；love 站提交是
-- fire-and-forget，不受影响）。进行中会话仍可正常更新进度。
-- 注意：仓库 20261205213000_couple_quiz.sql 里的函数体没有 where 子句，
-- 生产的 where 子句是生产专属迁移 couple_quiz_no_downgrade 加的；
-- 本文件以生产函数体为准，只改这一行，其余一字不动。
begin;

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
    updated_at = pg_catalog.now()
  where public.couple_quiz_sessions.status <> 'completed';
end;
$function$;

revoke all on function public.couple_quiz_submit(uuid, text, text, text, timestamptz, timestamptz, numeric, int, jsonb) from public;
grant execute on function public.couple_quiz_submit(uuid, text, text, text, timestamptz, timestamptz, numeric, int, jsonb) to anon, authenticated;

commit;
