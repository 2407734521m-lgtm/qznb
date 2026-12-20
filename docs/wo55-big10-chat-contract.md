# 工单 #55 第 10 批（491~500）班级群聊后端契约

> 后端：qznb 仓，迁移 `supabase/migrations/20261220150000_wo55_big10_chat_rooms.sql`，
> 回归 `scripts/test-group-chat-sql.mjs`（PGlite 编造数据，全过）。
> 前端由另一任按本文档写，**不许自拟 RPC 名、参数与表名**。
> 模型只借 Rocket.Chat 的群聊做法（频道公开/私有、成员与角色、已读回执、
> @提及、禁言、撤回、解散软删）；Rocket.Chat 是 Meteor + Mongo 栈，没法原样
> 跑在本站 Supabase 架构上，代码按本站表结构与 RPC 口径自己写。`ee/` 目录
> 没碰（核心 MIT 部分只借模型，不抄商业代码）。

## 0. 先说清楚：没有 `chat_rooms` 表

实查生产库后决定复用已有群聊结构，不另建平行表（重复建表违反“优先复用
现有结构”规矩，且现有群聊拿不到新功能）：

| 任务里的名字 | 实际对应的表 | 说明 |
| --- | --- | --- |
| `chat_rooms` | `conversations`（`conversation_type = 'group'` 的行） | 491 以扩展列实现：`visibility`、`dissolved_at`、`dissolved_by` |
| `chat_room_members` | `conversation_members`（群行） | 角色 `owner` / `admin` / `member`、加入时间已有，492 不动表 |
| 群消息 | `messages`（`conversation_id` 即房间 id） | 493 不加 `room_id`、不建 `chat_room_messages`，复用 `m_sel` / `m_ins` 口径 |
| `chat_room_reads` | 新表 `chat_room_reads` | 495，逐条已读回执 |
| （@提及） | 新表 `chat_message_mentions` | 496 |
| （群禁言） | 新表 `chat_room_mutes` | 498，群级禁言 |

已验证存在的旧口径（前端继续用，不许改名）：
`create_group_conversation`、`add_group_members`、`remove_group_member`、
`rename_group_conversation`、`leave_group_conversation`、
`transfer_group_ownership`、`my_group_conversations`、
`get_group_conversation_details`、`delete_chat_message`（本人撤回）、
`edit_chat_message`、`mark_conversation_read`（水位式已读）、
`forward_chat_message`（已有禁言门控，见 §5）。

## 1. 表结构

### 1.1 `conversations` 新增列

| 列 | 类型 | 说明 |
| --- | --- | --- |
| `visibility` | `text NOT NULL DEFAULT 'private'`，CHECK `('public','private')` | 公开群：任何已入班成员可列表、加入；私有群：仅邀请。私聊恒为 `private` |
| `dissolved_at` | `timestamptz NULL` | 解散时间；NULL = 正常。解散只软删，消息与成员行保留 |
| `dissolved_by` | `uuid NULL` → `profiles(id)` | 解散人（站管或群主） |

### 1.2 `messages` 新增列

| 列 | 类型 | 说明 |
| --- | --- | --- |
| `recalled_by` | `uuid NULL` → `profiles(id)` | 撤回人；NULL = 未撤回 |
| `recalled_at` | `timestamptz NULL` | 撤回时间；NULL = 未撤回 |

撤回过的消息 `body = ''`、`deleted_at` 非空（与 `delete_chat_message` 同款），
行不删。

### 1.3 新表 `chat_room_reads`（495）

| 列 | 类型 | 说明 |
| --- | --- | --- |
| `message_id` | `bigint` → `messages(id)` ON DELETE CASCADE | 群消息 |
| `profile_id` | `uuid` → `profiles(id)` ON DELETE CASCADE | 已读成员 |
| `read_at` | `timestamptz NOT NULL DEFAULT now()` | 已读时间 |

主键 `(message_id, profile_id)`。发信人不记行。只读不写：RLS 只授 SELECT
（群成员可读），写操作只走 `mark_room_message_read`。

