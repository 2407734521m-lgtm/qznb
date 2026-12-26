# 工单 #55 第 17 批后端契约：工单 SLA 与自动升级（574~581）

## §0 来源与口径

- 来源：FreeScout（freescout-help-desk/freescout，**AGPL-3.0**，2026-12-26
  GitHub API 实查：spdx_id `AGPL-3.0`，4744 星，默认分支 `dist`；拼写
  `freescout-helpdesk/freescout` 为 404）。直接抄它的 SLA 模型，只改适配
  本站的部分；见 THIRD_PARTY_NOTICES.md。
- FreeScout 的 SLA 模型（本批移植的全部内容）：工单按类型 / 优先级配时限
  （首次响应时限、解决时限）；快超时先提醒、超时后升级（升优先级）；
  SLA 达成率进统计。FreeScout 是 PHP 栈，没法原样跑在本站 Supabase
  架构上，按原样逐行移植成 SQL + Edge Function，只改必须适配本站的地方
  （表名、列名、RPC 名、uuid 主键、事件集合、Postgres 触发器/定时巡查
  代替 FreeScout 的应用层 SLA 检查），不重新设计模型、不自己发明规则。
- 适用范围（用户 2026-12-26 09:04 确认）：SLA 只针对网站后台
  「给栀的工单」（`public.zhi_work_orders`），时限、提醒、升级都只针对
  这些工单。SLA 只管提醒与升级，不自动改工单内容、不自动结单；超时升级
  只改工单 `priority` 字段。

## §0.1 实查结论（动手前已核对生产库，不凭空猜）

| 任务里的名字 | 实际对应的表 / 函数 | 说明 |
| --- | --- | --- |
| 工单表 | `zhi_work_orders`（`id / created_by / title / content / source / code_verified / status / admin_reply / created_at / confirmed_at / confirmed_by / handled_at / updated_at`） | **无 type / priority 列**（2026-12-26 实查）。本批加 `priority` 列（`normal` / `urgent`，默认 `normal`）；`order_type` 只在规则表里存（恒 `'zhi_work_order'`），不给工单表加类型列 |
| 工单状态 | `status`：`awaiting_confirm` / `confirmed` / `in_progress` / `done` / `cancelled` | 生产 55 行：54 `done`、1 `cancelled`，当前 0 行未处理。首次响应 = 首次管理员动作（`confirmed_at` 非空或 `admin_reply` 非空）；解决 = `status='done'`（`handled_at` 为解决时间） |
| 站内信插行 | `notifications`（`id bigint, profile_id uuid, type text 默认 'comment', title/body/link text, is_read bool 默认 false, created_at`） | 与第 13 批同款：`admin_send_notification_campaign` 直接 insert `(profile_id, type='notice', title, body, link)`，标题 1~120 字、正文 1~2000 字、link 须以 `'/'` 开头且不以 `'//'` 开头。本批 SLA 提醒/升级通知同款插行（type 为 `sla_reminder` / `sla_escalation`，link 为 `'/admin/zhiOrders'`） |
| 邮件收件人 | `profile_emails`（`profile_id uuid` 主键，`email text`），一人一行 | 升级邮件读它；无行即无邮箱，记 skipped、不记失败 |
| 邮件通道 | `email-dispatch` Edge Function（内部调用，apikey = service key；类别/来源白名单制；`event_key` 幂等 + claim 防并发重发） | 本批只在白名单里加类别 `sla_notice` 与来源 `sla-patrol`，其余一字未动；改完重部署（v18）。升级邮件的 `eventKey` 为 `sla-escalation:<order_id>:<kind>:<admin_id>`（每单每种超时每人恰好一封，重发返回 duplicate） |
| 角色口径 | `my_role()` | `SECURITY DEFINER + search_path ''`；admin / super_admin 未完成二级 PIN 验证的会话返回 `'member'`，管理员 RPC 走 `my_role()` 即含 PIN 门，本批不绕。`log_admin_action_id` 要求 `auth.uid()` 非空且 `my_role()` 为 admin / super_admin，service_role 调不动——本批内部审计直接插 `public.admin_audit_logs`（actor 可空），不走它 |
| 统计口径 | `admin_analytics_overview` | 只复用口径约定，不直接调它（它返回全站活动序列，不是工单统计）：已解决 = `status='done'`；处理时长 = `handled_at - created_at`（秒，`handled_at` 为空时回落 `updated_at`）；达成 = 在解决时限内解决；窗口为全部历史（统计卡无窗口控件） |
| 命名 | `work_order_slas` / `work_order_sla_events` / 7 个 RPC / `sla_patrol` | 生产库均不存在，无冲突；`my_role`、`admin_analytics_overview`、`update_zhi_work_order` 已存在。生产最新登记迁移 `20261226080000_wo55_big14_webhook`；生产是 PostgreSQL 17.11 |

