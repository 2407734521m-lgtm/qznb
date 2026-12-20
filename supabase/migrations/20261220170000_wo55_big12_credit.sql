-- 工单 #55 第 12 批（成员信用分 / 信任等级 511~519）后端。
--
-- 直接抄 discourse/discourse（https://github.com/discourse/discourse，
-- 仓库 LICENSE.txt 与 GitHub API 的 license 字段均为 GPL-2.0，
-- Copyright 2014-2026 Civilized Discourse Construction Kit, Inc.；
-- 清单里记的 GPL-2.0 与实查一致，见 THIRD_PARTY_NOTICES.md）。
-- Discourse 是 Ruby on Rails + Ember 栈，没法原样跑在本站 TypeScript +
-- Supabase 架构上，按原样逐行移植成 SQL，只改必须适配本站的地方
-- （表名、列名、RPC 名、uuid 主键），不重新设计模型、不自己发明规则。
-- 分数与阈值以本迁移播种的 credit_settings 配置表为准，改数值只改
-- 配置行、不改代码；Discourse 本身没有数字信用分，分数制是本站的
-- 适配（见契约 §1），阈值与分值在契约里逐项注明出处。
--
-- 逐项出处（上游 main 分支，2026-12-20 实查）：
--   * 信任等级 0~4：lib/trust_level.rb 的 TrustLevel.levels——
--     Enum.new(:newuser, :basic, :member, :regular, :leader, start: 0)，
--     valid_range (0..4)；TrustLevel.calculate 先取 manual_locked_trust_level
--     （手动锁定优先），再取 max(group_granted, previous, invitee, default)。
--     本批 internal_credit_level 即此 calculate 的移植：manual_level 非空时
--     直接取它；否则按分数与入站天数定级；leader（4 级）只走手动锁定，
--     不自动晋升（上游 leader 同样是手动授予）。
--   * 新人沙盒：上游新用户默认信任等级 0（default_trust_level），TL0
--     不能发图/发链接（newuser_max_images / newuser_max_links 为 0）。
--     本批移植：入站未满 new_user_days（默认 7 天）或分数低于限制阈值时
--     等级为 0，credit_posts_sandbox 触发器拦下带图/带链接的动态；
--     管理员/超管豁免（上游 staff 同样豁免信任等级限制）。
--   * 举报权重：上游 ReviewableScore 按举报人信任等级加权（高等级举报
--     权重更高）。本批移植：reports 新增 weight 列，credit_reports_weight
--     触发器按举报人等级写权重（0 级 1、1 级 2、2 级 3、3 级 5、4 级 8，
--     权重数值为本站适配，见契约 §1）。
--   * 自动禁言：lib/user_silencer.rb 的 UserSilencer.silence——staff
--     不可禁言；silenced_till 默认 1000 年后（即无限期，直到手动解除）；
--     禁言写日志 + 发系统消息；unsilence 清掉 silenced_till。
--     本批 internal_credit_restrict / internal_credit_lift 即此对的移植：
--     限制走 admin_private.member_moderation_actions 的 interaction_suspend
--    （expires_at NULL = 无限期，直到恢复自动解除），写审计 + 发通知；
--     恢复时只解除 credit_auto=true 的自动限制，手动限制绝不动。
--   * 自动禁言的触发条件：app/services/spam_rule/auto_silence.rb 的
--     SpamRule::AutoSilence——只对低于信任等级 1 的用户生效
--     （has_trust_level?(TrustLevel[1]) 为 false 即 TL0），且垃圾分数与
--     举报人数同时达标才禁言。本批移植：分数跌破限制阈值（默认 <60）时
--     自动限制；恢复阈值（默认 >=70）高于限制阈值，避免在阈值附近反复
--     横跳（对应上游 TL3 的 LOW_WATER_MARK = 0.9 回落容差思想）。
--   * TL3 晋升条件：app/models/trust_level3_requirements.rb——无禁言/
--     停权记录、近 6 个月无处罚（FORGIVENESS_PERIOD = 6 个月）、访问天数、
--     回帖数、阅读数、被赞数达标，降级按 90% 低水位线判定。
--     本批移植：等级 3 要求分数 >=90 且近 6 个月无“举报成立/禁言”事件
--     （credit_events 里查）；分数制下无访问/阅读统计，契约 §1 已注明。
--   * 申诉通道：上游申诉走 reviewable / 用户申诉流程；本站已有现成
--     流程——member_create_appeal(target_type='discipline',
--     target_id=本人 id) + admin_decide_appeal（通过即撤销全部生效中
--     的非警告纪律处理，含自动限制；纪律申诉通过须超管）。本批不另建
--     表、不改流程，只确认自动限制能走通这条现成通道（回归测试覆盖）。
--   * 未移植的上游能力（本批 9 项之外，以后另立项）：访问天数/阅读数/
--     回帖数统计（本站无 user_visits / topic_views 表）、TL3 的点赞数
--     阈值、群组授予等级（group_granted_trust_level）、邀请人等级、
--     举报自动隐藏内容（auto-hide）、版主通知群组消息。
--
-- 先实查生产库再定方案（2026-12-20，全部以 pg_catalog / information_schema /
-- pg_get_functiondef / pg_policies 实查为准，不凭空猜）：
--   * 举报表是 public.reports（id bigint, reporter_id uuid, target_type text,
--     target_id text, reason, status text 默认 'pending', handled_by,
--     handle_note, handled_at, created_at）。举报由前端直接 insert
--     （走 RLS rp_ins）；处理由管理后台直接 update status 为 'done' /
--     'rejected'（走 RLS rp_upd，仅 admin / super_admin）。本批不改这两处，
--     513 的扣分挂 reports 的 AFTER UPDATE 触发器（pending → done 即
--     “举报成立”），被举报人按 target_type 解析作者（与
--     appeal_validate_target 的 owner 解析同款口径）；触发器内扣分失败
--     绝不能让举报处理失败（包异常）。
--   * 禁言表是 admin_private.member_moderation_actions（id uuid,
--     target_user_id, actor_id NOT NULL, action_type, reason, created_at,
--     expires_at, revoked_at, revoked_by, revocation_reason）。无外键。
--     纪律处理走 RPC admin_apply_member_moderation（仅 super_admin，
--     action_type 限 warning / community_mute / chat_mute /
--     interaction_suspend，时长只许 1/24/72/168 小时或 NULL 永久，
--     写审计 + 发通知）。513 的禁言扣分挂该表的 AFTER INSERT 触发器，
--     只对 community_mute / chat_mute / interaction_suspend 扣分，
--     warning 不扣；credit_auto=true 的行是本批自动限制自己写的，
--     不再重复扣分（防递归）。
--   * 申诉表是 public.appeals（id, profile_id, target_type, target_id,
--     reason, status 默认 'pending', admin_reply, handled_by, handled_at,
--     created_at）。member_create_appeal + appeal_validate_target 已支持
--     target_type='discipline'（target_id 须为本人 id，且须有生效中的
--     非警告纪律处理）；admin_decide_appeal 通过纪律申诉时撤销全部生效中
--     的非警告处理（须 super_admin）。518 不动这套流程。
--   * 权限门 member_moderation_allows(p_scope) 现有口径 community /
--     chat / friendship（读 admin_private.member_moderation_actions），
--     本批不动它；519 的信用权限另起 member_credit_allows，口径
--     post_image / post_link / report。
--   * 审计写 public.admin_audit_logs（actor 可空）直接插行；
--     log_admin_action_id 要求 auth.uid() 非空且 my_role() 为 admin /
--     super_admin，定时任务（service_role）调不动，本批内部函数直接插
--     admin_audit_logs（与 admin_apply_member_moderation 同款写法）。
--   * profiles 有 created_at（入站天数用它算）；points / post_likes /
--     event_regs 沿用第 11 批口径；member_credit / credit_events /
--     credit_settings / apply_credit_event / get_my_credit /
--     get_member_credit / admin_list_credit / admin_adjust_credit /
--     admin_set_credit_level / member_credit_allows /
--     credit_daily_recovery 在生产库均不存在，无命名冲突。
--   * 生产是 PostgreSQL 17.11。
--
-- 分数与阈值（播种进 credit_settings，见 §0；改数值只改配置行）：
--   初始分 100，举报成立 -10，禁言 -15，每日回分 +2（须连续 7 天无违规），
--   限制阈值 <60 自动限制，恢复阈值 >=70 自动解除，新人沙盒 7 天，
--   举报权重按等级 1/2/3/5/8。