### 1.4 新表 `chat_message_mentions`（496）

| 列 | 类型 | 说明 |
| --- | --- | --- |
| `message_id` | `bigint` → `messages(id)` ON DELETE CASCADE | 群消息 |
| `mentioned_profile_id` | `uuid` → `profiles(id)` ON DELETE CASCADE | 被 @ 的成员 |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | |

主键 `(message_id, mentioned_profile_id)`。只读不写：RLS 只授 SELECT
（群成员可读），写操作只走 `send_room_message` 内解析。

### 1.5 新表 `chat_room_mutes`（498）

| 列 | 类型 | 说明 |
| --- | --- | --- |
| `id` | `uuid PK DEFAULT gen_random_uuid()` | 禁言记录 id |
| `room_id` | `bigint` → `conversations(id)` ON DELETE CASCADE | 群 |
| `profile_id` | `uuid` → `profiles(id)` ON DELETE CASCADE | 被禁言成员 |
| `muted_by` | `uuid NULL` → `profiles(id)` | 操作人 |
| `reason` | `text NOT NULL` | 理由，8~500 字 |
| `expires_at` | `timestamptz NULL` | 到期；NULL = 长期，直到手动解除 |
| `revoked_at` | `timestamptz NULL` | 解除时间；NULL = 生效中 |
| `revoked_by` | `uuid NULL` → `profiles(id)` | 解除人 |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | |

同群同人同时只留一条未撤销记录（部分唯一索引），再禁言先撤销旧的。
只读不写：RLS 只授 SELECT（群成员可读，本人可读自己的行），写操作只走
管理 RPC。

## 2. RPC 目录

全部函数 `SECURITY DEFINER + SET search_path TO ''`，只授 `authenticated`。
错误一律以 Postgres 异常抛出，前端按 `error.code` / `error.message` 处理
（`42501` 未授权、`22023` 参数/状态非法、`P0001` 未带错误码的旧式 raise，
只出现在复用的旧函数里）。

### 2.1 成员用 RPC

#### `send_room_message(p_room_id bigint, p_body text, p_reply_to_id bigint default null) returns bigint`（494 + 496）

发群文字消息，返回新消息 id。

- 前置检查（按顺序）：登录且已入班 → `chat` 功能开关开着 → 群存在且是群
  → 未解散 → 是群成员 → 全站禁言放行（`member_moderation_allows('chat')`，
  与 `forward_chat_message` 审计第 3 批 C-04 同款）→ 未被群禁言 →
  正文 1~2000 字 → 正文不是媒体体 → 回复目标在本群内。
- 媒体消息（`[[im-image:` / `[[im-audio:` / `[[im-video:` / `[[im-file:`）
  **不走本 RPC**，仍走直接 INSERT（与私聊同款流程），受新增 RLS 策略
  `md_room_send_guard` 约束（已解散群、群内禁言直接拦）。
- 回复：`p_reply_to_id` 须是本群已有的消息 id，否则 `22023`。

#### `mark_room_message_read(p_message_id bigint) returns bigint`（495）

记一条群消息已读，返回该消息当前已读人数。

- 非群消息报 `42501`；非群成员报 `42501`。
- 发信人读自己的消息不记行，只返回人数。
- 隐私口径与 `mark_conversation_read` 一致：`profile_notification_preferences`
  里 `chat.sendReadReceipts` 关着时不写回执行（人数不涨）；未读水位
  `last_read_message_id` 始终向前推进（清未读与回执开关无关）。

#### `get_room_message_reads(p_message_id bigint) returns table(profile_id uuid, username text, display_name text, read_at timestamptz)`（495）

查一条消息谁已读，按 `read_at` 升序。`display_name` 遵 `profile_privacy.show_name`
（关着返回 null；`username` 恒返回）。

#### `list_public_rooms() returns table(room_id bigint, group_name text, member_count bigint, created_at timestamptz, last_message_at timestamptz)`（491）

列出未解散的公开群，按最近消息倒序。匿名调返回空列表（与
`my_group_conversations` 同款，不报错）。

