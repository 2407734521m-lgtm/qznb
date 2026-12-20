# 工单 #55 第 12 批（511~519）成员信用分 / 信任等级后端契约

> 后端：qznb 仓，迁移 `supabase/migrations/20261220170000_wo55_big12_credit.sql`，
> 回归 `scripts/test-credit-sql.mjs`（PGlite 编造数据，15 组全过）。
> 前端由另一任按本文档写，**不许自拟 RPC 名、参数与表名**。
> 直接抄 discourse/discourse（https://github.com/discourse/discourse，
> 2026-12-20 实查，4.8 万星）：信任等级 0~4 模型、新人沙盒、举报扣分、
> 每日回分、低于阈值自动限制、申诉通道，能原样搬就原样搬；
> Discourse 是 Ruby on Rails + Ember 栈，没法原样跑在本站 TypeScript +
> Supabase 架构上，抄不过来的部分按原样逐行移植成 SQL，只改必须适配
> 本站的地方（表名、列名、RPC 名、uuid 主键），不重新设计模型、
> 不自己发明规则。Discourse 本身没有数字信用分，分数与阈值是本站
> 适配层（见 §3），数值只进配置表、不进代码。
> 许可证：仓库根 `LICENSE.txt` 与 GitHub API 的 license 字段均为
> **GPL-2.0**（Copyright 2014-2026 Civilized Discourse Construction
> Kit, Inc.）；**清单里记的 GPL-2.0 与实查一致**。来源与许可证已记入
> `THIRD_PARTY_NOTICES.md`（含 GPL-2.0 全文）。
> 数据库类型定义（`src/lib/database.types.ts`）待前端批跑 `npm run types:gen`
> 补齐，本批不动前端文件。

## 0. 实查结论（动手前已核对生产库，不凭空猜）

| 任务里的名字 | 实际对应的表 / 函数 | 说明 |
| --- | --- | --- |
| 举报 | `reports`（`id bigint, reporter_id uuid, target_type text, target_id text, reason text, status text 默认 'pending', handled_by uuid, handle_note text, handled_at timestamptz, created_at`） | **没有举报处理 RPC**：前端直接 `insert`（走 RLS `rp_ins`，`auth.uid() = reporter_id`）；管理后台直接 `update status` 为 `'done'` / `'rejected'`（走 RLS `rp_upd`，仅 admin / super_admin）。本批**不动这两处**，513 扣分挂 `AFTER UPDATE` 触发器（pending → done 即“举报成立”） |
| 举报目标 | `target_type`：`'post'`（PostList）、`'love_wall'` / `'love_wall_comment'`（LoveWall）、`'song'`（SongWall）、`'member'`（成员页，`target_id` = 被举报人 uuid）、`'greeting'`（Greetings） | 被举报人解析：post → `posts.author_id`、comment → `comments.author_id`、greeting → `greetings.author_id`、love / love_wall → `love_wall_posts.author_id`、song → `song_posts.author_id`、member → `target_id` 本身；`album_photo` / `timeline` / `wish` / `capsule` / `love_wall_comment` 解析不到作者时直接跳过、不扣分 |
| 禁言 / 纪律处理 | `admin_private.member_moderation_actions`（`id uuid DEFAULT gen_random_uuid(), target_user_id uuid, actor_id uuid NOT NULL, action_type text, reason text, created_at, expires_at timestamptz NULL, revoked_at timestamptz NULL, revoked_by uuid NULL, revocation_reason text NULL`；**无外键**） | 处理走 RPC `admin_apply_member_moderation(p_target_user_id, p_action_type, p_reason, p_duration_hours)`：仅 super_admin（内部查 `my_role()`），`action_type` 限 `warning` / `community_mute` / `chat_mute` / `interaction_suspend`，时长只许 1 / 24 / 72 / 168 小时或 NULL（永久），直接写 `admin_audit_logs` + `notifications`。513 禁言扣分挂该表的 `AFTER INSERT` 触发器 |
| 申诉 | `member_create_appeal(p_target_type, p_target_id, p_reason)` + `admin_decide_appeal(p_id, p_approve, p_reply)`；`appeal_validate_target` 支持 `target_type='discipline'`（`target_id` 须为本人 id、须有生效中非警告纪律处理） | 通过纪律申诉时撤销全部生效中非警告处理（须 super_admin）。**518 不另建表**：自动限制行本身就是 `interaction_suspend` 纪律处理，满足申诉前置条件（回归第 9 组已断言该状态成立） |
| 成员详情 | `profiles`（有 `created_at` 入站时间、`username`、`display_name`、`avatar_path`、`role`） | 入站时间必须取 `profiles.created_at`，不能用 `member_credit.created_at`（懒建行的时间不是入站时间） |
| 角色口径 | `my_role()` | `SECURITY DEFINER + search_path ''`；admin / super_admin 未完成二级 PIN 验证的会话返回 `'member'`，管理员 RPC 走 `my_role()` 即含 PIN 门，本批不绕。`log_admin_action_id` 要求 `auth.uid()` 非空且 `my_role()` 为 admin / super_admin，service_role 调不动——本批内部函数直接插 `public.admin_audit_logs`（actor 可空），不走它 |
| 命名 | `member_credit` / `credit_events` / `credit_settings` 等 | 生产库均不存在，无冲突 |
| 现有触发器 | `posts` 有 `guard_post_moderation_columns`（BEFORE I/U）、`moderation_insert_guard`（BEFORE I）、`points_post_published`（AFTER I）；`appeals` 有 `guard_appeals`（BEFORE I/U） | `reports` 与 `member_moderation_actions` 原先无触发器，本批新增的 4 个触发器名不撞 |

