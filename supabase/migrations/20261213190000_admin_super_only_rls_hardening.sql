-- 20261213190000_admin_super_only_rls_hardening.sql
-- 管理员后台权限硬化：把 3 处仅超管页签的后端门限从 admin+super 收紧到仅 super_admin，
-- 并堵上 8 个写类 RPC 的 NULL 角色绕过。
--
-- 为什么需要（权限审计线 2026-12-13 只读审计结论）：
--   TABS_ALL 已把 security（安全防护）、zhiOrders（给栀的工单）、settings（设置）标为
--   仅超管页签，前端 switchTab 也拦普通管理员，但后端门限仍是 admin+super，前后端不一致：
--   (1) 普通 admin 可直接增删改 sensitive_words 全站敏感词、把 moderation_hits 标为已处理；
--   (2) 普通 admin 可调 create/confirm/update_zhi_work_order 创建工单并点确认，栀随后会按单
--       执行——与 20261128134000 迁移原文“只有超管在后台点了确认执行”矛盾；
--   (3) 普通 admin 可调 admin_export_time_capsules，一次性导出全部时光胶囊全部列
--      （含未公开私人内容）。
--   另有潜伏问题：my_role() 在账号无 profiles 行时返回 NULL，裸 <> / NOT IN 守卫对 NULL
--   不成立，8 个函数可被无 profiles 行的已登录账号绕过（与已修复的
--   admin_security_overview、admin_analytics_overview 同款问题）。
--
-- 改什么（只改门限，不改现有数据，不改表结构，不改返回列）：
--   a. sensitive_words：拆 sw_admin_all 为 select 保持 admin+super，
--      insert/update/delete 仅 super_admin（sw_super_insert/update/delete）。
--   b. moderation_hits：mh_admin_update 改为仅 super_admin；select（mh_admin_select）
--      保持 admin+super（非超管页签要读未处理计数）。
--   c. create/confirm/update_zhi_work_order：门限改为仅 super_admin；
--      读策略 zhi_sel（admin+super）与删策略 zhi_del（已仅 super_admin）不动。
--   d. admin_export_time_capsules：where 门限改为仅 super_admin。
--   e. 8 个函数的 NULL 守卫改为 coalesce(public.my_role(), '') 形式（函数体其余部分原样）：
--      admin_member_risk_list、admin_resource_usage（20261206002000）、
--      admin_upsert_recruit_position（11 参版，20261128200000）、
--      admin_review_recruit_application（5 参版，20261128200000；注意三参版已在
--      20261128170000 被 drop、现库里只有五参版）、
--      admin_review_recruit_applications_batch（20261128200000 任职人版）、
--      admin_set_recruit_interview（20261128170000）、
--      admin_review_recruit_position_request（20261128193000）、
--      admin_set_recruit_close_at（20261128180000）。
--   f. 顺带：maintenance_notify_emails 的 mne_upd_admin / mne_del_admin 改为仅
--      super_admin（前端无改/删入口，敏感度低；mne_sel_admin 与 mne_ins 不动）。
--   不动：admin_member_risk_list 与 admin_presence_summary 的 admin+super 门限本身
--   （是否收紧到 super-only 待用户定夺，本迁移只修 NULL 绕过，不改门限口径）；
--   广播四表 admin+super 口径（与非仅超管页签一致，是设计行为）；moderation_check_text
--   的 service_role 授权（前端直调恒失败是已知问题，另行定夺，不在本迁移改授权）。
--
-- 是否影响现有数据：否。只改策略与函数门限，不 UPDATE/DELETE 任何行，不改表结构。
--   影响的只是普通管理员此后调上述写入口会被拒绝（RLS 0 行 / RPC 报 forbidden）。
--
-- 能否回滚：能。回滚 SQL 如下（按段执行；函数段需重建原定义，原文见所注迁移文件，
--   只把守卫行改回原样即可，其余一字不动）：
--   -- a. 恢复 sensitive_words 全管理员写权限：
--   --   drop policy if exists sw_super_insert on public.sensitive_words;
--   --   drop policy if exists sw_super_update on public.sensitive_words;
--   --   drop policy if exists sw_super_delete on public.sensitive_words;
--   --   drop policy if exists sw_admin_select on public.sensitive_words;
--   --   create policy sw_admin_all on public.sensitive_words for all
--   --     using (my_role() = any (array['admin', 'super_admin']))
--   --     with check (my_role() = any (array['admin', 'super_admin']));
--   -- b. 恢复 moderation_hits 更新权限：
--   --   drop policy if exists mh_admin_update on public.moderation_hits;
--   --   create policy mh_admin_update on public.moderation_hits for update
--   --     using (my_role() = any (array['admin', 'super_admin']))
--   --     with check (my_role() = any (array['admin', 'super_admin']));
--   -- c. 工单三函数：按 20261128134000_zhi_work_orders.sql 原定义重建，
--   --   守卫行改回：if v_actor is null or coalesce(public.my_role(), '') not in ('admin', 'super_admin') then
--   -- d. admin_export_time_capsules：按 20261121020000_capsule_privacy.sql 原定义重建，
--   --   where 行改回：where public.my_role() = any (array['admin', 'super_admin'])，并把注释改回 admin/super_admin。
--   -- e. 8 个函数：按所注来源迁移的原定义重建，守卫行改回裸形式：
--   --   admin_member_risk_list：if v_role not in ('admin', 'super_admin') then
--   --   admin_resource_usage：if v_role <> 'super_admin' then
--   --   6 个招聘函数：if public.my_role() <> 'super_admin' then raise exception 'forbidden'; end if;
--   -- f. 恢复维护通知邮件改/删权限：
--   --   drop policy if exists mne_upd_admin on public.maintenance_notify_emails;
--   --   drop policy if exists mne_del_admin on public.maintenance_notify_emails;
--   --   create policy mne_upd_admin on public.maintenance_notify_emails for update to authenticated
--   --     using (public.my_role() = any (array['admin', 'super_admin']))
--   --     with check (public.my_role() = any (array['admin', 'super_admin']));
--   --   create policy mne_del_admin on public.maintenance_notify_emails for delete to authenticated
--   --     using (public.my_role() = any (array['admin', 'super_admin']));