#### `join_public_room(p_room_id bigint) returns void`（491）

加入公开群。私有群 / 已解散群 / 不存在的群报 `42501`；已是成员报 `22023`
`already a member`；满 50 人报 `22023`。加入不要求好友关系（这就是公开
频道的本意）。

#### `is_room_muted(p_room_id bigint) returns boolean`

查调用者当前是否被禁言于本群（未撤销且未过期）。前端可用它在输入框处
显示“你已被禁言”态。

### 2.2 管理 RPC（498，站管口径）

除注明外，全部要求 `my_role()` 为 `admin` / `super_admin`（含二级 PIN 门：
未完成二级 PIN 验证的管理员会话按成员处理，报 `42501 not authorized`）。

| RPC | 参数 | 返回 | 说明 |
| --- | --- | --- | --- |
| `admin_create_room` | `p_group_name text, p_visibility text default 'private', p_member_ids uuid[] default '{}'` | `bigint`（房间 id） | 后台建群。不限好友关系（班级频道用），只要求对方已入班；创建者本人可单独成群；上限 50 人。群名 1~40 字 |
| `admin_set_room_visibility` | `p_room_id bigint, p_visibility text` | `void` | 改公开/私有。站管或群主可改；已解散群报 `22023` |
| `admin_list_rooms` | `p_include_dissolved boolean default false, p_limit integer default 50, p_offset integer default 0` | `jsonb {rooms: [...], total: n}` | 后台群列表。`limit` 钳制 1~100。每项：`id, group_name, visibility, member_count, created_by, created_at, dissolved_at, dissolved_by, last_message_at` |
| `admin_list_room_messages` | `p_room_id bigint, p_limit integer default 50, p_before_id bigint default null` | `jsonb {messages: [...]}` | 备查：读任意群（含已解散）的消息原文，倒序，`p_before_id` 用于翻页。每项：`id, sender_id, sender_username, body, created_at, deleted_at, recalled_by, recalled_at, reply_to_id, forwarded_from_message_id`。撤回过的消息 `body` 为 `''`，原文摘要只在 `admin_audit_logs` 里 |
| `admin_room_add_member` | `p_room_id bigint, p_member_ids uuid[]` | `integer`（新增人数） | 后台加人。不限好友关系；已解散群报 `22023`；满 50 人报 `22023`；重复加的不计入 |
| `admin_room_remove_member` | `p_room_id bigint, p_target_profile_id uuid` | `void` | 后台移人。群主不能直接移（须先转让群主，报 `22023`）；不在群里报 `22023` |
| `admin_room_mute_member` | `p_room_id bigint, p_target_profile_id uuid, p_reason text, p_duration_hours integer default null` | `uuid`（禁言记录 id） | 群禁言。见 §5 |
| `admin_room_unmute_member` | `p_room_id bigint, p_target_profile_id uuid, p_reason text` | `void` | 解除群禁言。没禁言报 `22023` |

### 2.3 解散 / 恢复（499）

#### `admin_dissolve_room(p_room_id bigint, p_reason text) returns void`

解散群。站管或群主可解散；其他人报 `42501`。理由 8~500 字（与禁言同款，
审计才有意义），否则 `22023`。已解散的再解散报 `22023`。

效果：只置 `dissolved_at` / `dissolved_by`（软删）。消息与成员行一律保留。
解散后：发消息报 `22023`、加成员报 `22023`、直接 INSERT 报 `42501`（RLS 策略）；
`my_group_conversations` 不再列出该群；成员仍可查详情与历史消息（留档）；
后台 `admin_list_room_messages` 可查全部消息备查。解散会给全体成员
（除操作人外）发 `type='notice'` 通知。

#### `admin_restore_room(p_room_id bigint) returns void`

恢复已解散的群（清掉软删标记）。同一批人可解散（站管或群主）。未解散的群
恢复报 `22023`。

### 2.4 撤回（500）

#### `recall_room_message(p_message_id bigint, p_reason text default null) returns void`