## 1. 表结构（上游 `users.trust_level` + `UserHistory` 处罚记录的移植）

### 1.1 `credit_settings`（§0，分数与阈值配置表）

| 列 | 类型 | 说明 |
| --- | --- | --- |
| `key` | `text` 主键 | 配置键（见 §3） |
| `value` | `integer NOT NULL` | 配置值 |
| `note` | `text NOT NULL DEFAULT ''` | 说明 |

RLS：`cs_sel`——登录成员只读。只授 `select` 给 `authenticated`。
改数值只改配置行，不改代码；本批不提供改配置的 RPC。

### 1.2 `member_credit`（511，成员信用分 ← 上游 `users.trust_level` + `silenced` 态）

| 列 | 类型 | 上游对应 | 说明 |
| --- | --- | --- | --- |
| `profile_id` | `uuid` 主键 → `profiles(id)` `ON DELETE CASCADE` | `users.id` | 成员 |
| `score` | `integer NOT NULL DEFAULT 100`，`CHECK (score BETWEEN 0 AND 100)` | —（Discourse 无数字分，本站适配） | 当前信用分，记分核心 clamp 到 0~100 |
| `level` | `smallint NOT NULL DEFAULT 0`，`CHECK (level BETWEEN 0 AND 4)` | `users.trust_level`（0~4） | 当前信任等级（自动定级结果，见 §2） |
| `manual_level` | `smallint NULL`，`CHECK (manual_level BETWEEN 0 AND 4)` | `users.manual_locked_trust_level` | 手动锁定等级（非空时定级直接取它，见 §2）；NULL = 未锁定 |
| `last_violation_at` | `timestamptz NULL` | 近 6 个月处罚（TL3 宽恕期） | 最近一次扣分事件时间；任意负分事件（举报成立 / 禁言 / 手动负分）都更新 |
| `history` | `jsonb NOT NULL DEFAULT '[]'::jsonb` | `UserHistory` 处罚记录快照 | 最近 20 条事件快照（新事件在前，超 20 截断；LIMIT 放在聚合前） |
| `created_at` / `updated_at` | `timestamptz NOT NULL DEFAULT now()` | — | 懒建行时间 / 最后更新时间 |

RLS：`mc_sel`——本人读自己的行；`my_role()` 为 admin / super_admin（PIN 已验证）可读全部。
只授 `select` 给 `authenticated`，不授 insert / update / delete；写行只走
`SECURITY DEFINER` 函数。行是懒建的：`get_my_credit` / 记分时自动建行
（初始分取 `credit_settings.initial_score`），`get_member_credit` 读无行成员
时返回默认形状、不建行。

### 1.3 `credit_events`（512，信用分变动账本 ← 上游 `UserHistory`）

