# 游客访问配置映射（guest access）

> 一致性整改 P1-4（2026-12-20）。唯一规范来源是库函数
> `guest_api_private.public_guest_landing_data()`（迁移
> `20261220120001_guest_landing_maintenance_effective.sql`）；
> 前端只读 `public_guest_landing` RPC 的返回，不直读 `site_settings`。

## 三件事，先分清

| 问题 | 管它的键 / 字段 | 含义 |
|---|---|---|
| 是否允许游客访问 | 库键 `guest_browse_enabled`（字符串 `'true'`/`'false'`）→ RPC `guest.browse_available`（布尔，旧字段 `guest_browse_available` 兼容一版） | `false` 时不创建新游客会话，现有游客会话被撤销（epoch/可用性变化时 `App.tsx` 的撤销 effect 生效） |
| 是否显示游客入口 | 库键 `guest_entry_visible`（字符串）→ RPC `guest.entry_visible`（布尔，旧字段 `guest_entry_visible` 兼容一版） | 只控制登录页是否出现“游客登录（仅浏览）”按钮；**不控制自动进入**（见下） |
| 是否允许创建游客会话 | 上两项 + `guest_session_minutes`（仅限 15/30/60/120/240/480/720/1440，否则回退 60）+ `guest_session_epoch`（会话版本号，变化即清退旧会话）→ RPC `guest` 对象 | 会话由 `App.tsx` 的自动进入 effect 或游客昵称弹窗创建 |

## 完整映射：库键 → RPC → 前端 → 会话

| site_settings 键（字符串） | RPC `public_guest_landing` 返回 | 前端消费（`src/App.tsx`） | 备注 |
|---|---|---|---|
| `guest_browse_enabled` | `guest.browse_available` / 旧 `guest_browse_available` | `guestBrowseAvailable`；自动进入 effect 的准入条件；游客撤销 effect 的条件 | 内部由 `guest_api_private.guest_browse_available()` 计算：键为 `'true'` 且 `guest_schedule` 时间窗（若启用）内才为真；计划 JSON 非法时 fail-closed 返回 `false` |
| `guest_entry_visible` | `guest.entry_visible` / 旧 `guest_entry_visible` | `guestEntryVisible`；仅决定登录页游客按钮是否显示 | 缺省 `'false'`（20261122153000 起 fail-closed） |
| `guest_session_minutes` | `guest.session_minutes` / 旧字段 | `guestSessionMinutes`；`enterGuest` 的会话时长 | 白名单外的值回退 `'60'` |
| `guest_session_epoch` | `guest.session_epoch` / 旧字段 | `guestSessionEpoch`；与当前游客会话 epoch 比对，不一致即 `leaveGuest()` | 管理员清退游客会话的手段 |
| `guest_show_love_wall` | `guest.show_love_wall` / 旧字段 | `guestShowLoveWall`；游客浏览页是否展示表白墙 | 缺省 `false` |
| `guest_show_announcements` | `guest.show_announcements` / 旧字段 | `guestShowAnnouncements`；游客浏览页是否展示公告 | 缺省 `false` |
| `guest_schedule`（JSON：`enabled/start_at/end_at`） | 间接体现在 `guest.browse_available` | — | 只约束游客访问时间窗；与维护计划 `maintenance_schedule` 是两个独立的键，不要混淆 |

## 已核对的关键行为：自动进入是否绕过入口可见性

**是，且是有意的。** `App.tsx` 的自动进入 effect（Public-first entry）只检查
`guestBrowseAvailable === true`（与维护状态），不检查 `guestEntryVisible`。
`guest_entry_visible` 只决定登录页上“游客登录”按钮出不出现。
也就是说：关闭入口可见性 ≠ 关闭游客访问；要停游客访问必须关
`guest_browse_enabled`（或等 `guest_schedule` 窗口结束）。
本次整改不改这一行为（改它会破坏 Public-first 的既定产品形态），只把
口径写进本文档；若将来要改，需由产品决策并同步改自动进入 effect。

## 维护模式与游客的关系

维护最终状态由同一 RPC 的 `maintenance_effective` / `maintenance_reason` /
`maintenance_start` / `maintenance_end` 给出（见 P1-7），前端只消费最终状态。
维护生效时游客与未登录用户一律看维护页（持有效临时通行码者除外）；
`guest_browse_available` 为真也不绕过维护。
