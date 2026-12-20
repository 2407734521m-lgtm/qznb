# 工单 #55 第 13 批（520~528）多渠道通知路由后端契约

> 后端：qznb 仓，迁移 `supabase/migrations/20261220180000_wo55_big13_notify.sql`
> （已上生产库并回读验证），回归 `scripts/test-notify-sql.mjs`（PGlite 编造数据，7 组全过）。
> Edge Function `supabase/functions/dispatch-notification/index.ts` 已部署（v1、ACTIVE、
> verify_jwt=true），ping tick 实测 HTTP 200 `{ok:true, channels:4, routes:4}`。
> email-dispatch 白名单 +2 项后重部署（v17、ACTIVE）。
> 前端由另一任按本文档写，**不许自拟 RPC 名、参数与表名**。
> 直接抄 novuhq/novu（https://github.com/novuhq/novu，2026-12-20 实查）：
> 通知路由模型（通知 = 模板 + 收件人 + 渠道优先级，先推 A、失败 fallback 到 B；
> 每个渠道一个 Provider；发送记录统一记），能原样搬就原样搬；
> Novu 是 TypeScript 栈，没法原样跑在本站 Supabase 架构上，抄不过来的部分
> 按原样逐行移植成 SQL + Edge Function，只改必须适配本站的地方（表名、列名、
> RPC 名、uuid 主键、渠道集合），不重新设计模型、不自己发明规则。
> 许可证：仓库根 `LICENSE-MIT` 原文即 MIT 全文（Copyright (c) 2019 Noti-fire
> Apps Ltd.）；GitHub API 的 license 字段为 NOASSERTION（仓里另有
> LICENSE-ENTERPRISE 与 EE-PACKAGES-LICENSE，企业包另有许可证，本批不碰）；
> **清单里记的 MIT（核心）与实查一致**。来源与许可证已记入
> `THIRD_PARTY_NOTICES.md`（含 MIT 全文）。

## 0. 实查结论（动手前已核对生产库，不凭空猜）

| 任务里的名字 | 实际对应的表 / 函数 | 说明 |
| --- | --- | --- |
| 站内信插行 | `notifications`（`id bigint, profile_id uuid, type text 默认 'comment', title/body/link text, is_read bool 默认 false, created_at`） | `admin_send_notification_campaign` 直接 insert `(profile_id, type='notice', title, body, link)`，link 默认 `'/me/notifications'`，标题 1~120 字、正文 1~2000 字、link 须以 `'/'` 开头且不以 `'//'` 开头。本批 in_app Provider 同款插行、同款校验 |
| 邮件收件人 | `profile_emails`（`profile_id uuid` 主键，`email text`），一人一行 | 邮件 Provider 读它；无行即无邮箱，记 `no_email` 失败、继续下一个渠道 |
| 邮件通道 | `email-dispatch` Edge Function（内部调用，apikey = service key；类别/来源白名单制；`event_key` 幂等 + claim 防并发重发）+ `email_delivery_logs`（provider 默认 `'resend'`，status 默认 `'pending'`） | 本批只在白名单里加类别 `multi_channel` 与来源 `dispatch-notification`，其余一字未动；email-dispatch 已重部署 v17 |
| 偏好落点 | `profile_notification_preferences`（`profile_id uuid` 主键，`preferences jsonb`，列默认值含 `motion` 与 `notifications{like, notice, comment, feedback, greeting, love_wall, admin_message, friend_request 全 true}`；RLS 只许本人 insert/select/update） | **528 不另建偏好表**：在 `preferences.notifications` 下加 `channels` 键 `{email, wechat, qq}` |
| 微信/QQ 调用路径 | 仓库与生产库均无任何 wechat / qq / langbot 相关的表或函数 | 两 Provider 按 `notification_channels.config` 里的 `webhook_url` 通用 POST，不在代码里写死任何外部地址；未配 webhook 时该渠道跳过（skipped / `not_configured`），不记失败 |
| 角色口径 | `my_role()` | `SECURITY DEFINER + search_path ''`；admin / super_admin 未完成二级 PIN 验证的会话返回 `'member'`，管理员 RPC 走 `my_role()` 即含 PIN 门，本批不绕。`log_admin_action_id` 要求 `auth.uid()` 非空且 `my_role()` 为 admin / super_admin，service_role 调不动——本批内部审计直接插 `public.admin_audit_logs`（actor 可空），不走它 |
| 命名 | `notification_channels` / `notification_routes` / `notification_deliveries` 等 | 生产库均不存在，无冲突；三张新表、7 个 RPC 全部以本迁移为准 |

