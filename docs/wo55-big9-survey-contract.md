# 工单 #55 第 9 批（481~490）问卷调查 / 投票系统——后端契约（给前端）

> 后端已上线（qznb PR 见汇报；迁移 `20261220130000_wo55_big9_surveys.sql` 已执行生产库）。
> 前端按这份文档写，不许自拟 RPC 名、参数名、返回值形状或错误码。
> 本批只借 Formbricks 的问卷模型（问题列表 + 跳转规则 + 匿名限答 + 聚合统计），不抄任何 AGPL 代码。

## 通则

- 全部调用走 Supabase JS `supabase.rpc('<函数名>', { p_xxx: ... })`，须带登录态（`authenticated`）。
- 游客（未登录）调任何一个 RPC 都报 `42501`，前端应跳登录页，不要当成业务错误展示。
- 错误一律以 Postgres 错误码 + message 返回：`42501` 未登录 / 无权限；`22023` 参数或业务校验失败。
  前端用 `error.code` 分流，用 `error.message` 做文案（message 已是明确的中文以外短句，见各函数）。
- 问卷类型 `kind`：`'survey'` 问卷 / `'vote'` 投票。两者除展示文案外后端行为完全一致。
- 状态 `status`：`'draft'` 草稿 / `'open'` 进行中 / `'closed'` 已截止。
- 时间字段均为 ISO 8601（`ends_at`、`created_at`），按 Asia/Shanghai 展示。

## 表（前端不直读，只走 RPC；两表 RLS 开启、无策略、无授权）

- `surveys`：`id`、`title`、`description`、`questions`（jsonb）、`kind`、`is_anonymous`、`status`、`ends_at`、`created_by`、`created_at`、`closed_at`。
- `survey_responses`：`survey_id`、`member_id`（匿名时为 null）、`dedup_key`（去重哈希，见下）、`answers`（jsonb）、`submitted_at`。

## 问题 JSON 结构（`questions`，数组，1~100 题）

```json
[
  { "id": "q1", "type": "single", "prompt": "最喜欢的颜色？",
    "options": ["红", "蓝", "绿"],
    "jumps": [{ "answer": "红", "target": "q3" }] },
  { "id": "q2", "type": "multiple", "prompt": "喜欢的水果？（多选）",
    "options": ["苹果", "香蕉", "橙子"] },
  { "id": "q3", "type": "text", "prompt": "说点什么", "max_length": 500 },
  { "id": "q4", "type": "rating", "prompt": "打个分", "max": 5 },
  { "id": "q5", "type": "ranking", "prompt": "排个序", "options": ["甲", "乙", "丙"] }
]
```

- `id`：每题唯一，1~64 字；`prompt`：1~500 字。
- `type`：`single` 单选 / `multiple` 多选 / `text` 填空 / `rating` 评分 / `ranking` 排序。
- `options`：`single` / `multiple` / `ranking` 必填，2~20 个，每项 1~100 字、不重复。
- `rating`：`"max"` 3~10（默认 5），分值 1..max；`text`：`"max_length"` 1~2000（默认 2000）。
- 跳转规则 `jumps`（可选，数组）：`{ "answer": "<选项原文>", "target": "<问题 id 或 \"end\">" }`。
  `answer` 须是该题 `options` 之一（`text` / `rating` 题的 `answer` 为任意非空字符串）；
  `target` 须是已存在的问题 `id` 或 `"end"`（跳到结束）；`target` 不能是本题自己。
  后端只校验格式，不执行跳转——跳转由前端按 `jumps` 就地执行；提交时答案仍按全部题目校验。

## 答案 JSON 结构（`p_answers`，对象，提交时全部题目必填）

```json
{ "q1": "蓝", "q2": ["苹果", "橙子"], "q3": "很好", "q4": 4, "q5": ["乙", "甲", "丙"] }
```

- `single`：选项字符串；`multiple`：选项数组（≥1 项、不重复）；`text`：字符串（1..max_length 字）；
  `rating`：整数 1..max；`ranking`：`options` 的全排列数组（长度与 options 一致、每项恰好一次）。

## RPC 对齐表

