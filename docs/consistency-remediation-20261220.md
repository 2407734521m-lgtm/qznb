# 一致性整改阶段日志 — 2026-12-20

基线：`origin/main 75f55df` + cherry-pick batch9 `8f6f40d`，分支
`feat/consistency-remediation-20261220`，工作区 `~/workspace/qznb-remediate-20261220`。
阶段 1 结论见 `~/workspace/goals/qianzhi-pw/files/整改任务-阶段1基线复核-2026-12-20.md`。
本日志只记本次执行：每项写清改了哪些文件、原问题、修复后行为、测试结果、遗留风险。
未上线、未合并、未部署生产；生产数据库未动（只读查询也不在本任务内）。

## 轮询 / Realtime 整改前后频率（P2-5，代码数值，非实测流量）

|  owner | 位置 | 频率 | 停表条件 |
|---|---|---|---|
| App.siteConfig | `src/App.tsx` 配置刷新 | 60s | 切页重建 effect 即停；首屏外静默更新 |
| App.maintenanceToken | `src/App.tsx` 通行码复核 | 30s + focus/visibility 即时 | 无 token 时不发请求；维护关闭即停 |
| App.heartbeat | `src/App.tsx` 在线心跳 | 60s | 会话结束即停 |
| App.versionFresh | `src/App.tsx` 版本新鲜度 | 5 分钟 | 卸载即停 |
| Friends.fallback | `src/pages/Friends.tsx` | 60s，仅页面可见 | Realtime 健康时只是兜底；卸载/失活即停 |
| Chat.fallback | `src/pages/Chat.tsx` | 15s，仅 Realtime 断开且页面可见 | 只拉增量（`loadIncremental`）+ reactions，不全量重拉 |
| MusicIsland.hello/watchdog | `src/components/MusicIsland.tsx` | 2.5s / 1.8s | 只在音乐页或有曲目时维持；离开且无曲目即停（审计第 4 批） |
| groupCall.status | `src/lib/groupCall.tsx` | 10s，仅页面可见 | 轻量 Edge Function status 调用（参与人数），非全量 |
| groupCall.membership | `src/lib/groupCall.tsx` | 15s，仅页面可见 | 核对是否还在群聊中 |
| Chat.expire | `src/pages/Chat.tsx` | 按下一条 `expires_at` 精确定时（单次 timeout，非轮询） | 到期即触发消失动画 + RPC 清理 |

## P0-2 审计基线有效期制度 — 已完成

- 改了：新建 `docs/release-checklist.md`（并入现有发布检查文档的方案二选一：
  选新建独立文件，因为现有文档（README/AGENTS/DESIGN）只列检查命令、无制度
  条文，硬塞会冲淡各自主题；新文件被三处检查清单引用时再并入不迟）。
- 原问题：审计报告不记基线 commit/日期，旧基线（11-21）被直接用来审 12-20 生产。
- 修复后行为：报告首行必须记 SHA 与日期；开工前确认最新 main；基线超 7 天重同步；
  生产直改库后 24h 内补迁移与执行记录；生产状态与仓库状态分别记录。
- 测试：文档类，无代码测试。
- 遗留：制度靠人工执行，未做 CI 强制（如审计报告模板校验）。

## P0-1（阶段 1 已完成，本次未重复做）

- 阶段 1 已 cherry-pick batch9（`8f6f40d`），含 13 个 Dec 迁移补档与 P0 修复
  `20261219180741_profiles_self_promotion_fix.sql`。本次只复核：仓库
  `supabase/migrations/` 最新仍为 `20261220120000_audit_batch7_security_data.sql`
  之后的新文件只有本次新增的 `20261220120001`（见 P1-4/P1-7），无重复授权。
- 遗留（阶段 1 已记）：生产登记 `20261220023025 / 20261220130000_wo55_big9_surveys`
  在仓库仍无对应迁移文件，需从生产定义反查后另行补档，不得凭空编 SQL。

## P1-1 先发后审状态机统一 — 已完成（本仓部分）

