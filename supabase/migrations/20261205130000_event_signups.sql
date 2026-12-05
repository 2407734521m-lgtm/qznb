-- 批次2-A 活动报名：报名名单/签到/CSV 导出 + event_regs 隐私收紧
--
-- 必要性：活动报名此前只有「报名/取消」两个动作，管理员看不到谁报了名、无法签到、
--   无法导出名单；且 event_regs 的 SELECT 策略 er_sel 对所有已入班成员开放
--   （is_member() 即可读全部报名行），成员端 Events.tsx 靠直查全表算人数并展示
--   报名者姓名——任何成员都能看到全班的报名记录，与「成员只见自己」的口径不符。
--   本迁移给报名加状态与签到时间、收紧 RLS，并提供五个 SECURITY DEFINER RPC：
--   成员报名/取消/活动列表（含人数与本人状态，不回他人名单）、管理员名单与签到。
--   GitHub 现成候选（event-registration-qr-checkin 为 Spring Boot 独立整站、
--   rsvquick 为邀请函应用）均非可套用到现有 events/event_regs + my_role() 权限
--   体系的模块，适配成本等于重写，故自实现，不加新依赖。
-- 影响：
--   - event_regs 新增 status（registered/cancelled，存量默认 registered）与
--     checked_in_at 两列；(event_id, profile_id) 主键本就是唯一约束，不动。
--   - 取消报名语义由删行改为 status='cancelled'（保留记录，管理员可见取消数）；
--     重新报名改回 registered、清 checked_in_at 并刷新 created_at。
--   - RLS 收紧：er_sel 改为「本人或管理员」；er_ins 保留本人+成员门并新增
--     status='registered' 且 checked_in_at 为空的约束（直连 API 也不能自签到）；
--     新增 er_upd（本人更新且新行 checked_in_at 必须为空）与 er_admin_upd
--     （管理员可改全部）；删除 er_del（取消走状态保留记录，不再删行）。
--   - 成员端改走 list_events_with_signups / member_event_signup /
--     member_event_cancel，不再直查 event_regs 全表，也不再展示报名者姓名。
--   - 已开始的活动（event_at < now()）在 RPC 层拒绝报名；取消不受限制。
--     event_at 为空（时间待定）允许报名。
--   - 管理员签到写 checked_in_at 并经 log_admin_action 审计（action=event_checkin）。
-- 回滚：drop 五个新函数；er_sel/er_ins 按迁移前原文重建（见下）、drop er_upd 与
--   er_admin_upd、重建 er_del（auth.uid() = profile_id）；status/checked_in_at
--   两列可保留（默认值无副作用）或 drop column（连带 drop event_regs_status_check）。
--   迁移前原文：er_sel = ((profile_id = (SELECT auth.uid())) OR is_member() OR
--   (my_role() = ANY (ARRAY['admin','super_admin'])))；er_ins = ((profile_id =
--   (SELECT auth.uid())) AND (is_member() OR (my_role() = ANY (ARRAY['admin',
--   'super_admin']))))；er_del = (auth.uid() = profile_id)。

begin;

-- 1) event_regs 新增状态与签到列（主键 (event_id, profile_id) 已是唯一约束）。
alter table public.event_regs
  add column if not exists status text not null default 'registered',
  add column if not exists checked_in_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conname = 'event_regs_status_check'
      and conrelid = 'public.event_regs'::regclass
  ) then
    alter table public.event_regs
      add constraint event_regs_status_check
      check (status in ('registered', 'cancelled'));
  end if;
end $$;

-- 2) RLS 收紧：成员只见自己，管理员看全部；直连也不能自签到。
drop policy if exists er_sel on public.event_regs;
create policy er_sel on public.event_regs
  for select to authenticated
  using (
    profile_id = (select auth.uid())
    or public.my_role() in ('admin', 'super_admin')
  );

drop policy if exists er_ins on public.event_regs;
create policy er_ins on public.event_regs
  for insert to authenticated
  with check (
    profile_id = (select auth.uid())
    and (public.is_member() or public.my_role() in ('admin', 'super_admin'))
    and status = 'registered'
    and checked_in_at is null
  );

drop policy if exists er_upd on public.event_regs;
create policy er_upd on public.event_regs
  for update to authenticated
  using (profile_id = (select auth.uid()))
  with check (
    profile_id = (select auth.uid())
    and checked_in_at is null
  );

drop policy if exists er_admin_upd on public.event_regs;
create policy er_admin_upd on public.event_regs
  for update to authenticated
  using (public.my_role() in ('admin', 'super_admin'))
  with check (public.my_role() in ('admin', 'super_admin'));

