# 工单 #55 第 11 批（501~510）积分 / 徽章 / 等级成长体系后端契约

> 后端：qznb 仓，迁移 `supabase/migrations/20261220160000_wo55_big11_points.sql`，
> 回归 `scripts/test-points-sql.mjs`（PGlite 编造数据，全过）。
> 前端由另一任按本文档写，**不许自拟 RPC 名、参数与表名**。
> 直接抄 qcod/laravel-gamify（https://github.com/qcod/laravel-gamify，
> master 分支 2026-12-20 实查）：迁移里的表定义、PointType 的分值规则、
> BadgeType 的 qualifier 判定、badge_levels 等级分段，能原样搬就原样搬；
> PHP/Laravel 包无法原样跑在本站 TypeScript + Supabase 架构上，抄不过来的
> 部分按原样逐行移植成 SQL，只改必须适配本站的地方（表名、列名、RPC 名、
> uuid 主键），不重新设计模型、不自己发明规则。
> 许可证：仓库根 `LICENSE.md` 实查为 **MIT**（Copyright (c) QCode.in
> <saquibeweb@gmail.com>），GitHub API 的 license 字段同样是 MIT；
> **清单里记的 GPL-3.0 是错的，以实查为准**。来源与许可证已记入
> `THIRD_PARTY_NOTICES.md`（含 MIT 全文）。
> 数据库类型定义（`src/lib/database.types.ts`）待前端批跑 `npm run types:gen`
> 补齐，本批不动前端文件。

## 0. 实查结论（动手前已核对生产库，不凭空猜）

| 任务里的名字 | 实际对应的表 / 函数 | 说明 |
| --- | --- | --- |
| 发动态 | `posts`（`id bigint, author_id uuid, content, image_url, created_at, deleted_at, section='feed', moderation_status`） | **没有发布 RPC**：前端 `PostList.tsx:460` 直接 `supabase.from('posts').insert(...)`，走 RLS `p_ins`（`is_member() AND author_id = auth.uid() AND site_feature_enabled('posts')`）。506 埋点只能用 `AFTER INSERT` 触发器 |
| 被点赞 | `post_likes`（`post_id bigint, profile_id uuid`），主键 `(post_id, profile_id)`，外键 `posts(id)` / `profiles(id)` 均 `ON DELETE CASCADE` | **没有点赞 RPC**：前端 `PostList.tsx:528` 直接 `supabase.from('post_likes').insert(...)`，走 RLS `l_ins`（`is_member() AND profile_id = auth.uid()`）。507 被点赞埋点用 `AFTER INSERT` 触发器，记给动态作者 |
| 活动签到 | `events`（`id bigint, ...`）+ `event_regs`（`event_id bigint, profile_id uuid, status text 默认 'registered', checked_in_at timestamptz NULL`） | 报名走 `member_event_signup(p_event_id)`；签到走 `admin_event_checkin(p_event_id, p_profile_id, p_checked)`：仅 `status='registered'` 的行可签到，`p_checked=true` 时 `checked_in_at = now()`，否则清 NULL；门控是 `my_role() in ('admin','super_admin')`。本批**不动这两个 RPC**，507 签到埋点用 `event_regs` 的 `AFTER UPDATE` 触发器 |
| 角色口径 | `my_role()` | `SECURITY DEFINER + search_path ''`；admin / super_admin 未完成二级 PIN 验证的会话返回 `'member'`，管理员 RPC 走 `my_role()` 即含 PIN 门，本批不绕 |
| 成员口径 | `is_member()` | `profiles.joined`（`auth.uid()`） |
| 命名 | `point_ledger` / `badges` / `member_badges` / `member_level` / `award_points` 等 | 生产库均不存在，无冲突 |

## 1. 表结构（上游 `create_gamify_tables` 迁移的移植）

### 1.1 `point_ledger`（501，积分账本 ← 上游 `reputations`）