- 改了：`src/pages/LoveWall.tsx`、`src/pages/SongWall.tsx`、`src/lib/moderation.ts`
  （`ReportTargetType` 增加 `'song'`）。
- 原问题：发布直写 `published`，但两页保留 `pending → 审核中 / 审核通过后公开展示`
  文案与 `fetchReviewEstimates` 排队估计；旧后台 `AdminReviewCenter` 的
  love/song pending 查询在本仓已不存在（随 #1175 删除）。
- 修复后行为：
  - 删除两页全部 `pending` 文案分支与排队估计调用；`published/hidden/rejected`
    三态保留（hidden 经敏感词触发器或管理员 `admin_moderate_content hide` 产生，
    rejected 仅经该 RPC 的 delete 映射产生）。
  - 巡查执行体：只读调查确认本仓内无巡查执行体（无 pg_cron、无巡查 Edge Function、
    无前端巡查轮询）；唯一痕迹是 `patrol_runs` 日志表 + 只读 RPC
    `admin_patrol_latest()`（迁移 `20261205094500`），写侧按注释在仓外
    （巡查 job 经管理 SQL 通道写库）。本次不新建 Edge Function 冒充巡查；
    违规处理锚点齐全：`admin_moderate_content`（hide/restore/delete/undelete，
    写 `admin_audit_logs`）+ 举报（`reports` 表）+ 申诉（`member_create_appeal`）。
    新建巡查执行体需另立任务（Edge Function + 仓外 5 分钟触发），并以
    `patrol_runs` 最近 `ran_at` 的生产回读为准确认外部 job 是否在跑。
  - 补上歌声墙举报入口（此前只有表白墙有）：`SongWall.tsx` 新增 `reportSong`，
    `target_type='song'`（与后台 insights 映射 `join song_posts on
    r.target_type='song'` 一致），去重走 `hasPendingReport`。
- 测试：`npm run test:unit` 全过（1648/1648，见下）；`LoveWall/SongWall` 无专属
  单测，pending 分支删除靠 typecheck + 人工 grep 复核（`grep "'pending'"` 两页
  为零，`MyProfile` 的段位 pending 估计未动）。
- 遗留风险：`pending` 在库里仍可能出现在 2026-11-14 前的遗留行与 restore
  回 `prev_status='pending'` 的边角行；这些行现在渲染为“未公开展示”而非
  “审核中”。按任务书先发后审口径接受此变化；如需恢复文案是一行改动。

## P1-2 角色类型与命名统一 — 已完成

- 改了：新建 `src/lib/roles.ts`、`src/lib/__tests__/roles.test.ts`；
  改 `src/App.tsx`、`src/components/PostList.tsx`、`src/pages/AlbumDetail.tsx`、
  `src/pages/Board.tsx`、`src/pages/LoveWall.tsx`、`src/pages/MyProfile.tsx`、
  `src/lib/appDownloads.ts`、`src/pages/Chat.tsx`。
- 原问题：`role === 'admin'` 字符串直比散落各处；群聊 `admin` 与站点 `admin`
  同名；中文标签三处不一致（内容管理员 / 管理员 / 成员）。
- 修复后行为：`SiteRole`（member/admin/super_admin）与 `GroupRole`
  （member/admin/owner）分类型；`isSiteAdmin()`/`isSuperAdmin()`/
  `isGroupAdmin()`/`parseSiteRole()`/`parseGroupRole()` 为唯一判断入口；
  `siteRoleLabel()`（普通成员/内容管理员/超级管理员）与 `groupRoleLabel()`
  （群成员/群管理员/群主）分开；Chat 群成员列表改走 `groupRoleLabel`，
  群主不再被误认为站点管理员；`Chat.tsx` 的群内 `myGroupRole` 比较仍在
  群域内（赋值处已用 `parseGroupRole` 归一化）。
- 测试：新增 `roles.test.ts`（站点/群聊互不推导、未知值回退最弱角色、标签分开），
  随 `test:unit` 通过；全仓 `grep "role === 'admin'"` 仅剩 `roles.ts` 注释内
  的说明文字；权限无降低（判断逻辑等价，只是集中）。
