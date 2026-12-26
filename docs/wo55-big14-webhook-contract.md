# 工单 #55 第 14 批后端契约：事件 Webhook 对外推送（529~537）

## §0 来源与口径

- 来源：Svix，https://github.com/svix/svix-webhooks ，**MIT**（GitHub API spdx_id `MIT`，2026-12-26 实查）。直接照搬 Svix 的签名与重试模型，只改适配本站的部分（表名、列名、RPC 名、uuid 主键、事件集合）；见 THIRD_PARTY_NOTICES.md。
- 签名（standard-webhooks，Svix JS SDK 直接委托它）：密钥去空白、去 `whsec_` 前缀、base64 解码得 key；待签串 = `{msgId}.{unix秒}.{payload}`；签名 = `v1,{base64(HMAC-SHA256(key, 待签串))}`；头为 `svix-id` / `svix-timestamp` / `svix-signature`；验签容差 5 分钟。
- 重试时间表（`server/svix-server/config.default.toml`）：`[5, 300, 1800, 7200, 18000, 36000, 36000]` 秒；本批最多 3 次重试，取前 3 段：5 秒、300 秒、1800 秒。最多尝试 4 次（首发 + 3 次重试）；第 3 次重试失败后 status 变 `failed`。
- 事件类型：`member_joined`、`report_upheld`、`event_full`、`broadcast_published`。

## §1 两个方案决定（用户长期口径：按更好的来、直接选）

### 1. 触发链路：outbox 模式（选了这个）

- `webhook_deliveries` 即投递队列：事件发生时触发器/RPC 直接按启用的订阅写 `pending` 投递行；`emit-webhook` Edge Function 每分钟由 cron 排空。首发延迟 ≤ 60 秒；5 秒首重试在下一次 tick 时执行（tick 间隔 60 秒是本批的已知口径）。
- 不选 pg_net：仓库零先例、要新装扩展，且触发器里调 HTTP 一旦目标慢会拖住写事务。
- 不选“写操作方直接调函数”：举报成立与广播发布的写操作方是独立管理后台（qznb-admin，直接写库），不归主站仓管；DB 触发器是唯一能覆盖全部写方的观测点。
- 触发器绝不破坏写路径：触发函数内部吞掉全部异常（第 12 批 `credit_reports_upheld()` 同款写法），投递写失败也不让注册/报名/举报处理失败。

### 2. 密钥存放：Supabase Vault（选了这个）

- 2026-12-26 实查生产库：扩展 `supabase_vault` 已装；`vault.create_secret` / `vault.update_secret` 与 `decrypted_secrets` 视图均存在；`delete_secret` 不存在（删密钥直接删 `vault.secrets` 行）。
- `webhook_subscriptions` 存 `secret_vault_id`（vault 密钥 UUID）+ `secret_hash`（SHA-256 hex，仅作指纹）；明文只经 SECURITY DEFINER RPC `get_webhook_secret`（仅 service_role 可调）读 `vault.decrypted_secrets`；删订阅时同时删 vault 行（删后回读验证）。
- 不选“明文存库里”：537 明文要求库里只存哈希；不选 Edge Function 环境变量：订阅是动态建的，环境变量放不下。

## §2 表

### webhook_subscriptions（529）

- `id` bigint identity PK；`event_types` text[] not null（check：非空、元素 ⊆ 4 个事件类型、无重复）；`target_url` text not null（check：`https://` 开头、1~1000 字）；`secret_hash` text not null（64 位 hex）；`secret_vault_id` uuid not null；`is_enabled` boolean not null default true；`created_by` uuid；`created_at` / `updated_at` timestamptz not null default now()。
- RLS 开启；`grant select` 给 authenticated；策略只许 `my_role() = 'super_admin'` 读（订阅含目标 URL 与密钥指纹，不给普通管理员）。

### webhook_deliveries（530）

- `id` bigint identity PK；`subscription_id` bigint not null references webhook_subscriptions(id) on delete cascade；`event_id` text not null（Svix msg id，uuid 字符串）；`event_type` text not null check ⊆ 4 个事件类型；`payload` jsonb not null（供管理端查看）；`payload_text` text not null（签名与发送用的精确字节，见 §3）；`status` text not null default 'pending' check in ('pending', 'sending', 'sent', 'failed')；`http_status` integer；`response_summary` text（截断到 500 字，只存目标返回的摘要，不回显 payload）；`retry_count` integer not null default 0 check 0~3；`next_retry_at` timestamptz not null default now()；`created_at` / `updated_at`。
- 索引：`(status, next_retry_at)`、`(subscription_id, created_at desc)`、`(event_id)`。
- RLS 开启；`grant select` 给 authenticated；策略只许 `my_role()` in ('admin', 'super_admin') 读。写只走服务端（触发器/RPC/Edge Function），不给任何角色 insert/update 授权。