begin;

-- ============ a. sensitive_words：读保持 admin+super，写仅 super_admin ============
drop policy if exists sw_admin_all on public.sensitive_words;
drop policy if exists sw_admin_select on public.sensitive_words;
create policy sw_admin_select on public.sensitive_words for select
  using (coalesce(public.my_role(), '') in ('admin', 'super_admin'));
drop policy if exists sw_super_insert on public.sensitive_words;
create policy sw_super_insert on public.sensitive_words for insert
  with check (coalesce(public.my_role(), '') = 'super_admin');
drop policy if exists sw_super_update on public.sensitive_words;
create policy sw_super_update on public.sensitive_words for update
  using (coalesce(public.my_role(), '') = 'super_admin')
  with check (coalesce(public.my_role(), '') = 'super_admin');
drop policy if exists sw_super_delete on public.sensitive_words;
create policy sw_super_delete on public.sensitive_words for delete
  using (coalesce(public.my_role(), '') = 'super_admin');

-- ============ b. moderation_hits：更新仅 super_admin（select 不动） ============
drop policy if exists mh_admin_update on public.moderation_hits;
create policy mh_admin_update on public.moderation_hits for update
  using (coalesce(public.my_role(), '') = 'super_admin')
  with check (coalesce(public.my_role(), '') = 'super_admin');

-- ============ f. maintenance_notify_emails：改/删仅 super_admin（读/增不动） ============
drop policy if exists mne_upd_admin on public.maintenance_notify_emails;
create policy mne_upd_admin on public.maintenance_notify_emails for update to authenticated
  using (coalesce(public.my_role(), '') = 'super_admin')
  with check (coalesce(public.my_role(), '') = 'super_admin');
drop policy if exists mne_del_admin on public.maintenance_notify_emails;
create policy mne_del_admin on public.maintenance_notify_emails for delete to authenticated
  using (coalesce(public.my_role(), '') = 'super_admin');