## §1 表结构（FreeScout SLA policy 的移植）

### 1.1 `work_order_slas`（574，规则表 ← 上游 SLA policy）

| 列 | 类型 | 上游对应 | 说明 |
| --- | --- | --- | --- |
| `id` | `bigint` 主键，identity | policy id | |
| `order_type` | `text NOT NULL DEFAULT 'zhi_work_order'`，1~64 字 | policy 适用的工单类型 | 今天只有 `'zhi_work_order'` 一种；以后有新类型只加种子行，不改代码 |
| `priority` | `text NOT NULL`，`CHECK IN ('normal','urgent')` | policy 适用的优先级 | 规则键即 `(order_type, priority)`，唯一 |
| `first_response_minutes` | `integer NOT NULL`，`CHECK 1~43200` | 首次响应时限（分） | |
| `resolve_minutes` | `integer NOT NULL`，`CHECK 1~43200` | 解决时限（分） | |
| `created_at` / `updated_at` | `timestamptz NOT NULL DEFAULT now()` | | |

种子行：`('zhi_work_order','normal',1440,1440)`（普通 24 小时）、
`('zhi_work_order','urgent',240,240)`（紧急 4 小时）。
RLS：`wsla_sel`——admin / super_admin（PIN 已验证）可读。只授 `select`
给 `authenticated`；写行只走 `SECURITY DEFINER` 的 upsert / delete RPC。

### 1.2 `work_order_sla_events`（575，事件表 ← 上游 SLA breach log）

| 列 | 类型 | 说明 |
| --- | --- | --- |
| `id` | `bigint` 主键，identity | |
| `order_id` | `bigint NOT NULL` → `zhi_work_orders(id)` `ON DELETE CASCADE` | |
| `event_type` | `text NOT NULL`，`CHECK IN ('reminder','escalation')` | `reminder` 快超时提醒 / `escalation` 超时升级 |
| `deadline_kind` | `text NOT NULL`，`CHECK IN ('first_response','resolve')` | 这条事件针对哪个时限 |
| `detail` | `text NULL` | 人读的说明（如“首次响应剩余不足 6 小时”“首次响应超时，已升级为紧急”） |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | |

唯一：`(order_id, deadline_kind, event_type)`——每单每种时限每种事件
只记一次，巡查重跑靠 `ON CONFLICT DO NOTHING` 幂等。
索引：`(order_id, created_at DESC)`。
RLS：`wsle_sel`——admin / super_admin（PIN 已验证）可读。只授 `select`；
写行只走巡查函数（service_role），不给任何角色 insert/update 授权。

**`timeout` 不是一条存储的事件类型**：超时状态由状态 RPC
（§3.4）的 `is_overdue` / `overdue_kind` 实时算出，不另存一行；
升级事件本身就是在超时那一刻记的。后台 `slaEventTypeLabel` 里的
`timeout` 标签因此用不上，无害。

### 1.3 `zhi_work_orders.priority`（576 升级要改的字段）

- 新增列 `priority text NOT NULL DEFAULT 'normal'`，
  `CHECK IN ('normal','urgent')`。既有行全部回填 `'normal'`。
- 超时升级只改这一列（`normal` → `urgent`）；不改工单内容、不改状态、
  不自动结单。`updated_at` 随行更新由既有 touch 触发器维护。

## §2 时限语义（定死，改数值只改种子行 / 配置，不改代码）

- 适用规则：`(order_type='zhi_work_order', priority=<工单当前 priority>)`
  的那一行；没有对应规则时两个时限均为 null（无 SLA，不提醒、不升级）。
- 首次响应截止 = `created_at + first_response_minutes`；已响应 =
  `confirmed_at IS NOT NULL OR admin_reply IS NOT NULL`。
- 解决截止 = `created_at + resolve_minutes`；已解决 =
  `status='done'`（解决时间取 `handled_at`，为空时回落 `updated_at`）。