## 1. 表结构（上游 `ITemplate` + `ProviderStore` + `IEventBody` 的移植）

### 1.1 `notification_channels`（520，ProviderStore ← 上游 `ProviderStore`）

| 列 | 类型 | 上游对应 | 说明 |
| --- | --- | --- | --- |
| `channel` | `text` 主键，`CHECK IN ('in_app','email','wechat','qq')` | `IProvider.id` + `ChannelTypeEnum` | 一个已注册 Provider；`in_app` = 站内信（Novu 云端 in-app 步骤的本站适配），`email` = EMAIL，`wechat` / `qq` = CHAT 的两个 Provider |
| `display_name` | `text NOT NULL` | — | 展示名（站内信 / 邮件 / 微信 / QQ） |
| `enabled` | `boolean NOT NULL DEFAULT true` | Provider 是否已注册 | 关闭即该渠道不参与分发（跳过，不记失败） |
| `config` | `jsonb NOT NULL DEFAULT '{}'` | Provider 的集成配置 | 只许 `webhook_url` 一个键（wechat / qq 用；须 `https://`、≤500 字）；密钥类值一律不许进 config，Provider 需要鉴权时走服务端 secret |
| `created_at` / `updated_at` | `timestamptz NOT NULL DEFAULT now()` | — | |

种子行：`in_app`（启用）、`email`（启用）、`wechat`（停用，无 webhook）、`qq`（停用，无 webhook）。
RLS：`nc_sel`——登录成员只读。只授 `select` 给 `authenticated`；写行只走 `SECURITY DEFINER` 的 `admin_upsert_notification_channel`。

### 1.2 `notification_routes`（521，模板步骤 ← 上游 `ITemplate.messages`）

| 列 | 类型 | 上游对应 | 说明 |
| --- | --- | --- | --- |
| `id` | `bigint` 主键，identity | — | |
| `notification_type` | `text NOT NULL`，`CHECK ~ '^[a-z0-9_]{1,64}$'` | `ITemplate.id`（模板 id = 事件 id） | 通知类型；无行时取 `default` 类型路由 |
| `channel` | `text NOT NULL`，`CHECK IN ('in_app','email','wechat','qq')` | `IMessage.channel` | 该模板里的一个步骤 |
| `priority` | `smallint NOT NULL`，`CHECK (priority BETWEEN 1 AND 4)` | `messages` 数组顺序 | 步骤顺序（1 最先）；同一类型内唯一 |
| `created_at` / `updated_at` | `timestamptz NOT NULL DEFAULT now()` | — | |

唯一：`(notification_type, channel)`、`(notification_type, priority)`。
种子行（`default` 类型）：`wechat(1) → qq(2) → email(3) → in_app(4)`，站内信永远最后（保底）。
RLS：`nr_sel`——登录成员只读。只授 `select`；写行只走 `admin_set_notification_route`。

### 1.3 `notification_deliveries`（522，发送记录 ← 上游 `IEventBody`）

