-- 工单 #55 第 11 批（积分 / 徽章 / 等级成长体系 501~510）后端。
--
-- 直接抄 qcod/laravel-gamify（https://github.com/qcod/laravel-gamify，
-- 仓库根 LICENSE.md 实查为 MIT，Copyright (c) QCode.in <saquibeweb@gmail.com>；
-- 清单里记的 GPL-3.0 是错的，以实查为准，见 THIRD_PARTY_NOTICES.md）。
-- PHP/Laravel 包无法原样跑在本站 TypeScript + Supabase 架构上，按原样逐行
-- 移植成 SQL，只改必须适配本站的地方（表名、列名、RPC 名、uuid 主键），
-- 不重新设计模型、不自己发明规则。分值与等级分段以原仓库的为准。
--
-- 逐项出处（上游 master 分支，2026-12-20 实查）：
--   * 三张表：database/migrations/create_gamify_tables.php.stub
--       reputations(id, name, point default 0, subject_id?, subject_type?,
--         payee_id?, meta?, timestamps)
--         → point_ledger（501）：name → reason（PointType 名，本批是
--         'post_published' / 'event_checkin' / 'post_liked' / 'manual'），
--         subject_type + subject_id → ref_type + ref_id（上游 morph 关联，
--         本站 'post' = posts.id、'event' = events.id），payee_id → profile_id，
--         point → points，meta 不移植（501 列清单无此列），updated_at 不移植
--         （账本行不可变）；另加 actor_id（501 列清单要求的操作人）。
--       badges(id, name, description?, icon?, level tinyInteger default 1,
--         timestamps) → badges（502）：level 原样保留（config/gamify.php
--         badge_levels：beginner=1, intermediate=2, advanced=3，默认 1），
--         updated_at 不移植。
--       user_badges(PK(user_id, badge_id), timestamps)
--         → member_badges（503）：PK(profile_id, badge_id)，unlocked_at
--         即上游 created_at，updated_at 不移植。
--   * 分值：PointType 的 $points 属性由各 PointType 子类定义（src/PointType.php
--     getPoints()）。上游仓库内已有的分值：
--       发动态 PostCreated = 20（README 正式示例 `public $points = 20`，
--       且 `$user->getPoints(); // 20`）；tests 夹具 FakeCreatePostPoint 用 10，
--       以 README 正式示例为准。
--       被点赞 / 活动签到：上游没有这两个 PointType，取仓库夹具里最小的已有
--       分值 10（FakeCreatePostPoint / FakePayeeFieldPoint 的 $points = 10）。
--       手动发分由超管指定（上游 addPoint($point = 1) / award_points 同款）。
--   * 去重：src/PointType.php reputationQuery() + HasReputations
--     isDuplicatePointAllowed()；夹具 FakeCreatePostPoint 设
--     `public $allowDuplicates = false`，同一 subject 只记一次——本批三处埋点
--     全部按 allowDuplicates=false 移植（唯一索引 + ON CONFLICT DO NOTHING）。
--     上游默认 allow_reputation_duplicate=true，但夹具的发动态示例是 false。
--   * 发分流程：HasReputations::givePoint()——qualifier() 门控 → storeReputation()
--     写账本行 → addPoint() 加余额 → 触发 ReputationChanged 事件。
--     本批移植：触发器函数内 qualifier 门控（被点赞的自赞排除即 qualifier，
--     仿 FakeWelcomeUserWithFalseQualifier）→ internal_award_points 写账本 →
--     立即跑徽章判定（即 SyncBadges 监听器，见下）。余额不另存缓存列：
--     上游另在 users 表缓存 reputation 列（add_reputation_on_user_table
--     迁移），本站按任务 501 口径只用账本求和，不另加缓存列、避免双源。
--   * 徽章判定：src/Listeners/SyncBadges.php 监听 ReputationChanged →
--     HasBadges::syncBadges()——全部徽章 qualifier($user) 过一遍，
--     `$user->badges()->sync($badgeIds)`：通过即解锁，**不通过即收回**
--     （tests/Feature/BadgeTest.php 实证：addPoint(1001) 得徽章，
--     reducePoint(10) 后徽章数为 0）。本批 internal_check_badges 即此 sync
--     的移植：每次记账后全量重算，增删都做。
--   * 徽章 qualifier：src/BadgeType.php qualifier($user) 抽象方法；种子徽章
--     原样取自上游 tests 夹具：
--       FirstContribution（tests/Fixtures/Badges/FirstContribution.php）：
--         `$user->posts()->count() == 1`，描述原文
--         'Great! This is the begining of great things.'（上游拼写 beginig 原样保留）。
--       FirstThousandPoints（tests/Fixtures/Badges/FirstThousandPoints.php）：
--         `$user->getPoints() >= 1000`，描述原文
--         'Congrats! you have reached 1000 points.'。
--     徽章名取上游默认名（BadgeType::getDefaultBadgeName()：类名转词组），
--     图标取上游默认图标（getDefaultIcon()：images/badges/<kebab 类名>.svg），
--     level 均默认 1（夹具未设 level，走 badge_default_level）。
--   * 等级：上游没有“累计积分 → 成员等级”的映射；config/gamify.php 只有
--     badge_levels（beginner=1, intermediate=2, advanced=3）——那是徽章的
--     level 分段。本批 member_level（505）按此分段移植：成员等级 = 已解锁
--     徽章的最高 level，未解锁任何徽章时为默认 1（badge_default_level），
--     level 名取配置键 beginner / intermediate / advanced。
--   * 未移植的上游能力（本批 10 项之外，以后另立项）：undoPoint /
--     Reputation::undo()（删帖撤分）、users.reputation 缓存列、meta 字段、
--     short_number() 的 1K+/1M+/1B+ 格式化（helpers.php，前端按此规则格式化
--     展示即可，无需后端函数）、ReputationChanged 的广播。
--
-- 先实查生产库再定方案（2026-12-20，全部以 pg_catalog / information_schema /
-- pg_get_functiondef / pg_policies 实查为准，不凭空猜）：
--   * 动态表是 public.posts（id bigint, author_id uuid, content, image_url,
--     created_at, deleted_at, section text 默认 'feed', moderation_status,
--     hidden_*, pinned_at, is_featured）。生产 56 行全是 section='feed'。
--     发动态没有发布 RPC：前端 PostList.tsx:460 直接
--     supabase.from('posts').insert({ author_id, content, image_url, section })，
--     走 RLS p_ins（is_member() AND author_id = auth.uid() AND
--     site_feature_enabled('posts')）。因此 506 埋点只能用 AFTER INSERT
--     触发器，不能改 RPC——且触发器里记账失败绝不能让发动态失败。
--   * 点赞表是 public.post_likes（post_id bigint, profile_id uuid），主键
--     (post_id, profile_id)，外键 posts(id) / profiles(id) 均 ON DELETE
--     CASCADE。点赞也没有 RPC：前端 PostList.tsx:528 直接
--     supabase.from('post_likes').insert({ post_id, profile_id: me })，
--     走 RLS l_ins（is_member() AND profile_id = auth.uid()）。因此 507
--     被点赞埋点同样用 AFTER INSERT 触发器，记给动态作者（payee() 指向
--     subject 的作者，仿 FakeCreatePostPoint::payee() 返回 subject->user）。
--   * 活动表是 public.events（id bigint, ...）；报名表是 public.event_regs
--     （event_id bigint, profile_id uuid, status text 默认 'registered',
--     checked_in_at timestamptz NULL）。报名走 RPC member_event_signup，
--     签到走 RPC admin_event_checkin(p_event_id, p_profile_id, p_checked)：
--     仅 status='registered' 的行可签到，p_checked=true 时
--     checked_in_at = now()，否则清 NULL；门控是 my_role() in
--     ('admin','super_admin')——my_role() 对未完成二级 PIN 验证的管理员
--     会话返回 'member'，所以签到天然含 PIN 门，本批不绕。因此 507 活动
--     签到埋点用 event_regs 的 AFTER UPDATE 触发器（OLD.checked_in_at IS
--     NULL AND NEW.checked_in_at IS NOT NULL AND status='registered'），
--     不改 admin_event_checkin 的成功判定。
--   * posts 上已有两个 BEFORE 触发器（guard_post_moderation_columns、
--     moderation_insert_guard），post_likes / event_regs 上无触发器，
--     本批触发器名不撞。
--   * profiles（id uuid, username, role text, joined boolean, ...）；
--     is_member() = profiles.joined（auth.uid()）；my_role() 是
--     SECURITY DEFINER + search_path '' 的 PIN 门控版角色。
--   * point_ledger / badges / member_badges / member_level / award_points /
--     get_my_ledger / list_badges / get_member_badges /
--     get_points_leaderboard / recheck_my_badges / internal_award_points /
--     internal_check_badges 在生产库均不存在，无命名冲突。
--   * 生产是 PostgreSQL 17.11，member_level 可用 security_invoker=false
--     视图（PG15+），以便排行榜与他人等级读到真实累计值；否则 RLS 会把
--     别人账本行过滤掉、视图里他人总分恒为 0。
--
-- 记账分值（以原仓库为准，见上；写进契约 docs/wo55-big11-points-contract.md）：
--   发动态 +20，活动签到 +10，被点赞 +10（记给作者）。自赞 0 分。
-- 去重口径（上游 allowDuplicates=false 的移植）：同一（受益人，原因，
-- 关联对象）只记一次——发动态每条动态一次；被点赞每（作者，动态，点赞人）
-- 一次，取消再点不重复记；活动签到每（成员，活动）一次，取消签到后换个
-- 管理员重签也不重复记。手动发分（reason='manual'）不带 ref 时不去重，
-- 带 ref 时同 ref 去重。
--
-- 权限与安全：
--   * 全部函数 SECURITY DEFINER + SET search_path TO ''；显式 revoke
--     public / anon，公开 RPC 只 grant execute 给 authenticated，
--     内部函数（internal_*）与触发器函数不对 authenticated 开放。
--   * 新表显式 grant select 给 authenticated，不授 insert/update/delete；
--     写账本只走 SECURITY DEFINER 函数，RLS 启用。
--   * 记账埋点只顺手记账：触发器函数内记账包在 BEGIN ... EXCEPTION WHEN
--     OTHERS THEN NULL 里，主操作（发动态 / 点赞 / 签到）的成功判定一字
--     不动，记账失败不影响主操作。
--   * 生产库不写任何测试积分或测试徽章；回归只在 PGlite 编造数据上跑
--     （scripts/test-points-sql.mjs）。
begin;