| 列 | 类型 | 上游对应 | 说明 |
| --- | --- | --- | --- |
| `id` | `bigint` 主键，identity | `user_histories.id` | |
| `profile_id` | `uuid NOT NULL` → `profiles(id)` `ON DELETE CASCADE` | `user_histories.user_id` | 被记分成员 |
| `event_type` | `text NOT NULL`，`CHECK IN ('report_upheld','mute','manual_adjust','daily_recovery')` | `UserHistory.actions`（`silence_user` 等） | 事件类型；`daily_recovery` 只由定时任务写 |
| `points` | `integer NOT NULL`，`CHECK (points <> 0)` | —（本站适配） | 有符号变动值；正数 = 加分，负数 = 扣分 |
| `ref_type` | `text NULL`，`CHECK IN ('report','moderation_action')` | — | `ref_id` 指向什么；手动调分 / 每日回分无关联对象时为 NULL |
| `ref_id` | `text NULL` | — | `reports.id` 或 `member_moderation_actions.id`（转 text 存） |
| `reason` | `text NULL` | `UserHistory.details` | 原因说明 |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | `user_histories.created_at` | |

去重：唯一部分索引 `(profile_id, event_type, ref_type, ref_id) WHERE ref_id IS NOT NULL`——
同一举报 / 同一禁言只扣一次；记分核心撞唯一索引时返回
`{applied:false, reason:'duplicate'}`，不抛错。
RLS：`ce_sel`——本人读自己的账本；admin / super_admin 可读全部。只授 `select`。

### 1.4 既有表扩展（两列，均带 `information_schema` 守卫、幂等）

| 表 | 新增列 | 用途 |
| --- | --- | --- |
| `reports` | `weight integer NOT NULL DEFAULT 1` | 举报权重（举报人等级决定，见 §3；`credit_reports_weight` 触发器在 INSERT 时填） |
| `admin_private.member_moderation_actions` | `credit_auto boolean NOT NULL DEFAULT false` | 标记本行是否为信用自动限制（`internal_credit_restrict` 插的行置 true；触发器扣分时跳过这类行，防重复扣；解除时只解除这类行） |

## 2. 等级计算（`internal_credit_level`，上游 `TrustLevel.calculate` 的移植）

上游 `lib/trust_level.rb`：`TrustLevel.calculate(user)` 先取
`manual_locked_trust_level`，再取 `max(group, previous, invitee, default)`；
`TrustLevel.levels` 为 `Enum.new(:newuser, :basic, :member, :regular, :leader, start: 0)`。

本站移植（`internal_credit_level(p_profile_id, p_score)`，纯 SQL 内部函数，
不对 `authenticated` 开放）：

1. `manual_level` 非空 → 直接取它（手动锁定优先；**4 级只走手动锁定**，
   不自动晋升——上游 leader 也是手动授予的）。
2. 入站未满 `new_user_days`（7 天，取 `profiles.created_at`）→ 0 级
   （新人沙盒：上游新用户默认信任等级 0）。
3. `score < 60`（限制阈值）→ 0 级；`< 80` → 1 级；`< 90` → 2 级。
4. `score >= 90` 且近 6 个月无 `report_upheld` / `mute` 事件 → 3 级，
   否则最高 2 级（上游 `app/models/trust_level3_requirements.rb` 的
   `FORGIVENESS_PERIOD = 6 个月`“近 6 个月无处罚”才可到 3 级；6 个月内有
   违规记录的成员即使分回 90 也只到 2 级）。

等级名：0 新手 / 1 初级 / 2 成员 / 3 活跃 / 4 领袖。

## 3. 分数与阈值（`credit_settings` 种子值；Discourse 无数字分，全是本站适配）

| key | 值 | 说明 |
| --- | --- | --- |
| `initial_score` | 100 | 新成员初始信用分 |
| `report_upheld_points` | -10 | 举报成立扣分 |
| `mute_points` | -15 | 禁言扣分 |
| `daily_recovery_points` | +2 | 每日回分加分 |
| `daily_recovery_clean_days` | 7 | 回分要求连续无违规天数 |
| `restrict_threshold` | 60 | 分数 **< 60** 自动限制互动 |
| `restore_threshold` | 70 | 分数 **>= 70** 自动解除限制（高于限制阈值，防横跳；对应上游 TL3 的 `LOW_WATER_MARK = 0.9` 回落容差思想） |
| `new_user_days` | 7 | 入站未满 7 天为新人沙盒（等级 0） |
| `report_weight_0` ~ `report_weight_4` | 1 / 2 / 3 / 5 / 8 | 举报权重按举报人等级（等级越高权重越大；上游 `SpamRule::AutoSilence` 按举报人数与垃圾分综合判定，本站先以权重记分） |

## 4. RPC 目录（全部 `SECURITY DEFINER + SET search_path TO ''`；内部函数只 revoke 不 grant）

