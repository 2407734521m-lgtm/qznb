-- 活动名额 capacity：让已上线的 456 滚动进度环（ProgressRingPro）生效并支持满员拦截
--
-- 必要性：456 进度环已上线，前端读活动 capacity 字段渲染「已报名/名额」进度环，
--   但 events 表无 capacity 列、list_events_with_signups 也不回该字段，生产恒走
--   纯数字回退，环从未真正显示；且报名无名额上限，管理员无法控制活动人数。
--   用户 2026-12-12 点选批准补字段。
-- 影响：
--   - events 新增 capacity integer 可空（null = 不限名额，存量活动行为不变），
--     check 约束 capacity 为空或 > 0。
--   - list_events_with_signups 返回新增 capacity 字段，其余字段/排序/权限不变
--     （SECURITY DEFINER + 空 search_path + grant 口径与 20261205130000 一致）。
--   - member_event_signup 新增满员拦截：capacity 非空、本人未报名且已报名数
--     （status='registered'）>= capacity 时 raise 'event full'；本人已报名重复
--     调用不误拦（幂等）；取消后重新报名按新名额判定。函数内先 select ...
--     for update 锁 events 行串行化同一活动的并发报名，防超报。
--   - 新增 e_upd 策略：events 此前只有 e_sel/e_ins/e_del（管理员建/删、成员读），
--     无 update 策略导致管理员改不了已发布活动的任何字段；补管理员 update
--     （口径与 e_ins/e_del 一致：admin/super_admin），供后台改名额。成员仍不可写。
--   - 前端：后台活动管理创建表单加「名额（可选）」输入、已发布活动可改名额；
--     成员端满员且未报名显示「已满员」置灰，报名失败提示中文。
-- 回滚：drop policy e_upd；list_events_with_signups 与 member_event_signup 按
--   20261205130000_event_signups.sql 原文重建（两函数上一版定义在该文件第 3/5 节）；
--   alter table public.events drop column capacity（连带 drop events_capacity_check）。
--   回滚后前端自动回退纯数字展示（pickEventCapacity 读不到字段回 null），无数据丢失
--   （capacity 为新增可空列，报名记录不受影响）。

begin;

-- 1) events 新增名额列（null = 不限名额）。
alter table public.events
  add column if not exists capacity integer;

do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conname = 'events_capacity_check'
      and conrelid = 'public.events'::regclass
  ) then
    alter table public.events
      add constraint events_capacity_check
      check (capacity is null or capacity > 0);
  end if;
end $$;

-- 2) 管理员可更新活动（改名额等），口径与 e_ins/e_del 一致；成员仍不可写。
drop policy if exists e_upd on public.events;
create policy e_upd on public.events
  for update to authenticated
  using (public.my_role() in ('admin', 'super_admin'))
  with check (public.my_role() in ('admin', 'super_admin'));

-- 3) 成员报名：锁活动行串行化 + 满员拦截（本人已报名不误拦）。
create or replace function public.member_event_signup(p_event_id bigint)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_event_at timestamptz;
  v_capacity integer;
  v_my_status text;
  v_count bigint;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;
  if not (public.is_member() or public.my_role() in ('admin', 'super_admin')) then
    raise exception 'forbidden';
  end if;
  -- 锁活动行：同一活动的并发报名在此串行化，满员判定与写入不竞态。
  select e.event_at, e.capacity into v_event_at, v_capacity
  from public.events e where e.id = p_event_id
  for update;
  if not found then
    raise exception 'event not found';
  end if;
  if v_event_at is not null and v_event_at < pg_catalog.now() then
    raise exception 'event already started';
  end if;
  if v_capacity is not null then
    select r.status into v_my_status
    from public.event_regs r
    where r.event_id = p_event_id and r.profile_id = v_uid;
    if coalesce(v_my_status, '') <> 'registered' then
      select pg_catalog.count(*) into v_count
      from public.event_regs r
      where r.event_id = p_event_id and r.status = 'registered';
      if v_count >= v_capacity then
        raise exception 'event full';
      end if;
    end if;
  end if;
  insert into public.event_regs (event_id, profile_id, status, checked_in_at)
  values (p_event_id, v_uid, 'registered', null)
  on conflict (event_id, profile_id) do update
    set status = 'registered',
        checked_in_at = null,
        created_at = case
          when public.event_regs.status = 'cancelled' then pg_catalog.now()
          else public.event_regs.created_at
        end;
  select pg_catalog.count(*) into v_count
  from public.event_regs r
  where r.event_id = p_event_id and r.status = 'registered';
  return pg_catalog.jsonb_build_object(
    'event_id', p_event_id,
    'signup_count', v_count,
    'my_status', 'registered',
    'my_checked_in_at', null
  );
end;
$function$;

revoke execute on function public.member_event_signup(bigint) from public;
grant execute on function public.member_event_signup(bigint) to authenticated, service_role;

-- 4) 成员端活动列表：新增 capacity 字段，其余不变。
create or replace function public.list_events_with_signups()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_result jsonb;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;
  select coalesce(pg_catalog.jsonb_agg(item order by item_event_at nulls last, item_id), '[]'::jsonb)
  into v_result
  from (
    select
      e.event_at as item_event_at,
      e.id as item_id,
      pg_catalog.jsonb_build_object(
        'id', e.id,
        'title', e.title,
        'description', e.description,
        'event_at', e.event_at,
        'location', e.location,
        'capacity', e.capacity,
        'created_by', e.created_by,
        'created_at', e.created_at,
        'signup_count', coalesce(c.cnt, 0),
        'my_status', mine.status,
        'my_checked_in_at', mine.checked_in_at
      ) as item
    from public.events e
    left join (
      select r.event_id, pg_catalog.count(*) as cnt
      from public.event_regs r
      where r.status = 'registered'
      group by r.event_id
    ) c on c.event_id = e.id
    left join public.event_regs mine
      on mine.event_id = e.id and mine.profile_id = v_uid
    order by e.event_at asc nulls last, e.id asc
    limit 30
  ) s;
  return v_result;
end;
$function$;

revoke execute on function public.list_events_with_signups() from public;
grant execute on function public.list_events_with_signups() to authenticated, service_role;

commit;
