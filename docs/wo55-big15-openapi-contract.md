# 工单 #55 第 15/16 批后端契约：开放 API（538~546）+ 回收站（547~555）

## §0 来源与口径

- 来源（任务书指定，直接抄模型）：
  - **开放 API：Kong**，https://github.com/Kong/kong ，**Apache-2.0**（2026-12-31 实查：OSS 核心确认为 Apache-2.0）。照抄 key-auth + rate-limiting 插件模型：Consumer（消费者）+ key-auth credential（一行 = 一个 Key）+ rate-limiting（per-consumer 限额、超限 429 + `RateLimit-Limit` / `RateLimit-Remaining` / `RateLimit-Reset` 头）。key-auth 认 `X-API-Key` 头或 `apikey` 查询参数。
  - **回收站：Directus**，https://github.com/directus/directus ，自 v12.0.0（2026-06-10）起 **MSCL-1.0-GPL**（Monospace Sustainable Core License，source-available、非 OSI 开源、四周年后转 GPL-3.0；2026-12-31 实查，清单写的 MSCL-1.0-GPL 与实查一致）。照抄修订快照模型：每次内容变动记一条快照（revision 行含 collection、item、data 快照），删改可按快照恢复。Directus 本身没有回收站页，本批的恢复 RPC / 每日清理 / 后台页签 / 成员端找回是清单 550~553 的本站实现。
- 两个上游都无法原样跑在本站 Supabase 架构上（Kong 是 OpenResty/Nginx 网关 + Lua 插件；Directus 是 Node 服务 + 自有 schema），按第 14 批 Svix 先例：模型逐行移植成 SQL + Edge Function，只改适配本站的部分（表名、列名、RPC 名、集合）；见 THIRD_PARTY_NOTICES.md。
- 收紧（按 539 规格原文）：Kong 默认明文存 Key，本批库里只存 SHA-256 hex；Key 格式 `cm_live_` + 24 字节随机 hex（48 hex 字符），前缀存前 12 字符。
- 权限范围（543）：先只开放只读类两项——`posts.read`（公开动态列表）、`members.stats`（成员统计）。不开放写接口。
- 公告口径（规格只写“公告”，站里另有 admin_broadcasts 广播）：取 app_announcements，因其是管理员管理的公告且此前没有任何删除入口；广播未纳入回收站。
- 541 的 verify_api_key 未单独建同名函数，落成 public-api Edge Function 的验签步骤 + POST /verify 路由（契约 §6）。
- 551“清理前备份到 `~/workspace/backups/`”落成 tick 脚本两步（list-expired → 写盘 → purge），Edge Function 本身写不了工作区（契约 §7）。

## §1 两个方案决定（用户长期口径：按更好的来、直接选）

### 1. 开放 API 不部署 Kong 进程

- Edge Function `public-api`（541 的 verify_api_key 即其验签步骤）承担 key-auth + rate-limiting。verify_jwt=false（调用方无本站 JWT；先例 recruit-apply --no-verify-jwt）。
- 不选“部署 Kong 网关”：本站是 Supabase + GitHub Pages 架构，没有常驻网关进程的位置；Kong 的插件模型已由 `internal_verify_api_key` + `internal_log_api_key_usage` 逐行移植。

### 2. 回收站用软删 + 快照，不硬删

- 删 = 快照（`to_jsonb` 原行）+ 置 deleted_at；评论 / 点赞 / 附件行与存储文件都留着，恢复一并回来。30 天后每日清理才真删行 + 清存储文件。
- 不选“删时真删行、只留快照”：恢复要重建关联行（评论、点赞、附件）成本高，且照片的存储文件删了就回不来。

## §2 表

### api_consumers（538）

- `id` bigint identity PK；`name` text not null check（去空白后 1~100 字）；`purpose` text not null default '' check（≤ 500 字）；`created_by` uuid；`created_at` / `updated_at` timestamptz not null default now()。
- RLS 开启；revoke public/anon；`grant select` 给 authenticated；策略只许 `my_role() = 'super_admin'` 读。

### api_keys（539）

- `id` bigint identity PK；`consumer_id` bigint not null references api_consumers(id) on delete cascade；`key_hash` text not null check（`^[0-9a-f]{64}$`，SHA-256 hex）；`key_prefix` text not null check（1~12 字）；`scopes` text[] not null check（1~2 个）+ 子集约束 `scopes <@ array['posts.read', 'members.stats']`；`per_minute_limit` integer not null default 60 check（1~1000）；`expires_at` timestamptz；`revoked_at` timestamptz；`created_by` uuid；`created_at` / `updated_at`。
- 索引：`(consumer_id, created_at desc)`、`(key_hash)`。
- RLS 开启；revoke public/anon；`grant select` 给 authenticated；策略只许 `my_role() = 'super_admin'` 读。