| RPC | 参数 | 门控 | 返回 | 说明 |
| --- | --- | --- | --- | --- |
| `apply_credit_event`（513） | `p_profile_id uuid, p_event_type text, p_points integer, p_ref_type text = null, p_ref_id text = null, p_reason text = null` | 仅 super_admin（`my_role()`，含 PIN 门） | `{applied, profile_id, event_id, score, level, level_name, restricted}` 或 `{applied:false, reason:'duplicate', score, level}` | 扣分 / 调分入口：`event_type` 限 `report_upheld` / `mute` / `manual_adjust`；`points` 限 [-100, 100] 且非 0；`ref_type` 限 `report` / `moderation_action`。分数变动只写 `credit_events` 账本、不直接改 `member_credit.score`（记分核心 `internal_apply_credit_event` 先写账本、再 clamp 0~100 更新分数与等级） |
| `admin_adjust_credit`（517） | `p_profile_id uuid, p_points integer, p_reason text` | 仅 super_admin | 同上（`event_type='manual_adjust'`） | 手动调分：`reason` 8~500 字必填（太短报 22023）；写审计 `credit_manual_adjust` |
| `admin_set_credit_level`（517） | `p_profile_id uuid, p_level integer` | 仅 super_admin | `{profile_id, level, level_name, manual_level}` | 手动锁定等级：`p_level` 0~4 或 NULL（NULL = 解锁、恢复自动定级）；写审计 `credit_level_lock`。**参数是 integer 不是 smallint**（前端传普通数字即可，内部转 smallint） |
| `get_my_credit`（516） | — | 登录成员 | 见 §5 形状 | 懒建行后返回自己的完整信用形状 |
| `get_member_credit`（516） | `p_profile_id uuid` | 本人或 admin / super_admin，否则 42501；成员不存在报 22023 | 见 §5 形状 | 读某成员信用分；无行时返回默认形状、不建行 |
| `admin_list_credit`（517） | `p_limit integer = 50, p_offset integer = 0` | admin / super_admin，否则 42501；`p_limit` 1~100、`p_offset` >= 0 否则 22023 | `{total, rows, limit, offset}` | 信用分列表：按 `score ASC`（风险高到低）；`total` = `role='member'` 的成员数；每行含 `profile_id, username, display_name, avatar_path, score, level, last_violation_at, restricted`（`restricted` = 存在生效中非警告纪律处理）。无信用行的成员按初始分 100、自动定级参与排序 |
| `member_credit_allows`（519） | `p_profile_id uuid, p_scope text` | 登录成员（无角色门，纯查询） | `boolean` | 权限映射查询：`post_image` / `post_link` 需等级 >= 1；`report` 对成员恒 true；其他 scope 一律 false。**只供前端展示说明，强制执行在触发器，不靠前端** |
| `credit_daily_recovery`（514） | — | **仅 service_role**（`revoke authenticated / anon`，`grant service_role`）；Edge Function 定时调 | `{recovered, lifted, at}` | 每日回分：`score < 100` 且 `last_violation_at` 为空或 >= 7 天前，且今日无 `daily_recovery` 事件 → +2；`lifted` = 当日 `credit_auto_lift` 审计计数。库里 0 行信用记录时 `recovered=0` 是预期 |

返回形状（`get_my_credit` / `get_member_credit`）：

```jsonc
{
  "profile_id": "uuid", "username": "…", "display_name": "…", "avatar_path": "…",
  "score": 100, "level": 3, "level_name": "活跃", "manual_level": null,
  "last_violation_at": null,
  "consecutive_clean_days": 42,          // 今天 - max(上次违规日, 入站日) 的天数
  "report_weight": 5,                     // 本人举报权重（按本人等级）
  "allows": { "post_image": true, "post_link": true },
  "history": [                            // member_credit.history，最近 20 条快照
    { "event_type": "report_upheld", "points": -10, "ref_type": "report",
      "ref_id": "123", "reason": "…", "created_at": "…" }
  ],
  "recent_events": [                      // credit_events 最近 20 条
    { "id": 1, "event_type": "report_upheld", "points": -10,
      "ref_type": "report", "ref_id": "123", "reason": "…", "created_at": "…" }
  ]
}
```

错误码：未登录 42501、权限不足 42501、参数非法 22023、成员不存在 22023、
新人沙盒拦截 42501（见 §6）。

## 5. 内部函数（只 revoke，不 grant；前端不许直接调）