撤回群消息。允许：发信人本人、群主、群管、站管（`my_role()` admin /
super_admin）。其他人报 `42501`。私聊消息不走这里（报 `22023`
`use delete_chat_message for direct messages`，仍用 `delete_chat_message`）。

效果：行不删；`body` 清空、`deleted_at` / `recalled_by` / `recalled_at`
置值、`edited_at` 清空；该消息的 `message_reactions` 删除。非本人撤回时
写 `admin_audit_logs`（`action='room_message_recalled'`，`target`=原发信人，
`detail` 含 `room_id` / `message_id` / `reason` / 原文前 200 字 `excerpt`）；
本人撤回不写审计（与 `delete_chat_message` 同款）。无时间限制；已撤回的
再撤回报 `42501`。

## 3. 改动的旧 RPC

| RPC | 改动 | 兼容性 |
| --- | --- | --- |
| `create_group_conversation` | 加可选参数 `p_visibility text default 'private'` | 旧的双参调用不受影响 |
| `add_group_members` | 已解散群拒绝加人（`22023 group is dissolved`） | 其余不变 |
| `my_group_conversations` | 多返 `visibility`、`dissolved_at` 两列；排除已解散群 | 旧列顺序与含义不变，新增列在末尾 |
| `get_group_conversation_details` | 多返 `visibility`、`dissolved_at` 两列 | 已解散群仍可查详情（留档） |
| `chat_private.is_conversation_member` | 群分支改为“成员身份即准入”；私聊分支一字不动 | 见 §4 |

## 4. `is_conversation_member` 群分支改写（必读）

原实现要求调用者与至少一位群成员是好友、且与任何群成员无拉黑关系。
公开频道 / 后台建群的成员之间未必互为好友，按原口径他们读不到群消息、
发不出消息（前端消息列表走 `messages` 表 RLS SELECT，`m_sel` 用的就是
这个函数），491 的“公开”根本跑不通；且原口径下群里任意两人拉黑会导致
双方都看不见整个群。

改后：群组只要求登录 + 已入班 + 成员行存在。私聊分支一字不动（仍要求
好友 + 无拉黑）。拉黑只作用于私聊与好友关系，**不屏蔽群内消息**；群内
违规走群禁言 / 撤回 / 举报。回归测试覆盖：无好友的成员能读能发、
私聊好友门与拉黑门仍在。

## 5. 禁言口径（两层，不要混）

| 层 | 生效范围 | 判断 | 管理入口 |
| --- | --- | --- | --- |
| 全站禁言 | 全站私聊 + 群聊 | `member_moderation_allows('chat')`：`admin_private.member_moderation_actions` 里未撤销未过期的 `chat_mute` / `interaction_suspend` | 既有 `admin_apply_member_moderation`（仅超管） |
| 群禁言 | 只禁本群 | `is_room_muted(room_id)`：`chat_room_mutes` 里未撤销未过期 | 本批 `admin_room_mute_member`（站管） |

- `send_room_message` 同时查两层（全站那道就是 `forward_chat_message`
  漏掉过的检查——审计第 3 批 C-04 已给转发补上，生产库已核实存在；
  本批群发照抄同款）。
- 直接 INSERT 发消息：全站禁言由既有 restrictive 策略
  `md_messages_insert_guard` 拦；群禁言与已解散由新增 restrictive 策略
  `md_room_send_guard` 拦。两个策略都必须是 restrictive——多个
  permissive 策略是 OR 关系，写成 permissive 会被 `m_ins` 直接放行。
- `admin_room_mute_member` 口径与全站 `admin_apply_member_moderation` 对齐：
  理由 8~500 字、时长 `1 / 24 / 72 / 168` 小时或永久（`null`）；只针对
  普通成员（`role='member'` 的 profile），不禁管理员、不禁自己；写审计
  （`action='admin_room_mute_applied'`，`target`=被禁言人）+ 通知被禁言人
  （`type='notice'`）。再禁言先撤销旧记录。`admin_room_unmute_member`
  理由 1~500 字。