### api_key_usage（540）

- `id` bigint identity PK；`key_id` bigint not null references api_keys(id) on delete cascade；`endpoint` text not null check in ('posts', 'members.stats')；`status_code` integer not null；`created_at` timestamptz not null default now()。
- 索引：`(key_id, created_at desc)`、`(created_at)`。
- RLS 开启；revoke public/anon；`grant select` 给 authenticated；策略只许 `my_role() = 'super_admin'` 读。

### trash_items（547）

- `id` bigint identity PK；`kind` text not null check in ('post', 'confession', 'announcement', 'photo')；`original_table` text not null；`original_id` text not null（动态/公告/照片是 bigint、表白是 uuid，所以用 text）；`deleted_by` uuid；`snapshot` jsonb not null（原行 `to_jsonb` 快照）；`status` text not null default 'trashed' check in ('trashed', 'restored', 'purged')；`deleted_at` timestamptz not null default now()；`expires_at` timestamptz not null（deleted_at + 30 天）；`restored_at` / `purged_at` timestamptz。
- 同一条记录同时只能有一行活着的 trashed 行：**部分唯一索引** `ti_one_live_trashed_idx (kind, original_id) where status='trashed'`（全量唯一约束会拦第二次恢复——恢复留下的 restored 行会撞上；PGlite 回归测试抓到后已修）。
- 索引：`(deleted_by, deleted_at desc)`、`(status, expires_at)`、`(kind, deleted_at desc)`。
- RLS 开启；revoke public/anon；`grant select` 给 authenticated；策略：`my_role()` in ('admin', 'super_admin') 或 `deleted_by = auth.uid()`（本人可读自己的回收站行）。

### 补 deleted_at 列（547/548/549）

- `love_wall_posts` 与 `app_announcements` 补 `deleted_at` timestamptz（posts 与 album_photos 生产库已有，不动）。
- posts 的 `p_sel` 按生产实况收紧：可见分支加 `deleted_at is null`（20261205 批次同款写法；作者本人与管理员仍可见自己删掉的动态）。
- 三个公开读函数各加一行 `deleted_at is null`（原文一字不动，只加过滤）：`love_wall_published()`、`public_app_announcements()`、`admin_list_app_announcements()`。

## §3 内部函数（不对外 grant，只供 Edge Function 调）

- `internal_verify_api_key(p_key_hash text)` returns jsonb，SECURITY DEFINER + `search_path ''`，只 grant 给 service_role。哈希格式不对 → `{valid: false, reason: 'invalid key format'}`；查不到 → `'unknown key'`；已吊销 → `'revoked'`；已过期 → `'expired'`；过去 1 分钟调用数 ≥ per_minute_limit → `{valid: false, reason: 'rate limited', key_id, per_minute_limit, used_in_window}`；通过 → `{valid: true, key_id, consumer_id, scopes, per_minute_limit, used_in_window}`。
- `internal_log_api_key_usage(p_key_id bigint, p_endpoint text, p_status_code integer)` returns void，SECURITY DEFINER + `search_path ''`，只 grant 给 service_role。endpoint 校验 ∈ ('posts', 'members.stats')，写一行 api_key_usage。

## §4 RPC（全部 SECURITY DEFINER + `search_path ''` + 函数内权限校验 + 写 admin_audit_logs）

### 开放 API（538~546）

- `admin_create_api_consumer(p_name text, p_purpose text default '')` returns jsonb，**仅 super_admin**。校验：名称去空白后 1~100 字、用途 ≤ 500 字。返回消费者行。
- `admin_list_api_consumers()` returns jsonb，**仅 super_admin**。行含 id / name / purpose / key_count（该消费者的 Key 数）/ created_by / created_at / updated_at。
- `admin_issue_api_key(p_consumer_id bigint, p_scopes text[], p_per_minute_limit integer default 60, p_expires_at timestamptz default null)` returns jsonb，**仅 super_admin**。校验：消费者存在；scopes 1~2 个、⊆ 两项、无重复；per_minute_limit 1~1000；expires_at 在未来。Key = `'cm_live_' || encode(gen_random_bytes(24), 'hex')`；库里只存 `key_hash = SHA-256 hex` + `key_prefix = 前 12 字符`。返回 Key 行 + `key` 明文（**只返回这一次**）+ `key_fingerprint`（hash 前 12 位）。写审计。
- `admin_list_api_keys(p_consumer_id bigint default null)` returns jsonb，**仅 super_admin**。行含 id / consumer_id / key_prefix / key_fingerprint / scopes / per_minute_limit / expires_at / revoked_at / created_by / created_at / updated_at；**不含明文、不含完整哈希**。
- `admin_revoke_api_key(p_key_id bigint)` returns jsonb，**仅 super_admin**。置 revoked_at = now()（已吊销的返回 `{revoked: false, reason}`）；吊销立即生效（验签时校验 revoked_at）。写审计。
- `admin_list_api_key_usage(p_key_id bigint default null, p_days integer default 7)` returns jsonb，**仅 super_admin**。按 Key、按天汇总：行含 day / key_id / endpoint / calls / ok / rate_limited（429 次数单列）；p_days 校验 1~90。