-- §0. 配置表：数值只改配置行，不改代码。
create table if not exists public.credit_settings (
  key text primary key,
  value integer not null,
  note text not null default ''
);
alter table public.credit_settings enable row level security;
revoke all on table public.credit_settings from public, anon;
grant select on table public.credit_settings to authenticated;
drop policy if exists cs_sel on public.credit_settings;
create policy cs_sel on public.credit_settings
  for select to authenticated using (true);

insert into public.credit_settings (key, value, note) values
  ('initial_score', 100, '新成员初始信用分（Discourse 无数字分，本站适配）'),
  ('report_upheld_points', -10, '举报成立扣分（本站定值）'),
  ('mute_points', -15, '禁言扣分（本站定值）'),
  ('daily_recovery_points', 2, '每日回分加分（本站定值）'),
  ('daily_recovery_clean_days', 7, '回分要求连续无违规天数'),
  ('restrict_threshold', 60, '分数低于此值自动限制互动'),
  ('restore_threshold', 70, '分数达到此值自动解除限制（高于限制阈值，防横跳）'),
  ('new_user_days', 7, '入站未满此天数为新人沙盒（等级 0）'),
  ('report_weight_0', 1, '举报权重：等级 0'),
  ('report_weight_1', 2, '举报权重：等级 1'),
  ('report_weight_2', 3, '举报权重：等级 2'),
  ('report_weight_3', 5, '举报权重：等级 3'),
  ('report_weight_4', 8, '举报权重：等级 4')