- 遗留：qznb-admin 仓内角色标签仍用“管理员”（见 P1-3），与主站“内容管理员”
  的用词差异未统一——属跨仓文案口径，待产品定夺。

## P1-3 广播定向遗漏超管 — 在新后台复现，已在 qznb-admin 修（未混入本分支）

- 复核：本仓旧后台已删，无 `AdminBroadcast`；新后台 `~/workspace/qznb-admin`
  `src/views/admin/broadcast/index.vue:1497` 同款问题复现：
  `.in('role', ['member', 'admin'])`，筛选器“所有角色”是假全集，
  第 225 行渲染分支处理 `super_admin` 为死分支；发送走 `selectedIds`
 （即该查询结果），修查询即修发送，无第二处发送过滤。
- 改了（qznb-admin 分支 `fix/broadcast-audience-super-admin`，未 push）：
  查询改为 `.in('role', ['member', 'admin', 'super_admin'])`，筛选器增加
  `超级管理员` 选项。**未 commit**：该文件在 qznb-admin 工作区是未追踪的新文件
  （`?? src/views/admin/broadcast/index.vue`），且该工作区另有大量与本次无关的
  未提交改动（`.env.*`、`package.json`、多个组件），单独 commit 会把未落地的
  新功能文件一次性带入；应由该文件的归属分支落定时一并带上，或由父代理定夺
  落地方式。本分支（qznb）未动 qznb-admin 的已提交代码。
- 测试：qznb-admin 无针对该视图的单测；断言为“三种角色均进名单”的人工
  grep + 逻辑复核（`roleFilter==='all'` 时不过滤，`selectedIds` 即全量）。
  建议后续在 qznb-admin 加回归断言。
- 遗留：同仓仅此一处 `.in('role', ['member','admin'])`（另 `opsStudio`
  的 admins 计数已含 `super_admin`，无问题）。

## 补充（2026-12-20 10:52，qznb-admin 只读调查子代理回报后追加）

子代理（只读，未改文件）独立复核 qznb-admin，结论与上文一致，并补三点新发现：

1. **P1-3 扩散到沟通中心（更重）**：`src/views/admin/communication/index.vue:234`
   `loadCommMembers()` 用 `.eq('role', 'member')`，定向消息收件人连管理员都选不到。
   已在 qznb-admin 工作区把该行改为 `.in('role', ['member','admin','super_admin'])`
   （同上，未 commit——该文件同样是未追踪的新文件）。
   另确认：批量邮件 `bulkEmail/index.vue:309` 查 profiles 无 role 过滤，不受影响；
   单人弹窗 `MemberPopupDialog.vue` 按 `target_ids: [recipient.id]` 直发，不受影响；
   广播“全部/仅软件版/仅网页版”三档只存 audience 字符串，角色过滤在主站 qznb
   成员端——本仓无法确认，须另在 qznb 仓核查成员端读取广播的可见性逻辑。
   广播页默认 `roleFilter='member'`（L1098）与已保存分组载入时的 `eligible` 过滤
   （L1574）会连带丢超管人，修查询后默认仍为 member——是否把默认改为 `all`
   待产品定夺。
2. **P1-5 opsStudio 平行旧表一处过期**：`opsStudio/index.vue:482`
   `TAB_ROUTES.opsStudio: null`，但路由 `OpsStudio` 真实存在，点跳转会误报
   “目标页签尚未搬入新后台”。已在工作区改为 `'OpsStudio'`（未 commit，同上）。
   `overview` 无路由映射（等价物为 Dashboard 下 Console），保留 `null`，
   提示文案可后续改诚实。另：主导航单源结论不变；但 `.env:13`
   `VITE_ACCESS_MODE=frontend`，后端菜单接口 `/api/v3/system/menus` 是 dormant
   第二源，若未来切 backend 模式，须核对服务端菜单与路由表一致，否则会再次漂移。