### 回收站（547~555）

- `trash_delete_content(p_kind text, p_original_id text)` returns jsonb。kind ∈ post / confession / announcement / photo。权限：动态与表白只许作者本人或管理员；公告只许管理员（成员删公告报 42501）；照片只许作者本人或管理员。行为：快照原行（`to_jsonb`）→ 写 trash_items 行（expires_at = now() + 30 天）→ 置原行 deleted_at（照片是相册封面时先切封面到同相册另一张照片）。写审计。
- `restore_trash_item(p_trash_id bigint)` returns jsonb。只许删除本人（deleted_by）或 super_admin（554；管理员恢复别人删的报 42501，管理员恢复自己删的允许）。关联检查（555）：原行没了 / 作者没了 / 照片的相册没了 → 明确报错不恢复。恢复：清原行 deleted_at → trash 行记 restored + restored_at。写审计。
- `list_my_trash_items()` returns jsonb。本人回收站列表（553；按 deleted_at 倒序；行含 kind / original_table / original_id / preview（快照里的标题或正文前 100 字）/ deleted_at / expires_at / status）。
- `admin_list_trash_items(p_kind text default null, p_status text default null, p_limit integer default 50, p_offset integer default 0)` returns jsonb `{total, rows}`，**admin / super_admin**（552）。kind / status 校验 ∈ 枚举；limit 1~100。行含 id / kind / original_table / original_id / deleted_by / preview / status / deleted_at / expires_at / restored_at / purged_at。
- `admin_purge_trash_item(p_trash_id bigint)` returns jsonb，**仅 super_admin**。不是 trashed 状态返回 `{purged: false, reason}`；真删原行（只删行，不清 storage 文件——见 §8 已知限制）→ trash 行记 purged + purged_at。写审计。
- `admin_purge_trash_items(p_trash_ids bigint[])` returns jsonb `{purged, skipped}`，**仅 super_admin**。逐个调单条彻底删除，失败的行跳过并计数。写审计（每条成功的）。

## §5 Edge Function public-api（slug `public-api`，verify_jwt=false）

- 部署：`supabase functions deploy public-api --no-verify-jwt`（调用方无本站 JWT；先例 recruit-apply --no-verify-jwt）。
- Key 提取：`X-API-Key` 头优先、`apikey` 查询参数次之（Kong key-auth 同款）；SHA-256 哈希后调 `internal_verify_api_key`。
- 路由（pathname 后缀）：
  - `GET /posts?limit=20`：公开动态列表（section='feed'、未删、可见；limit 1~50 默认 20）。须 scope `posts.read`。
  - `GET /members/stats`：成员统计（入班总数）。须 scope `members.stats`。
  - `POST /verify`：只验 Key，返回 `{valid, scopes, per_minute_limit, ...}`，不读业务表（541 的 verify_api_key 前置调用入口）。
  - `GET /ping`：部署 tick 用，只回 `{ok: true}`，不认 Key、不读库。
- 返回码：401 未带 Key / Key 无效（reason：unknown key / revoked / expired）；403 scope 不足（Kong ACL 同款 403）；429 超每分钟限额，带 `RateLimit-Limit` / `RateLimit-Remaining` / `RateLimit-Reset: 60` 头 + `Retry-After`（546；窗口 60 秒，限额取 Key 的 per_minute_limit）；400 参数错；404 未知路由；200 业务数据。
- 用量：每次调用（成功、403、429 都记）经 `internal_log_api_key_usage` 记一行；未知 Key 无 key_id 不记行。

## §6 Edge Function trash-cleanup（slug `trash-cleanup`，verify_jwt=true）

- 部署：`supabase functions deploy trash-cleanup`。
- 鉴权（emit-webhook 同款）：内部 = apikey == service key 或 Bearer service_role JWT；否则管理员手动触发：Bearer 用户 JWT + `my_role()` in ('admin', 'super_admin')。
- 动作：
  - `list-expired`：只列出已过期（expires_at <= now()、status='trashed'）的清单（含完整快照），不删东西；limit 100。
  - `purge`：`{ids}`——只清调用方给的 id（应与第 1 步的清单一致）：删原行 + 尽力清 media 桶文件（快照里的 storage 路径，非 http(s) 的路径，尽力而为、失败不阻断）+ 回收站行记 purged。返回含快照的清单。
  - `ping`：只验身份，不删东西。