`internal_credit_setting`（读配置）、`internal_credit_level_name`、
`internal_credit_level`（§2）、`internal_credit_report_weight`（按等级取权重）、
`internal_credit_allows`（等级 >= 1 才能发图 / 发链接）、
`internal_credit_ensure`（懒建行）、`internal_credit_restrict`、
`internal_credit_lift`、`internal_apply_credit_event`（记分核心）、
`internal_credit_report_author`（举报目标 → 被举报人 uuid 解析）。

记分核心 `internal_apply_credit_event` 流程：ensure 懒建行 → 写账本
（唯一冲突返回 `{applied:false, reason:'duplicate'}`）→ clamp 0~100 →
重算等级、`last_violation_at`（负分事件才更新）、history（新事件在前、
截断 20 条）→ 自动限制 / 解除（包异常，失败不影响记分，下次事件再试）
→ 返回形状。

自动限制 `internal_credit_restrict`：actor = `auth.uid()`，为空（service_role
路径）返回 null 不执行——该路径只会回分、不会降分；已有生效自动限制则跳过；
插 `interaction_suspend`（`expires_at NULL` 永久、`credit_auto=true`）+
审计 `credit_auto_restrict` + 通知「全站互动限制已生效」。
自动解除 `internal_credit_lift`：只解除 `credit_auto=true` 的行
（`revoked_at` / `revoked_by` / `revocation_reason='信用分已恢复，自动解除限制'`），
审计 `credit_auto_lift` + 通知「全站互动限制已解除」，返回解除计数。
**不走 `admin_apply_member_moderation`**：该 RPC 只授 super_admin 且内部查
`my_role()`，service_role / 触发器路径调不动；自动限制是等价的直接插行
（字段与该 RPC 插的行一致），审计与通知与该 RPC 同款。

## 6. 触发器（全部 `SECURITY DEFINER`，函数不对 `authenticated` 开放；包异常、绝不拦原流程）

| 触发器 | 表 / 时机 | 行为 |
| --- | --- | --- |
| `credit_reports_weight` | `reports` BEFORE INSERT | `NEW.weight` = 举报人等级权重（按 `reporter_id` 的等级查 `credit_settings.report_weight_N`）；异常默认 1，**绝不拦举报** |
| `credit_reports_upheld` | `reports` AFTER UPDATE OF `status` WHEN `OLD.status='pending' AND NEW.status='done'` | 解析被举报人 → 扣 `report_upheld_points`（-10，`ref_type='report', ref_id=reports.id`）；解析不到作者（`album_photo` / `timeline` / `wish` / `capsule` / `love_wall_comment`）直接跳过；包异常，**绝不拦举报处理**；重复 update（done → done）不触发 |
| `credit_moderation_mute` | `admin_private.member_moderation_actions` AFTER INSERT WHEN `action_type IN ('community_mute','chat_mute','interaction_suspend') AND credit_auto IS NOT true` | 扣 `mute_points`（-15，`ref_type='moderation_action', ref_id=actions.id`）；`warning` 不扣；`credit_auto` 行不重复扣；包异常 |
| `credit_posts_sandbox` | `posts` BEFORE INSERT | 管理员 / 超管豁免（`my_role()`）；等级 0 的成员发图（`image_url` 非空）→ 42501「信用等级不足，暂时不能发图」；内容含 `http://` / `https://` → 42501「信用等级不足，暂时不能发链接」；纯文字放行。上游新人沙盒（`TrustLevel 0` 不能发图 / 发链接）的移植 |

## 7. 每日回分 Edge Function（514）

`supabase/functions/credit-daily-recovery/index.ts`（抄 `survey-closer` 模式：
`verify_jwt=true`，service_role JWT 或超管手动触发，调 `credit_daily_recovery()`）。
部署脚本仿 `~/workspace/tools/deploy-survey-closer.py`（Management API multipart，
slug=`credit-daily-recovery`）；tick 脚本 `~/workspace/tools/credit-daily-recovery-tick.py`；
每日 cron 03:05 Asia/Shanghai（待建；cron 工具建不了时在汇报里列为后续）。
Edge Function 本身不写分、不算分，只调 RPC；回分规则全在 SQL 里。

## 8. 前端接线清单（另一任按此写，不许自拟名字）

### 8.1 主站成员详情信用区（516 + 519）

