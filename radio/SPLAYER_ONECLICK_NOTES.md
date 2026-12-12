# 千栀音乐下载 SPlayer 版一键登录（第一批）对照清单

分支：`feat/musicdl-splayer-oneclick`（worktree `~/workspace/qznb-musicdl-splayer-1212`，已 rebase 到最新 origin/main 864d6c4，PR #1026/#1027 已合入）
状态：未合并、未部署，等主代理审 diff、实查线上后再汇报用户。

## 上游项目

- GitHub 项目：imsyy/SPlayer（`https://github.com/imsyy/SPlayer`），Vue 3 + TypeScript + Naïve UI + Electron，AGPL-3.0，版本 3.1.1，提交 40d9ec6（本地副本 /tmp/splayer-1212）。
- 授权：用户 2026-12-12 16:50 亲口说“就用SPlayer的代码”，这是直接搬运组件代码的明确授权。第一批只读了 README 做版式参考；第二批按授权把下面登记的组件逻辑真正移植进来。
- 合规：移植部分同样遵循 AGPL-3.0；完整许可文本已逐字拷入 `radio/SPLAYER-LICENSE.txt`（与上游 LICENSE sha256 一致），署名与出处在 `radio/NOTICE.md`；本站原有 `radio/LICENSE`（GPL-3.0，Mineradio）未动。本站是静态单页（无 Vue 构建、无 Electron、无 Naïve UI），所以移植是把 SPlayer 的 Vue 逻辑改写为原生 JS/CSS，算法、状态码、提示文案、样式数值按上游原样保留，改动处逐项登记在下面。
- 不绕付费、不破解 VIP：下载仍只走既有 `/song/url` 校验（playable=true 且 trial=false 才下），VIP/付费/试听片段照旧显示“下不了”。

## 逐项登记：上游文件 → 本站落点 → 改了什么

| 上游文件 | 移植内容 | 本站落点 | 改了什么 |
|---|---|---|---|
| `src/components/Modal/Login/LoginQRCode.vue` | 扫码状态机：状态码 800/801/802/803、`qrCodeTip` 提示文案、1 秒轮询（useIntervalFn）、800 自动换码、802 头像+昵称浮层并把二维码变暗虚化（opacity 0.5 + blur 4px）、803 必须含 MUSIC_U 否则报错并自动换码、暂停/恢复轮询 | `radio/public/download.html`：`qrCodeTip`、`checkQrStatus()`、`startQr()`、`startQrPoll()`/`pauseQrPoll()`/`resumeQrPoll()`、`.qr-box`、`.qr-login-data` | 上游用 `n-qr-code` 画码，本站沿用 Worker `/login/qr/create` 返回的二维码图；上游 803 验 cookie 含 MUSIC_U，本站 Worker 用 `hasCookie` 表达同一件事；暂停触发点由上游的“打开其他登录弹窗”改为本站的页面切后台（visibilitychange）。手机号登录（LoginPhone.vue）按用户要求未移植。 |
| `src/components/Modal/Login/Login.vue` | 登录弹窗结构：扫码登录为主入口、取消按钮 | 同上，一键登录卡 + 既有登录弹窗 | 只取扫码入口；UID/Cookie 登录未移植（本站已有账号体系，用户未要求）。 |
| `src/components/Card/SongCard.vue` | 徽标行：音质 tag 独立、`qualityColor`（Hi-Res/SQ → warning，HQ → info，其余 → primary）、特权 tag（free=1 → VIP，free=4 → EP，error 红）、tag 高 18px 字 10px 圆角 | `radio/public/download.html`：`splayerQualityColor()`、`renderTracks()`、歌单面板渲染、`.quality-tag`、`.vip-badge`/`.ep-badge` | 本站音质是中文档位或码率字串，按同一口径映射（无损/高清臻音 → warning，极高/320k → info）；fee 由 Worker 聚合搜索原样返回（`fee: s.fee`），页面直接用，不改 Worker；SongCard 的整卡布局（90px 卡片、2px 边框）未移植，与已上线的清透唱片架列表设计（PR #1023）冲突，只移植徽标逻辑。 |
| `src/components/Modal/DownloadModal.vue` | “请知悉”合规提示、音质选择单选组（无对应音质自动下载最高可用音质）、批量文案“已选择 N 首歌曲，将添加到下载队列”、`canDownload` 门槛 | `radio/public/download.html`：下载选项弹窗内的提示段 + `#downloadQualityRadios`、`updateBatchBar()` | 音质档位用 Worker 已有的五档（标准/极高/无损/高清臻音/超清母带），写入既有偏好键 `qz_musicdl_quality`，下载取源时已有的改写逻辑按它请求；超清母带需会员，Worker 会按权限过滤。 |
| `src/views/Download/downloading.vue` | 下载任务列表：表头 #/标题/下载状态/操作、下载中 > 等待中 > 失败的排序、失败重试、删除任务、无任务空态“暂无正在下载的任务” | `radio/public/download.html`：`#downloadTasks`、`downloadTasks`、`renderDownloadTasks()`、`refreshDownloadTasks()` | 进度百分比与已传/总大小未移植：本站下载是锚点/原生桥触发后即交由浏览器或系统接管，没有进度信号，编造百分比等于伪报；任务状态只从歌曲行的真实状态文字推导（等待下载 / 已触发下载 / 下载失败）。 |
| `src/stores/setting.ts`（themeMode） | 主题模式 light/dark/auto，默认 auto，auto 跟随系统 | `radio/public/download.html`：`themeMode`、`themeResolved()`、`applyTheme()`、`cycleTheme()`、matchMedia 监听 | 按钮按 浅色→深色→跟随系统 循环；旧存量 light/dark 照旧生效。`themeFollowCover`（封面取色）未移植，下载页无此需求。 |
| 顶部登录头 | 一键登录卡（头像圆 + 状态 pill + 已绑平台 chips + “一键登录”主按钮） | 同上 `#oneClickCard`（第一批已做） | 本批未改。 |
| 逐字歌词 / 桌面歌词 / 频谱 / MV / 评论 / PWA / 云盘 | — | — | 未借，下载页不需要。 |
| 手机号登录 | — | — | 未移植：用户亲口定不用手机号登录，且上游风控高。 |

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