| 列 | 类型 | 上游对应 | 说明 |
| --- | --- | --- | --- |
| `id` | `bigint` 主键，identity | `id` increments | |
| `profile_id` | `uuid` → `profiles(id)` `ON DELETE CASCADE` | `payee_id` | 受益成员（上游 payee） |
| `points` | `integer NOT NULL`，`CHECK (points <> 0)` | `point` mediumInteger 默认 0 | 有符号变动值；正数 = 发分，负数 = 扣分/纠正 |
| `reason` | `text NOT NULL`，`CHECK IN ('post_published','event_checkin','post_liked','manual')` | `name`（PointType 名） | 变动原因，即 PointType 名 |
| `ref_type` | `text NULL`，`CHECK IN ('post','event')` | `subject_type`（morph 类） | `ref_id` 指向什么；手动发分无关联对象时为 NULL |
| `ref_id` | `bigint NULL` | `subject_id` | `posts.id` 或 `events.id` |
| `actor_id` | `uuid NULL` → `profiles(id)` `ON DELETE SET NULL` | —（501 列清单要求） | 操作人/触发人：发动态 = 作者本人；被点赞 = 点赞人；签到 = 执行签到的管理员；手动 = 发分的超管 |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | `timestamps` 的一半 | 上游另有 `updated_at`，账本行不可变，本站不移植 |

余额**不存字段**，永远是 `sum(points)`（`member_level` 视图与各读接口现算）。
上游另在 users 表缓存 `reputation` 列（`add_reputation_on_user_table` 迁移），
本站按任务 501 口径只用账本求和，不另加缓存列、避免双源。
去重：唯一索引 `(profile_id, reason, ref_type, ref_id, actor_id) WHERE ref_id IS NOT NULL`——
上游 `allowDuplicates=false` 的移植（夹具 `FakeCreatePostPoint` 设
`public $allowDuplicates = false`，同一 subject 只记一次）。
RLS：`pl_sel`——本人读自己的账本；`my_role()` 为 admin / super_admin（PIN 已验证）可读全部。
只授 `select` 给 `authenticated`，不授 insert/update/delete；写账本只走 `SECURITY DEFINER` 函数。

### 1.2 `badges`（502，徽章定义 ← 上游 `badges`）

| 列 | 类型 | 上游对应 | 说明 |
| --- | --- | --- | --- |
| `id` | `uuid` 主键 | `id` increments | 本站 uuid 主键是必须适配处 |
| `name` | `text NOT NULL UNIQUE` | `name` | 徽章名（上游默认名 = 类名转词组，见 §5） |
| `icon` | `text NOT NULL DEFAULT ''` | `icon` | 图标路径（上游默认图标见 §5） |
| `description` | `text NOT NULL DEFAULT ''` | `description` | |
| `level` | `smallint NOT NULL DEFAULT 1`，`CHECK (level IN (1,2,3))` | `level` tinyInteger 默认 1 | 徽章 level（上游 `config/gamify.php` 的 `badge_levels`） |
| `rule` | `jsonb NOT NULL`，见 §5 的 CHECK | `qualifier($user)` 方法 | 解锁判定规则 JSON（`BadgeType::qualifier()` 的移植） |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | `timestamps` 的一半 | |

RLS：`b_sel`——登录成员都可读（徽章墙展示）。只授 `select`。本批不提供徽章增删改 RPC，
徽章定义由迁移播种；以后要后台管理再另立项。

### 1.3 `member_badges`（503，成员徽章 ← 上游 `user_badges`）

| 列 | 类型 | 上游对应 | 说明 |
| --- | --- | --- | --- |
| `profile_id` | `uuid` → `profiles(id)` `ON DELETE CASCADE` | `user_id` | |
| `badge_id` | `uuid` → `badges(id)` `ON DELETE CASCADE` | `badge_id` | |
| `unlocked_at` | `timestamptz NOT NULL DEFAULT now()` | `created_at` | 解锁时间 |

主键 `(profile_id, badge_id)`。只由 `internal_check_badges` 写。
RLS：`mb_sel`——徽章是公开成就，登录成员可读任何人的解锁记录（个人页徽章展示）。
只授 `select`。

## 2. RPC 目录