3. **角色中文标签混用属实（跨仓口径）**：qznb-admin 内 `admin` 两叫法——
   “内容管理员”（accounts/analytics/reviewCenter/approvals/opsStudio）与
   “管理员”（broadcast/mySecurity/user-center/MemberDetailDialog、
   `locales/langs/zh.json:138-139` 角色字典）；`super_admin` 全仓统一为“超级管理员”。
   未统一：须先定 canonical 再批量改，本次只记结论。

## P1-4 游客配置统一 — 已完成（文档 + RPC 对象化 + 前端消费）

- 改了：新建 `docs/guest-access.md`；新建迁移
  `supabase/migrations/20261220120001_guest_landing_maintenance_effective.sql`；
  改 `src/App.tsx`（guest/maintenance 助手常量 + 全部消费点）。
- 原问题：`guest_browse_enabled`（库键字符串）/ `guest_browse_available`
  （RPC 布尔）/ `guest_entry_visible` 三名两型；自动进入是否绕过入口可见性不明。
- 修复后行为：
  - RPC 新增 `guest` 对象（browse_available/entry_visible/session_minutes/
    session_epoch/show_love_wall/show_announcements），旧扁平字段保留一版兼容；
    前端优先读 `guest` 对象，旧字段只作回退；旧版 RPC（未部署新迁移）仍能工作。
  - 核对结论（写入 `docs/guest-access.md`）：**自动进入确实绕过入口可见性，
    且是有意的**——Public-first 自动进入只检查 `guest_browse_available`，
    `guest_entry_visible` 只控制登录页按钮；要停游客访问必须关
    `guest_browse_enabled`。本次不改该行为。
  - 另核对：`guest_browse_available()` 内部还受 `guest_schedule` 时间窗约束，
    计划 JSON 非法时 fail-closed；与维护计划 `maintenance_schedule` 是两个键。
- 测试：新增 `scripts/test-guest-landing-maintenance-sql.mjs`（PGlite 隔离库），
  覆盖迁移可执行、guest 对象与旧字段一致、默认文案、手动态、计划窗优先、
  计划非法回退 manual——全部通过（见下）。前端消费点经 grep 复核
  （`guest_browse_available` 直接引用只剩助手定义处一行）。

## P1-5 后台导航两表同步 — 新后台未复现，无需修

- 复核：本仓旧后台已删（`Admin.tsx`/`AdminWorkspace.tsx`/`styles-admin-*`
  均不存在）；新后台 `~/workspace/qznb-admin` 菜单是单源结构：
  `asyncRoutes = routeModules`（`src/router/routes/asyncRoutes.ts`），菜单由
  `MenuProcessor.getMenuList()` 从同一路由表派生并按角色过滤，无
  NAV_GROUPS/TABS_ALL 两表；`broadcast` 在 `src/router/modules/admin.ts:187`
  注册一次（`roles: ['R_SUPER','R_ADMIN']`），路由与菜单同源，不存在
  “一边有、一边无”的脱节。另有 `RouteValidator` 做路由校验。
- 结论：P1-5 在新后台**未复现**，不在 qznb-admin 建分支；旧后台的两表问题已随
  #1175 删除而消除。
- 遗留：建议 qznb-admin 在 CI 里断言“每个路由模块都有对应菜单标题翻译”
  （`menus.admin.*`），本次未做（属另一仓的增强）。

## P1-6 /music 空路由 — 复核结论：不是死路由，不要重定向（任务书建议被证据推翻）

- 改了：仅在 `src/App.tsx:1924` 路由处加注释说明（未改行为）。
- 原问题（旧报告）：`/music` 只渲染空 div。
- 复核证据：空 div 是有意的锚点。音乐页本身由 `MusicIsland` 的全屏 iframe
  （`https://music.qianzhi.pw`）渲染：`isMusicPage=true` 时挂载/前置 iframe、
  HELLO 握手、续播会话（`src/components/MusicIsland.tsx:326,394-426,848`）；
  岛上“打开音乐”与全屏播放器均 `navigate('/music')`；连接失败时已有
  “在新页面打开音乐空间”外跳链接。改成 `Navigate` 外跳会摧毁站内播放器、
  续播与灵动岛。登录/游客态：iframe 挂载不依赖登录态（桥接在 iframe 内处理）。