-- ---------------------------------------------------------------------------
-- 501：积分账本 point_ledger（上游 reputations 表的移植）
-- ---------------------------------------------------------------------------
create table public.point_ledger (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  points integer not null check (points <> 0),
  reason text not null check (reason in ('post_published', 'event_checkin', 'post_liked', 'manual')),
  ref_type text check (ref_type in ('post', 'event')),
  ref_id bigint,
  actor_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default pg_catalog.now()
);

comment on table public.point_ledger is 'Points ledger (item 501). Port of qcod/laravel-gamify reputations table: one row per points change (name -> reason, subject_type+subject_id -> ref_type+ref_id, payee_id -> profile_id, point -> points). Balances are always sum(points) per member, never stored (upstream also caches users.reputation; this site uses ledger sum only, per item 501). reason=manual is written only by award_points (super_admin).';
comment on column public.point_ledger.profile_id is 'Payee member who gains (or loses) the points (upstream reputations.payee_id).';
comment on column public.point_ledger.points is 'Signed delta; 0 is rejected. Positive = award, negative = deduction/correction.';
comment on column public.point_ledger.reason is 'PointType name: post_published | event_checkin | post_liked | manual (upstream reputations.name).';
comment on column public.point_ledger.ref_type is 'Subject type (upstream reputations.subject_type, morph class): post (posts.id) or event (events.id); null for manual awards without a reference.';
comment on column public.point_ledger.ref_id is 'Subject id (upstream reputations.subject_id): posts.id or events.id, depending on ref_type; null for manual awards without a reference.';
comment on column public.point_ledger.actor_id is 'Who triggered it: post author (post_published), liker (post_liked), checking-in admin (event_checkin), awarding super_admin (manual).';