全部函数 `SECURITY DEFINER + SET search_path TO ''`，显式 `revoke ... from public, anon`，
公开 RPC 只 `grant execute` 给 `authenticated`；内部函数（`internal_*`）与触发器函数
**不对 `authenticated` 开放**。
错误一律以 Postgres 异常抛出，前端按 `error.code` / `error.message` 处理：
`P0001`（本批全部业务错误：`not authenticated` / `forbidden` / `invalid points` /
`invalid ref_type` / `invalid limit` / `member not found`）、`42501`（RLS 拒绝直接写表）、
`23514`（徽章规则 / level CHECK）。

### 2.1 `award_points`（504，手动发分）

```
award_points(p_profile_id uuid, p_points integer,
             p_ref_type text DEFAULT NULL, p_ref_id bigint DEFAULT NULL)
  RETURNS jsonb
```

- 权限：仅 `my_role() = 'super_admin'`。未登录报 `not authenticated`；普通成员与 admin
  报 `forbidden`；**超管未完成二级 PIN 验证的会话同样报 `forbidden`**（`my_role()` 口径，不绕 PIN 门）。
- 参数：`p_points` 必须非 0 且在 `[-10000, 10000]` 内，否则 `invalid points`；
  `p_ref_type` 只能是 `'post'` / `'event'` / NULL，否则 `invalid ref_type`；
  成员不存在报 `member not found`。负数 = 扣分/纠正（上游 `reducePoint()` 同款）。
- `reason` 恒为 `'manual'`，`actor_id` = 调用者。带 `ref` 时同 ref 去重（见 §4），
  不带 `ref` 时每次都记。
- 返回：`{"awarded": true, "profile_id", "points", "reason": "manual",
  "total_points": <发分后累计>,
  "newly_unlocked": [{"badge_id", "name"}, ...],
  "newly_removed": [{"badge_id", "name"}, ...]}`
  或去重命中时 `{"awarded": false, "profile_id", "reason": "duplicate"}`。
- 发分成功会顺带跑徽章同步（§5），`newly_unlocked` / `newly_removed` 即本次
  新解锁 / 新收回的徽章。

### 2.2 `recheck_my_badges`（508，手动重算徽章）

```
recheck_my_badges() RETURNS jsonb
```

- 权限：登录成员对自己。未登录报 `not authenticated`。
- 作用：对调用者本人重跑一遍全部徽章的同步判定（用于迁移后首次打开徽章页等
  “有历史、无徽章”的补算；积分变动时的同步由记账内部自动跑，不用调这个）。
- 返回：`{"profile_id", "newly_unlocked": [...], "newly_removed": [...]}`（无变化为空数组）。

### 2.3 `get_my_ledger`（509，读自己的账本）

```
get_my_ledger(p_limit integer DEFAULT 20, p_offset integer DEFAULT 0)
  RETURNS jsonb
```

- 权限：登录成员，只能读自己的账本。未登录报 `not authenticated`；
  `p_limit` 须在 `1..100`、`p_offset >= 0`，否则 `invalid limit`。
- 返回：`{"profile_id", "total_points": <累计积分>,
  "rows": [{"id", "points", "reason", "ref_type", "ref_id", "actor_id", "created_at"}, ...]}`
  按 `created_at desc, id desc` 排序（最新在前）。
  上游对应用法：`$user->reputations` 取账本历史、`getPoints()` 取总分。

### 2.4 `list_badges`（509，读徽章定义 + 本人解锁状态）

```
list_badges() RETURNS jsonb
```

- 权限：登录成员。未登录报 `not authenticated`。
- 返回：`{"badges": [{"id", "name", "icon", "description", "level", "rule",
  "unlocked": <bool>, "unlocked_at": <timestamptz|null>}, ...]}`，按 `created_at, name` 排序。

### 2.5 `get_member_badges`（509，读某成员已解锁的徽章）

```
get_member_badges(p_profile_id uuid) RETURNS jsonb
```

- 权限：登录成员，可读任何成员（徽章公开）。未登录报 `not authenticated`；
  成员不存在报 `member not found`。
- 返回：`{"profile_id", "badges": [{"id", "name", "icon", "description", "level", "unlocked_at"}, ...]}`
  按 `unlocked_at, name` 排序。
  上游对应用法：`$user->badges`。

### 2.6 `get_points_leaderboard`（510，排行榜）

```
get_points_leaderboard(p_limit integer DEFAULT 20) RETURNS jsonb
```