- 成员详情页调 `get_member_credit(p_profile_id)`（本人看自己调 `get_my_credit()`，
  不传参）。展示：分数、等级名（0 新手 / 1 初级 / 2 成员 / 3 活跃 / 4 领袖）、
  `consecutive_clean_days`、变动明细（`recent_events`，最近 20 条；`history`
  是同一批快照，取其一即可，别两份都渲染）。
- 权限说明用 `member_credit_allows(p_profile_id, 'post_image' | 'post_link')`
  现算；发图 / 发链接的硬拦截在后端触发器（§6），前端只做提示、不靠前端拦。
- 他人信用分：任何登录成员调 `get_member_credit(他人 id)` 会报 42501——
  成员详情页只给本人看自己的完整信用区；看他人时只展示对方等级名
  （等级名是公开信息？**未定**：本批未提供读他人等级的公开 RPC，
  前端先只做本人区，他人区等后端另立项或用户定夺）。

### 8.2 后台安全防护信用分列表（517）

- 调 `admin_list_credit(p_limit, p_offset)`（默认 50 条，按分数升序）。
  展示：成员、分数、等级、`last_violation_at`、`restricted` 标志。
- 点成员看变动明细：调 `get_member_credit(p_profile_id)`（管理员可读他人）。
- 手动调分：调 `admin_adjust_credit(p_profile_id, p_points, p_reason)`，
  原因 8~500 字必填（前端先校验长度再调，报错直接展示后端 22023 文案）。
- 手动锁定等级：调 `admin_set_credit_level(p_profile_id, p_level)`，
  `p_level` 0~4 或 NULL 解锁；4 级（领袖）只走这里锁定。
- **读他人账本无现成 RPC**：后台走表直读未验 PIN 时提示先验 PIN
  （与第 11 批同款缺口）；改徽章规则无 RPC，后台只展示——本批同理，
  **改信用配置数值无 RPC**，后台只展示 `credit_settings` 的读值，
  改数值走迁移 / 直接改配置行。

## 9. 未移植项（Discourse 有、本站不做或以后再做）

- 上游 `SpamRule::AutoSilence` 的垃圾分计算（`flagged_posts` 计数、
  `spam_score`、多举报人同时达标才禁言）——本站先以举报成立扣分 +
  阈值自动限制代替，不移植垃圾分模型。
- 上游 `UserSilencer` 的系统私信通知（`silence_user` 发系统消息给被禁言
  用户）——本站用 `notifications` 表通知代替（标题「全站互动限制已生效」/
  「全站互动限制已解除」），不移植系统私信。
- 上游 `silenced_till` 默认 1000 年（无限期禁言）——本站自动限制用
  `interaction_suspend` + `expires_at NULL`（永久）等价实现，恢复时解除。
- 上游 `TrustLevel3Requirements` 的访问 / 阅读 / 回帖 / 点赞阈值
  （`min_days_visited`、`min_posts_read` 等）——本站 3 级只看分数 +
  6 个月无处罚，不移植行为阈值。
- 上游 `reviewable` 审核队列联动——本站举报处理仍走现有 `reports` 直改
  流程，不动。
- `member_moderation_allows(p_scope)` 的 community / chat / friendship
  口径本批不动；自动限制只用 `interaction_suspend` 一档，不分 community_mute
  与 chat_mute。

## 10. 回归测试（`scripts/test-credit-sql.mjs`，15 组全过）

迁移建表 / 配置种子 / 触发器 / 内部函数锁死；初始分 100、老成员 3 级、
新成员 0 级沙盒；沙盒拦截（新人发图 / 发链接 42501、纯文字放行、老成员
与超管豁免）；举报权重（3 级=5、0 级=1）；举报成立 -10 与去重、举报驳回
不扣、member 目标举报 -10；禁言 -15 / warning 不扣 / credit_auto 行不扣；
跌破 60 自动限制（行 + 审计 + 通知 + 申诉前置状态）；回 70 自动解除；
手动调分守卫（仅超管 + PIN 门 + 理由 8~500 字 + 分值非 0 + 成员存在）；
等级锁定 4 级与解锁；每日回分（service_role 可调 / authenticated 42501、
+2、同日不重复、须连续 7 天无违规）；读接口守卫与 `admin_list_credit`
排序；`member_credit_allows` 各 scope 与 RLS 直写表 42501。
顺序共享状态：bob 100 → 举报成立 90 / 等级 2（6 个月内有违规）→ 禁言 75 /
等级 1 → 回分 77；carol 100 → 举报 90 → 手动 -50 → 40 限制 → 手动 +30 →
70 解除。