| 列 | 类型 | 上游对应 | 说明 |
| --- | --- | --- | --- |
| `id` | `bigint` 主键，identity | — | |
| `dispatch_id` | `uuid NOT NULL` | 一次 `trigger()` 执行 | 一次分发下多行共享此 id |
| `notification_type` | `text NOT NULL` | `eventId` | 分发时用的通知类型 |
| `profile_id` | `uuid NOT NULL` → `profiles(id)` `ON DELETE CASCADE` | `ITriggerPayload.$user_id` | 收件人 |
| `channel` | `text NOT NULL`，`CHECK IN (...)` | `IMessage.channel` | 该行是哪个渠道的尝试 |
| `status` | `text NOT NULL DEFAULT 'pending'`，`CHECK IN ('pending','sent','failed','skipped')` | `IEventBody.status`（sent / failed / delivered 等收敛为四态） | `sent` 已送达；`failed` 失败（可重试）；`skipped` 跳过（未配置 / 被先成功的渠道顶掉）；`pending` 待处理 |
| `attempt_count` | `integer NOT NULL DEFAULT 0`，`CHECK >= 0` | `IEventBody.attempts` | 尝试次数（含重试） |
| `error_code` | `text NULL` | `IEventBody.response` | 失败原因（如 `no_email`、`webhook_http_500`、`webhook_network_error`、`not_configured`、`superseded`） |
| `provider_message_id` | `text NULL` | `ISendMessageSuccessResponse.id` | Provider 返回的消息 id（邮件为 Resend id；站内信/聊天无） |
| `title` / `body` / `link` | `text NOT NULL` / `text NOT NULL` / `text NULL` | `IMessage.template` 的渲染结果快照 | 重试时直接用这份快照重发，不用调用方再传 |
| `created_at` / `updated_at` | `timestamptz NOT NULL DEFAULT now()` | `IEventBody.date` | |

索引：`(dispatch_id)`、`(profile_id, created_at DESC)`、`(status, created_at)`。
RLS：`nd_sel`——本人读自己的行；admin / super_admin（PIN 已验证）可读全部。只授 `select`；写行只走 Edge Function（service_role 直写，绕 RLS）。

## 2. 路由解析（`TriggerEngine.trigger` 的移植，分发在 Edge Function 里）

上游 `packages/stateless/src/lib/trigger/trigger.engine.ts`：`trigger(eventId, data)` 取模板 → `getActiveMessages` → 按序处理每条步骤：`providerId` 指定 Provider，否则按渠道取 Provider → 缺变量保护 → 校验 → `pre:send` → 按 `channelType` 分发 → `post:send`。

本站移植（`supabase/functions/dispatch-notification/index.ts` 的 `dispatch` 动作）：

1. 校验输入（变量保护）：`notification_type` 符合 `^[a-z0-9_]{1,64}$`；`profile_id` 为 uuid 且 `profiles` 里存在且 `joined=true`；标题 1~120 字、正文 1~2000 字；`link` 为空时默认 `'/me/notifications'`，非空时须以 `'/'` 开头、不以 `'//'` 开头、≤300 字（与 `admin_send_notification_campaign` 同款口径）。
2. 取模板：查 `notification_routes` 里该类型的行（按 priority）；无行则取 `default` 类型路由；`default` 也无行时报 `default route missing`（500，部署问题）。
3. 取 Provider 注册表：`notification_channels` 全表（channel → {enabled, config}）。
4. 取成员偏好（`getActiveMessages` 的移植）：`profile_notification_preferences.preferences.notifications.channels`，缺省 `{email:false, wechat:false, qq:false}`。
5. 生成 attempt 列表 = 路由顺序 ∩ 渠道已启用 ∩（`in_app` 永远参与；其余渠道须成员偏好为 true）。全空时强制只剩 `in_app`（保底，不让通知落空——成员偏好关不掉 `in_app`，见 §5）。
6. 按序尝试：先建 `dispatch_id`（`crypto.randomUUID()`），为每个渠道插一行 `pending` 的 `notification_deliveries`；逐个尝试：成功 → 该行 `sent`（`attempt_count=1`），其余未尝试的行记 `skipped`（`error_code='superseded'`），停止；失败 → 该行 `failed`（`error_code` 见 §1.3），继续下一个渠道；未配 webhook 的 wechat/qq → 该行 `skipped`（`error_code='not_configured'`），继续下一个渠道。
7. 返回 `{dispatch_id, delivered_channel, attempts:[{channel, status, error_code}], at}`。