### `create_survey` —— 管理员建问卷 / 投票（486）

- 签名：`create_survey(p_title text, p_description text default '', p_questions jsonb default '[]', p_kind text default 'survey', p_is_anonymous boolean default false, p_ends_at timestamptz default null, p_status text default 'draft') returns bigint`（新问卷 id）。
- 权限：仅 `admin` / `super_admin`（走 `my_role()`，含二级 PIN 门；未完成二级 PIN 的管理员会话按成员处理）。
- 校验（失败 `22023`）：标题 1~200 字；说明 ≤2000 字；`kind` 只许 `survey` / `vote`；
  `p_status` 只许 `draft` / `open`（新建不许直接 `closed`）；`ends_at` 须在未来；
  `questions` 按上节逐题校验（类型、选项、跳转目标全量核对）。
- 成功后写审计 `admin_audit_logs`（action=`survey_create`）。
- 失败：`42501 not authorized`（未登录 / 非管理员）；`22023` + 具体文案（见上）。

### `update_survey` —— 管理员改问卷（487）

- 签名：`update_survey(p_survey_id bigint, p_title text default null, p_description text default null, p_questions jsonb default null, p_kind text default null, p_is_anonymous boolean default null, p_ends_at timestamptz default null, p_clear_ends_at boolean default false, p_status text default null) returns boolean`。
- 语义：只传要改的字段（传 `null` = 不改）；`p_ends_at` 传值 = 改截止时间，`p_clear_ends_at=true` = 清掉截止时间（不限期）。
- 权限：仅 `admin` / `super_admin`。
- 硬规则（失败 `22023`）：问卷不存在 `survey not found`；已截止的问卷不可再改 `closed survey cannot be changed`；
  已有提交后不可改问题 / 类型 / 匿名开关（`questions/kind/anonymity cannot be changed after responses`）；
  状态只许 `draft->open`、`draft->closed`、`open->closed`，其余流转 `invalid status transition`（不许重开已截止问卷）。
- 成功后写审计（action=`survey_update`）。

### `list_surveys` —— 成员读问卷列表（487）

- 签名：`list_surveys() returns jsonb`，无参数。
- 返回：`{ "surveys": [ { "id", "title", "description", "kind", "is_anonymous", "status", "ends_at", "created_at", "response_count", "mine_submitted" } ] }`。
- 只返 `open` / `closed`，不返草稿；进行中在前、按创建时间倒序。`response_count` 为已提交数；
  `mine_submitted` 为当前登录人是否已提交（后端内部用去重键判定，不暴露他人信息）。
- 失败：`42501 not logged in`（未登录）。

### `admin_list_surveys` —— 管理员读全部问卷列表（486，后端补丁 20261220140000）

- 签名：`admin_list_surveys() returns jsonb`，无参数。
- 返回：`{ "surveys": [ { "id", "title", "description", "kind", "is_anonymous", "status", "ends_at", "created_at", "created_by", "response_count", "mine_submitted" } ] }`。
- 返回全部状态（含草稿），草稿在前、其次进行中、最后已截止，各组内按创建时间倒序；
  字段与 `list_surveys` 一致，另加 `created_by`；绝不返 `member_id` / `dedup_key`。
- 权限：仅 `admin` / `super_admin`（走 `my_role()`，含二级 PIN 门）。
- 失败：`42501 not authorized`（未登录 / 非管理员 / 未完成二级 PIN）。

### `get_survey` —— 成员读问卷详情（487）

- 签名：`get_survey(p_survey_id bigint) returns jsonb`。
- 返回：列表字段 + `"questions"`（完整问题数组，含跳转规则）。草稿报 `22023 survey not found`（不泄露草稿存在）。
- 失败：`42501 not logged in`；`22023 survey not found`。

### `submit_survey_response` —— 成员提交答案（483）

