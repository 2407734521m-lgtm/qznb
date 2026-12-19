-- 工单 #55 第 5 批：定时 / 周期报表邮件（wo55-445~453）后端
-- 概念来源：Metabase（AGPL-3.0）——只借“订阅报表 + 定时邮件”的思路，
-- 没有抄上游代码；以下全部是本站自有的 Postgres / Supabase 实现。
--
-- 内容：
--   445 report_subscriptions 表 + report_send_logs 表（发送记录，含打开情况字段）
--   446 admin_generate_report（日报/周报/月报三档取数）
--   447 定时发送在 Edge Function report-scheduler 里做（本迁移只给它用的表与 RPC；
--       触发走已有 cron 机制——协调员的定时任务 POST 该函数，不另起不受管的定时器）
--   448 admin_check_report_threshold（复用 wo55-144 判定：今日举报+反馈 >
--       前 7 天日均 2 倍；阈值加急发送在 report-scheduler 里做）
--   450 admin_retry_report_send（失败记录重发排队；实际重发由 report-scheduler 执行）
--   451 admin_create/update_report_subscription（订阅人只许 admin/super_admin
--       账号邮箱，改订阅人写 admin_audit_logs）
--   453 public_unsubscribe_report_subscription（token 退订，公开 RPC）+
--       admin_set_report_subscription_enabled（后台一键停用）
--
-- 口径说明：
--   - 取数口径与 admin_analytics_overview 一致（同表、同窗口、举报与反馈同口径）：
--     新增成员 = profiles.created_at 落在窗口内；举报/反馈 = reports/feedbacks
--     的 created_at 落在窗口内（不分状态，与 overview 的 series 口径一致）；
--     待办积压 = reports 待处理（status='pending'）+ feedbacks 待处理
--     （status='open'），与巡查脚本口径一致。
--     该函数只认超管会话，定时器 service_role 调不通，故在本函数内按同一口径
--     直算，不另造新统计；数字定义一字不改。
--   - 阈值判定与 wo55-144 一字同口：今日举报+反馈数，对比前 7 天日均（不含今天），
--     超过 2 倍（订阅可配倍数，默认 2）才算超阈值。
--   - 全部时间窗口按 Asia/Shanghai 自然日算（发送时间是北京时间）。
--   - 退订 token 是 64 位 hex 随机串（两个 UUID 去横线拼接），存表原文；
--     与 maintenance_notify_emails.token 同一做法：表本身 RLS 只放行超管，
--     链接只发给订阅人本人；公开退订 RPC 只认 token，不认订阅 id。
--   - 订阅人不预置：不建任何订阅，须由超管在后台手动新建。
--   - 邮件网关约束补齐（与第 2 批同款缺口）：email-dispatch 白名单新增
--     source 'report-scheduler' 与 category 'report_digest'，本迁移把
--     email_delivery_logs 的两条 check 约束同步补齐，否则日志落库 503。
--
-- 权限只认后端：全部管理 RPC 只认 super_admin（my_role() 在函数内校验，
-- my_role 对未完成二级 PIN 的管理员会话返回 member，与站内既有口径一致）；
-- 报表生成与阈值检查另放行 service_role（定时器内部调用，见 report_internal_caller）；
-- 两张表 RLS 只放行 super_admin；函数均为 SECURITY DEFINER + 固定 search_path。

begin;

-- 邮件网关约束补齐（report-scheduler 用）---------------------------------------
alter table public.email_delivery_logs drop constraint if exists email_delivery_logs_source_check;
alter table public.email_delivery_logs
  add constraint email_delivery_logs_source_check
  check (source = any (array[
    'admin-bulk-email'::text, 'maintenance-notify'::text, 'dev-feedback'::text,
    'friend-request-email'::text, 'recruit-notify'::text,
    'admin-account'::text, 'maintenance-subscribe'::text, 'login-alert'::text,
    'report-scheduler'::text
  ]));

alter table public.email_delivery_logs drop constraint if exists email_delivery_logs_category_check;
alter table public.email_delivery_logs
  add constraint email_delivery_logs_category_check
  check (category = any (array[
    'admin_broadcast'::text, 'maintenance_recovery'::text, 'maintenance_confirm'::text,
    'support_feedback'::text, 'security_notice'::text, 'friend_notification'::text,
    'product_update'::text, 'system_notice'::text, 'recruit_notice'::text,
    'report_digest'::text
  ]));