- 权限：登录成员。未登录报 `not authenticated`；`p_limit` 须在 `1..100`，否则 `invalid limit`。
- 返回：`{"leaderboard": [{"rank", "profile_id", "username", "display_name",
  "avatar_path", "total_points", "level", "level_name"}, ...]}`，
  按累计积分倒序，只含累计积分 `> 0` 的成员（0 分与负分不入榜），并列按 `profile_id` 排序。
  排行榜无上游对应物，按累计积分倒序是本批读接口的常规做法。

### 2.7 内部函数（前端不许调）

| 函数 | 上游对应 | 说明 |
| --- | --- | --- |
| `internal_award_points(p_profile_id, p_points, p_reason, p_ref_type, p_ref_id, p_actor_id, p_dedupe_scope DEFAULT 'actor')` | `HasReputations::givePoint()` + `storeReputation()` | 记账 + 徽章同步。`p_dedupe_scope='actor'` 靠唯一索引去重；`'ref'` 额外按（受益人，原因，关联对象）去重（签到用）。`authenticated` 无执行权限 |
| `internal_check_badges(p_profile_id)` | `SyncBadges` 监听器 + `HasBadges::syncBadges()` | 全量同步：通过即解锁，不通过即收回。单个徽章判定失败不影响其他徽章与账本 |
| `points_on_post_insert()` / `points_on_post_liked()` / `points_on_event_checkin()` | 各 PointType 子类 + 触发器 | 触发器函数（§3） |

## 3. 记账埋点（506 / 507）

埋点**只顺手记账**：发动态 / 点赞 / 签到本身的成功判定一字不动；
触发器函数内记账包在 `BEGIN ... EXCEPTION WHEN OTHERS THEN NULL` 里，
记账失败（账本写不进、徽章判定抛错）绝不让主操作失败。
三者都不改现有 RPC 与 RLS。
上游的发分流程是 `givePoint()`：`qualifier()` 门控 → `storeReputation()` 写账本行 →
`addPoint()` 加余额 → 触发 `ReputationChanged` 事件；本批触发器函数即此流程的移植
（余额改为账本求和，事件改为立即跑徽章同步）。

| 埋点 | 触发器 | 触发条件 | 记账 |
| --- | --- | --- | --- |
| 506 发动态 | `points_post_published`，`AFTER INSERT ON posts` | 每次成功 insert | 作者 +20，`reason='post_published'`，`ref=('post', posts.id)`，`actor=作者`。上游 `PostCreated`：`$points = 20`，`payee()` 返回 `subject->user`（动态作者），`allowDuplicates=false` |
| 507 被点赞 | `points_post_liked`，`AFTER INSERT ON post_likes` | 每次成功 insert，且作者存在、不是自赞 | 作者 +10，`reason='post_liked'`，`ref=('post', posts.id)`，`actor=点赞人`。自赞 0 分（即 `PointType::qualifier()` 门控，仿 `FakeWelcomeUserWithFalseQualifier`：qualifier 返回 false 则不发分） |
| 507 活动签到 | `points_event_checkin`，`AFTER UPDATE ON event_regs` | `OLD.checked_in_at IS NULL AND NEW.checked_in_at IS NOT NULL AND NEW.status='registered'` | 被签到成员 +10，`reason='event_checkin'`，`ref=('event', events.id)`，`actor=执行签到的管理员` |

注意：
- 签到是“签到动作”不是“报名”：`member_event_signup` 只报名不记账；只有
  `admin_event_checkin(p_checked=true)` 把 `checked_in_at` 从 NULL 写成时间才记账；
  取消签到（写回 NULL）不记账。
- 帖子被删（`deleted_at` 非空）不影响已记的账；被点赞数统计只算未删帖子的赞（§5）。

## 4. 记账分值表（以原仓库为准）