### 投递 payload（537 脱敏口径）

- 信封：`{"id": <msg uuid>, "type": <event_type>, "timestamp": <ISO>, "data": {...}}`；`svix-id` = 信封 id；签名用的 payload 就是 `payload_text` 的精确字节。
- data 只含事件本身的 id 与公开事实，**不含任何成员隐私字段**（无用户名、邮箱、电话、头像）：
  - `member_joined`：`{"total_members": N}`（入班后成员总数）。
  - `report_upheld`：`{"report_id": id}`。
  - `event_full`：`{"event_id": id, "title": <活动标题>}`。
  - `broadcast_published`：`{"broadcast_id": id, "title": <广播标题>}`。

## §3 内部函数（不对外 grant，只供触发器/RPC/Edge Function 调）

- `internal_record_webhook_event(p_event_type text, p_event_id text, p_data jsonb)` returns void，SECURITY DEFINER + `search_path ''`。按启用的订阅（`is_enabled` 且 `p_event_type = any(event_types)`）各写一行 `pending` 投递：`event_id` = 新 uuid、`payload` = 信封 jsonb、`payload_text` = 信封 `::text`、`next_retry_at` = now()。
- `get_webhook_secret(p_subscription_id bigint)` returns text，SECURITY DEFINER + `search_path ''`，只 grant 给 service_role。读 `vault.decrypted_secrets`（按 `secret_vault_id`），找不到报 `webhook secret not found`。

## §4 触发器（532/533，全部 AFTER 触发器 + 内部吞异常）

- `member_joined`：触发器 `webhook_member_joined` on `profiles` AFTER INSERT OR UPDATE OF joined，条件 `NEW.joined` 且（INSERT 或 `OLD.joined IS DISTINCT FROM TRUE`）→ `internal_record_webhook_event('member_joined', NEW.id::text, {"total_members": (select count(*) from profiles where joined)})`。
- `report_upheld`：触发器 `webhook_report_upheld` on `reports` AFTER UPDATE OF status，条件 `OLD.status='pending' AND NEW.status='done'`（第 12 批 `credit_reports_upheld()` 同款条件）→ `{"report_id": NEW.id}`。
- `event_full`：在 `member_event_signup` 内（create or replace，其余一字不动）：成功 INSERT 后重数的 `v_count`，若 `v_capacity` 非空且 `v_count = v_capacity` → `{"event_id": p_event_id, "title": (select title from events where id = p_event_id)}`。整段包在 `begin … exception when others then null end` 里，绝不让投递失败破坏报名。
- `broadcast_published`：触发器 `webhook_broadcast_published` on `admin_broadcasts` AFTER INSERT → `{"broadcast_id": NEW.id, "title": NEW.title}`。

## §5 RPC（7 个，全部 SECURITY DEFINER + `search_path ''` + `my_role()` 门控）

- `admin_create_webhook_subscription(p_event_types text[], p_target_url text, p_is_enabled boolean default true)` returns jsonb，**仅 super_admin**。校验：event_types 1~4 个、⊆ 枚举、无重复；target_url `https://` 开头、1~1000 字。密钥：`'whsec_' || encode(gen_random_bytes(32), 'base64')`；`secret_hash = encode(digest(secret, 'sha256'), 'hex')`；`secret_vault_id = vault.create_secret(secret, 'webhook-sub-' || gen_random_uuid()::text, 'webhook subscription secret')`。返回订阅字段 + `secret` 明文（**只返回这一次**）+ `secret_fingerprint`（hash 前 12 位）。写 `admin_audit_logs`。
- `admin_list_webhook_subscriptions()` returns jsonb，**仅 super_admin**。行含 id / event_types / target_url / is_enabled / created_by / created_at / updated_at / secret_fingerprint；**不含明文、不含完整哈希**。
- `admin_update_webhook_subscription(p_id bigint, p_event_types text[] default null, p_target_url text default null, p_is_enabled boolean default null)` returns jsonb，**仅 super_admin**。只改传了的字段（null = 不改），同款校验；写审计。
- `admin_delete_webhook_subscription(p_id bigint)` returns jsonb，**仅 super_admin**。先删 `vault.secrets` 行（删失败不阻断，记进审计 detail 的 `vault_cleanup`）；再删订阅行（投递级联删）；写审计。
- `admin_test_webhook_subscription(p_id bigint)` returns jsonb，**仅 super_admin**。取订阅第一个事件类型，建一条测试投递：`event_id = 'test-' || gen_random_uuid()`，data 加 `"test": true`，status pending。返回 `{delivery_id, event_type, status: 'pending'}`。前端随后调 `emit-webhook` 的 `send` 动作立即发出（或等每分钟排空）。
- `admin_list_webhook_deliveries(p_subscription_id bigint default null, p_status text default null, p_limit integer default 50, p_offset integer default 0)` returns jsonb `{total, rows}`，**admin / super_admin**。行含 id / subscription_id / target_url / event_id / event_type / payload / status / http_status / response_summary / retry_count / next_retry_at / created_at / updated_at；status 校验 ∈ pending/sending/sent/failed；limit 1~100。
- `admin_retry_webhook_delivery(p_id bigint)` returns jsonb，**仅 super_admin**。只许 status='failed' 的行（不是 failed 返回 `{retried: false, reason}`）；重置为 pending、retry_count=0、next_retry_at=now()、http_status/response_summary 清空。前端随后调 `emit-webhook` 的 `send` 动作立即发出（或等每分钟排空）。

