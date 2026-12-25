begin;

alter table public.couple_quiz_sessions
  add column if not exists responder_token_hash bytea,
  add column if not exists responder_token_created_at timestamptz;

comment on column public.couple_quiz_sessions.responder_token_hash is
  '答题人 capability token 的 SHA-256 哈希，只存哈希不存明文；NULL 表示旧会话（冻结，不可再写）。';
comment on column public.couple_quiz_sessions.responder_token_created_at is
  '答题人 token 铸造时间；NULL 表示旧会话。';

-- 先删旧签名，否则旧 void 版仍可被调用、绕过 token 校验。
drop function if exists public.couple_quiz_submit(uuid, text, text, text, timestamptz, timestamptz, numeric, int, jsonb);

create or replace function public.couple_quiz_submit(
  p_id uuid,
  p_to text,
  p_from text,
  p_status text,
  p_started_at timestamptz,
  p_finished_at timestamptz,
  p_total_seconds numeric,
  p_current_index int,
  p_answers jsonb,
  p_token text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_row public.couple_quiz_sessions%rowtype;
  v_exists boolean := false;
  v_inserted boolean := false;
  v_token text;
  v_hash bytea;
begin
  -- 输入校验（与生产现版一致，一字未改口径；answers 校验拆成独立判断，
  -- 避免 jsonb_array_length 在非数组输入上抛错）。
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
  if p_answers is null then
    raise exception 'invalid answers';
  end if;
  if pg_catalog.jsonb_typeof(p_answers) <> 'array' then
    raise exception 'invalid answers';
  end if;
  if pg_catalog.jsonb_array_length(p_answers) > 30 then
    raise exception 'invalid answers';
  end if;
  if pg_catalog.pg_column_size(p_answers) >= 65536 then
    raise exception 'invalid answers';
  end if;

  -- 同一会话 id 的并发首次创建串行化（事务级咨询锁，随事务结束释放；
  -- 64 位锁键，减少无关会话的锁冲突）。
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id::text, 0));

  select * into v_row
    from public.couple_quiz_sessions
   where id = p_id;
  v_exists := found;

  if not v_exists then
    -- 首次铸造只允许 in_progress：无 token 首建 completed 直接拒绝，
    -- 不许绕过进度阶段一步到位完成。
    if p_status <> 'in_progress' then
      return jsonb_build_object('ok', false, 'error', 'mint_requires_in_progress');
    end if;
    -- token 只能由服务端铸造，不接受客户端自选：调用方自带 token 来建行的一律拒绝。
    -- 注意 p_token 是必填参数：新前端首次铸造必须明确发送 p_token: null；
    -- 旧前端 9 参数调用无法匹配本函数（PostgREST 不会补必填参数）。
    if p_token is not null then
      return jsonb_build_object('ok', false, 'error', 'unexpected_token');
    end if;
    -- pgcrypto 在 extensions schema（生产实查）：search_path='' 时必须写限定名，
    -- 无限定调用会在运行时报 function does not exist。
    v_token := pg_catalog.encode(extensions.gen_random_bytes(32), 'hex');
    v_hash := extensions.digest(v_token, 'sha256');
    insert into public.couple_quiz_sessions (
      id, to_name, from_name, status, started_at, finished_at,
      total_seconds, current_index, answers, updated_at,
      responder_token_hash, responder_token_created_at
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
      pg_catalog.now(),
      v_hash,
      pg_catalog.now()
    )
    on conflict (id) do nothing;
    v_inserted := found;
    if v_inserted then
      -- 明文只返回这一次，前端收到后立即与 session id 一起存 localStorage。
      return jsonb_build_object('ok', true, 'minted', true, 'token', v_token);
    end if;
    -- 并发下另一事务先建行：重新读行，走下面的验 token 分支。
    select * into v_row
      from public.couple_quiz_sessions
     where id = p_id;
    v_exists := found;
    if not v_exists then
      return jsonb_build_object('ok', false, 'error', 'session_not_found');
    end if;
  end if;

  -- 行已存在：旧会话无 hash → 冻结，不可再写（不补发 token）。
  if v_row.responder_token_hash is null then
    return jsonb_build_object('ok', false, 'error', 'session_frozen');
  end if;
  -- token 格式校验先于哈希校验：64 位小写十六进制（gen_random_bytes(32) 的 hex 形式）；
  -- 超长 / 非十六进制 token 直接拒绝，不进 digest。
  if p_token is null
     or pg_catalog.char_length(p_token) <> 64
     or p_token !~ '^[0-9a-f]{64}$'
     or extensions.digest(p_token, 'sha256') <> v_row.responder_token_hash then
    return jsonb_build_object('ok', false, 'error', 'invalid_token');
  end if;
  -- 已完成会话：本次同样提交 completed → 幂等成功确认，不写任何字段
  -- （完成请求的响应丢失后重试走这里）；本次提交 in_progress → 仍拒绝。
  if v_row.status = 'completed' then
    if p_status = 'completed' then
      return jsonb_build_object('ok', true, 'minted', false, 'already_completed', true);
    end if;
    return jsonb_build_object('ok', false, 'error', 'already_completed');
  end if;

  -- 更新：to_name / from_name 冻结，不再改写；其余沿用现版口径。
  update public.couple_quiz_sessions set
    status = p_status,
    started_at = p_started_at,
    finished_at = p_finished_at,
    total_seconds = p_total_seconds,
    current_index = p_current_index,
    answers = p_answers,
    updated_at = pg_catalog.now()
  where id = p_id
    and status <> 'completed';
  if not found then
    -- 竞态：检查通过后、更新前被另一请求完成了。重读一行再定性，
    -- completed 的重试按幂等确认处理，不误报错误。
    select * into v_row
      from public.couple_quiz_sessions
     where id = p_id;
    if found and v_row.status = 'completed' and p_status = 'completed' then
      return jsonb_build_object('ok', true, 'minted', false, 'already_completed', true);
    end if;
    return jsonb_build_object('ok', false, 'error', 'already_completed');
  end if;

  return jsonb_build_object('ok', true, 'minted', false);
end;
$function$;

-- couple_quiz_admin_list 不改：它用显式列清单（id、to_name、from_name、status、
-- started_at、finished_at、total_seconds、current_index、answers、created_at、
-- updated_at），新加的两列不在清单里，管理端拿不到 token 明文也拿不到哈希。
-- 回归断言须覆盖这一点（见审查文档）。

revoke all on function public.couple_quiz_submit(uuid, text, text, text, timestamptz, timestamptz, numeric, int, jsonb, text) from public;
grant execute on function public.couple_quiz_submit(uuid, text, text, text, timestamptz, timestamptz, numeric, int, jsonb, text) to anon, authenticated;

commit;