-- ============ d. admin_export_time_capsules：仅 super_admin ============
create or replace function public.admin_export_time_capsules()
returns table (
  id bigint,
  author_id uuid,
  title text,
  content text,
  open_at date,
  is_public boolean,
  created_at timestamptz,
  deleted_at timestamptz
)
language sql
stable
security definer
set search_path to 'public'
as $$
  select c.id, c.author_id, c.title, c.content, c.open_at, c.is_public, c.created_at, c.deleted_at
  from public.time_capsules c
  where coalesce(public.my_role(), '') = 'super_admin'
  order by c.id asc;
$$;

comment on function public.admin_export_time_capsules() is '时光胶囊管理员备份导出：返全部行全部列，仅 super_admin 可调（见 20261213190000）。';

-- ============ c. 给栀的工单三函数：仅 super_admin（函数体其余部分与 20261128134000 原样） ============
create or replace function public.create_zhi_work_order(
  p_title text,
  p_content text
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_title text := nullif(pg_catalog.btrim(p_title), '');
  v_content text := nullif(pg_catalog.btrim(p_content), '');
  v_id bigint;
begin
  if v_actor is null or coalesce(public.my_role(), '') <> 'super_admin' then
    raise exception 'administrator required' using errcode = '42501';
  end if;
  if v_title is null or pg_catalog.char_length(v_title) > 100
     or v_content is null or pg_catalog.char_length(v_content) > 2000 then
    raise exception 'invalid work order';
  end if;

  insert into public.zhi_work_orders(created_by, title, content, source, code_verified, status)
  values (v_actor, v_title, v_content, 'admin', true, 'awaiting_confirm')
  returning id into v_id;

  insert into public.admin_audit_logs(actor, action, target, detail)
  values (
    v_actor,
    'zhi_work_order_created',
    v_actor,
    pg_catalog.jsonb_build_object('order_id', v_id, 'source', 'admin')
  );
  return v_id;
end;
$function$;

create or replace function public.confirm_zhi_work_order(
  p_order_id bigint
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_order public.zhi_work_orders%rowtype;
begin
  if v_actor is null or coalesce(public.my_role(), '') <> 'super_admin' then
    raise exception 'administrator required' using errcode = '42501';
  end if;
  if p_order_id is null then
    raise exception 'invalid work order';
  end if;

  select * into v_order
    from public.zhi_work_orders
   where id = p_order_id
     for update;
  if not found then
    raise exception 'work order not found';
  end if;
  if v_order.status <> 'awaiting_confirm' then
    raise exception 'work order is not awaiting confirmation';
  end if;

  update public.zhi_work_orders
     set status = 'confirmed',
         confirmed_by = v_actor,
         confirmed_at = pg_catalog.now()
   where id = p_order_id;

  insert into public.admin_audit_logs(actor, action, target, detail)
  values (
    v_actor,
    'zhi_work_order_confirmed',
    v_order.created_by,
    pg_catalog.jsonb_build_object('order_id', p_order_id)
  );
end;
$function$;

create or replace function public.update_zhi_work_order(
  p_order_id bigint,
  p_status text,
  p_admin_reply text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_order public.zhi_work_orders%rowtype;
  v_reply text := nullif(pg_catalog.btrim(p_admin_reply), '');
  v_allowed boolean := false;
begin
  if v_actor is null or coalesce(public.my_role(), '') <> 'super_admin' then
    raise exception 'administrator required' using errcode = '42501';
  end if;
  if p_order_id is null
     or p_status is null
     or p_status not in ('awaiting_confirm', 'confirmed', 'in_progress', 'done', 'cancelled')
     or (v_reply is not null and pg_catalog.char_length(v_reply) > 500) then
    raise exception 'invalid work order update';
  end if;

  select * into v_order
    from public.zhi_work_orders
   where id = p_order_id
     for update;
  if not found then
    raise exception 'work order not found';
  end if;

  -- 只允许同状态改回复，或下面的流转；待确认的单只能走 confirm 函数确认，
  -- 不能直接跳成已确认/处理中/已完成，这就是二次确认这道门。
  v_allowed := (p_status = v_order.status)
    or (v_order.status = 'awaiting_confirm' and p_status = 'cancelled')
    or (v_order.status = 'confirmed' and p_status in ('in_progress', 'done', 'cancelled'))
    or (v_order.status = 'in_progress' and p_status in ('done', 'cancelled'))
    or (v_order.status = 'done' and p_status = 'confirmed')
    or (v_order.status = 'cancelled' and p_status = 'awaiting_confirm');
  if not v_allowed then
    raise exception 'invalid work order transition';
  end if;

  update public.zhi_work_orders
     set status = p_status,
         admin_reply = v_reply,
         confirmed_by = case when p_status = 'awaiting_confirm' then null else confirmed_by end,
         confirmed_at = case when p_status = 'awaiting_confirm' then null else confirmed_at end,
         handled_at = case when p_status = 'done' then pg_catalog.now() else null end
   where id = p_order_id;

  insert into public.admin_audit_logs(actor, action, target, detail)
  values (
    v_actor,
    'zhi_work_order_updated',
    v_order.created_by,
    pg_catalog.jsonb_build_object(
      'order_id', p_order_id,
      'from_status', v_order.status,
      'status', p_status,
      'has_reply', v_reply is not null
    )
  );
end;
$function$;

-- ============ e. NULL 角色绕过：admin_member_risk_list / admin_resource_usage ============
-- 门限口径不动（仍为 admin+super / super-only），只把裸守卫改成 coalesce 形式，
-- 使无 profiles 行的账号（my_role() 返回 NULL）也被拦住。函数体其余部分与
-- 20261206002000_admin_insights_and_member_export.sql 原样。
create or replace function public.admin_member_risk_list()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_result jsonb;
begin
  v_role := public.my_role();
  if coalesce(v_role, '') not in ('admin', 'super_admin') then
    raise exception 'forbidden';
  end if;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.hits_unresolved desc, x.reports_against desc, x.posts_24h desc), '[]'::jsonb)
  into v_result
  from (
    select
      p.id as user_id,
      coalesce(nullif(p.display_name, ''), p.username, '') as name,
      p.username,
      coalesce(h.hits_unresolved, 0) as hits_unresolved,
      coalesce(h.hits_total, 0) as hits_total,
      h.last_hit_at,
      coalesce(r.reports_against, 0) as reports_against,
      coalesce(pp.posts_24h, 0) as posts_24h
    from public.profiles p
    left join (
      select author_id,
             count(*) filter (where resolved_at is null) as hits_unresolved,
             count(*) as hits_total,
             max(created_at) as last_hit_at
      from public.moderation_hits group by author_id
    ) h on h.author_id = p.id
    left join (
      select author_id, count(*) as posts_24h
      from public.posts
      where created_at > now() - interval '24 hours' and deleted_at is null
      group by author_id
    ) pp on pp.author_id = p.id
    left join (
      select author_id, count(*) as reports_against from (
        select po.author_id from public.reports r join public.posts po on r.target_type = 'post' and r.target_id = po.id::text
        union all
        select lo.author_id from public.reports r join public.love_wall_posts lo on r.target_type = 'love' and r.target_id = lo.id::text
        union all
        select so.author_id from public.reports r join public.song_posts so on r.target_type = 'song' and r.target_id = so.id::text
        union all
        select co.author_id from public.reports r join public.comments co on r.target_type = 'comment' and r.target_id = co.id::text
      ) t group by author_id
    ) r on r.author_id = p.id
    where coalesce(h.hits_unresolved, 0) > 0
       or coalesce(r.reports_against, 0) >= 2
       or coalesce(pp.posts_24h, 0) >= 10
    limit 30
  ) x;

  return v_result;
end;
$$;

create or replace function public.admin_resource_usage()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_result jsonb;
begin
  v_role := public.my_role();
  if coalesce(v_role, '') <> 'super_admin' then
    raise exception 'forbidden';
  end if;

  select jsonb_build_object(
    'db_size_bytes', pg_catalog.pg_database_size(pg_catalog.current_database()),
    'tables', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'name', c.relname,
        'bytes', pg_catalog.pg_total_relation_size(c.oid),
        'rows_estimate', greatest(c.reltuples, 0)::bigint
      ) order by pg_catalog.pg_total_relation_size(c.oid) desc), '[]'::jsonb)
      from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
    ),
    'storage', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'bucket', bucket_id,
        'objects', cnt,
        'bytes', bytes
      ) order by bytes desc), '[]'::jsonb)
      from (
        select bucket_id, count(*) as cnt,
               coalesce(sum((metadata->>'size')::bigint), 0) as bytes
        from storage.objects group by bucket_id
      ) s
    ),
    'members_total', (select count(*) from public.profiles where joined),
    'posts_total', (select count(*) from public.posts where deleted_at is null)
  ) into v_result;

  return v_result;