on conflict (key) do nothing;

-- §1. 511 member_credit（成员信用分 ← 上游 users.trust_level + silenced 态的移植）。
create table if not exists public.member_credit (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  score integer not null default 100 check (score between 0 and 100),
  level smallint not null default 0 check (level between 0 and 4),
  manual_level smallint null check (manual_level between 0 and 4),
  last_violation_at timestamptz null,
  history jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);
alter table public.member_credit enable row level security;
revoke all on table public.member_credit from public, anon;
grant select on table public.member_credit to authenticated;
drop policy if exists mc_sel on public.member_credit;
create policy mc_sel on public.member_credit
  for select to authenticated
  using (profile_id = auth.uid()
    or public.my_role() = any (array['admin'::text, 'super_admin'::text]));

-- §2. 512 credit_events（信用分变动账本 ← 上游 UserHistory 处罚记录的移植）。
create table if not exists public.credit_events (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  event_type text not null check (event_type in ('report_upheld', 'mute', 'manual_adjust', 'daily_recovery')),
  points integer not null check (points <> 0),
  ref_type text null check (ref_type in ('report', 'moderation_action')),
  ref_id text null,
  reason text null,
  created_at timestamptz not null default pg_catalog.now()
);
create unique index if not exists credit_events_dedupe_idx
  on public.credit_events (profile_id, event_type, ref_type, ref_id)
  where ref_id is not null;
create index if not exists credit_events_profile_idx
  on public.credit_events (profile_id, created_at desc);
alter table public.credit_events enable row level security;
revoke all on table public.credit_events from public, anon;
grant select on table public.credit_events to authenticated;
drop policy if exists ce_sel on public.credit_events;
create policy ce_sel on public.credit_events
  for select to authenticated
  using (profile_id = auth.uid()
    or public.my_role() = any (array['admin'::text, 'super_admin'::text]));

-- §3. 既有表扩展：reports.weight（519 举报权重）与
-- admin_private.member_moderation_actions.credit_auto（515 自动限制标记）。
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'reports' and column_name = 'weight'
  ) then
    alter table public.reports add column weight integer not null default 1;
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'admin_private' and table_name = 'member_moderation_actions' and column_name = 'credit_auto'
  ) then
    alter table admin_private.member_moderation_actions add column credit_auto boolean not null default false;
  end if;
end $$;

-- §4. 内部函数。
create or replace function public.internal_credit_setting(p_key text)
returns integer
language sql stable security definer set search_path to '' as $function$
  select value from public.credit_settings where key = p_key;
$function$;
revoke all on function public.internal_credit_setting(text) from public, anon, authenticated;

create or replace function public.internal_credit_level_name(p_level smallint)
returns text
language sql immutable security definer set search_path to '' as $function$
  select case p_level
    when 0 then '新手'
    when 1 then '初级'
    when 2 then '成员'
    when 3 then '活跃'
    when 4 then '领袖'
    else '新手' end;
$function$;
revoke all on function public.internal_credit_level_name(smallint) from public, anon, authenticated;

-- 等级计算（TrustLevel.calculate 的移植）：手动锁定优先；入站未满
-- new_user_days 天为新人沙盒（等级 0）；其余按分数分段；4 级只走手动锁定。
create or replace function public.internal_credit_level(p_profile_id uuid, p_score integer)
returns smallint
language plpgsql stable security definer set search_path to '' as $function$
declare
  v_manual smallint;
  v_created timestamptz;
  v_days integer;
begin
  select manual_level into v_manual
    from public.member_credit where profile_id = p_profile_id;
  -- 入站时间一律取 profiles.created_at（member_credit 行是懒创建的，
  -- 它的 created_at 不是入站时间）。
  select created_at into v_created from public.profiles where id = p_profile_id;
  if v_manual is not null then
    return v_manual;
  end if;
  v_days := public.internal_credit_setting('new_user_days');
  if v_created is not null and v_created > pg_catalog.now() - pg_catalog.make_interval(days => v_days) then
    return 0;
  end if;
  if p_score < public.internal_credit_setting('restrict_threshold') then
    return 0;
  elsif p_score < 80 then
    return 1;
  elsif p_score < 90 then
    return 2;
  else
    -- 等级 3 要求近 6 个月无“举报成立/禁言”事件（TL3 的 6 个月宽恕期移植）；
    -- 否则最高到 2 级。
    if exists (
      select 1 from public.credit_events
      where profile_id = p_profile_id
        and event_type in ('report_upheld', 'mute')
        and created_at > pg_catalog.now() - interval '6 months'
    ) then
      return 2;
    end if;
    return 3;
  end if;
end;
$function$;
revoke all on function public.internal_credit_level(uuid, integer) from public, anon, authenticated;

create or replace function public.internal_credit_report_weight(p_profile_id uuid)
returns integer
language plpgsql stable security definer set search_path to '' as $function$
declare
  v_score integer := public.internal_credit_setting('initial_score');
  v_level smallint;