| 行为 | 分值 | 出处 | 去重口径 |
| --- | --- | --- | --- |
| 发动态 | +20 | 上游 README 正式示例 `PostCreated` 的 `public $points = 20`（另注：tests 夹具 `FakeCreatePostPoint` 用 10，以 README 正式示例为准） | 每条动态一次（`allowDuplicates=false`） |
| 活动签到 | +10 | 上游无签到 PointType；取仓库夹具里最小的已有分值 10（`FakeCreatePostPoint` / `FakePayeeFieldPoint` 的 `$points = 10`） | 每（成员，活动）一次；取消签到后换管理员重签也不重复记 |
| 被点赞 | +10（记给作者） | 同上（上游无点赞 PointType，取夹具最小分值 10） | 每（作者，动态，点赞人）一次；取消点赞再点不重复记；自赞 0 分 |
| 手动发分（超管） | 超管指定，`[-10000, 10000]` 内非 0 | 上游 `addPoint($point)` / `reducePoint($point)` 同款 | 不带 `ref` 不去重；带 `ref` 时同 `ref` 去重 |

分值改动只改迁移里的触发器常量与本表，不改调用代码与 RPC 签名。

## 5. 徽章规则 JSON 格式与等级（505 / 508）

### 5.1 徽章规则 JSON（上游 `BadgeType::qualifier($user)` 的移植）

```json
{"kind": "total_points" | "post_count" | "like_count" | "checkin_count", "op": "=" | ">=", "min": <正整数>}
```

`op` 缺省为 `">="`。上游两个 qualifier 一个是 `==`、一个是 `>=`，所以格式必须同时支持两种比较。

| `kind` | 含义 | 统计口径（上游 qualifier 原文） |
| --- | --- | --- |
| `total_points` | 累计积分达到 `min` | `point_ledger` 按成员求和（含手动发分与扣分）；上游 `FirstThousandPoints`：`$user->getPoints() >= 1000` |
| `post_count` | 发动态数达到 `min` | `posts` 按 `author_id` 计，未删（`deleted_at IS NULL`）的才算；上游 `FirstContribution`：`$user->posts()->count() == 1` |
| `like_count` | 被点赞数达到 `min` | `post_likes` 连 `posts` 按作者计，未删帖子的赞才算 |
| `checkin_count` | 活动签到次数达到 `min` | `event_regs` 按成员计，`checked_in_at IS NOT NULL` 的行 |

未知 `kind` 跳过（不抛错、不解锁）。
徽章同步是上游 `sync()` 语义：**判定通过即解锁，不通过即收回**。
上游实证（`tests/Feature/BadgeTest.php`）：`addPoint(1001)` 后徽章数为 1，
`reducePoint(10)` 后徽章数为 0。扣分跌回阈值以下、删帖导致计数变化都会收回徽章，
这是上游行为的原样移植，不是本站自创。
判定触发点：每次成功记账后（`internal_award_points` 内）自动全量同步；
另有 `recheck_my_badges()` 供手动补算。

种子徽章（迁移播种，原样取自上游 tests 夹具；名取上游默认名
`BadgeType::getDefaultBadgeName()`，图标取上游默认图标
`getDefaultIcon()`，level 均默认 1，描述为夹具原文）：

| id 尾段 | 名称 | 图标 | 描述（上游原文） | level | 条件（上游 qualifier 原文） |
| --- | --- | --- | --- | --- | --- |
| `...000001` | First Contribution | `images/badges/first-contribution.svg` | Great! This is the begining of great things.（拼写 beginig 为上游原文，原样保留） | 1 | `{"kind":"post_count","op":"=","min":1}` ← `$user->posts()->count() == 1` |
| `...000002` | First Thousand Points | `images/badges/first-thousand-points.svg` | Congrats! you have reached 1000 points. | 1 | `{"kind":"total_points","op":">=","min":1000}` ← `$user->getPoints() >= 1000` |

完整 id 为 `10000000-0000-4000-8000-00000000000X`。
中文显示名建议：First Contribution → 初露锋芒；First Thousand Points → 千分达成
（仅前端展示建议，不存库）。

### 5.2 等级视图 `member_level`（505）

视图列：`profile_id`、`total_points`（账本求和，无账本行为 0）、`level`、`level_name`。
上游没有“累计积分 → 成员等级”的映射；`config/gamify.php` 只有 `badge_levels`——
那是徽章的 level 分段。本视图按此分段移植：

