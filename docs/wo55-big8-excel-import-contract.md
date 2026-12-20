# 工单 #55 第 8 批（473~480）Excel 导入后端契约

后端已上线（迁移 `supabase/migrations/20261220093000_excel_import.sql`）。
前端用 ExcelJS（MIT 4.4.0，用户已点头）做模板下载 / 解析 / 失败明细 CSV 导出；
后端不引 ExcelJS，只提供以下 RPC。

## 字段清单（473）

`get_excel_import_spec(p_kind text)` →

```json
{ "kind": "event_registration", "title": "活动报名导入",
  "fields": [
    { "key": "username", "header": "成员用户名", "required": true,
      "format": "username", "options": [], "max_length": null,
      "note": "本站登录用户名（不区分大小写）；须为已注册成员" },
    { "key": "display_name", "header": "显示名称", "required": false,
      "format": "display_name", "options": [], "max_length": null,
      "note": "填了就须与该成员资料上的显示名称一致（为空不校验）" }
  ] }
```

招聘申请（`recruit_application`，标题“招聘申请导入”）共 6 个字段，
顺序即模板列顺序：

| key | header | 必填 | format | max_length |
| --- | --- | --- | --- | --- |
| position | 应聘职位 | 是 | position | — |
| name | 姓名 | 是 | text | 20 |
| qq_email | QQ 邮箱 | 是 | email | 254 |
| phone | 电话 | 否 | phone | 20 |
| intro | 自我介绍 | 否 | text | 2000 |
| experience | 相关经历 | 否 | text | 2000 |

`position` 填职位名称（须与招聘页职位名一致，不区分大小写）或职位编号数字；
标题重名时须填编号。`options` 本批均为 `[]`（无下拉枚举字段）。

模板：表头行就是上面 `header` 的顺序；数据从第 2 行开始。
前端解析后按 `key` 组装行对象传给校验/导入 RPC。

## 校验（474）

`validate_import_rows(p_kind text, p_rows jsonb, p_event_id bigint default null)` →

```json
{ "kind": "event_registration", "total": 8, "valid": 2, "invalid": 6,
  "rows": [
    { "row_no": 1, "ok": true, "errors": [], "reason_code": null,
      "row": { "username": "alice-test" },
      "resolved": { "profile_id": "…" } },
    { "row_no": 2, "ok": false, "errors": ["该成员已报名"],
      "reason_code": "duplicate", "row": { "username": "bob-test" },
      "resolved": { "profile_id": "…" } }
  ] }
```

- `row_no`：`p_rows` 里的 1 起序号；Excel 行号 = `row_no + 1`（表头占第 1 行）。
- `reason_code`：`null`（通过）| `duplicate`（失败原因全是重复类）|
  `invalid`（其他）。
- 校验规则：必填、长度、邮箱格式、电话格式（数字/`+`/`()`/`-`/空格）；
  活动类：用户名须存在、显示名称填了须相符、已报名判重、文件内用户名判重
  （不区分大小写）、活动已结束、名额已满（含本批前面已通过的行占的名额）；
  招聘类：职位须存在（名称或编号）、已关闭、名额已满（approved + 任职人数
  >= quota）、同职位同邮箱 pending/approved 判重、文件内重复申请判重。
- 失败行带完整原始 `row` 与失败原因（479）：前端据此出失败明细 CSV，
  不另建导出 RPC。
- 整批失败（抛错，不返回逐行结果）：`p_kind` 不明、行数 0 或超过 500、
  `p_rows` 不是数组、活动导入没传 `p_event_id`、活动不存在 → `22023`。
- 招聘导入不校验 QQ 头像、不强制 `@qq.com`（只验通用邮箱格式），与现有
  `submit_recruit_application` 同口径；名额只计 approved + 任职人数，
  同一批多行 pending 可能超名额，审批环节再拦。

## 导入（475 干跑 / 476 正式 / 477 活动 / 478 招聘）

