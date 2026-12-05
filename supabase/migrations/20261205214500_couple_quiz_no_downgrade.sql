-- 情侣问答提交防降级：已完成的会话不被迟到的进度提交覆盖回 in_progress。
-- 前端每答一题发一次进度、进入契合度页发一次完成，两次请求可能乱序到达；
-- upsert 加条件：现有行已 completed 且新提交是 in_progress 时不更新。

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
  where public.couple_quiz_sessions.status <> 'completed'
     or excluded.status = 'completed';
end;
$function$;

revoke all on function public.couple_quiz_submit(uuid, text, text, text, timestamptz, timestamptz, numeric, int, jsonb) from public;
grant execute on function public.couple_quiz_submit(uuid, text, text, text, timestamptz, timestamptz, numeric, int, jsonb) to anon, authenticated;