- 修复后行为：不变；注释写明锚点用途，防止后人再次当作死路由删掉。
- 遗留：直接打开 `/music` 时若 iframe 未连接成功，用户看到的是“正在连接音乐
  空间”状态页而非空白——属既有体验，未改。

## P1-7 维护判断收敛到 RPC — 已完成

- 改了：同 P1-4 的迁移 `20261220120001`；`src/App.tsx` 维护消费点全部改走
  `maintenanceActive`。
- 原问题：手动开关、定时计划、临时通行码三重门，前端拼优先级。
- 修复后行为：库内一次算出 `maintenance_effective`（boolean）、
  `maintenance_reason`（`off/manual/scheduled`）、`maintenance_start/end`
  （计划窗，无计划为 null）；旧 `maintenance` 字符串保留兼容。规则与既有语义
  一致：计划 enabled 时计划窗优先（窗内维护、窗外不维护），无有效计划时手动
  开关决定，计划 JSON/时间非法时 fail-closed（按窗外处理，不抛错）。
  前端 6 处维护渲染门全部改走 `maintenanceActive`（新字段优先、旧字符串回退）。
- 轮询：**未降频**。现值已是审计第 2 批收敛后的结果——配置 60s（原 15s）、
  通行码复核 30s（原 5s）+ focus/visibility 即时复核；再降会拖慢定时维护切换
  与通行码撤销的生效时间。另修正一处过期注释（“每 5 秒复核”→ 30 秒）。
- 测试：同 P1-4 的 PGlite 测试覆盖 manual/scheduled/窗外/非法计划四态，
  全部通过。生产未部署，旧版 RPC 回退路径保留。

## P2-1 旧品牌文案清理 — 已完成

- 改了：`src/lib/brand.ts`（新增 `DEFAULT_BANNER_TEXT = '让分享与连接，自然发生。'`
  为唯一默认横幅文案）、`src/App.tsx`（横幅回退改走该常量）、
  `src/pages/GuestBrowse.tsx`（同款硬编码改走常量）、
  `src/components/WelcomeOverlay.tsx`（“欢迎来到我们的班级档案”→
  “欢迎来到 Class Memory”）；迁移 `20261220120001` 顺带把 RPC 默认文案
  `site_title '堯'`→`'Class Memory'`、`home_banner_text '欢迎来到堯'`→
  上述常量（生产已有键时默认值不生效，不改生产配置）。
  `src/pages/admin/BoardMgr.tsx` 与 `src/styles.css` 的旧品牌：BoardMgr 已随
  旧后台删除而不存在；`styles.css:387` 只是“旧深海段已删”的历史注释，非展示
  文案，保留。
- 门禁：`scripts/check-style-contracts.mjs` 末尾新增品牌门禁——`src/` 内
  `青春档案 / 我们的班级档案 / 把我们的青春，留在这里 / 欢迎来到堯`
  再出现即失败，仅 `src/lib/brand.ts` 与其测试放行。
- 测试：`npm run check:styles` 通过（含新门禁）；`grep` 全仓 `src/` 上述
  文案仅剩 `brand.ts` 与 `brand.test.ts`。

## P2-2 动效时长收敛 — 已完成（核心交互层；效果库与氛围动画另批）

- 改了：`src/styles-motion-polish.css`（Dock 收起 420ms→320ms，5 处）、
  `src/styles.css`（图片 hover 420ms→320ms）、`src/styles-form-ux.css` +
  `src/components/FloatField.tsx`（报错抖动 420ms→360ms，撤下定时 520ms→460ms）、
  `src/styles-motion-premium.css`（进场变量 460ms→320ms）、
  `src/components/fx/fx.css` + `src/components/fx/BlurImg.tsx`
  （模糊入场 700ms→640ms）、`src/pages/Chat.polish.composer.css`
  （大声特效 1230ms→640ms；预览符号循环 gentle 1300ms→520ms）。