-- wo55-445：报表订阅表 ------------------------------------------------------------
create table if not exists public.report_subscriptions (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  subscriber_email text not null
    check (subscriber_email ~* '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
  subscriber_user_id uuid references auth.users (id) on delete set null,
  report_type text not null
    check (report_type in ('daily', 'weekly', 'monthly')),
  -- 发送时间（北京时间，时:分；定时器每小时跑一次，按小时匹配）
  send_time time not null default '08:00',
  -- 周报用：0=周日 … 6=周六，默认 1（周一）；月报用：1~28，默认 1 号
  send_weekday smallint check (send_weekday between 0 and 6),
  send_day smallint check (send_day between 1 and 28),
  threshold_enabled boolean not null default true,
  threshold_multiplier numeric(4, 2) not null default 2.00
    check (threshold_multiplier > 1),
  is_enabled boolean not null default true,
  -- 退订 token：64 位 hex 随机串；点邮件底部链接即退订
  unsubscribe_token text not null unique
    default (replace(pg_catalog.gen_random_uuid()::text, '-', '')
      || replace(pg_catalog.gen_random_uuid()::text, '-', '')),
  unsubscribed_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  last_sent_at timestamptz
);

-- 同一邮箱同一报表类型只留一条有效订阅（已退订的不占位，可重新订阅）
create unique index if not exists report_subscriptions_email_type_active_idx
  on public.report_subscriptions (lower(subscriber_email), report_type)
  where unsubscribed_at is null;
create index if not exists report_subscriptions_enabled_idx
  on public.report_subscriptions (is_enabled, report_type);

alter table public.report_subscriptions enable row level security;

revoke all on table public.report_subscriptions from public, anon;
grant select, insert, update, delete on table public.report_subscriptions to authenticated;

drop policy if exists report_subscriptions_sel_super on public.report_subscriptions;
create policy report_subscriptions_sel_super on public.report_subscriptions
  for select to authenticated
  using (public.my_role() = 'super_admin');

drop policy if exists report_subscriptions_ins_super on public.report_subscriptions;
create policy report_subscriptions_ins_super on public.report_subscriptions
  for insert to authenticated
  with check (public.my_role() = 'super_admin');

drop policy if exists report_subscriptions_upd_super on public.report_subscriptions;
create policy report_subscriptions_upd_super on public.report_subscriptions
  for update to authenticated
  using (public.my_role() = 'super_admin')
  with check (public.my_role() = 'super_admin');

drop policy if exists report_subscriptions_del_super on public.report_subscriptions;
create policy report_subscriptions_del_super on public.report_subscriptions
  for delete to authenticated
  using (public.my_role() = 'super_admin');

-- wo55-445：发送记录表 --------------------------------------------------------------
create table if not exists public.report_send_logs (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  subscription_id uuid references public.report_subscriptions (id) on delete set null,
  report_type text not null
    check (report_type in ('daily', 'weekly', 'monthly')),
  recipient_email text not null,
  status text not null default 'pending'
    check (status in ('pending', 'sent', 'failed', 'skipped')),
  is_urgent boolean not null default false,
  -- 本次报表覆盖的周期末日（北京时间日期）；日报=昨日，依此类推
  report_date date,
  error_message text,
  retry_count integer not null default 0 check (retry_count >= 0),
  -- 本次发出的报表数字快照（前端“最近发送”直接展示，不再重算）
  summary jsonb,
  -- 打开情况：留空待以后（邮件打开追踪另立项再接）
  opened_at timestamptz,
  sent_at timestamptz not null default pg_catalog.now()
);

create index if not exists report_send_logs_subscription_sent_idx
  on public.report_send_logs (subscription_id, sent_at desc);
create index if not exists report_send_logs_status_sent_idx
  on public.report_send_logs (status, sent_at desc);

alter table public.report_send_logs enable row level security;

revoke all on table public.report_send_logs from public, anon;
grant select, insert, update on table public.report_send_logs to authenticated;

drop policy if exists report_send_logs_sel_super on public.report_send_logs;
create policy report_send_logs_sel_super on public.report_send_logs
  for select to authenticated
  using (public.my_role() = 'super_admin');

drop policy if exists report_send_logs_ins_super on public.report_send_logs;
create policy report_send_logs_ins_super on public.report_send_logs
  for insert to authenticated
  with check (public.my_role() = 'super_admin');

drop policy if exists report_send_logs_upd_super on public.report_send_logs;
create policy report_send_logs_upd_super on public.report_send_logs
  for update to authenticated
  using (public.my_role() = 'super_admin')
  with check (public.my_role() = 'super_admin');

-- 内部调用判定：是否 service_role（定时器 / Edge Function 内部调用）------------
-- PostgREST 会把 JWT claims 放进 request.jwt.claims；直连 SQL 时该项为空，
-- 此时返回 false，不报错。
create or replace function public.report_internal_caller()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select coalesce(
    nullif(pg_catalog.current_setting('request.jwt.claims', true), ''),
    '{}'
  )::pg_catalog.jsonb ->> 'role' = 'service_role';
$function$;

revoke all on function public.report_internal_caller() from public, anon, authenticated;

-- wo55-448：阈值判定（复用 wo55-144 口径）-------------------------------------------
-- 今日举报+反馈数 vs 前 7 天日均（不含今天），超过倍数才算超阈值。
-- p_reference_date 为空时取北京时间今天。
create or replace function public.admin_check_report_threshold(
  p_reference_date date default null,
  p_multiplier numeric default 2
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_ref date := coalesce(
    p_reference_date,
    (pg_catalog.now() at time zone 'Asia/Shanghai')::date
  );
  v_mult numeric := coalesce(p_multiplier, 2);
  v_today_start timestamptz;
  v_today_end timestamptz;
  v_prev_start timestamptz;
  v_today integer;
  v_prev_total integer;
  v_avg numeric;
  v_comparable boolean;
begin
  if not (auth.uid() is not null and public.my_role() = 'super_admin')
     and not public.report_internal_caller() then
    raise exception 'super administrator required' using errcode = '42501';
  end if;
  if v_mult <= 1 then
    raise exception '阈值倍数必须大于 1' using errcode = '22023';
  end if;

  v_today_start := (v_ref::text || ' 00:00:00+08:00')::timestamptz;
  v_today_end := v_today_start + interval '1 day';
  v_prev_start := v_today_start - interval '7 days';

  select count(*)::integer into v_today
    from (
      select created_at from public.reports
       where created_at >= v_today_start and created_at < v_today_end
      union all
      select created_at from public.feedbacks
       where created_at >= v_today_start and created_at < v_today_end
    ) s;

  select count(*)::integer into v_prev_total
    from (
      select created_at from public.reports
       where created_at >= v_prev_start and created_at < v_today_start
      union all
      select created_at from public.feedbacks
       where created_at >= v_prev_start and created_at < v_today_start
    ) s;

  v_avg := v_prev_total::numeric / 7;
  -- 可比：站内至少有一条 7 天前的成员记录（否则前 7 天均值没有意义）
  select exists(
    select 1 from public.profiles where created_at < v_prev_start
  ) into v_comparable;

  return pg_catalog.jsonb_build_object(
    'reference_date', v_ref,
    'today', v_today,
    'prev_7d_total', v_prev_total,
    'avg_7d', v_avg,
    'multiplier', v_mult,
    'exceeded', v_comparable and (v_today > v_avg * v_mult),
    'comparable', v_comparable
  );
end;
$function$;

revoke all on function public.admin_check_report_threshold(date, numeric) from public, anon;
grant execute on function public.admin_check_report_threshold(date, numeric) to authenticated;

-- wo55-446/452：报表生成 RPC（三档口径）----------------------------------------------
--   daily   日报：昨日新增成员 / 昨日举报与反馈 / 待办积压
--   weekly  周报：本周 vs 上周（周一起，周一为本周第一天）
--   monthly 月报：本月至今汇总
-- p_reference_date 为空时取北京时间今天；阈值块用 p_threshold_multiplier。
create or replace function public.admin_generate_report(
  p_report_type text,
  p_reference_date date default null,
  p_threshold_multiplier numeric default 2
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_type text := p_report_type;
  v_ref date := coalesce(
    p_reference_date,
    (pg_catalog.now() at time zone 'Asia/Shanghai')::date
  );
  v_mult numeric := coalesce(p_threshold_multiplier, 2);
  v_threshold jsonb;
  v_metrics jsonb;
  v_period_start date;
  v_period_end date;
  v_period_label text;
  v_yday_start timestamptz;
  v_yday_end timestamptz;
  v_week_start date;
  v_prev_week_start date;
  v_month_start date;
  v_pending_reports integer;
  v_open_feedbacks integer;
  v_total_members integer;
  v_total_reports integer;
begin
  if not (auth.uid() is not null and public.my_role() = 'super_admin')
     and not public.report_internal_caller() then
    raise exception 'super administrator required' using errcode = '42501';
  end if;
  if v_type not in ('daily', 'weekly', 'monthly') then
    raise exception '报表类型应为 daily、weekly 或 monthly' using errcode = '22023';
  end if;
  if v_mult <= 1 then
    raise exception '阈值倍数必须大于 1' using errcode = '22023';
  end if;

  -- 待办积压（三种报表共用，与巡查口径一致）
  select count(*)::integer into v_pending_reports
    from public.reports where status = 'pending';
  select count(*)::integer into v_open_feedbacks
    from public.feedbacks where status = 'open';
  select count(*)::integer into v_total_members from public.profiles;
  select count(*)::integer into v_total_reports from public.reports;

  -- 阈值块：只对日报有意义（今日量 vs 前 7 天日均）；周报/月报不附阈值
  if v_type = 'daily' then
    v_threshold := public.admin_check_report_threshold(v_ref, v_mult);
  else
    v_threshold := null;
  end if;

  if v_type = 'daily' then
    v_period_start := v_ref - 1;
    v_period_end := v_ref - 1;
    v_period_label := '日报';
    v_yday_start := ((v_ref - 1)::text || ' 00:00:00+08:00')::timestamptz;
    v_yday_end := (v_ref::text || ' 00:00:00+08:00')::timestamptz;
    select pg_catalog.jsonb_build_object(
      'new_members', (
        select count(*)::integer from public.profiles
         where created_at >= v_yday_start and created_at < v_yday_end
      ),
      'reports', (
        select count(*)::integer from public.reports
         where created_at >= v_yday_start and created_at < v_yday_end
      ),
      'feedbacks', (
        select count(*)::integer from public.feedbacks
         where created_at >= v_yday_start and created_at < v_yday_end
      )
    ) into v_metrics;
  elsif v_type = 'weekly' then
    -- 本周一（ISO 周一为一周第一天）
    v_week_start := v_ref - ((extract(isodow from v_ref)::integer) - 1);
    v_prev_week_start := v_week_start - 7;
    v_period_start := v_week_start;
    v_period_end := v_ref;
    v_period_label := '周报';
    select pg_catalog.jsonb_build_object(
      'new_members_this_week', (
        select count(*)::integer from public.profiles
         where created_at >= (v_week_start::text || ' 00:00:00+08:00')::timestamptz
           and created_at < ((v_week_start + 7)::text || ' 00:00:00+08:00')::timestamptz
      ),
      'new_members_last_week', (
        select count(*)::integer from public.profiles
         where created_at >= (v_prev_week_start::text || ' 00:00:00+08:00')::timestamptz
           and created_at < (v_week_start::text || ' 00:00:00+08:00')::timestamptz
      ),
      'reports_this_week', (
        select count(*)::integer from public.reports
         where created_at >= (v_week_start::text || ' 00:00:00+08:00')::timestamptz
           and created_at < ((v_week_start + 7)::text || ' 00:00:00+08:00')::timestamptz
      ),
      'reports_last_week', (
        select count(*)::integer from public.reports
         where created_at >= (v_prev_week_start::text || ' 00:00:00+08:00')::timestamptz
           and created_at < (v_week_start::text || ' 00:00:00+08:00')::timestamptz
      ),
      'feedbacks_this_week', (
        select count(*)::integer from public.feedbacks
         where created_at >= (v_week_start::text || ' 00:00:00+08:00')::timestamptz
           and created_at < ((v_week_start + 7)::text || ' 00:00:00+08:00')::timestamptz
      ),
      'feedbacks_last_week', (
        select count(*)::integer from public.feedbacks
         where created_at >= (v_prev_week_start::text || ' 00:00:00+08:00')::timestamptz
           and created_at < (v_week_start::text || ' 00:00:00+08:00')::timestamptz
      )
    ) into v_metrics;
  else
    v_month_start := date_trunc('month', v_ref)::date;
    v_period_start := v_month_start;
    v_period_end := v_ref;
    v_period_label := '月报';
    select pg_catalog.jsonb_build_object(
      'new_members_mtd', (
        select count(*)::integer from public.profiles
         where created_at >= (v_month_start::text || ' 00:00:00+08:00')::timestamptz
           and created_at < ((v_ref + 1)::text || ' 00:00:00+08:00')::timestamptz
      ),
      'reports_mtd', (
        select count(*)::integer from public.reports
         where created_at >= (v_month_start::text || ' 00:00:00+08:00')::timestamptz
           and created_at < ((v_ref + 1)::text || ' 00:00:00+08:00')::timestamptz
      ),
      'feedbacks_mtd', (
        select count(*)::integer from public.feedbacks
         where created_at >= (v_month_start::text || ' 00:00:00+08:00')::timestamptz
           and created_at < ((v_ref + 1)::text || ' 00:00:00+08:00')::timestamptz
      )
    ) into v_metrics;
  end if;

  return pg_catalog.jsonb_build_object(
    'report_type', v_type,
    'period_label', v_period_label,
    'reference_date', v_ref,
    'period', pg_catalog.jsonb_build_object('start', v_period_start, 'end', v_period_end),
    'generated_at', pg_catalog.now(),
    'metrics', v_metrics,
    'backlog', pg_catalog.jsonb_build_object(
      'pending_reports', v_pending_reports,
      'open_feedbacks', v_open_feedbacks
    ),
    'totals', pg_catalog.jsonb_build_object(
      'members', v_total_members,
      'reports', v_total_reports
    ),
    'threshold', v_threshold
  );
end;
$function$;

revoke all on function public.admin_generate_report(text, date, numeric) from public, anon;
grant execute on function public.admin_generate_report(text, date, numeric) to authenticated;

-- wo55-451：订阅人校验（共用）--------------------------------------------------------
-- 订阅人只许 admin / super_admin 账号的邮箱（超管本人或指定管理员）。
-- 返回对应 user_id；不合规报 22023。
create or replace function public.report_resolve_subscriber(p_email text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid;
begin
  if p_email is null or p_email !~* '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    raise exception '订阅人邮箱格式无效' using errcode = '22023';
  end if;

  select u.id into v_user_id
    from auth.users u
    join public.profiles p on p.id = u.id
   where lower(u.email) = lower(pg_catalog.btrim(p_email))
     and p.role in ('admin', 'super_admin');

  if v_user_id is null then
    raise exception '订阅人只许超管本人或指定管理员的邮箱' using errcode = '22023';
  end if;

  return v_user_id;
end;
$function$;

revoke all on function public.report_resolve_subscriber(text) from public, anon, authenticated;

-- wo55-451/449：新建订阅 ---------------------------------------------------------------
-- 返回 {id, unsubscribe_token}：token 只在此刻返回一次，之后只存在表里，
-- 邮件底部退订链接由定时器从表里取原文拼。
create or replace function public.admin_create_report_subscription(
  p_subscriber_email text,
  p_report_type text,
  p_send_time time default '08:00',
  p_send_weekday smallint default null,
  p_send_day smallint default null,
  p_threshold_enabled boolean default true,
  p_threshold_multiplier numeric default 2
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid;
  v_row public.report_subscriptions%rowtype;
begin
  if auth.uid() is null or coalesce(public.my_role(), '') <> 'super_admin' then
    raise exception 'super administrator required' using errcode = '42501';
  end if;
  if p_report_type not in ('daily', 'weekly', 'monthly') then
    raise exception '报表类型应为 daily、weekly 或 monthly' using errcode = '22023';
  end if;
  if p_send_time is null then
    raise exception '发送时间必填' using errcode = '22023';
  end if;
  if p_report_type = 'weekly' and p_send_weekday is null then
    raise exception '周报须指定发送 weekday（0=周日 … 6=周六）' using errcode = '22023';
  end if;
  if p_report_type = 'monthly' and p_send_day is null then
    raise exception '月报须指定发送日期（1~28 日）' using errcode = '22023';
  end if;
  if p_threshold_multiplier is not null and p_threshold_multiplier <= 1 then
    raise exception '阈值倍数必须大于 1' using errcode = '22023';
  end if;

  v_user_id := public.report_resolve_subscriber(p_subscriber_email);

  insert into public.report_subscriptions (
    subscriber_email, subscriber_user_id, report_type, send_time,
    send_weekday, send_day, threshold_enabled, threshold_multiplier, created_by
  ) values (
    lower(pg_catalog.btrim(p_subscriber_email)), v_user_id, p_report_type, p_send_time,
    case when p_report_type = 'weekly' then p_send_weekday else null end,
    case when p_report_type = 'monthly' then p_send_day else null end,
    coalesce(p_threshold_enabled, true),
    coalesce(p_threshold_multiplier, 2),
    auth.uid()
  )
  returning * into v_row;

  insert into public.admin_audit_logs (actor, action, target, detail)
  values (
    auth.uid(), 'report_subscription_created', v_user_id,
    pg_catalog.jsonb_build_object(
      'subscription_id', v_row.id,
      'subscriber_email', v_row.subscriber_email,
      'report_type', v_row.report_type
    )
  );

  return pg_catalog.jsonb_build_object(
    'id', v_row.id,
    'unsubscribe_token', v_row.unsubscribe_token
  );
exception
  when unique_violation then
    raise exception '该邮箱已有同类报表的有效订阅' using errcode = '23505';
end;
$function$;

revoke all on function public.admin_create_report_subscription(text, text, time, smallint, smallint, boolean, numeric) from public, anon;
grant execute on function public.admin_create_report_subscription(text, text, time, smallint, smallint, boolean, numeric) to authenticated;

-- wo55-451：修改订阅（null = 不改该项；改订阅人写审计）--------------------------------
create or replace function public.admin_update_report_subscription(
  p_subscription_id uuid,
  p_subscriber_email text default null,
  p_report_type text default null,
  p_send_time time default null,
  p_send_weekday smallint default null,
  p_send_day smallint default null,
  p_threshold_enabled boolean default null,
  p_threshold_multiplier numeric default null,
  p_is_enabled boolean default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_old public.report_subscriptions%rowtype;
  v_new_email text;
  v_new_user_id uuid;
  v_changed boolean := false;
begin
  if auth.uid() is null or coalesce(public.my_role(), '') <> 'super_admin' then
    raise exception 'super administrator required' using errcode = '42501';
  end if;

  select * into v_old
    from public.report_subscriptions
   where id = p_subscription_id
   for update;

  if not found then
    raise exception '报表订阅不存在' using errcode = '22023';
  end if;
  if v_old.unsubscribed_at is not null then
    raise exception '该订阅已退订，不能再改' using errcode = '22023';
  end if;
  if p_report_type is not null and p_report_type not in ('daily', 'weekly', 'monthly') then
    raise exception '报表类型应为 daily、weekly 或 monthly' using errcode = '22023';
  end if;
  if p_threshold_multiplier is not null and p_threshold_multiplier <= 1 then
    raise exception '阈值倍数必须大于 1' using errcode = '22023';
  end if;

  v_new_email := v_old.subscriber_email;
  v_new_user_id := v_old.subscriber_user_id;
  if p_subscriber_email is not null
     and lower(pg_catalog.btrim(p_subscriber_email)) <> lower(v_old.subscriber_email) then
    v_new_user_id := public.report_resolve_subscriber(p_subscriber_email);
    v_new_email := lower(pg_catalog.btrim(p_subscriber_email));
    v_changed := true;

    insert into public.admin_audit_logs (actor, action, target, detail)
    values (
      auth.uid(), 'report_subscription_subscriber_changed', v_new_user_id,
      pg_catalog.jsonb_build_object(
        'subscription_id', v_old.id,
        'from_email', v_old.subscriber_email,
        'to_email', v_new_email,
        'report_type', v_old.report_type
      )
    );
  end if;

  update public.report_subscriptions
     set subscriber_email = v_new_email,
         subscriber_user_id = v_new_user_id,
         report_type = coalesce(p_report_type, report_type),
         send_time = coalesce(p_send_time, send_time),
         send_weekday = case
           when coalesce(p_report_type, report_type) = 'weekly'
             then coalesce(p_send_weekday, send_weekday, 1)
           else null end,
         send_day = case
           when coalesce(p_report_type, report_type) = 'monthly'
             then coalesce(p_send_day, send_day, 1)
           else null end,
         threshold_enabled = coalesce(p_threshold_enabled, threshold_enabled),
         threshold_multiplier = coalesce(p_threshold_multiplier, threshold_multiplier),
         is_enabled = coalesce(p_is_enabled, is_enabled),
         updated_at = pg_catalog.now()
   where id = p_subscription_id;

  if p_report_type is not null or p_send_time is not null
     or p_send_weekday is not null or p_send_day is not null
     or p_threshold_enabled is not null or p_threshold_multiplier is not null
     or p_is_enabled is not null then
    v_changed := true;
  end if;

  if v_changed then
    insert into public.admin_audit_logs (actor, action, target, detail)
    values (
      auth.uid(), 'report_subscription_updated', v_new_user_id,
      pg_catalog.jsonb_build_object(
        'subscription_id', v_old.id,
        'subscriber_email', v_new_email
      )
    );
  end if;

  return pg_catalog.jsonb_build_object('ok', true, 'id', p_subscription_id);
exception
  when unique_violation then
    raise exception '该邮箱已有同类报表的有效订阅' using errcode = '23505';
end;
$function$;

revoke all on function public.admin_update_report_subscription(uuid, text, text, time, smallint, smallint, boolean, numeric, boolean) from public, anon;
grant execute on function public.admin_update_report_subscription(uuid, text, text, time, smallint, smallint, boolean, numeric, boolean) to authenticated;

-- wo55-453：后台一键停用 / 启用 ---------------------------------------------------------
create or replace function public.admin_set_report_subscription_enabled(
  p_subscription_id uuid,
  p_enabled boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_row public.report_subscriptions%rowtype;
begin
  if auth.uid() is null or coalesce(public.my_role(), '') <> 'super_admin' then
    raise exception 'super administrator required' using errcode = '42501';
  end if;
  if p_enabled is null then
    raise exception '启用状态必填' using errcode = '22023';
  end if;

  select * into v_row
    from public.report_subscriptions
   where id = p_subscription_id
   for update;

  if not found then
    raise exception '报表订阅不存在' using errcode = '22023';
  end if;

  update public.report_subscriptions
     set is_enabled = p_enabled, updated_at = pg_catalog.now()
   where id = p_subscription_id;

  insert into public.admin_audit_logs (actor, action, target, detail)
  values (
    auth.uid(),
    case when p_enabled then 'report_subscription_enabled' else 'report_subscription_disabled' end,
    v_row.subscriber_user_id,
    pg_catalog.jsonb_build_object(
      'subscription_id', v_row.id,
      'subscriber_email', v_row.subscriber_email,
      'report_type', v_row.report_type
    )
  );

  return pg_catalog.jsonb_build_object('ok', true, 'id', p_subscription_id, 'is_enabled', p_enabled);
end;
$function$;

revoke all on function public.admin_set_report_subscription_enabled(uuid, boolean) from public, anon;
grant execute on function public.admin_set_report_subscription_enabled(uuid, boolean) to authenticated;

-- wo55-449：订阅列表（前端“报表订阅”区；不返回退订 token）------------------------------
create or replace function public.admin_list_report_subscriptions()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_result jsonb;
begin
  if auth.uid() is null or coalesce(public.my_role(), '') <> 'super_admin' then
    raise exception 'super administrator required' using errcode = '42501';
  end if;

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', s.id,
        'subscriber_email', s.subscriber_email,
        'report_type', s.report_type,
        'send_time', s.send_time,
        'send_weekday', s.send_weekday,
        'send_day', s.send_day,
        'threshold_enabled', s.threshold_enabled,
        'threshold_multiplier', s.threshold_multiplier,
        'is_enabled', s.is_enabled,
        'unsubscribed_at', s.unsubscribed_at,
        'created_at', s.created_at,
        'updated_at', s.updated_at,
        'last_sent_at', s.last_sent_at,
        'last_send_status', l.status,
        'last_send_at', l.sent_at
      ) order by s.created_at desc
    ),
    '[]'::jsonb
  )
  into v_result
  from public.report_subscriptions s
  left join lateral (
    select status, sent_at
      from public.report_send_logs
     where subscription_id = s.id
     order by sent_at desc
     limit 1
  ) l on true;

  return v_result;
end;
$function$;

revoke all on function public.admin_list_report_subscriptions() from public, anon;
grant execute on function public.admin_list_report_subscriptions() to authenticated;

-- wo55-449/450：发送记录列表 ---------------------------------------------------------------
create or replace function public.admin_list_report_send_logs(p_limit integer default 50)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_result jsonb;
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
begin
  if auth.uid() is null or coalesce(public.my_role(), '') <> 'super_admin' then
    raise exception 'super administrator required' using errcode = '42501';
  end if;

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', l.id,
        'subscription_id', l.subscription_id,
        'subscriber_email', s.subscriber_email,
        'report_type', l.report_type,
        'recipient_email', l.recipient_email,
        'status', l.status,
        'is_urgent', l.is_urgent,
        'report_date', l.report_date,
        'error_message', l.error_message,
        'retry_count', l.retry_count,
        'summary', l.summary,
        'opened_at', l.opened_at,
        'sent_at', l.sent_at
      ) order by l.sent_at desc
    ),
    '[]'::jsonb
  )
  into v_result
  from public.report_send_logs l
  left join public.report_subscriptions s on s.id = l.subscription_id;

  return v_result;
end;
$function$;

revoke all on function public.admin_list_report_send_logs(integer) from public, anon;
grant execute on function public.admin_list_report_send_logs(integer) to authenticated;

-- wo55-450：发送失败重试（排队；实际重发由 report-scheduler 下一轮执行）-----------
-- 失败记录置为 pending、retry_count +1；上限 3 次，超了报 22023。
-- 重试成功/再次失败后，定时器会把记录状态改回 sent/failed。
create or replace function public.admin_retry_report_send(p_log_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_row public.report_send_logs%rowtype;
begin
  if auth.uid() is null or coalesce(public.my_role(), '') <> 'super_admin' then
    raise exception 'super administrator required' using errcode = '42501';
  end if;

  select * into v_row
    from public.report_send_logs
   where id = p_log_id
   for update;

  if not found then
    raise exception '发送记录不存在' using errcode = '22023';
  end if;
  if v_row.status <> 'failed' then
    raise exception '只有发送失败的记录可以重试' using errcode = '22023';
  end if;
  if v_row.retry_count >= 3 then
    raise exception '重试次数已达上限（3 次）' using errcode = '22023';
  end if;
  if v_row.subscription_id is null then
    raise exception '该记录没有关联订阅，无法重试' using errcode = '22023';
  end if;

  update public.report_send_logs
     set status = 'pending',
         retry_count = retry_count + 1,
         error_message = null
   where id = p_log_id;

  return pg_catalog.jsonb_build_object(
    'ok', true,
    'log_id', p_log_id,
    'retry_count', v_row.retry_count + 1
  );
end;
$function$;

revoke all on function public.admin_retry_report_send(uuid) from public, anon;
grant execute on function public.admin_retry_report_send(uuid) to authenticated;

-- wo55-453：邮件底部退订链接（公开 RPC，只认 token）----------------------------------
-- 失败不区分“不存在 / 已退订”，防枚举（与 public_revoke_sessions_with_token 同款）。
create or replace function public.public_unsubscribe_report_subscription(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_row public.report_subscriptions%rowtype;
begin
  if p_token is null or pg_catalog.char_length(p_token) > 128 then
    return pg_catalog.jsonb_build_object('ok', false, 'error', 'invalid_token');
  end if;

  select * into v_row
    from public.report_subscriptions
   where unsubscribe_token = p_token;

  if v_row.id is null or v_row.unsubscribed_at is not null then
    return pg_catalog.jsonb_build_object('ok', false, 'error', 'invalid_token');
  end if;

  update public.report_subscriptions
     set unsubscribed_at = pg_catalog.now(),
         is_enabled = false,
         updated_at = pg_catalog.now()
   where id = v_row.id;

  insert into public.admin_audit_logs (actor, action, target, detail)
  values (
    v_row.subscriber_user_id, 'report_subscription_unsubscribed_by_link',
    v_row.subscriber_user_id,
    pg_catalog.jsonb_build_object(
      'subscription_id', v_row.id,
      'subscriber_email', v_row.subscriber_email,
      'report_type', v_row.report_type
    )
  );

  return pg_catalog.jsonb_build_object('ok', true);
end;
$function$;

revoke all on function public.public_unsubscribe_report_subscription(text) from public, anon, authenticated;
grant execute on function public.public_unsubscribe_report_subscription(text) to anon, authenticated;

commit;