begin
  select score into v_score from public.member_credit where profile_id = p_profile_id;
  v_level := public.internal_credit_level(p_profile_id, coalesce(v_score, public.internal_credit_setting('initial_score')));
  return coalesce(public.internal_credit_setting('report_weight_' || v_level::text), 1);
exception when others then
  return 1;
end;
$function$;
revoke all on function public.internal_credit_report_weight(uuid) from public, anon, authenticated;

create or replace function public.internal_credit_allows(p_profile_id uuid, p_scope text)
returns boolean
language plpgsql stable security definer set search_path to '' as $function$
declare
  v_score integer := public.internal_credit_setting('initial_score');
  v_level smallint;
begin
  if p_scope = 'report' then
    return public.is_member();
  end if;
  if p_scope not in ('post_image', 'post_link') then
    return false;
  end if;
  select score into v_score from public.member_credit where profile_id = p_profile_id;
  v_level := public.internal_credit_level(p_profile_id, coalesce(v_score, public.internal_credit_setting('initial_score')));
  return v_level >= 1;
exception when others then
  return false;
end;
$function$;
revoke all on function public.internal_credit_allows(uuid, text) from public, anon, authenticated;

create or replace function public.internal_credit_ensure(p_profile_id uuid)
returns void
language plpgsql security definer set search_path to '' as $function$
declare
  v_score integer := public.internal_credit_setting('initial_score');
  v_level smallint;
begin
  if not exists (select 1 from public.profiles where id = p_profile_id) then
    raise exception 'member not found' using errcode = '22023';
  end if;
  if exists (select 1 from public.member_credit where profile_id = p_profile_id) then
    return;
  end if;
  v_level := public.internal_credit_level(p_profile_id, v_score);
  insert into public.member_credit (profile_id, score, level)
  values (p_profile_id, v_score, v_level)
  on conflict (profile_id) do nothing;
end;
$function$;
revoke all on function public.internal_credit_ensure(uuid) from public, anon, authenticated;

-- 自动限制（UserSilencer.silence 的移植）：写 interaction_suspend（永久，
-- 直到恢复自动解除），写审计 + 发通知；actor 为空（定时任务）时不执行。
create or replace function public.internal_credit_restrict(p_profile_id uuid, p_reason text)
returns uuid
language plpgsql security definer set search_path to '' as $function$
declare
  v_actor uuid := auth.uid();
  v_action_id uuid;
begin
  if v_actor is null then
    return null;
  end if;
  if exists (
    select 1 from admin_private.member_moderation_actions a
    where a.target_user_id = p_profile_id
      and a.action_type = 'interaction_suspend'
      and a.credit_auto is true
      and a.revoked_at is null
      and (a.expires_at is null or a.expires_at > pg_catalog.now())
  ) then
    return null;
  end if;
  insert into admin_private.member_moderation_actions (
    target_user_id, actor_id, action_type, reason, expires_at, credit_auto
  ) values (
    p_profile_id, v_actor, 'interaction_suspend', p_reason, null, true
  ) returning id into v_action_id;
  insert into public.admin_audit_logs (actor, action, target, detail)
  values (v_actor, 'credit_auto_restrict', p_profile_id,
    pg_catalog.jsonb_build_object(
      'moderation_id', v_action_id, 'action_type', 'interaction_suspend',
      'reason', p_reason, 'via', 'credit'));
  insert into public.notifications (profile_id, type, title, body, link, is_read)
  values (p_profile_id, 'moderation', '全站互动限制已生效',
    '处理原因：' || p_reason || E'\n信用分恢复到阈值后将自动解除。', null, false);
  return v_action_id;
end;
$function$;
revoke all on function public.internal_credit_restrict(uuid, text) from public, anon, authenticated;

-- 自动解除（UserSilencer.unsilence 的移植）：只解除 credit_auto 的自动限制。
create or replace function public.internal_credit_lift(p_profile_id uuid)
returns integer
language plpgsql security definer set search_path to '' as $function$
declare
  v_count integer := 0;
  r record;
begin
  for r in
    select id from admin_private.member_moderation_actions
    where target_user_id = p_profile_id
      and action_type = 'interaction_suspend'
      and credit_auto is true
      and revoked_at is null
      and (expires_at is null or expires_at > pg_catalog.now())
  loop
    update admin_private.member_moderation_actions
    set revoked_at = pg_catalog.now(), revoked_by = auth.uid(),
        revocation_reason = '信用分已恢复，自动解除限制'
    where id = r.id;
    insert into public.admin_audit_logs (actor, action, target, detail)
    values (auth.uid(), 'credit_auto_lift', p_profile_id,
      pg_catalog.jsonb_build_object('moderation_id', r.id, 'via', 'credit'));
    v_count := v_count + 1;
  end loop;
  if v_count > 0 then
    insert into public.notifications (profile_id, type, title, body, link, is_read)
    values (p_profile_id, 'moderation', '全站互动限制已解除',
      '你的信用分已恢复到阈值，全站互动限制已自动解除。', null, false);
  end if;
  return v_count;