| 等级 | 名称（配置键原文） | 口径 |
| --- | --- | --- |
| 1 | beginner | 未解锁任何徽章时（`badge_default_level`），或已解锁徽章最高 level 为 1 |
| 2 | intermediate | 已解锁徽章的最高 level 为 2 |
| 3 | advanced | 已解锁徽章的最高 level 为 3 |

即：**成员等级 = 已解锁徽章的最高 level**。当前种子徽章全是 level 1，所以上线初期
所有人都是 Lv1 beginner；以后按上游 `BadgeType` 模式新增 level 2 / 3 的徽章，
成员等级随之提升，无需改视图定义。
视图用 `security_invoker = false`（PG15+，生产 PG 17）：以属主身份执行，
绕开 `point_ledger` 的 RLS，否则他人总分会被 RLS 过滤成 0、排行榜与他人等级全错。
前端读等级直接查视图（`select * from member_level where profile_id = ...`），
不需要也不许另调 RPC。
总分展示格式化按上游 `helpers.php` 的 `short_number()`：1000+ 显示 `1K+`、
1000000+ 显示 `1M+`、1000000000+ 显示 `1B+`，1000 以下显示原数（前端做）。

## 6. 前端接线清单

- 我的积分 / 账本页：`get_my_ledger(p_limit, p_offset)` + `member_level` 视图。
- 徽章墙：`list_badges()`（本人解锁态）；他人个人页：`get_member_badges(p_profile_id)`。
  注意徽章会收回：前端不要缓存“已解锁即永久”，以接口返回为准。
- 排行榜：`get_points_leaderboard(p_limit)`。
- 发动态 / 点赞 / 签到：前端代码**一字不动**，触发器在后端顺手记账；记账失败前端无感知、主操作照常成功。
- 手动发分入口（仅超管可见）：`award_points(p_profile_id, p_points, p_ref_type?, p_ref_id?)`；
  超管未完成二级 PIN 验证时会报 `forbidden`，前端应引导先完成 PIN 验证。
- 徽章补算按钮（可选）：`recheck_my_badges()`。
- 类型：跑 `npm run types:gen` 后 `src/lib/database.types.ts` 里会有
  `point_ledger` / `badges` / `member_badges` / `member_level` 与上述 RPC。

## 7. 出处与未移植项

逐项出处（上游 master，2026-12-20 实查）：
- 表定义：`database/migrations/create_gamify_tables.php.stub`
  （`reputations` / `badges` / `user_badges`）。
- 分值：README 的 `PostCreated`（`$points = 20`）；
  `tests/Fixtures/Fake/PointTypes/FakeCreatePostPoint.php`（10，
  `allowDuplicates = false`）、`FakePayeeFieldPoint.php`（10）、
  `FakeWelcomeUserWithNamePoint.php`（30）。
- 徽章 qualifier：`src/BadgeType.php`（`qualifier($user)` 抽象方法、
  `getLevel()`、`getDefaultIcon()`、`storeBadge()`）、
  `tests/Fixtures/Badges/FirstContribution.php`、
  `tests/Fixtures/Badges/FirstThousandPoints.php`。
- 徽章同步：`src/Listeners/SyncBadges.php`、
  `src/HasBadges.php`（`syncBadges()`）、`tests/Feature/BadgeTest.php`。
- 发分流程：`src/HasReputations.php`（`givePoint()` / `storeReputation()` /
  `addPoint()` / `reducePoint()` / `isDuplicatePointAllowed()`）、
  `src/PointType.php`（`qualifier()` / `payee()` / `getPoints()` /
  `storeReputation()` / `reputationQuery()`）、`src/helpers.php`
  （`givePoint()` / `undoPoint()` / `short_number()`）。
- 等级分段：`config/gamify.php`（`badge_levels`、`badge_default_level`）。

未移植的上游能力（本批 10 项之外，以后另立项，不属本批缺口）：
- `undoPoint()` / `Reputation::undo()`（删帖撤分：删掉第一条账本行并扣回余额）。
- `users.reputation` 缓存列（本站只用账本求和）。
- `reputations.meta` 字段（501 列清单无此列）。
- `ReputationChanged` 事件的广播（`channel_name` 前缀 `user.reputation.`）。
- `short_number()` 的后端函数版（前端按 §5.2 规则格式化即可）。