- `animation-fill-mode: both` → `backwards`：26 处（`styles-motion-premium`、
  `styles.css` 的 `.ganim`、`Chat.polish.core/bubbles/composer`）。逐项核对
  关键帧终态均等于自然态（opacity 1 / translate(0) scale(1)），`backwards`
  保留延迟期内的 from 态，视觉不变；同时消除非 none transform 常驻导致的
  fixed 后代定位祖先风险（即 12-13 账号弹窗根因同款）。
- 检查：`check-style-contracts.mjs` 新增时长门禁——核心交互样式
  （motion-polish / styles.css / form-ux / motion-premium / Chat.polish 三件 +
  composer）中 animation/transition 时长不得超 640ms，且不得出现 `420ms`
  字面值；`npm run check:styles` 通过。
- 遗留：`fx.css` 的极光漂移（19–26s infinite）、`fx4/fx5` 效果库、
  liquid-glass 工具层（700ms）、`GamePicker` 的 `.ganim` 交错进场
  （450ms + 延迟至 240ms）未动——属氛围/效果库动画，改动面大且非交互阻塞，
  建议另批收敛；`im-effects-symbol` 的预览循环（640/520ms infinite）保留，
  循环本身是“预览效果”的功能。

## P2-3 配色与玻璃规范 — 已完成（决策先行）

- 改了：`DESIGN.md` §3.1 新增“渐变决策（2026-12-20）”；实现：
  `src/pages/Chat.polish.core.css`（已发送气泡渐变→单色 `#1f7ef2`、
  发送键渐变→单色 `#2b7de9`、头像占位渐变→单色 `#8eb7ff`、
  失败气泡渐变→单色 `#fde8e9`）、`src/pages/Chat.polish.wallpaper.css`
  （头像占位同款）、`src/styles.css`（全局 `button.pri` 深灰渐变→
  DESIGN `--qz-action` 单色 `#252a31`）、`src/App.tsx`（近白渐变→`#f8f9fa`）、
  `src/pages/Wishes.tsx`（黄渐变→`#fff9ec`）、`src/pages/MeSettings.tsx`
  （岛设置舞台渐变→`#efebe6`）、`src/components/GuideCarousel.tsx`
  （引导页渐变→单色 `#33507e` / `#a9c7ff`）。
- 决策（写入 DESIGN.md）：装饰多段渐变取消，控件/气泡/按钮走 token 单色；
  私信保留克制蓝色 tint 单色；例外三项各有命名理由，不得外推：
  （1）主站弹窗主按钮暖橙渐变（用户确认“就这样，不用改了”）；
  （2）照片可读性遮罩（功能性）；
  （3）近白表面微 shading 与主题预览圆点（预览/表面处理）。
- backdrop-filter：抽查 Chat.polish 三件——blur 只在浮层（上下文菜单、
  composer 覆盖层、资料面板），上下文 overlay/sheet 已显式
  `backdrop-filter: none`，未发现父子重复 blur；MusicIsland/Dock 为单层玻璃。
  未全局删 blur。
- 测试：`check:styles` 与 `build` 通过；视觉以代码审查为准，真机观感待验。
- 遗留：近白表面渐变（`#fff`→`#edf3fc` 等）按决策保留，未来一批可再扁平化。

## P2-4 后台 CSS 架构 — 已随 #1175 消除（核实结论）

- 核实：`src/styles-admin-*.css` 在本仓已不存在（`ls` 为空），`src/` 内无
  `styles-admin` 引用；18 文件靠引入顺序决胜负的问题已随旧后台删除而消除。
- 改了：删除 `AGENTS.md` / `DESIGN.md` §10 / `README.md` 里对不存在的
  `npm run check:admin-styles` 的引用（`package.json` 本就没有该脚本，
  三处文档与实际不符）。`docs/frontend-css-architecture.md` 记录的是主站
  全局样式层顺序，不受影响，未动。