- 提醒阈值：剩余时间在 `(0, 时限的 25%]`（即已走完 75% 但未超时）时发提
  醒，每单每种时限只提醒一次。普通 24 小时规则即截止前 6 小时提醒；紧急
  4 小时规则即截止前 1 小时提醒。**截止一过只走升级，不再补提醒**
  （2026-12-26 端到端实测修：旧条件只有 `now >= deadline - 25%`、缺
  上限，超时单会同时拿 reminder + escalation；补丁迁移
  `20261226110000_wo55_big17_sla_fix1` 加 `now < deadline`）。
- 升级：截止时间一过、且对应事项仍未完成时升级，每单每种时限只升级一次。
- 巡查每轮内，一单的两个时限按轮次开始时的快照算（同一轮内 priority
  翻转不改变本轮已算出的截止时间）；priority 一轮内最多翻转一次。
- 巡查只看未处理工单（`status IN ('awaiting_confirm','confirmed','in_progress')`）。

## §3 RPC 与内部函数（全部 `SECURITY DEFINER + SET search_path TO ''`）

### 3.0 内部函数（不对外 grant，只供 RPC / 巡查调）

- `internal_work_order_sla_status()` returns table——全量工单的 SLA
  状态快照（同一 `now()` 下算出）：`order_id / status / priority /
  first_response_minutes / resolve_minutes / first_response_deadline /
  resolve_deadline / responded / resolved_at / remaining_first_response_seconds /
  remaining_resolve_seconds / is_overdue / overdue_kind / escalations_count /
  last_escalation_at`。`remaining_*` 为秒（负数表示已超时，绝对值为超时
  时长）；已响应 / 已解决 / 无规则时对应项为 null。`overdue_kind`：
  未响应且过首次响应截止为 `'first_response'`，否则未解决且过解决截止
  为 `'resolve'`，否则 null。

### 3.1 `sla_patrol()`（576，巡查本体，仅 service_role）

- 门控：`auth.jwt() ->> 'role' = 'service_role'`，否则 42501。
- 逐单（§2 的快照）：
  1. 提醒：未响应且 `first_response_deadline - 25% <= now < first_response_deadline`
     且无 `(order,'first_response','reminder')` 事件 → 记事件；未解决且
     `resolve_deadline - 25% <= now < resolve_deadline` 且无 `(order,'resolve','reminder')`
     事件 → 记事件。
  2. 升级：未响应且 `now > first_response_deadline` 且无
     `(order,'first_response','escalation')` 事件 → 记事件；未解决且
     `now > resolve_deadline` 且无 `(order,'resolve','escalation')`
     事件 → 记事件；本轮有升级的单把 `priority` 置 `'urgent'`。
  3. 通知：本轮新提醒的单，给全部 super_admin 各插一行 `notifications`
    （`type='sla_reminder'`）；本轮新升级的单，给全部 super_admin 各插
     一行（`type='sla_escalation'`）。标题 1~120 字、正文 1~2000 字、
     link `'\/admin\/zhiOrders'`。通知只在事件真实新插时才发，巡查重跑
     不重复发。
- 返回 `{reminders, escalations, reminded: [{order_id, title, kinds}],
  escalated: [{order_id, title, kinds}], notified, at}`。`kinds` 为
  `['first_response']` / `['resolve']` / 两者。

### 3.2 规则读写（574 / 578）

| RPC | 参数 | 门控 / 返回 |
| --- | --- | --- |
| `admin_list_work_order_slas` | — | admin / super_admin；返回规则数组（按 order_type、priority 排序），行含 `id / order_type / priority / first_response_minutes / resolve_minutes / created_at / updated_at` |
| `admin_upsert_work_order_sla` | `p_id bigint default null, p_order_type text, p_priority text, p_first_response_minutes integer, p_resolve_minutes integer` | **仅 super_admin**；`p_id` 为空时新建（同键已存在则改那行），非空时改指定行；校验：order_type 1~64 字、priority ∈ normal/urgent、两时限 1~43200 分；写审计 `work_order_sla_upserted`；返回改后行 |
| `admin_delete_work_order_sla` | `p_id bigint` | **仅 super_admin**；不存在报 `sla rule not found`；写审计 `work_order_sla_deleted`；返回 `{deleted: true}` |

### 3.3 状态 / 超时 / 事件 / 统计（577 / 579 / 580）