- 签名：`submit_survey_response(p_survey_id bigint, p_answers jsonb) returns bigint`（提交记录 id）。
- 权限：只许登录成员。
- 校验顺序与失败文案（均为 `22023`，除未登录外）：
  - 未登录 `42501 not logged in`；
  - 问卷不存在或草稿 `survey not found`；
  - 已截止 `survey closed`；
  - 已过 `ends_at`（定时器还没来得及标截止也一样拦）`survey expired`；
  - 答案不合规：`answers must be an object` / `missing answer for question` / `invalid single choice answer` / `invalid multiple choice answer` / `duplicate option in answer` / `invalid text answer` / `invalid rating answer` / `ranking must list all options once` / `duplicate option in ranking` / `invalid ranking answer`；
  - 重复提交 `already submitted`（每人每问卷限答一次，见下）。
- 匿名问卷：`member_id` 不入库（null），但限答一次照样守。

### `survey_results` —— 统计（484 / 490）

- 签名：`survey_results(p_survey_id bigint) returns jsonb`。
- 返回：
  ```json
  { "survey_id": 1, "title": "…", "kind": "survey", "status": "closed",
    "total_responses": 2,
    "questions": [
      { "id": "q1", "prompt": "…", "type": "single", "total": 2,
        "distribution": [{ "option": "红", "count": 1 }] },
      { "id": "q4", "prompt": "…", "type": "rating", "total": 2, "average": 4.5,
        "distribution": [{ "value": 1, "count": 0 }, { "value": 5, "count": 1 }] },
      { "id": "q5", "prompt": "…", "type": "ranking", "total": 2,
        "distribution": [{ "option": "甲", "average_rank": 2.5, "first_place_count": 1 }] },
      { "id": "q3", "prompt": "…", "type": "text", "total": 2, "answered_count": 2 }
    ] }
  ```
- 按题聚合：`single` / `multiple` 为每选项计数；`rating` 为均分（保留 2 位小数）+ 每分值计数；
  `ranking` 为每选项平均名次（1 = 排第一，数值越小越靠前）+ 第一名次数；`text` 只返作答数，不返原文。
- **490 硬要求：统计绝不返回成员 id**——匿名与非匿名一律只返聚合，不返提交人列表、不返逐条答案、不返填空原文。
  前端也不要尝试从 `response_count` / `mine_submitted` 以外推断提交人。
- 公示门：问卷已截止（`closed`）才对全体成员公示；进行中只许管理员与创建人看，其他成员调报
  `42501 results not published`（前端文案：“结果将于截止后公示”）；草稿报 `22023 survey not found`。
- 失败：`42501 not logged in`；`42501 results not published`；`22023 survey not found`。

### `close_expired_surveys` —— 到期自动截止（485，内部）

- 签名：`close_expired_surveys() returns integer`（本轮截止的问卷数）。
- 只授 `service_role`，前端与任何成员 RPC 都调不动；由 Edge Function `survey-closer` 定时调用。
  前端不需要调它；问卷到期后最迟 1 小时内被标 `closed`，结果随即公示。

## 匿名限答一次的设计（482，最终方案）

- 去重键 `dedup_key = sha256(问卷 id || ':' || 成员 id)` 的 hex（单向哈希，不是成员 id，凭值本身反查不到人）；
  唯一约束落在 `(survey_id, dedup_key)` 上。非匿名问卷同样存这份去重键、同一条唯一约束覆盖两种问卷，
  `member_id` 只在非匿名时写，匿名时写 null。
- 注意：哈希是单向但不是加盐密钥——拿到完整成员清单的人可以逐个试算候选 id 去比对；
  因此 `dedup_key` 只在库内做唯一约束用，绝不经任何 RPC 对外返回；`survey_results` 也绝不返回它。
- 前端据此：匿名问卷的“我已提交”只能用 `get_survey` / `list_surveys` 返回的 `mine_submitted` 判断，
  不要自己在本地存“谁投了谁”。

## 到期截止（485）

- Edge Function `supabase/functions/survey-closer/index.ts`，`verify_jwt=true`；
  认网关验签过的 `service_role` JWT（定时器）或超管手动触发（`my_role()='super_admin'`）；
  每小时 tick 一次（`~/workspace/tools/survey-closer-tick.py`，与第 5 批 `report-scheduler` 同款）。
- 每轮只做一件事：把 `status='open'` 且 `ends_at <= now()` 的问卷标 `closed`（并写 `closed_at`）。
  到期后结果公示由 `survey_results` 的公示门接管，无需前端轮询截止状态。