- 结论：无需新建 `check:admin-styles`；新后台 CSS 架构属 qznb-admin 仓，
  不在本分支。

## P2-5 轮询 / Realtime 收敛 — 已完成（注释 + 核实；无结构改动）

- 改了：`src/lib/groupCall.tsx`（两路轮询加 owner 与停表条件注释）、
  `src/pages/Chat.tsx`（过期清理加“本地只展示过滤、删除只走 RPC”注释）。
- 核实结论（逐路核对，见文首频率表）：Friends 60s 兜底 + Chat 15s 兜底均已是
  审计第 2 批收敛后的值，且只在页面可见 / Realtime 断开时跑、只拉增量；
  MusicIsland 握手只在音乐页或有曲目时维持；groupCall 两路是轻量状态查询，
  非全量拉取；App 四路（配置/令牌/心跳/版本）均有停表条件。
  过期消息清理：删除只走 `cleanup_expired_messages` RPC（幂等），本地
  `setMsgs` 过滤只是展示；加载时若发现过期行会调同一次 RPC 补删——两处
  调用同一幂等 RPC，不构成双删竞态。
- 测试：无行为改动；`test:unit` 全过。
- 遗留：频率为代码静态值，未做真实流量实测；Realtime 断线重连的增量水位
  逻辑未动。

## P2-6 匿名隐私承诺统一 — 已完成（文案与 RLS 核对一致）

- 改了：`src/pages/LoveWall.tsx`（匿名开关说明）、`src/pages/QuestionBox.tsx`
  （提问箱说明）。统一文案：“对其他成员匿名；内容管理员 / 超级管理员为
  处理违规可查看作者，平台保留必要记录”。
- 核对依据（真实 RLS，非仅文案）：`love_wall_read` 策略只放行作者本人或
  `my_role()` 为 admin/super_admin 者（`007_love_wall.sql:26-27`；
  `20261212145500` 注释重申，且未完成二级 PIN 的管理员 `my_role()` 返回
  member，即实际能看作者的是已完成 PIN 验证的管理员）；公开列表走
  `love_wall_published()`，输出列无 `author_id`。文案与策略一致。
  另核对：提问箱接收方“对方不会看到你的账号信息”保留——接收方是普通成员，
  与统一口径不冲突。
- 测试：文案类，`test:unit` 全过。
- 遗留：匿名提问的作者可见性以 `submit_anonymous_question` 等 RPC 的实现为准，
  本次未逐行审计其内部（前端文案与 LoveWall 的 RLS 已核对）。

## 检查结果（本工作区，2026-12-20）

- `npm install`：通过（239 packages；有 1 条 FontAwesome 0.2.x 弃用警告，与本次无关）。
- `npm run typecheck`（`tsc --noEmit`）：通过。中间出过一次错：`Wishes.tsx`
  的行内 `//` 注释写进 JSX style 对象导致解析失败，已修（去掉行内注释）。
- `npm run build`（`vite build`）：通过（12.69s）。中间出过一次错：
  `styles-motion-premium.css` 里误写 CSS 非法的 `//` 注释导致 PostCSS 报错，
  已改为 `/* */` 后通过。
- `npm run test:unit`（`vitest run`）：通过，135 文件 / 1648 测试全过，
  含新增 `src/lib/__tests__/roles.test.ts`。
- `node scripts/test-guest-landing-maintenance-sql.mjs`（新增，PGlite 隔离库）：
  通过（迁移可执行；guest 对象/维护四态/非法计划回退）。
- `npm run check:styles`：通过（含新增品牌门禁与动效时长门禁）。
- `npm run check:admin-styles`：不存在。该脚本在 `package.json` 里从来就没有，
  旧后台删除后更无所指；三处文档引用已删（见 P2-4）。
- 未跑：`test:e2e`（Playwright，需浏览器与线上环境）；全新库完整迁移链重建
  （需独立测试库）；双账号权限实测（需测试账号与生产/预发布环境）；
  真机 / WebView 验证（/music、岛点击、登录/游客态）。