end;
$$;

-- ============ e. NULL 角色绕过：招聘 6 个写类 RPC ============
-- 门限口径不动（仍为仅 super_admin），只把裸 my_role() <> 'super_admin' 改成
-- coalesce(public.my_role(), '') <> 'super_admin'。函数体其余部分与来源迁移原样。
-- 注意：admin_review_recruit_application 的三参版已在 20261128170000 被 drop，
-- 现库里只有五参版（20261128200000 任职人版），故只重建五参版；
-- admin_upsert_recruit_position 的十参版已在 20261128200000 被 drop，现只有十一参版。
create or replace function public.admin_upsert_recruit_position(
  p_id bigint, p_title text, p_department text, p_quota integer,
  p_salary_min integer, p_salary_max integer,
  p_description text, p_requirements text, p_is_open boolean, p_sort_order integer,
  p_holder_names text[] default '{}'
) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if coalesce(public.my_role(), '') <> 'super_admin' then raise exception 'forbidden'; end if;
  p_title := btrim(coalesce(p_title, ''));
  p_department := btrim(coalesce(p_department, ''));
  if p_title = '' or length(p_title) > 30 then raise exception 'bad title'; end if;
  if p_department = '' or length(p_department) > 20 then raise exception 'bad department'; end if;
  if p_quota is null or p_quota < 0 or p_quota > 100 then raise exception 'bad quota'; end if;
  if p_salary_min is not null and p_salary_min < 0 then raise exception 'bad salary'; end if;
  if p_salary_max is not null and p_salary_max < 0 then raise exception 'bad salary'; end if;
  if p_salary_min is not null and p_salary_max is not null and p_salary_min > p_salary_max then raise exception 'bad salary'; end if;
  if length(coalesce(p_description, '')) > 2000 or length(coalesce(p_requirements, '')) > 2000 then raise exception 'bad text'; end if;
  if p_holder_names is null then p_holder_names := '{}'; end if;
  if exists (select 1 from unnest(p_holder_names) v where length(btrim(v)) > 20) then raise exception 'bad holders'; end if;
  if cardinality(p_holder_names) > 100 then raise exception 'bad holders'; end if;
  select coalesce(array_agg(x), '{}') into p_holder_names
  from (select distinct btrim(v) as x from unnest(p_holder_names) v where btrim(v) <> '') s;
  if p_id is null then
    insert into public.recruit_positions(title, department, quota, salary_min, salary_max, description, requirements, is_open, sort_order, holder_names)
    values (p_title, p_department, p_quota, p_salary_min, p_salary_max,
      coalesce(p_description, ''), coalesce(p_requirements, ''), coalesce(p_is_open, true), coalesce(p_sort_order, 0), p_holder_names)
    returning id into v_id;
  else
    update public.recruit_positions set
      title = p_title, department = p_department, quota = p_quota,
      salary_min = p_salary_min, salary_max = p_salary_max,
      description = coalesce(p_description, ''), requirements = coalesce(p_requirements, ''),
      is_open = coalesce(p_is_open, true), sort_order = coalesce(p_sort_order, 0),
      holder_names = p_holder_names,
      updated_at = now()
    where id = p_id
    returning id into v_id;
    if v_id is null then raise exception 'position not found'; end if;
  end if;
  return v_id;