- 返回码：401 未登录、403 非管理员、400 参数错、200 汇总。

## §7 每日清理 cron（551）

- `~/workspace/tools/trash-cleanup-tick.py`（抄 emit-webhook-tick.py 模式：Management API 取 legacy service_role JWT + curl 子进程 POST，密钥只放进程内存、不进 argv、不落盘），建议每天 03:30 跑。
- 两步走：先调 `list-expired` 拿清单（含完整快照）写 `~/workspace/backups/trash-cleanup-YYYYMMDD-HHMMSS.json`，写盘失败就停、什么都不清；再调 `purge {ids}` 只清清单里的 id。
- EF 未部署前不要建 cron（建了也会失败）。

## §8 测试

- PGlite 回归 `scripts/test-openapi-recycle-sql.mjs`（照第 14 批 harness）：fixture 含 auth / private 二级 PIN 表 / profiles / posts / love_wall_posts / app_announcements / album_photos / albums / member_presence / user_blocks / admin_audit_logs、生产原样 my_role、pgcrypto（extensions schema）、posts 生产实况策略。**2026-12-31 跑通：ALL PASS**（9 组断言：建表/RLS、消费者超管专属含 PIN 门、发 Key 明文一次 + SHA-256 存储 + scope 校验、验签/限流 429/用量/吊销、动态回收站全流程 + RLS 隐藏 + 恢复权限 + purge、表白公开列表过滤、公告成员禁删 + 弹窗/后台列表过滤、照片恢复 + 关联检查、列表筛选分页 + 批量清空）。
- 测试期间抓到并修了两个真问题：部分唯一索引（全量唯一约束拦第二次恢复）、测试用例里“管理员恢复自己删的本就允许”的用例写错。
- 生产验证（待执行，迁移未上生产库）：迁移执行后回读四表 + 补列；发一把测试 Key 调 public-api /posts 与 /members/stats 各一次 → 回读用量行；吊销 → 再调回 401；删一条测试动态 → 回读 trash 行 → 恢复 → 回读原行 deleted_at 已清；测试 Key 与测试 trash 行删净，不留测试数据。

## §9 未移植 / 不做 / 已知限制

- Kong 的插件热加载、声明式配置（decK）、多工作区、OAuth2/JWT 插件——本批不做。
- Directus 的修订历史页、字段级快照、Flow 自动化——本批不做。
- 已知限制（已写进迁移注释）：
  - 直接硬删绕过回收站的 RLS 路径仍存在（预存行为，UI 已改走 RPC）；管理员手动 purge 清不了 storage 文件（只有每日清理 EF 清）。
  - 照片是封面时删除先切封面、恢复后封面不自动切回。
  - 恢复只许本人或超管；管理员恢复别人删的报 42501（554 按此口径）。
  - 广播（admin_broadcasts）未纳入回收站（规格只写“公告”，取 app_announcements）。

## §10 文件清单

- `supabase/migrations/20261231020000_wo55_big15_openapi_recycle.sql`（4 张表、补列、公开读函数收紧、内部函数 2 个、RPC 12 个）
- `supabase/functions/public-api/index.ts`（开放 API Edge Function，verify_jwt=false）
- `supabase/functions/trash-cleanup/index.ts`（每日清理 Edge Function，verify_jwt=true）
- `docs/wo55-big15-openapi-contract.md`（本文件）
- `scripts/test-openapi-recycle-sql.mjs`（PGlite 回归；`npm run test:openapi-recycle-sql`）
- 主站前端：`src/lib/trash.ts`（新建）、`src/components/PostList.tsx`、`src/pages/MePosts.tsx`（新增回收站区块）、`src/pages/LoveWall.tsx`、`src/pages/AlbumDetail.tsx`、`src/lib/database.types.ts`（补 3 条 RPC 类型）
- 管理后台（qznb-admin 仓）：`src/utils/openApi.ts`、`src/utils/recycleBin.ts`、`src/views/admin/openApi/index.vue`、`src/views/admin/recycleBin/index.vue`、`src/views/admin/appCenter/index.vue`（公告删除按钮）、`src/router/modules/admin.ts`、`src/locales/langs/zh.json`、`src/locales/langs/en.json`、`docs/open-api-admin.md`、`docs/recycle-bin-admin.md`
- `~/workspace/tools/trash-cleanup-tick.py`（每日清理 tick 脚本，不在仓里）