-- 上游 allowDuplicates=false 的移植：同一（受益人，原因，关联对象，操作人）
-- 只记一笔，防重复触发 / 取消重做。
create unique index point_ledger_dedupe_uidx
  on public.point_ledger (profile_id, reason, ref_type, ref_id, actor_id)
  where ref_id is not null;

create index point_ledger_profile_created_idx
  on public.point_ledger (profile_id, created_at desc, id desc);

alter table public.point_ledger enable row level security;

revoke all on table public.point_ledger from public, anon;
grant select on table public.point_ledger to authenticated;

-- 本人读自己的账本；管理员（PIN 已验证，my_role() 口径）可读全部，用于后台核对。
create policy pl_sel on public.point_ledger
  for select to authenticated
  using (profile_id = auth.uid() or public.my_role() in ('admin', 'super_admin'));

-- ---------------------------------------------------------------------------
-- 502：徽章定义 badges（上游 badges 表的移植）
-- ---------------------------------------------------------------------------
create table public.badges (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  name text not null unique,
  icon text not null default '',
  description text not null default '',
  level smallint not null default 1 check (level in (1, 2, 3)),
  rule jsonb not null check (
    pg_catalog.jsonb_typeof(rule) = 'object'
    and rule ? 'kind'
    and rule ? 'min'
    and (rule ->> 'kind') in ('total_points', 'post_count', 'like_count', 'checkin_count')
    and (rule ->> 'min') ~ '^[1-9][0-9]*$'
    and (not (rule ? 'op') or (rule ->> 'op') in ('=', '>='))
  ),
  created_at timestamptz not null default pg_catalog.now()
);