end $$;
revoke all on function public.admin_upsert_recruit_position(bigint, text, text, integer, integer, integer, text, text, boolean, integer, text[]) from public;
grant execute on function public.admin_upsert_recruit_position(bigint, text, text, integer, integer, integer, text, text, boolean, integer, text[]) to authenticated;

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
  select a.position_id, a.name, a.qq_email, a.status
  into v_position_id, v_name, v_email, v_current
  from public.recruit_applications a where a.id = p_id for update;
  if not found then raise exception 'application not found'; end if;
  if v_current <> 'pending' then raise exception 'already reviewed'; end if;
  if p_status = 'approved' then
    -- 注意：本函数 RETURNS TABLE 里有 id / status 输出列，与表列同名，
    -- 下面所有列引用必须加表别名限定，否则 PL/pgSQL 报 42702 歧义。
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

create or replace function public.admin_set_recruit_interview(
  p_id bigint, p_interview_at timestamptz, p_interview_note text default ''
)
returns table(id bigint, interview_at timestamptz, interview_note text)
language plpgsql security definer set search_path = '' as $$
declare
  v_current text;
begin
  if coalesce(public.my_role(), '') <> 'super_admin' then raise exception 'forbidden'; end if;
  if length(coalesce(p_interview_note, '')) > 500 then raise exception 'bad note'; end if;
  select a.status into v_current from public.recruit_applications a where a.id = p_id for update;
  if not found then raise exception 'application not found'; end if;
  if v_current <> 'approved' then raise exception 'not approved'; end if;
  update public.recruit_applications a
  set interview_at = p_interview_at, interview_note = btrim(coalesce(p_interview_note, ''))
  where a.id = p_id;
  return query select p_id, p_interview_at, btrim(coalesce(p_interview_note, ''));