end;
$function$;
revoke all on function public.internal_credit_lift(uuid) from public, anon, authenticated;

-- 记分核心：写账本 → 重算等级 → 自动限制/解除。去重靠唯一索引。
create or replace function public.internal_apply_credit_event(
  p_profile_id uuid, p_event_type text, p_points integer,
  p_ref_type text default null, p_ref_id text default null, p_reason text default null)
returns jsonb
language plpgsql security definer set search_path to '' as $function$
declare
  v_score integer;
  v_level smallint;
  v_event_id bigint;
  v_applied boolean := true;
  v_restricted boolean := false;
  v_row public.member_credit%rowtype;
begin
  perform public.internal_credit_ensure(p_profile_id);
  select * into v_row from public.member_credit where profile_id = p_profile_id;

  begin
    insert into public.credit_events (profile_id, event_type, points, ref_type, ref_id, reason)
    values (p_profile_id, p_event_type, p_points, p_ref_type, p_ref_id, p_reason)
    returning id into v_event_id;
  exception when unique_violation then
    return pg_catalog.jsonb_build_object(
      'applied', false, 'profile_id', p_profile_id, 'reason', 'duplicate',
      'score', v_row.score, 'level', v_row.level);
  end;

  v_score := greatest(0, least(100, v_row.score + p_points));
  v_level := public.internal_credit_level(p_profile_id, v_score);
  update public.member_credit
  set score = v_score,
      level = v_level,
      last_violation_at = case when p_points < 0 then pg_catalog.now() else last_violation_at end,
      history = (
        select pg_catalog.jsonb_agg(x)
        from (
          select pg_catalog.jsonb_build_object(
            'event_type', p_event_type, 'points', p_points,
            'ref_type', p_ref_type, 'ref_id', p_ref_id,
            'reason', p_reason, 'created_at', pg_catalog.now()
          ) as x
          union all
          select * from pg_catalog.jsonb_array_elements(coalesce(v_row.history, '[]'::jsonb))
          limit 20
        ) s
      ),
      updated_at = pg_catalog.now()
  where profile_id = p_profile_id;

  -- 自动限制 / 解除（失败不影响记分本身，下次事件再试）。
  begin
    if v_score < public.internal_credit_setting('restrict_threshold') then
      if public.internal_credit_restrict(
        p_profile_id,
        '信用分低于阈值（' || public.internal_credit_setting('restrict_threshold')::text || '），自动限制互动'
      ) is not null then
        v_restricted := true;
      end if;
    end if;
    if v_score >= public.internal_credit_setting('restore_threshold') then
      perform public.internal_credit_lift(p_profile_id);
    end if;
  exception when others then
    null;
  end;
  v_restricted := v_restricted or exists (
    select 1 from admin_private.member_moderation_actions a
    where a.target_user_id = p_profile_id
      and a.action_type = 'interaction_suspend'
      and a.revoked_at is null
      and (a.expires_at is null or a.expires_at > pg_catalog.now())
  );

  return pg_catalog.jsonb_build_object(
    'applied', v_applied, 'profile_id', p_profile_id, 'event_id', v_event_id,
    'score', v_score, 'level', v_level,
    'level_name', public.internal_credit_level_name(v_level),
    'restricted', v_restricted);
end;
$function$;
revoke all on function public.internal_apply_credit_event(uuid, text, integer, text, text, text) from public, anon, authenticated;

-- §5. 公开 RPC。
-- 513 扣分 RPC（审核流程自动调；也可由超管手动调）。
create or replace function public.apply_credit_event(
  p_profile_id uuid, p_event_type text, p_points integer,
  p_ref_type text default null, p_ref_id text default null, p_reason text default null)
returns jsonb
language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if public.my_role() <> 'super_admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_event_type not in ('report_upheld', 'mute', 'manual_adjust') then
    raise exception 'invalid event type' using errcode = '22023';
  end if;
  if p_points = 0 or p_points < -100 or p_points > 100 then
    raise exception 'invalid points' using errcode = '22023';
  end if;
  if p_ref_type is not null and p_ref_type not in ('report', 'moderation_action') then
    raise exception 'invalid ref_type' using errcode = '22023';
  end if;
  return public.internal_apply_credit_event(
    p_profile_id, p_event_type, p_points, p_ref_type, p_ref_id, p_reason);
end;
$function$;
revoke all on function public.apply_credit_event(uuid, text, integer, text, text, text) from public, anon;
grant execute on function public.apply_credit_event(uuid, text, integer, text, text, text) to authenticated;

-- 517 手动调分（仅超管 + 写原因）。
create or replace function public.admin_adjust_credit(
  p_profile_id uuid, p_points integer, p_reason text)
