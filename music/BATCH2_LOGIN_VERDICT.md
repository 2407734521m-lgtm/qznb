# 音乐站登录扩充 · 第二批结论（2026-12-31 复核）

基底：`origin/main` 23041f99；Folia 钉在 v0.7.29（子模块提交
`4c4c3c3befee3f3305832fff958f14167e8d7537`）。第一批（酷狗、汽水、波点、
QQ 音乐 App 扫码登录 + 同源媒体代理）已于 2026-12-06 随 PR #899 上线。

## 总结论

第二批 5 个平台复核后**没有一个能在网页版免费做成**，本批零行上游改动、
零行新 provider 代码、零 SQL、零新配置。唯一“已可用”的是 Navidrome：
它本来就在 Folia 网页版里，不用开发，只等用户有一台自己的服务器，
在设置里填地址和账号就能连。

用户 2026-12-31 定过“大功能都要、要钱不要”（付费订阅、开发者账号一律
跳过），本批的跳过口径与它一致。用户有没有服务器 / NAS，2026-12-06
问过后一直没回；按 2026-12-31 新规矩（问完 5 分钟没回就自行继续），
本批不等答复、直接按“没有现成服务器”定案，条件变了再重开。

## 分平台结论

### Spotify —— 跳过（要钱）

- 网页播放走 Spotify 官方 Web Playback SDK，官方文档写明需要 Spotify
  Premium，且要自建开发者应用（Client ID + 回调地址）。用户没有 Premium，
  不开付费订阅。
- Folia 上游自己的路也是桌面端专属（`src/services/onlineMusic/UPSTREAMS.md`
  “Spotify（`spotify`，仅桌面端）”）：读 Spotify 自家应用用的未公开
  partner 查询服务 + librespot 原生模块拿音频，或接桌面程序 Soloist；
  公开 Web API 对这种登录从第一个请求起答 429（上游 2026-10-08 实测）。
  网页版没有等价实现。
- 解锁条件：用户有 Spotify Premium + 自建开发者应用并把 Client ID 交过来。
  在此之前不做。

### Apple Music —— 跳过（要钱）

- 官方 MusicKit 路线需要 Apple Developer Program 会员（$99/年）签发
  developer token，还要用户自己有 Apple Music 订阅才能完整播放。
  不开付费开发者账号。
- Folia 上游是原生宿主专属（UPSTREAMS.md “Apple Music（`appleMusic`）
  原生宿主”）：macOS 走系统 WKWebView、Windows 走 WebView2 伴生进程；
  网页版没有 MusicKit 接入点。
- 不走“从 music.apple.com 网页播放器里抠 token”的逆向路子：那是绕过
  官方授权的做法，不合守版权、不绕付费的口径。
- 解锁条件：用户办好 Apple 开发者账号并提供 MusicKit key（Team ID /
  Key ID / .p8）。在此之前不做。

### YouTube Music —— 跳过（网页播不了，实测确认，不硬上）

- 2026-12-31 实测（本机 curl，未登录、无 cookie、无 poToken）：
  - 搜索接口 `music.youtube.com/youtubei/v1/search`（WEB_REMIX）：HTTP 200，
    搜“周杰伦 晴天”正常返回 videoId `DYptgVvkVLQ`——目录可做。
  - 播放接口 `/youtubei/v1/player`（同一客户端、同一首歌）：HTTP 200 但
    `playabilityStatus: UNPLAYABLE`，原因“The page needs to be reloaded”，
    `streamingData` 里 0 个格式、0 条直链。没登录的旧 videoId 同样
    UNPLAYABLE（“Video unavailable”）。即：**能搜到歌，拿不到一条能播的
    地址**。
  - 原因：YouTube 要求 web / web_music 客户端的播放请求带 BotGuard 生成的
    proof-of-origin token（poToken）。poToken 必须在真浏览器页面里跑
    Google 的 BotGuard 脚本才能生成，Cloudflare Workers 里跑不了
    （yt-dlp 官方 PO Token 指南：无 poToken 时相关客户端的格式地址返 403）。
- Folia 上游的 YTM 也是桌面端专属（UPSTREAMS.md “YouTube Music（`ytm`，
  仅桌面端）”）：Electron 主进程里 `youtubei.js` + `bgutils-js`，在隐藏
  页面跑 BotGuard 沙箱出 poToken；登录还要在本机打开用户装好的 Chrome /
  Edge 等真浏览器窗口。网页版没有等价实现。
- 只做“登录 + 目录、播不了”的半个功能不做：音乐站登录的意义就是播歌，
  播不了的登录是假功能。