end $$;
revoke all on function public.admin_set_recruit_interview(bigint, timestamptz, text) from public;
grant execute on function public.admin_set_recruit_interview(bigint, timestamptz, text) to authenticated;

create or replace function public.admin_review_recruit_position_request(
  p_id bigint, p_status text, p_note text default ''
)
returns table(id bigint, title text, status text, created_position_id bigint)
language plpgsql security definer set search_path = '' as $$
declare
  v_title text;
  v_department text;
  v_salary_min integer;
  v_salary_max integer;
  v_description text;
  v_current text;
  v_position_id bigint;
  v_sort integer;
begin
  if coalesce(public.my_role(), '') <> 'super_admin' then raise exception 'forbidden'; end if;
  if p_status not in ('approved', 'rejected') then raise exception 'bad status'; end if;
  if length(coalesce(p_note, '')) > 500 then raise exception 'bad note'; end if;
  select r.title, r.department, r.salary_min, r.salary_max, r.description, r.status
  into v_title, v_department, v_salary_min, v_salary_max, v_description, v_current
  from public.recruit_position_requests r where r.id = p_id for update;
  if not found then raise exception 'request not found'; end if;
  if v_current <> 'pending' then raise exception 'already reviewed'; end if;
  if p_status = 'approved' then
    -- 通过前再拦一次：同名职位在审核期间被别人建出来了，就不能再建。
    if exists (
      select 1 from public.recruit_positions p where lower(btrim(p.title)) = lower(btrim(v_title))
    ) then raise exception 'position exists'; end if;
    select coalesce(max(p.sort_order), 0) + 10 into v_sort from public.recruit_positions p;
    insert into public.recruit_positions as p(title, department, quota, salary_min, salary_max, description, requirements, is_open, sort_order)
    values (v_title, v_department, 1, v_salary_min, v_salary_max, v_description, '', true, v_sort)
    returning p.id into v_position_id;
  end if;
  update public.recruit_position_requests r
  set status = p_status, admin_note = btrim(coalesce(p_note, '')),
    reviewed_at = now(), reviewed_by = auth.uid(),
    created_position_id = case when p_status = 'approved' then v_position_id else r.created_position_id end
  where r.id = p_id;
  return query select p_id, v_title, p_status, v_position_id;
end $$;
revoke all on function public.admin_review_recruit_position_request(bigint, text, text) from public;
grant execute on function public.admin_review_recruit_position_request(bigint, text, text) to authenticated;

create or replace function public.admin_set_recruit_close_at(p_close_at timestamptz)
returns timestamptz
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(public.my_role(), '') <> 'super_admin' then raise exception 'forbidden'; end if;
  if p_close_at is null then
    delete from public.site_settings where key = 'recruit_close_at';
    return null;
  end if;
  insert into public.site_settings(key, value, updated_at)
  values (
    'recruit_close_at',
    to_char(p_close_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    now()
  )
  on conflict (key) do update
    set value = excluded.value, updated_at = now();
  return p_close_at;
end $$;
revoke all on function public.admin_set_recruit_close_at(timestamptz) from public;
grant execute on function public.admin_set_recruit_close_at(timestamptz) to authenticated;

commit;