comment on table public.badges is 'Badge definitions (item 502). Port of qcod/laravel-gamify badges table: name/description/icon/level copied from upstream BadgeType (level from config gamify.badge_levels: beginner=1, intermediate=2, advanced=3, default 1). rule is the qualifier($user) predicate as JSON (item 508). Badge rows are seeded by this migration from upstream test fixtures; no admin CRUD RPC in this batch.';
comment on column public.badges.icon is 'Icon path (upstream BadgeType::getDefaultIcon(): images/badges/<kebab-class-name>.svg).';
comment on column public.badges.level is 'Badge level from upstream config gamify.badge_levels: 1 beginner, 2 intermediate, 3 advanced; default 1 (badge_default_level).';
comment on column public.badges.rule is 'Unlock rule JSON: {"kind": "total_points"|"post_count"|"like_count"|"checkin_count", "op": "="|">=" (default ">="), "min": <positive int>}. Port of BadgeType::qualifier($user).';

-- 种子徽章：原样取自上游 tests 夹具（名、描述、图标、level 均按上游默认规则，
-- 描述拼写 beginig 为上游原文，原样保留）。
insert into public.badges (id, name, icon, description, level, rule) values
  ('10000000-0000-4000-8000-000000000001', 'First Contribution', 'images/badges/first-contribution.svg', 'Great! This is the begining of great things.', 1, '{"kind": "post_count", "op": "=", "min": 1}'::jsonb),
  ('10000000-0000-4000-8000-000000000002', 'First Thousand Points', 'images/badges/first-thousand-points.svg', 'Congrats! you have reached 1000 points.', 1, '{"kind": "total_points", "op": ">=", "min": 1000}'::jsonb)
on conflict (name) do nothing;

alter table public.badges enable row level security;

revoke all on table public.badges from public, anon;
grant select on table public.badges to authenticated;

-- 徽章定义公开：登录成员都可读（用于徽章墙展示）。
create policy b_sel on public.badges
  for select to authenticated
  using (true);

-- ---------------------------------------------------------------------------
-- 503：成员徽章 member_badges（上游 user_badges 表的移植）
-- ---------------------------------------------------------------------------
create table public.member_badges (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  badge_id uuid not null references public.badges(id) on delete cascade,
  unlocked_at timestamptz not null default pg_catalog.now(),
  primary key (profile_id, badge_id)
);

comment on table public.member_badges is 'Unlocked badges (item 503). Port of qcod/laravel-gamify user_badges table: one row per (member, badge); unlocked_at is upstream created_at. Written only by internal_check_badges (the SyncBadges listener port).';
comment on column public.member_badges.unlocked_at is 'When the badge was unlocked (upstream user_badges.created_at).';