returns jsonb
language plpgsql security definer set search_path to '' as $function$
declare
  v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
  v_result jsonb;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if public.my_role() <> 'super_admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_points = 0 or p_points < -100 or p_points > 100 then
    raise exception 'invalid points' using errcode = '22023';
  end if;
  if pg_catalog.char_length(v_reason) < 8 or pg_catalog.char_length(v_reason) > 500 then
    raise exception 'invalid reason' using errcode = '22023';
  end if;
  v_result := public.internal_apply_credit_event(
    p_profile_id, 'manual_adjust', p_points, null, null, v_reason);
  if (v_result ->> 'applied')::boolean then
    insert into public.admin_audit_logs (actor, action, target, detail)
    values (auth.uid(), 'credit_manual_adjust', p_profile_id,
      pg_catalog.jsonb_build_object('points', p_points, 'reason', v_reason,
        'score', v_result -> 'score', 'level', v_result -> 'level'));
  end if;
  return v_result;
end;
$function$;
revoke all on function public.admin_adjust_credit(uuid, integer, text) from public, anon;
grant execute on function public.admin_adjust_credit(uuid, integer, text) to authenticated;

-- 手动锁定等级（TrustLevel.calculate 的 manual_locked_trust_level 移植；
-- p_level 为 NULL 时解锁，恢复自动定级）。
create or replace function public.admin_set_credit_level(p_profile_id uuid, p_level integer)
returns jsonb
language plpgsql security definer set search_path to '' as $function$
declare
  v_score integer;
  v_level smallint;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if public.my_role() <> 'super_admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_level is not null and (p_level < 0 or p_level > 4) then
    raise exception 'invalid level' using errcode = '22023';
  end if;
  perform public.internal_credit_ensure(p_profile_id);
  select score into v_score from public.member_credit where profile_id = p_profile_id;
  update public.member_credit set manual_level = p_level::smallint, updated_at = pg_catalog.now()
  where profile_id = p_profile_id;
  v_level := public.internal_credit_level(p_profile_id, v_score);
  update public.member_credit set level = v_level, updated_at = pg_catalog.now()
  where profile_id = p_profile_id;
  insert into public.admin_audit_logs (actor, action, target, detail)
  values (auth.uid(), 'credit_level_lock', p_profile_id,
    pg_catalog.jsonb_build_object('manual_level', p_level, 'level', v_level));
  return pg_catalog.jsonb_build_object(
    'profile_id', p_profile_id, 'level', v_level,
    'level_name', public.internal_credit_level_name(v_level), 'manual_level', p_level);
end;
$function$;
revoke all on function public.admin_set_credit_level(uuid, integer) from public, anon;
grant execute on function public.admin_set_credit_level(uuid, integer) to authenticated;

-- 516 读自己的信用分。
create or replace function public.get_my_credit()
returns jsonb
language plpgsql security definer set search_path to '' as $function$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  perform public.internal_credit_ensure(v_uid);
  return public.get_member_credit(v_uid);
end;
$function$;
revoke all on function public.get_my_credit() from public, anon;
grant execute on function public.get_my_credit() to authenticated;