重试（同一入口）：`retry` 动作 `{delivery_id}`——只对 `status='failed'` 的行重发（其它状态返回 `{retried:false}`）；用该行存的标题/正文/链接快照重发同一渠道；`attempt_count+1`；邮件用同一 `event_key`（`notify:<dispatch_id>:email`，email-dispatch 对 failed 行会复位重发，对已接受行返回 duplicate，不重复发信）。

## 3. RPC 目录（全部 `SECURITY DEFINER + SET search_path TO ''`）

| RPC | 参数 | 门控 / 返回 |
| --- | --- | --- |
| `admin_list_notification_channels`（527） | — | admin / super_admin；返回 4 行 `{channel, display_name, enabled, config, updated_at}`（按 channel 排序） |
| `admin_upsert_notification_channel`（527） | `p_channel text, p_enabled boolean, p_config jsonb=null` | admin / super_admin；**wechat / qq 的配置改动只许 super_admin**（webhook_url 一旦被改就能把通知引到外部地址，与改邮件发件域同级风险）；`config` 只许 `webhook_url` 键、须 `https://`、≤500 字；`p_config=null` 时保留旧配置；写审计 `notification_channel_updated`；返回改后行 |
| `admin_list_notification_routes`（527） | — | admin / super_admin；返回全部路由行 `{notification_type, channel, priority}`（按类型、priority 排序） |
| `admin_set_notification_route`（527） | `p_notification_type text, p_channels text[]` | admin / super_admin；类型须 `^[a-z0-9_]{1,64}$`；列表 1~4 个、无重复、全在渠道集合内、**必须含 `in_app`**（保底渠道）；整型替换该类型的路由行；写审计 `notification_route_updated`；返回全量路由列表 |
| `admin_list_notification_deliveries`（527） | `p_limit integer=50, p_offset integer=0, p_channel text=null, p_status text=null` | admin / super_admin；limit 1~100、offset ≥0；`p_channel` / `p_status` 在集合内才接受；返回 `{total, rows, limit, offset}`，行含 `username` / `display_name`（join profiles） |
| `get_my_notification_preferences`（528） | — | 登录成员（`auth.uid()`）；无行返回默认值 `{email:false, wechat:false, qq:false, in_app:true}`，不建行 |
| `update_my_notification_preferences`（528） | `p_channels jsonb` | 登录成员；只改自己的行（`auth.uid()`）；键只许 `email` / `wechat` / `qq`，值必须是布尔值；`in_app` 不可改（保底渠道）；合并写入 `preferences.notifications.channels`，其它偏好键原样保留；返回合并后的偏好 |

## 4. Edge Function（`supabase/functions/dispatch-notification/index.ts`）

- 部署：HTTP 201，ACTIVE v1，`verify_jwt=true`；ping tick 实测 HTTP 200。
- 身份（二选一，与 `credit-daily-recovery` 同款）：内部调用（apikey = service key 或 Bearer service_role JWT）或管理员手动触发（Bearer 用户 JWT + `my_role()` 为 admin / super_admin）。
- 动作：`dispatch`（§2）、`retry`（§2）、`ping`（只验身份 + 读渠道/路由计数，不发任何通知）。
- Provider 实现：
  - `in_app`：直插 `notifications`（`type='notice'`，link 默认 `'/me/notifications'`）。
  - `email`：读 `profile_emails` 取收件邮箱（无行记 `no_email`）；调 `email-dispatch`（`category='multi_channel'`、`source='dispatch-notification'`、`eventKey='notify:<dispatch_id>:email'`、`referenceId=<dispatch_id>`；`actorId` 为调用方用户 id、内部调用时为 null）；email-dispatch 返回 ok/duplicate 即成功。
  - `wechat` / `qq`：读该渠道 `config.webhook_url`；未配 → 跳过（`not_configured`）；已配 → POST 通用 JSON `{title, body, link, recipient, channel, dispatch_id}`，10 秒超时；2xx 即成功，否则 `webhook_http_<status>` / `webhook_network_error`。