create index member_badges_badge_idx on public.member_badges (badge_id);

alter table public.member_badges enable row level security;

revoke all on table public.member_badges from public, anon;
grant select on table public.member_badges to authenticated;

-- 徽章是公开成就：登录成员可读任何人的解锁记录（用于个人页徽章展示）。
create policy mb_sel on public.member_badges
  for select to authenticated
  using (true);

-- ---------------------------------------------------------------------------
-- 内部记账 + 徽章同步（不对 authenticated 开放执行权限）
-- internal_check_badges 是上游 SyncBadges 监听器 + HasBadges::syncBadges()
-- 的移植：每次积分变动后把全部徽章 qualifier($user) 跑一遍，
-- `$user->badges()->sync($badgeIds)`——通过即解锁，不通过即收回。
-- ---------------------------------------------------------------------------
create or replace function public.internal_check_badges(p_profile_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  r record;
  v_value bigint;
  v_ok boolean;
  v_new jsonb := '[]'::jsonb;
  v_removed jsonb := '[]'::jsonb;
begin
  for r in
    select b.id, b.name, b.rule
    from public.badges b
    order by b.created_at, b.name
  loop
    -- 单个徽章判定失败不影响其他徽章，也不影响账本写入。
    begin
      v_value := 0;
      if r.rule ->> 'kind' = 'total_points' then
        select coalesce(pg_catalog.sum(l.points), 0)
          into v_value
          from public.point_ledger l where l.profile_id = p_profile_id;
      elsif r.rule ->> 'kind' = 'post_count' then
        select pg_catalog.count(*)
          into v_value
          from public.posts p
          where p.author_id = p_profile_id and p.deleted_at is null;
      elsif r.rule ->> 'kind' = 'like_count' then
        select pg_catalog.count(*)
          into v_value
          from public.post_likes l
          join public.posts po on po.id = l.post_id
          where po.author_id = p_profile_id and po.deleted_at is null;
      elsif r.rule ->> 'kind' = 'checkin_count' then
        select pg_catalog.count(*)
          into v_value
          from public.event_regs er
          where er.profile_id = p_profile_id and er.checked_in_at is not null;
      else
        v_value := null;
      end if;

      if v_value is null then
        v_ok := false;
      elsif coalesce(r.rule ->> 'op', '>=') = '=' then
        v_ok := v_value = (r.rule ->> 'min')::int;
      else
        v_ok := v_value >= (r.rule ->> 'min')::int;
      end if;

      if v_ok then
        insert into public.member_badges (profile_id, badge_id)
        values (p_profile_id, r.id)
        on conflict (profile_id, badge_id) do nothing;
        if found then
          v_new := v_new || pg_catalog.jsonb_build_object('badge_id', r.id, 'name', r.name);
        end if;
      else
        -- 上游 sync() 语义：qualifier 不通过即收回徽章。
        delete from public.member_badges
        where profile_id = p_profile_id and badge_id = r.id;
        if found then
          v_removed := v_removed || pg_catalog.jsonb_build_object('badge_id', r.id, 'name', r.name);
        end if;
      end if;
    exception when others then
      null;
    end;
  end loop;
  return pg_catalog.jsonb_build_object(
    'profile_id', p_profile_id,
    'newly_unlocked', v_new,
    'newly_removed', v_removed
  );
end;
$function$;

revoke all on function public.internal_check_badges(uuid) from public, anon, authenticated;

create or replace function public.internal_award_points(
  p_profile_id uuid,
  p_points integer,
  p_reason text,
  p_ref_type text,
  p_ref_id bigint,
  p_actor_id uuid,
  p_dedupe_scope text default 'actor'
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_n bigint := 0;
  v_total bigint := 0;
  v_badges jsonb;
begin
  if p_points = 0 then
    raise exception 'invalid points';
  end if;
  if p_reason not in ('post_published', 'event_checkin', 'post_liked', 'manual') then
    raise exception 'invalid reason';
  end if;
  if p_ref_type is not null and p_ref_type not in ('post', 'event') then
    raise exception 'invalid ref_type';
  end if;
  if not exists (select 1 from public.profiles where id = p_profile_id) then
    raise exception 'member not found';
  end if;

  -- 'ref' 去重：同一（受益人，原因，关联对象）只记一次，不论操作人是谁
  -- （活动签到：取消签到后换个管理员重签也不重复记）。
  if p_dedupe_scope = 'ref' and p_ref_id is not null then
    if exists (
      select 1 from public.point_ledger
      where profile_id = p_profile_id
        and reason = p_reason
        and ref_type = p_ref_type
        and ref_id = p_ref_id
    ) then
      return pg_catalog.jsonb_build_object('awarded', false, 'profile_id', p_profile_id, 'reason', 'duplicate');
    end if;
  end if;

  -- 'actor' 去重靠唯一索引：同一（受益人，原因，关联对象，操作人）只记一笔
  -- （上游 allowDuplicates=false 的移植）。
  insert into public.point_ledger (profile_id, points, reason, ref_type, ref_id, actor_id)
  values (p_profile_id, p_points, p_reason, p_ref_type, p_ref_id, p_actor_id)
  on conflict (profile_id, reason, ref_type, ref_id, actor_id) where ref_id is not null do nothing;

  get diagnostics v_n = row_count;
  if v_n = 0 then
    return pg_catalog.jsonb_build_object('awarded', false, 'profile_id', p_profile_id, 'reason', 'duplicate');
  end if;

  select coalesce(pg_catalog.sum(points), 0)
    into v_total
    from public.point_ledger where profile_id = p_profile_id;

  -- 徽章同步（上游 ReputationChanged → SyncBadges）：失败绝不能回滚账本写入。
  begin
    v_badges := public.internal_check_badges(p_profile_id);
  exception when others then
    v_badges := pg_catalog.jsonb_build_object('newly_unlocked', '[]'::jsonb, 'newly_removed', '[]'::jsonb);
  end;

  return pg_catalog.jsonb_build_object(
    'awarded', true,
    'profile_id', p_profile_id,
    'points', p_points,
    'reason', p_reason,
    'total_points', v_total,
    'newly_unlocked', v_badges -> 'newly_unlocked',
    'newly_removed', v_badges -> 'newly_removed'
  );
end;
$function$;

revoke all on function public.internal_award_points(uuid, integer, text, text, bigint, uuid, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 504：手动发分 RPC award_points（只许超管；my_role() 含二级 PIN 门）
-- 上游对应用法：$user->addPoint($point) / reducePoint($point)。
-- ---------------------------------------------------------------------------
create or replace function public.award_points(
  p_profile_id uuid,
  p_points integer,
  p_ref_type text default null,
  p_ref_id bigint default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null then
    raise exception 'not authenticated';
  end if;
  if public.my_role() <> 'super_admin' then
    raise exception 'forbidden';
  end if;
  if p_points = 0 or p_points < -10000 or p_points > 10000 then
    raise exception 'invalid points';
  end if;
  if p_ref_type is not null and p_ref_type not in ('post', 'event') then
    raise exception 'invalid ref_type';
  end if;
  if not exists (select 1 from public.profiles where id = p_profile_id) then
    raise exception 'member not found';
  end if;
  return public.internal_award_points(p_profile_id, p_points, 'manual', p_ref_type, p_ref_id, v_actor, 'actor');
end;
$function$;

revoke all on function public.award_points(uuid, integer, text, bigint) from public, anon;
grant execute on function public.award_points(uuid, integer, text, bigint) to authenticated;

-- ---------------------------------------------------------------------------
-- 505：等级视图 member_level
-- 上游没有“累计积分 → 成员等级”的映射；config/gamify.php 只有 badge_levels
-- （beginner=1, intermediate=2, advanced=3）——那是徽章的 level 分段。
-- 本视图按此分段移植：成员等级 = 已解锁徽章的最高 level，未解锁任何徽章时
-- 为默认 1（badge_default_level）；level 名取配置键。
-- ---------------------------------------------------------------------------
create or replace view public.member_level
with (security_invoker = false)
as
select
  p.id as profile_id,
  coalesce(pg_catalog.sum(l.points), 0)::bigint as total_points,
  coalesce(pg_catalog.max(b.level), 1)::smallint as level,
  case coalesce(pg_catalog.max(b.level), 1)
    when 1 then 'beginner'
    when 2 then 'intermediate'
    when 3 then 'advanced'
  end as level_name
from public.profiles p
left join public.point_ledger l on l.profile_id = p.id
left join public.member_badges mb on mb.profile_id = p.id
left join public.badges b on b.id = mb.badge_id
group by p.id;

comment on view public.member_level is 'Member level (item 505). Port of upstream config gamify.badge_levels (beginner=1, intermediate=2, advanced=3, default 1): level is the highest level among the member unlocked badges, default 1 when none unlocked. total_points is the ledger sum. security_invoker=false so the view reports true totals for every member (RLS on point_ledger would otherwise zero out other members).';

revoke all on table public.member_level from public, anon;
grant select on table public.member_level to authenticated;

-- ---------------------------------------------------------------------------
-- 506：记账埋点——发动态（posts AFTER INSERT 触发器）
-- 上游 PostCreated PointType：$points = 20（README 正式示例），
-- payee() 返回 subject->user（动态作者），allowDuplicates=false。
-- ---------------------------------------------------------------------------
create or replace function public.points_on_post_insert()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  begin
    perform public.internal_award_points(NEW.author_id, 20, 'post_published', 'post', NEW.id, NEW.author_id, 'actor');
  exception when others then
    null;
  end;
  return NEW;
end;
$function$;

revoke all on function public.points_on_post_insert() from public, anon, authenticated;

create trigger points_post_published
  after insert on public.posts
  for each row execute function public.points_on_post_insert();

-- ---------------------------------------------------------------------------
-- 507：记账埋点——活动签到（event_regs AFTER UPDATE 触发器）
-- 上游没有签到 PointType；分值取仓库夹具里最小的已有分值 10
-- （FakeCreatePostPoint / FakePayeeFieldPoint 的 $points = 10）。
-- ---------------------------------------------------------------------------
create or replace function public.points_on_event_checkin()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if OLD.checked_in_at is null
     and NEW.checked_in_at is not null
     and NEW.status = 'registered' then
    begin
      perform public.internal_award_points(NEW.profile_id, 10, 'event_checkin', 'event', NEW.event_id, auth.uid(), 'ref');
    exception when others then
      null;
    end;
  end if;
  return NEW;
end;
$function$;

revoke all on function public.points_on_event_checkin() from public, anon, authenticated;

create trigger points_event_checkin
  after update on public.event_regs
  for each row execute function public.points_on_event_checkin();

-- ---------------------------------------------------------------------------
-- 507：记账埋点——被点赞（post_likes AFTER INSERT 触发器，记给作者）
-- 上游没有点赞 PointType；分值取仓库夹具里最小的已有分值 10。
-- payee() 为动态作者（仿 FakeCreatePostPoint::payee() 返回 subject->user）；
-- 自赞不记账即 PointType::qualifier() 门控（仿
-- FakeWelcomeUserWithFalseQualifier：qualifier() 返回 false 则不发分）。
-- ---------------------------------------------------------------------------
create or replace function public.points_on_post_liked()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_author uuid;
begin
  select author_id into v_author from public.posts where id = NEW.post_id;
  if v_author is null or v_author = NEW.profile_id then
    -- 动态已删（正常走外键 CASCADE 不会到这里）或自赞：qualifier 不通过，不记账。
    return NEW;
  end if;
  begin
    perform public.internal_award_points(v_author, 10, 'post_liked', 'post', NEW.post_id, NEW.profile_id, 'actor');
  exception when others then
    null;
  end;
  return NEW;
end;
$function$;

revoke all on function public.points_on_post_liked() from public, anon, authenticated;

create trigger points_post_liked
  after insert on public.post_likes
  for each row execute function public.points_on_post_liked();

-- ---------------------------------------------------------------------------
-- 508：手动重算徽章（积分变动时同步由 internal_award_points 内跑；
-- 本 RPC 供成员对自己补算，例如迁移后首次打开徽章页）
-- ---------------------------------------------------------------------------
create or replace function public.recheck_my_badges()
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;
  return public.internal_check_badges(v_uid);
end;
$function$;

revoke all on function public.recheck_my_badges() from public, anon;
grant execute on function public.recheck_my_badges() to authenticated;

-- ---------------------------------------------------------------------------
-- 509 / 510：读接口
-- 上游对应用法：getPoints() 取总分（helpers.php short_number() 格式化 1K+，
-- 前端按此规则展示）、$user->reputations 取账本历史、$user->badges 取徽章、
-- 排行榜无上游对应物，按累计积分倒序。
-- ---------------------------------------------------------------------------
create or replace function public.get_my_ledger(p_limit integer default 20, p_offset integer default 0)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_total bigint;
  v_rows jsonb;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;
  if p_limit < 1 or p_limit > 100 or p_offset < 0 then
    raise exception 'invalid limit';
  end if;
  select coalesce(pg_catalog.sum(points), 0)
    into v_total
    from public.point_ledger where profile_id = v_uid;
  select coalesce(pg_catalog.jsonb_agg(t), '[]'::jsonb)
    into v_rows
    from (
      select id, points, reason, ref_type, ref_id, actor_id, created_at
      from public.point_ledger
      where profile_id = v_uid
      order by created_at desc, id desc
      limit p_limit offset p_offset
    ) t;
  return pg_catalog.jsonb_build_object(
    'profile_id', v_uid,
    'total_points', v_total,
    'rows', v_rows
  );
end;
$function$;

revoke all on function public.get_my_ledger(integer, integer) from public, anon;
grant execute on function public.get_my_ledger(integer, integer) to authenticated;

create or replace function public.list_badges()
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_rows jsonb;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;
  select coalesce(pg_catalog.jsonb_agg(t), '[]'::jsonb)
    into v_rows
    from (
      select b.id, b.name, b.icon, b.description, b.level, b.rule,
        (mb.badge_id is not null) as unlocked,
        mb.unlocked_at
      from public.badges b
      left join public.member_badges mb
        on mb.badge_id = b.id and mb.profile_id = v_uid
      order by b.created_at, b.name
    ) t;
  return pg_catalog.jsonb_build_object('badges', v_rows);
end;
$function$;

revoke all on function public.list_badges() from public, anon;
grant execute on function public.list_badges() to authenticated;

create or replace function public.get_member_badges(p_profile_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_rows jsonb;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  if not exists (select 1 from public.profiles where id = p_profile_id) then
    raise exception 'member not found';
  end if;
  select coalesce(pg_catalog.jsonb_agg(t), '[]'::jsonb)
    into v_rows
    from (
      select b.id, b.name, b.icon, b.description, b.level, mb.unlocked_at
      from public.member_badges mb
      join public.badges b on b.id = mb.badge_id
      where mb.profile_id = p_profile_id
      order by mb.unlocked_at, b.name
    ) t;
  return pg_catalog.jsonb_build_object('profile_id', p_profile_id, 'badges', v_rows);
end;
$function$;

revoke all on function public.get_member_badges(uuid) from public, anon;
grant execute on function public.get_member_badges(uuid) to authenticated;

create or replace function public.get_points_leaderboard(p_limit integer default 20)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_rows jsonb;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  if p_limit < 1 or p_limit > 100 then
    raise exception 'invalid limit';
  end if;
  select coalesce(pg_catalog.jsonb_agg(t), '[]'::jsonb)
    into v_rows
    from (
      select
        row_number() over (order by s.total_points desc, s.profile_id) as rank,
        s.profile_id,
        p.username,
        p.display_name,
        p.avatar_path,
        s.total_points,
        ml.level,
        ml.level_name
      from (
        select l.profile_id, pg_catalog.sum(l.points)::bigint as total_points
        from public.point_ledger l
        group by l.profile_id
        having pg_catalog.sum(l.points) > 0
        order by pg_catalog.sum(l.points) desc
        limit p_limit
      ) s
      join public.profiles p on p.id = s.profile_id
      join public.member_level ml on ml.profile_id = s.profile_id
      order by s.total_points desc, s.profile_id
    ) t;
  return pg_catalog.jsonb_build_object('leaderboard', v_rows);
end;
$function$;

revoke all on function public.get_points_leaderboard(integer) from public, anon;
grant execute on function public.get_points_leaderboard(integer) to authenticated;

commit;