drop policy if exists er_del on public.event_regs;

-- 3) 成员报名：upsert 为 registered（重报清签到、刷新报名时间）。
create or replace function public.member_event_signup(p_event_id bigint)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_event_at timestamptz;
  v_count bigint;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;
  if not (public.is_member() or public.my_role() in ('admin', 'super_admin')) then
    raise exception 'forbidden';
  end if;
  select e.event_at into v_event_at from public.events e where e.id = p_event_id;
  if not found then
    raise exception 'event not found';
  end if;
  if v_event_at is not null and v_event_at < pg_catalog.now() then
    raise exception 'event already started';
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

-- 4) 成员取消报名：置 cancelled 并清签到（活动已开始也可取消）。
create or replace function public.member_event_cancel(p_event_id bigint)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_count bigint;
  v_status text;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;
  update public.event_regs
  set status = 'cancelled', checked_in_at = null
  where event_id = p_event_id and profile_id = v_uid;
  select pg_catalog.count(*) into v_count
  from public.event_regs r
  where r.event_id = p_event_id and r.status = 'registered';
  select r.status into v_status
  from public.event_regs r
  where r.event_id = p_event_id and r.profile_id = v_uid;
  return pg_catalog.jsonb_build_object(
    'event_id', p_event_id,
    'signup_count', v_count,
    'my_status', v_status,
    'my_checked_in_at', null
  );
end;
$function$;

revoke execute on function public.member_event_cancel(bigint) from public;
grant execute on function public.member_event_cancel(bigint) to authenticated, service_role;

-- 5) 成员端活动列表：每活动回报名人数 + 本人状态/签到时间，不回他人名单。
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

-- 6) 管理员报名名单 + 统计。
create or replace function public.admin_event_signups(p_event_id bigint)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_result jsonb;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  if public.my_role() not in ('admin', 'super_admin') then
    raise exception 'forbidden';
  end if;
  if not exists (select 1 from public.events e where e.id = p_event_id) then
    raise exception 'event not found';
  end if;
  select pg_catalog.jsonb_build_object(
    'event_id', p_event_id,
    'stats', pg_catalog.jsonb_build_object(
      'registered', coalesce(s.registered, 0),
      'checked_in', coalesce(s.checked_in, 0),
      'cancelled', coalesce(s.cancelled, 0)
    ),
    'signups', coalesce(s.rows, '[]'::jsonb)
  )
  into v_result
  from (
    select
      pg_catalog.count(*) filter (where r.status = 'registered') as registered,
      pg_catalog.count(*) filter (where r.status = 'registered' and r.checked_in_at is not null) as checked_in,
      pg_catalog.count(*) filter (where r.status = 'cancelled') as cancelled,
      pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'profile_id', r.profile_id,
          'display_name', p.display_name,
          'username', p.username,
          'status', r.status,
          'created_at', r.created_at,
          'checked_in_at', r.checked_in_at
        ) order by r.created_at asc
      ) as rows
    from public.event_regs r
    join public.profiles p on p.id = r.profile_id
    where r.event_id = p_event_id
  ) s;
  return v_result;
end;
$function$;

revoke execute on function public.admin_event_signups(bigint) from public;
grant execute on function public.admin_event_signups(bigint) to authenticated, service_role;

-- 7) 管理员签到/取消签到（仅 registered 可签到），并写审计。
create or replace function public.admin_event_checkin(p_event_id bigint, p_profile_id uuid, p_checked boolean)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_checked_at timestamptz;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  if public.my_role() not in ('admin', 'super_admin') then
    raise exception 'forbidden';
  end if;
  update public.event_regs
  set checked_in_at = case when p_checked then pg_catalog.now() else null end
  where event_id = p_event_id and profile_id = p_profile_id and status = 'registered'
  returning checked_in_at into v_checked_at;
  if not found then
    raise exception 'signup not found';
  end if;
  perform public.log_admin_action(
    'event_checkin',
    pg_catalog.jsonb_build_object(
      'event_id', p_event_id,
      'profile_id', p_profile_id,
      'checked', p_checked
    )::text
  );
  return pg_catalog.jsonb_build_object(
    'event_id', p_event_id,
    'profile_id', p_profile_id,
    'checked_in_at', v_checked_at
  );
end;
$function$;

revoke execute on function public.admin_event_checkin(bigint, uuid, boolean) from public;
grant execute on function public.admin_event_checkin(bigint, uuid, boolean) to authenticated, service_role;

commit;