```ts
supabase.rpc('import_event_registrations', {
  p_event_id: 1, p_rows: rows, p_dry_run: true, p_source_name: 'event-20261220.xlsx',
});
supabase.rpc('import_recruit_applications', {
  p_rows: rows, p_dry_run: false, p_source_name: 'recruit-20261220.xlsx',
});
```

- `p_dry_run` 默认 `true`（只跑校验、不写库、不写审计）；正式导入传 `false`。
- 干跑返回 = 校验结果 + `{ dry_run: true, audit_log_id: null }`。
- 正式返回：

```json
{ "kind": "event_registration", "dry_run": false, "total": 8,
  "inserted": 2, "skipped": 2, "failed": 4, "audit_log_id": 12,
  "rows": [
    { "row_no": 1, "status": "inserted", "errors": [], "reason_code": null,
      "row": { "username": "alice-test" }, "inserted_id": "<profile_id>" },
    { "row_no": 2, "status": "skipped", "errors": ["该成员已报名"],
      "reason_code": "duplicate", "row": { "username": "bob-test" },
      "inserted_id": null }
  ] }
```

- `status`：`inserted` | `skipped`（仅重复类）| `failed`；单行写失败不中断
  整批，原因进该行 `errors[]`。招聘的 `inserted_id` 是申请 id（字符串），
  活动的 `inserted_id` 是 profile_id。
- 正式导入写一条审计（`admin_audit_logs`，`action='excel_import'`，
  detail 含 kind / event_id（活动类）/ source_name / total / inserted /
  skipped / failed），`audit_log_id` 即该行 id；审计写失败不回滚导入。
- 写入路径：活动走新建内部函数 `internal_event_reg_upsert`（与
  `member_event_signup` 同一套判定：活动存在 / 未结束 / 名额 / 取消后重报）；
  招聘走现有 `submit_recruit_application`（与公开投稿完全一致）。
- 附带修复：生产库 `submit_recruit_application` 的邮箱正则反斜杠写成了双份，
  任何真实邮箱都匹配不上、恒报 `bad email`，公开投稿本来就写不进去；
  本批迁移只把这一处正则改成单份，签名、判定、授权一字不动。
  同款双反斜杠还留在 `submit_recruit_position_request` 与
  `recruit_position_holders` 的邮箱校验里，不属本批依赖，未改。
- 建议的界面流程（复用成员导入 081~083 同款）：默认干跑校验 → 展示逐行
  结果与汇总 → 用户点“正式导入”二次确认 → 传 `p_dry_run: false` → 展示
  inserted / skipped / failed 与失败明细 CSV 导出。

## 权限（480）

- 活动导入（spec / 校验 / 导入）：`admin` 或 `super_admin`。
- 招聘导入（spec / 校验 / 导入）：只许 `super_admin`。
- 判定走 `my_role()`，未完成二级 PIN 的管理员会话返回 `member`，同样拦住。
- 无权限调以上 RPC 一律 `42501`；`member` 永远不许。
- 权限口径依据：成员导入 081 所在页签与 `create_invite_code` 只许超管
  （因它发邀请码）；活动类 admin RPC（`admin_event_signups` /
  `admin_event_checkin`）许 admin + 超管，且后台 events 页签对 admin 可见；
  招聘类 admin RPC（`admin_list_recruit_applications` /
  `admin_review_recruit_application`）只许超管，且后台 recruit 页签只对超管
  可见。日后如要放开招聘导入给 admin，改迁移里
  `internal_excel_assert_admin` 的 `recruit_application` 分支即可（一行）。

## 错误码

| 码 | 含义 |
| --- | --- |
| 42501 | 未登录 / 非管理员（含未完成二级 PIN 的管理员会话） |
| 22023 | 参数或业务校验失败（kind 不明、行数超限、活动不存在等） |
| — | 逐行失败不抛错，进 `rows` 里（`status='failed'` + `errors[]`） |