- 解锁条件：目前没有免费可行的网页解锁条件；YouTube 改规则或 Folia 上游
  出网页版方案时，用 `music/scripts/verify-batch2-conditions.mjs` 重测，
  播放接口一旦返回可用格式就重开本平台。

### 飞牛音乐（fnOS NAS）—— 跳过（没有现成 NAS，且网页无桥）

- 飞牛音乐要连用户自己的飞牛 fnOS NAS（`/music/api/v1/...`，应用内账号
  密码登录 + `music-token` Cookie）。用户有没有公网可达的 fnOS NAS，
  2026-12-06 问过后一直没回，记录里也没有任何 NAS 设备；按 5 分钟规矩
  直接按“没有”定案。
- Folia 上游的飞牛 provider 也是桌面端专属（UPSTREAMS.md “飞牛音乐
  （`fnmusic`，仅桌面端）”）：Electron 主进程桥接 + 系统加密存凭据 +
  `folia-fnmusic://` 自定义协议转发音频；网页版 transport 明确写着 CORS
  使直连不可行，返回 `runtime-unavailable`。即使用户以后有了 NAS，网页版
  也要先有桥接方案才能接，不是填个地址就行。
- 其 API 没有公开文档（第三方客户端按逆向的原生接口适配，上游一变就要跟），
  没有 NAS 实机无法验证登录流程，硬写代码等于交没验过的东西。
- 解锁条件：用户确认有一台公网可达的 fnOS NAS（给地址 + 音乐账号），再立
  项做网页版桥接并用真 NAS 验收。

### Navidrome —— 已可用，无需开发（只等用户有服务器）

- Folia 网页版自带：设置 → 集成服务里有 Navidrome 一组——开关、服务器
  地址（URL 输入框）、用户名、密码、测试连接按钮（`src/components/modal/
  settings/pages/integration/NavidromeRows.tsx`，`options.ts` 第 13–16 行）。
  该组**没有** `electronOnly` 标记（同文件里只有 Discord / OBS / 歌词 API
  标了 `electronOnly`），网页版直接能用；浏览器直连用户服务器的 Subsonic
  接口，不走本站后端。
- 本批为此平台写了 0 行代码：入口、登录、测试连接都是上游已有的。
- 唯一前置条件是用户有一台自己的 Navidrome 服务器。记录里用户从未确认
  有服务器；没有服务器就没东西可连，这不是开发能解决的。
- 用户以后有了服务器：在音乐站设置 → 集成服务里填服务器地址、用户名、
  密码，点测试连接即可，不用等开发、不用改代码。

### 咪咕 —— 已取消，不做

用户 2026-12-06 定取消。PR #913 已关闭未合并，从未上过生产；代码留在
分支 `feat/music-migu`，用户改主意再恢复。

## 网页版登录入口现状（已核对，不是 bug）

Folia 登录弹窗只列当前运行环境能用的平台：`src/components/login/
platformRows.ts` 第 22、26 行——`runtime-unavailable` 的平台不列出来。
所以网页版登录弹窗里看不到 YouTube Music / Spotify / Apple Music /
飞牛音乐是**上游有意的行为**，不是缺入口，不用“补入口”或隐藏处理。
Navidrome 不走登录弹窗，走设置 → 集成服务。

## 用户本人歌单 ID

本批没有写死任何歌单 ID 为默认，也没有碰歌单默认值。网易云自动化里
用户自己的歌单仍按账号实时读取。

## 复核方法

- 上游源码：钉住的 Folia 0.7.29 子模块（`music/folia/src/services/
  onlineMusic/UPSTREAMS.md`、`providerRegistry.ts`、`platformRows.ts`、
  `integration/options.ts`、`NavidromeRows.tsx`）逐行核对。
- 直播探针：2026-12-31 对 `music.youtube.com` 的 search / player 接口
  实测（见上）。
- 官方文档：Spotify Web Playback SDK（需 Premium + 自建应用）、Apple
  MusicKit（需 $99/年开发者会员）、yt-dlp PO Token 指南（web /
  web_music 需 poToken，否则 403）。
- 守版权、不绕付费：Spotify / Apple Music 的付费墙不绕；YouTube Music
  不用 TV 客户端等旁路取流；Apple Music 不抠网页播放器的 token；飞牛
  API 未公开文档、无实机不硬写。

## 以后重测

跑 `node music/scripts/verify-batch2-conditions.mjs`（Node 24，无依赖）。
它重测 YTM 搜索/播放接口并复核钉住的上游源码里的桌面端专属标记；
全部结论仍成立时退出 0。某条结论变了（例如 YTM 播放接口开始返回可用
格式）时退出非 0 并指出哪条变了，那就是重开对应平台的信号。本脚本
不进 CI：它依赖 YouTube 直播答复，不适合当门禁。