## §6 Edge Function emit-webhook（slug `emit-webhook`，verify_jwt=true）

- 鉴权（`dispatch-notification` 同款）：内部 = apikey == service key 或 Bearer service_role JWT；否则管理员手动触发：Bearer 用户 JWT + `my_role()` in ('admin', 'super_admin')。
- `ping`：只验身份 + 读订阅数/投递数，不发任何投递（部署 tick 用）。
- `drain`（默认）：取最多 50 行 `status='pending' AND next_retry_at <= now()` 按 next_retry_at 排序；先原子认领（`update … set status='sending' where id=? and status='pending'`，0 行即跳过）；`sending` 且 `updated_at < now() - 5 分钟` 的行视为失联认领，重置回 pending（防 drain 中途崩掉后投递卡死）。
  - 发送：`get_webhook_secret` 取明文 → timestamp = 当前 unix 秒 → 待签串 `event_id.timestamp.payload_text` → `svix-signature: v1,base64(HMAC-SHA256)`；头 `svix-id` / `svix-timestamp` / `svix-signature` + `Content-Type: application/json`；POST 目标 URL，10 秒超时；body 即 `payload_text` 原样。
  - 成功（2xx）：status='sent'，记 http_status 与 `response_summary = left(响应文本, 500)`。
  - 失败：retry_count+1；retry_count < 3 时 status 回 pending、next_retry_at = now() + [5, 300, 1800][retry_count-1] 秒；retry_count = 3 时 status='failed'。response_summary 同款截断。
  - 返回 `{drained, sent, failed, skipped}`。
- `send`：`{delivery_id}`，立即发一条 `pending` 的投递（测试推送与手动重推的入口；不是 pending 返回 `{sent: false, reason}`）。同一条投递的发送逻辑与 drain 共用。
- 返回码：401 未登录、403 非管理员、400 参数错、404 投递不存在、200 汇总。

### 排空 cron

- `emit-webhook-tick.py`（抄 `survey-closer-tick.py` 的模式：Management API 取 legacy service_role JWT + curl 子进程 POST，密钥只放进程内存、不进 argv、不落盘）每 1 分钟调一次 `{action: "drain"}`。drain 幂等（认领步骤），重发 POST 安全。

## §7 测试

- PGlite 回归 `scripts/test-webhook-sql.mjs`：fixture 含 auth（jwt/uid/sessions）、private 二级 PIN 已验证会话表、profiles、admin_audit_logs、events、event_regs、reports、admin_broadcasts + stub vault schema（create_secret/update_secret + decrypted_secrets 视图，行为与生产一致的最小实现）+ pgcrypto。断言组：表/RLS/grant；创建订阅（密钥只返一次、库里只有哈希、vault 行存在）；admin 不可读写订阅（42501）；列表不含密钥；更新/删除（含 vault 行清理）；事件触发（入班 INSERT、举报 pending→done、报名满员、广播 INSERT）各写出 pending 投递行；满员只触发一次；非满员报名不触发；举报 pending→pending 不触发；投递列表筛选；重推失败行；脱敏（payload 无 name/email/phone 字段）。
- 生产验证：创建测试订阅（target `https://httpbin.org/post`）→ 手动 drain（curl）→ 回读投递 sent + http_status 200 → 删订阅 → 回读 vault 行已清。测试订阅与投递行删净，不留测试数据。

## §8 未移植 / 不做

- Svix 的多租户 organization、endpoint 限流、事件过滤器、签名密钥轮换（rotate）、消息重放（replay）API、统计端点——本批不做。
- pg_net 不引入；写操作方直接调函数不做（触发器覆盖全部写方）。

## §9 文件清单

- `supabase/migrations/20261226080000_wo55_big14_webhook.sql`（表、种子、RPC、触发器）
- `supabase/functions/emit-webhook/index.ts`（投递 Edge Function）
- `docs/wo55-big14-webhook-contract.md`（本文件）
- `scripts/test-webhook-sql.mjs`（PGlite 回归）
- `THIRD_PARTY_NOTICES.md`（Svix 条目）