| RPC | 参数 | 门控 / 返回 |
| --- | --- | --- |
| `admin_list_work_order_sla_status` | `p_order_ids bigint[]` | admin / super_admin；空数组返回 `[]`；行含 `order_id / status / is_overdue / overdue_kind / remaining_first_response_seconds / remaining_resolve_seconds / first_response_deadline / resolve_deadline / escalations_count / last_escalation_at`（与后台 `WorkOrderSlaStatus` 接口同名；另附 `priority / responded / resolved_at / first_response_minutes / resolve_minutes` 供排错） |
| `admin_list_work_order_sla_overdue` | `p_limit integer default 50` | admin / super_admin；limit 1~100；只返未处理且已超时的单，按超时时长倒序；返回 `{total, rows}`，行与状态 RPC 同形 |
| `admin_list_work_order_sla_events` | `p_order_id bigint, p_limit integer default 20, p_offset integer default 0` | admin / super_admin；limit 1~100、offset ≥0；返回 `{total, rows}`，行含 `id / order_id / event_type / deadline_kind / detail / created_at` |
| `admin_list_work_order_sla_stats` | — | admin / super_admin；返回 `{by_type, total_orders, resolved_orders, avg_resolve_seconds, achievement_rate}`；`by_type` 每行 `{order_type, total_orders, resolved_orders, avg_resolve_seconds, achievement_rate}`。`achievement_rate` = 已解决单里在解决时限内解决的占比（解决时限按工单当前 priority 的规则算）；无已解决单时为 null。`avg_resolve_seconds` 为已解决单 `handled_at - created_at` 的平均秒数 |

## §4 Edge Function（`supabase/functions/sla-patrol/index.ts`，576）

- 部署：HTTP 201，ACTIVE v2，`verify_jwt=true`；v2 加 `email_errors[]`
  诊断与邮件腿 Bearer 头；ping tick 实测 HTTP 200。
- 身份（二选一，与 `credit-daily-recovery` 同款）：内部调用（apikey =
  service key 或 Bearer service_role JWT）或超管手动触发（Bearer 用户
  JWT + `my_role()` 为 super_admin）。
- 动作：`run`（默认）、`ping`（只验身份 + 读规则数/未处理单数，不发
  任何提醒、升级、通知、邮件）。
- `run`：
  1. 调 `sla_patrol()`（service_role 直连）拿汇总。
  2. 邮件腿（581 的邮件部分）：汇总里本轮新升级的每单每种超时，给每位
     super_admin 各发一封邮件（读 `profile_emails` 取地址；无邮箱记
     skipped）。调 `email-dispatch`（`category='sla_notice'`、
     `source='sla-patrol'`、`eventKey='sla-escalation:<order_id>:<kind>:<admin_id>'`、
     `recipientUserId=<admin_id>`、`referenceId=<order_id>`；`duplicate:
     true` 计为已发，不计失败）。主题 `工单 SLA 超时升级：#<id>`。
  3. 返回 `{reminders, escalations, notified, emails_sent, emails_failed,
     emails_skipped, at}`。巡查本身幂等（事件唯一键 + 通知只跟新事件），
     重发 POST 安全。
- `email-dispatch` 改动：白名单只加类别 `sla_notice` 与来源
  `sla-patrol`，其余一字未动；已重部署 v19（ACTIVE，`verify_jwt=false`）。**网关 `verify_jwt` 必须为
  `false`**（函数本体按 `apikey == service key` 鉴权，注释写明网关 JWT
  检查应关闭；v17/v18 部署脚本误带 `verify_jwt=true`，网关先拦
  apikey-only 的内部调用、返回 401 `Missing authorization header`，致使
  2026-12-26 端到端 4 封升级邮件全失败、email_delivery_logs 无行；已用
  `deploy-email-dispatch-nojwt.py` 重部署改回 `false`，见 §6 实测记录。
  注意：函数内 `SUPABASE_SERVICE_ROLE_KEY` 是轮换后的新格式密钥，与
  Management API 列出的旧版 service_role JWT 不是同一个串——外部调用
  方拿旧 JWT 当 apikey 会在函数内 401，只有同项目 Edge Function 用自
  身 env 密钥才能通过；因此 sla-patrol 等内部调用一律只传 apikey，不传
  Bearer。**此问题同样影响第 13 批 dispatch-notification 的邮件腿
  （同款 apikey-only 调用，之前从未端到端验过邮件送达）。**