- `email-dispatch` 改动：白名单只加类别 `multi_channel` 与来源 `dispatch-notification`，其余一字未动；已重部署 v17（ACTIVE，`verify_jwt=true`）。

## 5. 默认值（种子行与默认偏好，改数值只改种子行 / 配置，不改代码）

| 项 | 值 | 出处 |
| --- | --- | --- |
| 默认路由（`default` 类型） | wechat(1) → qq(2) → email(3) → in_app(4) | 任务书：外部渠道先推，离线时降级到邮件 + 站内信；站内信永远最后保底 |
| 渠道启用 | in_app 启用、email 启用、wechat 停用、qq 停用 | wechat / qq 未配 webhook_url，启用也发不出去；配好 webhook 后由超管在后台打开 |
| 成员默认偏好 channels | `{email:false, wechat:false, qq:false}`，`in_app` 恒 true | 外部渠道须成员自己打开（避免新邮件打扰 + 微信/QQ 尚无绑定）；`in_app` 是站内通知栏本身，不可关 |
| 路由必须含 `in_app` | 强制（`admin_set_notification_route` 校验） | 保底渠道，防通知落空 |
| 敏感渠道配置 | wechat / qq 的 `config` 改动只许 super_admin | webhook_url 改动 = 通知外发地址改动，与改邮件发件域同级风险 |

## 6. 前端接线（另一任按此写，不许自拟名）

- 后台“通知中心 → 渠道与路由”区：`admin_list_notification_channels`（列表 + 开关）、`admin_upsert_notification_channel`（改开关 / 配 webhook_url；wechat / qq 的配置表单只对超管显示）、`admin_list_notification_routes` + `admin_set_notification_route`（路由优先级拖拽，拖完整个列表一次提交）、`admin_list_notification_deliveries`（发送记录按渠道/状态筛选 + 分页；失败行调 Edge Function `dispatch-notification` 的 `retry` 动作重发，`{action:'retry', delivery_id}`，须管理员 JWT）。
- 成员个人中心“通知偏好”：`get_my_notification_preferences`（读）+ `update_my_notification_preferences`（写，只三个外部渠道开关；`in_app` 不展示开关，文案写明站内信始终送达）。
- 分发调用（后台发通知时）：POST Edge Function `dispatch-notification`，`{action:'dispatch', notification_type, profile_id, title, body, link?}`，须管理员 JWT；返回里的 `delivered_channel` 为实际送达渠道，`attempts` 为逐渠道结果。
- 数据库类型定义（`src/lib/database.types.ts`）待前端批跑 `npm run types:gen` 补齐，本批不动前端文件。

## 7. 未移植的上游能力（本批 9 项之外，以后另立项）

digest（聚合步骤）、delay（延迟步骤）、模板变量引擎（Handlebars 渲染）、订阅者管理（SubscriberStore）、主题（ThemeStore）、多租户环境（environment / organization）、SMS 与 PUSH 渠道、按通知类型的模板正文（本批正文由调用方直接传 title/body，不经过模板渲染）。

## 8. 未验项（须用户真机验）

- 真实管理员登录后后台“渠道与路由”区真实出现且能点到、发送记录按渠道筛选、失败重试真实重发。
- 端到端发通知 → 失败 fallback → 重试 → 送达记录（须配好 webhook 或真实邮箱；当前 wechat / qq 未配 webhook，默认只走邮件 + 站内信）。
- 微信/QQ 真实送达：须管理员先在渠道配置里填 webhook_url（LangBot 路线 / 官方机器人 webhook），并由超管打开渠道开关；未配之前这两个渠道只会跳过，不会报错。
- 成员偏好真实改动：打开邮件开关后，下一条通知应先走邮件。
