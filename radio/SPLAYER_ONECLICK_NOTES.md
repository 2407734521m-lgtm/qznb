# 千栀音乐下载 SPlayer 版一键登录（第一批）对照清单

分支：`feat/musicdl-splayer-oneclick`（worktree `~/workspace/qznb-musicdl-splayer-1212`，基底 origin/main 3b0def4）
状态：未合并、未部署，等主代理审 diff、实查线上后再汇报用户。

## 上游项目

- GitHub 项目：imsyy/SPlayer（`https://github.com/imsyy/SPlayer`），Vue 3 + TypeScript + Naïve UI + Electron，AGPL-3.0，版本 3.1.1（2026-12-12 克隆到 /tmp/splayer-1212 仅供阅读）。
- 处理方式说明：克隆产物在执行风险检查中被拦，本批**没有**安装、构建、运行、导入 SPlayer 代码，也**没有**把它的任何文件拷进 qznb；只用纯文本方式读了 README（功能清单）与公开搜索结果，提炼版式思路后用本站自研 CSS/JS 重新实现。SPlayer 的 README 要求派生项目同样采用 AGPL-3.0 并保留许可与版权信息——本批没有复制其代码、不构成其代码派生，但署名仍写在这里与 radio/NOTICE.md，供主代理复核口径；如后续要直接搬运其组件代码，必须先按 AGPL-3.0 处理许可与源码提供义务。
- 不绕付费、不破解 VIP：下载仍只走既有 `/song/url` 校验（playable=true 且 trial=false 才下），VIP/付费/试听片段照旧显示“下不了”。

## 借了什么（落在哪些文件）

| SPlayer 范式 | 本站实现 | 文件 |
|---|---|---|
| 顶部登录头：头像 + 昵称 + 登录按钮 | 一键登录卡（头像圆 + 状态 pill + 已绑平台 chips + “一键登录”主按钮） | radio/public/download.html `#oneClickCard` |
| 扫码登录入口 | 首次绑定打开网易云扫码（复用既有 startQr）；其他四平台扫码绑定复用既有“我的音乐账号”弹窗 | 同上 `oneClickLogin()` |
| 曲目行：封面 + 歌名 + 来源徽标 + 音质 + 完整/试听 | 已有：封面、来源徽标（网易云/酷狗/QQ/汽水/波点）+ 音质、VIP、试听 30 秒、共享徽标；本批未改，只在测试里锁定 | 同上 `renderTracks()` |
| 批量下载 | 新增：仅网易云来源可勾选，全选网易云 + 批量下载所选，逐首复用单首确认逻辑（下不了的在状态行写原因，不静默跳过）；批量仅 MP3，不含歌词 | 同上 `#batchBar`、`batchDownloadSelected()` |
| Light / Dark / Auto 切换 | 浅/深色切换按钮（默认浅色，首访跟随系统一次，localStorage `qz_musicdl_theme_v1` 记住选择）；纯 CSS，无新动画引擎 | 同上 `html[data-theme="dark"]`、`applyTheme()` |
| 逐字歌词 / 桌面歌词 / 频谱 / MV / 评论 / PWA / 云盘 | 未借（下载页不需要） | — |
| 手机号登录 | 未借：网易云手机号登录上游风控高，且本站已有账号体系；如需后续再议 | — |

## 一键登录状态机（`oneClickLogin()`，本站账号登，不是 QQ 登录）

| 状态 | 触发 | 页面行为 |
|---|---|---|
| needs-site | 没有本站会话 | 状态文字同时给两条路：去网站注册（QQ 邮箱验证）/ 直接登录本站；弹既有注册提醒弹窗（两个按钮都在），不猜用户有没有账号 |
| loading | 本站已登，绑定状态未读到 | 显示“正在读取绑定状态…”，按钮禁用 |
| needs-bind | 登了本站，没绑过音乐平台 | 第一次：手动点才打开网易云扫码，本次加载只自动弹一次，不重复弹；自动尝试（本站刚登完）只给文字提醒，不自动弹码 |
| needs-restore | 本站绑过，但本设备没恢复 | 点一键登录走 `tryRestoreNetEase()` 从本站账号恢复，不用重新扫码；失败给明话 |
| expired | 音乐登录过期/失效 | 状态文字“登录过期了，重新扫码绑一次”，打开过期卡 + 重新绑定入口 |
| logged-in | 已登录且已绑定 | 显示头像首字 + 已绑平台 chips，不再弹码；点按钮只刷新绑定状态 |

其他约定：

- 没登音乐平台也能搜歌试听（共享账号/匿名取源，走既有聚合搜索）；下载仍需本站登录 + 网易云扫码登录，只下自己账号权限内的免费完整版；管理员共享账号只供搜歌试听、不供下载（共享下载会封号，用户网易云号还在跑签到播放）。
- 手机号登录、QQ 互联登录均未做（用户 2026-12-12 亲口定：本站账号登，QQ 邮箱只是打比方）。
- 扫描/转换是软件版专属，不在这一批改动；网页版不出现扫描入口（既有 `appOnly` 规则不变）。

## 改动范围

- 只改 `radio/public/download.html`（+370/-3 行：一键登录卡 + 状态机 + 浅/深色 + 批量下载条）。
- 新增 `radio/tests/download-oneclick.test.mjs`（9 项）。
- 新增本文件；radio/NOTICE.md 补 SPlayer 署名一行。
- 未改 Worker、未改数据库、未新增 SQL、未动真用户数据。
- 已有后端直接复用：`/api/dl/aggregate-search`（五平台聚合搜歌，via own/shared/anon）、`/api/dl/providers/status`（绑定状态）、`/api/dl/netease/restore`（恢复登录）、`/api/dl/site-login` 与 `/api/dl/site-refresh`（本站登录同源代理）。

## 效果库核对（qianzhi-effect-library）

- 方向 A 清透冷色；一键登录卡只用纯 CSS（React Bits 纯 CSS 优先的口径：未引入新组件库/动画引擎，不双开；无 backdrop-blur 嵌套——卡片本身不用毛玻璃）。
- 未用任何重效果（无 WebGL、无画布背景）；`prefers-reduced-motion` 既有规则保留。

## 验证（本地）

- `node --test radio/tests/*.test.mjs`：43 项全过（原 34 项 + 新 9 项）。
- 内联 JS 语法：vm.Script 检查通过（已含在测试里）。
- 390px：仅静态核对（新增元素均为流式布局：按钮 min-width 120px 两两换行、头像 52px、徽标换行；无新增固定宽 > 360px 的元素）。**未做真机/真浏览器 390px 实拍**，待主代理云浏览器核对横向溢出与深色观感后再称可用。
- 批量下载网页端：逐首 anchor 下载在异步回调里触发，浏览器可能拦截后续几次下载；App 内走原生桥不受影响。**批量下载的网页端表现待真浏览器验**，App 端待真机验。
- 深色模式：CSS 已实现主要表面覆盖，**观感待真机/真浏览器验**后再称可用。