- 排空 cron：`sla-patrol-tick.py`（抄 `emit-webhook-tick.py` 的模式：
  Management API 取 legacy service_role JWT + curl 子进程 POST，密钥只
  放进程内存、不进 argv、不落盘）每 5 分钟调一次 `{"action": "run"}`。
  与巡查同频、独立 cron，不改巡查任务体。

## §5 前端接线（后台 #64 已按拟用名写好，本契约即对齐结果）

- 后台 qznb-admin PR #64（分支 `feat/wo55-big17-sla-admin`）已开，5 项
  全在：577 工单卡片 SLA 行、578 SLA 配置区、579 待办中心置顶行、
  580 统计区、581 通知中心 `sla_escalation` / `sla_reminder` 标签。
  7 个 RPC 的名字、参数名、返回形状与本契约 §3 一致，**无差异**，后台
  合并前不用改代码，只需等后端合并后逐项回读 `information_schema` 复核。
- 唯一待后台知道的后端事实：`zhi_work_orders` 现有 `priority` 列
  （本批新增，默认 `'normal'`）；规则键即 `(order_type, priority)`，
  与后台暂定的键一致；事件 `event_type` 只有 `reminder` /
  `escalation`（无 `timeout` 行，见 §1.2）。

## §6 测试

- PGlite 回归 `scripts/test-sla-sql.mjs`：fixture 含 auth
  （jwt/uid/sessions）、private 二级 PIN 已验证会话表、profiles、
  admin_audit_logs、notifications、profile_emails、zhi_work_orders +
  my_role（生产原样）+ pgcrypto。断言组：表/RLS/grant 与种子行；
  配置读写（admin 不可改 42501、未验 PIN 的超管不可改 42501、非法值
  拒绝、同键 upsert 改行、删不存在的报 not found）；状态（未响应 25
  小时普通单首次响应超时、已确认单首次响应剩余为 null、已解决单不超时、
  紧急单 5 小时未响应即超时、无规则单两时限为 null）；巡查（提醒只发
  一次、升级只升一次、priority 翻转为 urgent、通知只写给 super_admin、
  重跑零新增、authenticated 调巡查 42501）；超时列表排序与上限；事件
  分页；统计（平均处理时长与达成率按 §3.3 口径算出）。
- 生产验证：建测试工单（快超时）→ 手动 tick → 回读事件 + 通知 +
  priority 翻转 → 删测试工单与测试 SLA 事件并回读验证。不动用户真工单。