- 只改 `radio/public/download.html`（第一批：一键登录卡 + 状态机 + 浅/深色 + 批量下载条；第二批：SPlayer 扫码状态机、音质徽标、EP 徽标、下载弹窗音质单选、下载任务列表、主题三档）。
- 新增 `radio/tests/download-oneclick.test.mjs`（第一批 9 项，第二批补到覆盖移植后的状态）。
- 新增本文件与 `radio/SPLAYER-LICENSE.txt`（上游 AGPL-3.0 全文逐字拷贝）；`radio/NOTICE.md` 补全 SPlayer 版本/提交/出处与 AGPL 口径；`radio/LICENSE` 未动。
- 未改 Worker、未改数据库、未新增 SQL、未动真用户数据。
- 已有后端直接复用：`/api/dl/aggregate-search`（五平台聚合搜歌，via own/shared/anon）、`/api/dl/providers/status`（绑定状态）、`/api/dl/netease/restore`（恢复登录）、`/api/dl/site-login` 与 `/api/dl/site-refresh`（本站登录同源代理）。

## 效果库核对（qianzhi-effect-library）

- 方向 A 清透冷色；一键登录卡只用纯 CSS（React Bits 纯 CSS 优先的口径：未引入新组件库/动画引擎，不双开；无 backdrop-blur 嵌套——卡片本身不用毛玻璃）。
- 未用任何重效果（无 WebGL、无画布背景）；`prefers-reduced-motion` 既有规则保留。

## 验证（本地）

- `node --test radio/tests/*.test.mjs`：第二批补测试后重跑（见下）。
- 内联 JS 语法：vm.Script 检查通过（已含在测试里）。
- 390px：仅静态核对（新增元素均为流式布局：按钮 min-width 120px 两两换行、头像 52px、徽标换行；无新增固定宽 > 360px 的元素）。**未做真机/真浏览器 390px 实拍**，待主代理云浏览器核对横向溢出与深色观感后再称可用。
- 批量下载网页端：逐首 anchor 下载在异步回调里触发，浏览器可能拦截后续几次下载；App 内走原生桥不受影响。**批量下载的网页端表现待真浏览器验**，App 端待真机验。
- 深色模式：CSS 已实现主要表面覆盖，**观感待真机/真浏览器验**后再称可用。
- 六态真流程（本站刚登完自动尝试、过期重绑、恢复登录）与 802 头像浮层：**未做端到端验证**，待主代理云浏览器/真机核对后再称可用。