- `conversation_members.muted` 是“本会话消息免打扰”开关，不是禁言；
  @ 提醒不受它影响（@ 是显式点名，仍发通知）。

## 6. @ 提及格式（496）

- 写法：`@用户名`，@ 后须用空格或标点分隔，例如 `@千栀 大家好`、
  `@alice-test 看一下`。`@千栀你好` 这种无分隔写法匹配不到（不报错、
  不提醒）。
- 用户名精确匹配；**用户名在本站不唯一**（生产有 1 组重名），同名群成员
  全部提醒，前端 @ 选择器须同时显示用户名与展示名供区分。
- `@all` / `@全体成员`：提醒除发信人外全体成员。
- 被 @ 者收到 `notifications` 行：`type='room_mention'`，
  `title='群聊 @提醒'`，`body='<发信人> 在「<群名>」@了你：<正文前 100 字>'`，
  `link='/chat/<room_id>'`，`is_read=false`。发信人名遵
  `profile_privacy.show_name`（关着用用户名）。
- 前端 @ 选择器插入时请在用户名后补一个空格，否则后端解析不到。
- 未知用户名静默忽略（不建提醒行、不报错）。

## 7. 已读回执（495）

- 逐条回执是新增能力；旧的水位式已读（`mark_conversation_read`、
  `last_read_message_id` / `last_receipt_message_id`、未读数）一字不动，
  两者并存：`mark_room_message_read` 同时推进水位。
- 前端在消息列表里展示“已读 N 人”用 `mark_room_message_read` 的返回值；
  点开“谁已读”用 `get_room_message_reads`。
- 用户在设置里关掉“发送已读回执”后，`mark_room_message_read` 不写行、
  人数不涨（与 `mark_conversation_read` 同款隐私口径）。

## 8. RLS 口径

- `messages` / `conversations` / `conversation_members`：成员可读
  （`chat_private.is_conversation_member`），非群成员绝不能读到群消息。
- 新表 `chat_room_reads` / `chat_message_mentions` / `chat_room_mutes`：
  RLS 已启用，只授 SELECT（群成员可读；禁言行本人可读自己的），
  INSERT / UPDATE / DELETE 无策略、无授权，只能走 SECURITY DEFINER RPC。
- `notifications`：仅本人可读（既有 `nt_sel`）。

## 9. 错误码速查

| code | 含义 | 常见触发 |
| --- | --- | --- |
| `42501` | 未授权 | 未登录 / 未入班 / 非群成员 / 成员调管理 RPC / 未完成二级 PIN 的管理员调管理 RPC / 全站或群禁言中发言 / 直接 INSERT 被 RLS 策略拦住 |
| `22023` | 参数或状态非法 | 群名长度、可见性取值、消息正文长度、媒体体、回复串群、已是成员、满 50 人、已解散群操作、禁言理由/时长、未禁言时解禁、已解散时再解散、未解散时恢复、私聊走群撤回 |
| `P0001` | 旧式 raise（无错误码） | `create_group_conversation` 的好友门（“must be your friends”）、成员不可用 |

## 10. 前端集成提示

- 群列表继续用 `my_group_conversations()`（已解散群自动排除）；公开群
  发现用 `list_public_rooms()`；群详情用 `get_group_conversation_details()`。
- 消息列表继续直接读 `messages` 表（RLS 已覆盖群成员）；发文字走
  `send_room_message`；发媒体继续直接 INSERT（与私聊同款流程）。
- 新通知类型：`room_mention`（@提醒，`link='/chat/<room_id>'`）、
  `notice`（解散 / 恢复 / 禁言 / 解禁通知；解散那条 `link` 为 null，
  点按回消息中心）。
- `my_role()` 未完成二级 PIN 时返回 `member`：后台群管理页签须先过
  二级 PIN，否则管理 RPC 全报 `42501`（不是 bug）。
- 解散是软删：前端不要把已解散群当成“不存在”——详情与历史仍可查，
  只是列表不显示、不能发言；恢复后可继续发言。