- 2026-12-26 09:50 第一轮端到端（测试单 #62 提醒单 20 小时前、#63
  升级单 25 小时前）抓到 2 个 bug，见 §2 / §4；修完重测见下：
  - bug ① 提醒条件缺上限：tick 回 `reminders=4`（#63 超时单也拿了 2
    个 reminder，与 2 个 escalation 并存）、`escalations=2`、
    `notified=6`；#63 priority 已翻为 urgent（升级本身正确）。
  - bug ② 升级邮件 4 封全失败（`emails_sent=0, emails_failed=4`），
    email_delivery_logs 无行；直测确认网关 401
    `Missing authorization header`（email-dispatch verify_jwt=true
    拦 apikey-only 调用）。
  - 修复：补丁迁移 `20261226110000_wo55_big17_sla_fix1`（提醒窗口加
    `now < deadline`）；email-dispatch 重部署改回 `verify_jwt=false`；
    回归在巡查组加超时单只升级不提醒断言与提醒窗口单 F，8 组全过。
  - 第二轮端到端（2026-12-26 10:00，测试单 #64 提醒单 20 小时前、#65
    升级单 25 小时前）：SQL 侧全对——`reminders=2, escalations=2,
    notified=4`，#64 只 2 个 reminder、#65 只 2 个 escalation，#65
    priority 已翻 urgent；但邮件仍 `emails_sent=0, emails_failed=4`，
    email_delivery_logs 仍无行。**bug ② 未修掉**：verify_jwt=false 只
    解决了网关那层（直测证实请求能到函数体），失败点还在函数内鉴权
    或 fetch 层。已给 sla-patrol 加诊断：邮件腿补传
    `Authorization: Bearer <serviceKey>`，失败时返回里带
    `email_errors[]`（每封的 HTTP 状态 + error / errorCode，最多 8
    条），第三轮端到端用它定位。测试单 #64/#65 与通知行 73~76 已由
    测试方自删并回读验证（0 残留）。另注意：第一轮测试单 #62/#63 是
    被工单巡查当成真实用户工单接手（01:51:21 UTC 两条
    zhi_work_order_confirmed 审计）随后删掉的——测试单须快建快测快删，
    内容须写明巡查请勿处理。
  - 第三轮端到端（2026-12-26 10:07，测试单 #66 升级单 25 小时前）：
    SQL 侧全对（`reminders=0, escalations=2, notified=2`），但邮件仍
    `emails_sent=0, emails_failed=4`；这次 `email_errors[]` 报明了：
    4 封全是 HTTP 503 `Email log is unavailable /
    email_log_unavailable`。**bug ② 真根因**：`email_delivery_logs`
    表的 `category` / `source` 两条 CHECK 约束还是旧白名单，与
    email-dispatch 函数内的 ALLOWED 白名单脱节——函数白名单在第 13
    批加了 `multi_channel` / `dispatch-notification`、在本批加了
    `sla_notice` / `sla-patrol`，表 CHECK 从没跟进；claim insert 一律
    报 23514 check_violation。verify_jwt 那层之前已修对（直测证实请
    求能到函数体、鉴权过），失败点在 insert。**第 13 批的
    dispatch-notification 邮件腿同病**（同款 claim insert，从未端到端
    验过邮件送达；本补丁顺带修好它）。
  - 修复：补丁迁移 `20261226120000_wo55_big17_sla_fix2` 把两条 CHECK
    各加 2 个值（其余一字不动）；函数侧白名单已对，不动。以后函数白
    名单再加类别/来源时，必须同步改这两条 CHECK。回归加第 9 组
    （fix2 前 23514、fix2 后新值能插、非法值仍被拦），9 组全过
    （8 组原有 + 第 9 组邮件日志 CHECK）。
    测试单 #66 与通知行 77~78 已由测试方自删并回读验证（0 残留）。
  - 第四轮端到端（2026-12-26 10:16，测试单 #67 升级单 25 小时前，
    fix2 迁移已上库）：**全通**——`reminders=0, escalations=2,
    notified=2, emails_sent=4, emails_failed=0, email_errors=[]`；
    email_delivery_logs 4 行全 `accepted`，各有 Resend
    provider_message_id（`01a2b022-…`）；#67 只 2 个 escalation、
    priority 已翻 urgent。**注意：4 封升级邮件已真实发出**（两位超管
    各 2 封，主题「工单 SLA 超时升级：#67」，正文含【SLA 测试勿动】
    标记，收到请忽略）。测试单 #67 与通知行 79~80 已由测试方自删并
    回读验证（0 残留）；4 行邮件日志留作证据，不删。
- 本批生产终态：迁移登记 234 条（base + fix1 + fix2）；规则 2 行
  （普通 24h / 紧急 4h）；sla-patrol v2 ACTIVE（verify_jwt=true）；
  email-dispatch v19 ACTIVE（verify_jwt=false）；排空 cron
  `sla-patrol-5m` 每 5 分钟在跑；后台 PR #64 待按本契约核对后合并。

## §7 未移植 / 不做

- FreeScout 的多租户、SLA 目标按渠道/分组、升级动作除升优先级外（如
  转派、自动回复）、SLA 日历（工作时间）——本批不做。
- pg_net 不引入；写操作方直接调函数不做（巡查每 5 分钟扫表即覆盖全部
  写方，工单只在后台写）。

## §8 文件清单

- `supabase/migrations/20261226100000_wo55_big17_sla.sql`（表、种子、
  priority 列、内部函数、7 个 RPC、巡查函数）
- `supabase/migrations/20261226110000_wo55_big17_sla_fix1.sql`（补丁：
  只 CREATE OR REPLACE `sla_patrol()`，提醒窗口加 `now < deadline`）
- `supabase/migrations/20261226120000_wo55_big17_sla_fix2.sql`（补丁：
  `email_delivery_logs` 两条 CHECK 各加 2 个值，与函数白名单对齐）
- `supabase/functions/sla-patrol/index.ts`（巡查 Edge Function；v2 加
  `email_errors[]` 诊断与 Bearer 头）
- `supabase/functions/email-dispatch/index.ts`（白名单 +2：类别
  `sla_notice`、来源 `sla-patrol`；网关 `verify_jwt` 须为 `false`，见 §4）
- `docs/wo55-big17-sla-contract.md`（本文件）
- `scripts/test-sla-sql.mjs`（PGlite 回归）
- `THIRD_PARTY_NOTICES.md`（FreeScout 条目，AGPL-3.0 全文）