## 前端开发清单（按此顺序）

1. 问卷列表页：调 `list_surveys`；草稿不出现是后端行为，前端不用再过滤；`mine_submitted=true` 的显示“已提交”。
2. 问卷详情 / 答题页：调 `get_survey` 拿 `questions`；按 `jumps` 就地跳转；提交调 `submit_survey_response`，
   按 `22023` 文案逐条提示（`already submitted` → “你已提交过”；`survey expired` / `survey closed` → “问卷已截止”）。
3. 结果页：调 `survey_results`；进行中问卷对普通成员会报 `42501 results not published`，前端显示“结果将于截止后公示”，
   不要把 `42501` 当登录失效处理（登录失效是 `not logged in`）。
4. 管理端建 / 改问卷：调 `create_survey` / `update_survey`；建问卷时 `p_status` 只能是 `draft` 或 `open`；
   改问卷时已有提交后问题不可改，后端会报 `22023`，前端应在有提交后把问题编辑区置灰并提示。
5. 投票（`kind='vote'`）与问卷同一套 RPC、同一套字段，前端只换文案与展示样式。

## 回滚与边界

- 回滚：drop 本批 7 个 RPC + 3 个内部函数 + `survey_responses` 表 + `surveys` 表；不影响任何现有数据。
- 未验项：前端页面与真实会话验证待下一任；Edge Function 定时 tick 已实测（见汇报），cron 按第 5 批同款每小时跑。

## 附录 A：定向受众（工单 #72，2027-01-01，迁移 20270101160000）

- `surveys.target_user_ids uuid[]`：null = 全体成员（老行为不变）；非空 = 只发给名单里的成员。名单 id 只存库里，不经任何成员 RPC 对外返回；`list_surveys` / `get_survey` 只返 `target_count`（0 = 全体），`admin_list_surveys` 才返 `target_user_ids`。
- `create_survey` 新增 `p_target_user_ids uuid[] default null`（末位参数，老调用不用改）；`update_survey` 新增 `p_target_user_ids uuid[] default null` 与 `p_clear_target_user_ids boolean default false`（改回全体成员）。
- 名单校验：空数组不合法（全体用 null）；最多 100 人；每个 id 须在 `public.profiles` 里存在，否则 `22023 target member not found`。
- 改名单的安全规则：已有提交后只许加人、不许减人——被减掉的人若已提交报 `22023 target with responses cannot be removed`；旧名单为 null 时已有提交后不许再改名单（报 `22023 targets cannot be changed after responses`）；无提交时随便改；`p_clear_target_user_ids=true` 改回全体是加宽，任何时候都允许。
- 可见性：名单外成员视同问卷不存在——`list_surveys` 不出、`get_survey` / `submit_survey_response` 报 `22023 survey not found`、`survey_results` 报 `42501 results not published`；管理员与创建人始终可见。已截止的定向问卷只向名单内成员公示结果。
- 前端：列表与详情页在 `target_count > 0` 时显示“定向 · N 人”/“只发给 N 位成员”；定向不改变匿名口径与“每人限答一次”。

## 附录 B：填答换 SurveyJS（工单 #72，2027-01-01）

- 填答页改用 SurveyJS Form Library（surveyjs/survey-library，MIT，`survey-react-ui@3.6.0`）；问卷列表、结果公示仍是本站自写。来源与许可证见 `THIRD_PARTY_NOTICES.md`。
- 本站问题 JSON → SurveyJS 模型 JSON：`src/lib/surveys.ts` 的 `toSurveyJsJson`（single→radiogroup、multiple→checkbox、text→comment、rating→rating、ranking→ranking；一题一页、跳转走 triggers、提交前预览已答的题）；答案转回：`surveyJsDataToAnswers`。
- 跳转语义与旧向导同款：按 `jumps` 顺序命中第一条；多选/排序用 `contains`；`target='end'` 用 `complete` 触发器。提交时 `onCompleting` 里先补齐跳转跳过的题（后端要求全部题目必填，缺题时拦住提交并跳到第一道缺题），再调 `submit_survey_response`。