-- 516 读某成员的信用分（本人或管理员）。
create or replace function public.get_member_credit(p_profile_id uuid)
returns jsonb
language plpgsql security definer set search_path to '' as $function$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_row public.member_credit%rowtype;
  v_score integer;
  v_level smallint;
  v_profile public.profiles%rowtype;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  v_role := public.my_role();
  if v_uid <> p_profile_id and coalesce(v_role, '') not in ('admin', 'super_admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into v_profile from public.profiles where id = p_profile_id;
  if not found then
    raise exception 'member not found' using errcode = '22023';
  end if;
  select * into v_row from public.member_credit where profile_id = p_profile_id;
  if not found then
    v_score := public.internal_credit_setting('initial_score');
    v_level := public.internal_credit_level(p_profile_id, v_score);
    return pg_catalog.jsonb_build_object(
      'profile_id', p_profile_id, 'username', v_profile.username,
      'display_name', v_profile.display_name, 'avatar_path', v_profile.avatar_path,
      'score', v_score, 'level', v_level,
      'level_name', public.internal_credit_level_name(v_level),
      'manual_level', null, 'last_violation_at', null,
      'consecutive_clean_days', (pg_catalog.now()::date - v_profile.created_at::date),
      'report_weight', public.internal_credit_report_weight(p_profile_id),
      'allows', pg_catalog.jsonb_build_object(
        'post_image', public.internal_credit_allows(p_profile_id, 'post_image'),
        'post_link', public.internal_credit_allows(p_profile_id, 'post_link')),
      'history', '[]'::jsonb, 'recent_events', '[]'::jsonb);
  end if;
  return pg_catalog.jsonb_build_object(
    'profile_id', p_profile_id, 'username', v_profile.username,
    'display_name', v_profile.display_name, 'avatar_path', v_profile.avatar_path,
    'score', v_row.score, 'level', v_row.level,
    'level_name', public.internal_credit_level_name(v_row.level),
    'manual_level', v_row.manual_level, 'last_violation_at', v_row.last_violation_at,
    'consecutive_clean_days', (pg_catalog.now()::date - coalesce(v_row.last_violation_at, v_row.created_at)::date),
    'report_weight', public.internal_credit_report_weight(p_profile_id),
    'allows', pg_catalog.jsonb_build_object(
      'post_image', public.internal_credit_allows(p_profile_id, 'post_image'),
      'post_link', public.internal_credit_allows(p_profile_id, 'post_link')),
    'history', coalesce(v_row.history, '[]'::jsonb),
    'recent_events', coalesce((
      select pg_catalog.jsonb_agg(e order by e.created_at desc, e.id desc)
      from (
        select id, event_type, points, ref_type, ref_id, reason, created_at
        from public.credit_events where profile_id = p_profile_id
        order by created_at desc, id desc limit 20
      ) e
    ), '[]'::jsonb));
end;
$function$;
revoke all on function public.get_member_credit(uuid) from public, anon;
grant execute on function public.get_member_credit(uuid) to authenticated;

-- 517 安全防护信用分列表（分数从低到高，即风险从高到低）。
create or replace function public.admin_list_credit(p_limit integer default 50, p_offset integer default 0)
returns jsonb
language plpgsql security definer set search_path to '' as $function$
declare
  v_role text;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  v_role := public.my_role();
  if coalesce(v_role, '') not in ('admin', 'super_admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_limit < 1 or p_limit > 100 or p_offset < 0 then
    raise exception 'invalid limit' using errcode = '22023';
  end if;
  return pg_catalog.jsonb_build_object(
    'total', (select pg_catalog.count(*) from public.profiles where role = 'member'),
    'rows', coalesce((
      select pg_catalog.jsonb_agg(r order by r.score asc, r.profile_id asc)
      from (
        select p.id as profile_id, p.username, p.display_name, p.avatar_path,
          coalesce(c.score, public.internal_credit_setting('initial_score')) as score,
          coalesce(c.level, public.internal_credit_level(p.id, public.internal_credit_setting('initial_score'))) as level,
          c.last_violation_at,
          exists (
            select 1 from admin_private.member_moderation_actions a
            where a.target_user_id = p.id and a.action_type <> 'warning'
              and a.revoked_at is null
              and (a.expires_at is null or a.expires_at > pg_catalog.now())
          ) as restricted
        from public.profiles p
        left join public.member_credit c on c.profile_id = p.id
        where p.role = 'member'
        order by score asc, p.id asc
        limit p_limit offset p_offset
      ) r
    ), '[]'::jsonb),
    'limit', p_limit, 'offset', p_offset);
end;
$function$;
revoke all on function public.admin_list_credit(integer, integer) from public, anon;
grant execute on function public.admin_list_credit(integer, integer) to authenticated;

-- 519 信用权限查询（前端成员详情页说明用；强制执行在触发器，不靠前端）。
create or replace function public.member_credit_allows(p_profile_id uuid, p_scope text)
returns boolean
language sql stable security definer set search_path to '' as $function$
  select public.internal_credit_allows(p_profile_id, p_scope);
$function$;
revoke all on function public.member_credit_allows(uuid, text) from public, anon;
grant execute on function public.member_credit_allows(uuid, text) to authenticated;

-- 514 每日回分（只授 service_role，供 credit-daily-recovery 定时调用）。
create or replace function public.credit_daily_recovery()
returns jsonb
language plpgsql security definer set search_path to '' as $function$
declare
  v_points integer := public.internal_credit_setting('daily_recovery_points');
  v_days integer := public.internal_credit_setting('daily_recovery_clean_days');
  v_recovered integer := 0;
  v_lifted integer := 0;
  r record;
  v_result jsonb;
begin
  for r in
    select profile_id, score, last_violation_at
    from public.member_credit
    where score < 100
      and (last_violation_at is null
        or last_violation_at <= pg_catalog.now() - pg_catalog.make_interval(days => v_days))
      and not exists (
        select 1 from public.credit_events e
        where e.profile_id = member_credit.profile_id
          and e.event_type = 'daily_recovery'
          and e.created_at >= pg_catalog.date_trunc('day', pg_catalog.now())
      )
  loop
    v_result := public.internal_apply_credit_event(
      r.profile_id, 'daily_recovery', v_points, null, null, '连续无违规，每日回分');
    if (v_result ->> 'applied')::boolean then
      v_recovered := v_recovered + 1;
    end if;
  end loop;
  -- 解除计数：今日回分后、分数已达恢复阈值且自动限制已不在的成员数，
  -- 以 revoked 记录为准（internal_credit_lift 已写审计）。
  select pg_catalog.count(*) into v_lifted
  from public.admin_audit_logs
  where action = 'credit_auto_lift'
    and created_at >= pg_catalog.date_trunc('day', pg_catalog.now());
  return pg_catalog.jsonb_build_object(
    'recovered', v_recovered, 'lifted', v_lifted, 'at', pg_catalog.now());
end;
$function$;
revoke all on function public.credit_daily_recovery() from public, anon, authenticated;
grant execute on function public.credit_daily_recovery() to service_role;

-- §6. 触发器。
-- 519 举报权重：按举报人等级写 weight（失败则默认 1，绝不拦举报）。
create or replace function public.credit_reports_weight()
returns trigger
language plpgsql security definer set search_path to '' as $function$
begin
  begin
    new.weight := public.internal_credit_report_weight(new.reporter_id);
  exception when others then
    new.weight := 1;
  end;
  return new;
end;
$function$;
revoke all on function public.credit_reports_weight() from public, anon, authenticated;
drop trigger if exists credit_reports_weight on public.reports;
create trigger credit_reports_weight
  before insert on public.reports
  for each row execute function public.credit_reports_weight();

-- 被举报人解析（与 appeal_validate_target 的 owner 口径一致；
-- 解析不到作者的目标类型直接跳过，不扣分、不报错）。
create or replace function public.internal_credit_report_author(p_target_type text, p_target_id text)
returns uuid
language plpgsql stable security definer set search_path to '' as $function$
declare
  v_id bigint;
  v_uuid uuid;
  v_author uuid;
begin
  if p_target_type = 'member' then
    begin
      return p_target_id::uuid;
    exception when others then
      return null;
    end;
  end if;
  if p_target_type in ('post', 'comment', 'greeting') then
    begin
      v_id := p_target_id::bigint;
    exception when others then
      return null;
    end;
  elsif p_target_type in ('love', 'love_wall', 'song') then
    begin
      v_uuid := p_target_id::uuid;
    exception when others then
      return null;
    end;
  elsif p_target_type in ('album_photo', 'timeline', 'wish', 'capsule', 'love_wall_comment') then
    return null;
  else
    return null;
  end if;
  if p_target_type = 'post' then
    select author_id into v_author from public.posts where id = v_id;
  elsif p_target_type = 'comment' then
    select author_id into v_author from public.comments where id = v_id;
  elsif p_target_type = 'greeting' then
    select author_id into v_author from public.greetings where id = v_id;
  elsif p_target_type in ('love', 'love_wall') then
    select author_id into v_author from public.love_wall_posts where id = v_uuid;
  elsif p_target_type = 'song' then
    select author_id into v_author from public.song_posts where id = v_uuid;
  end if;
  return v_author;
end;
$function$;
revoke all on function public.internal_credit_report_author(text, text) from public, anon, authenticated;

-- 513 举报成立扣分（pending → done）。
create or replace function public.credit_reports_upheld()
returns trigger
language plpgsql security definer set search_path to '' as $function$
declare
  v_author uuid;
begin
  if old.status = 'pending' and new.status = 'done' then
    begin
      v_author := public.internal_credit_report_author(new.target_type, new.target_id);
      if v_author is not null then
        perform public.internal_apply_credit_event(
          v_author, 'report_upheld',
          public.internal_credit_setting('report_upheld_points'),
          'report', new.id::text, '举报成立');
      end if;
    exception when others then
      null;
    end;
  end if;
  return new;
end;
$function$;
revoke all on function public.credit_reports_upheld() from public, anon, authenticated;
drop trigger if exists credit_reports_upheld on public.reports;
create trigger credit_reports_upheld
  after update of status on public.reports
  for each row execute function public.credit_reports_upheld();

-- 513 禁言扣分（warning 不扣；自动限制自己写的行不重复扣）。
create or replace function public.credit_moderation_mute()
returns trigger
language plpgsql security definer set search_path to '' as $function$
begin
  if new.action_type in ('community_mute', 'chat_mute', 'interaction_suspend')
    and not coalesce(new.credit_auto, false) then
    begin
      perform public.internal_apply_credit_event(
        new.target_user_id, 'mute',
        public.internal_credit_setting('mute_points'),
        'moderation_action', new.id::text, '禁言处理');
    exception when others then
      null;
    end;
  end if;
  return new;
end;
$function$;
revoke all on function public.credit_moderation_mute() from public, anon, authenticated;
drop trigger if exists credit_moderation_mute on admin_private.member_moderation_actions;
create trigger credit_moderation_mute
  after insert on admin_private.member_moderation_actions
  for each row execute function public.credit_moderation_mute();

-- 519 新人沙盒：等级 0 的成员不能发图、不能发链接（管理员/超管豁免）。
create or replace function public.credit_posts_sandbox()
returns trigger
language plpgsql security definer set search_path to '' as $function$
begin
  if coalesce(public.my_role(), '') in ('admin', 'super_admin') then
    return new;
  end if;
  if new.image_url is not null
    and not public.internal_credit_allows(new.author_id, 'post_image') then
    raise exception '信用等级不足，暂时不能发图' using errcode = '42501';
  end if;
  if new.content ~ 'https?://'
    and not public.internal_credit_allows(new.author_id, 'post_link') then
    raise exception '信用等级不足，暂时不能发链接' using errcode = '42501';
  end if;
  return new;
end;
$function$;
revoke all on function public.credit_posts_sandbox() from public, anon, authenticated;
drop trigger if exists credit_posts_sandbox on public.posts;
create trigger credit_posts_sandbox
  before insert on public.posts
  for each row execute function public.credit_posts_sandbox();
