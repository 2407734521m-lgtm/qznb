# Wave 音乐站 · wave.qianzhi.pw

独立站点，与主站 (qianzhi.pw)、Folia 音乐站 (music.qianzhi.pw) 与千栀电台
(radio.qianzhi.pw) 互不影响。

## 来源与许可证

渲染层来自开源项目 **Mineradio v2.2.0**（作者 XxHuberrr，
上游仓库 https://github.com/XxHuberrr/Mineradio-paused ，提交 d43de56），
许可证 **GPL-3.0-only**（见本目录 `LICENSE`，署名与第三方声明见 `NOTICE.md`）。
本目录即为改版后的完整源码，同样以 GPL-3.0 提供。

Wave 是 Mineradio 网页版的换名部署：站名、标题与启动字标改为 Wave，
并新增两个默认视图（见下）。其余渲染层与接口层与 radio.qianzhi.pw 同源。

## Wave 新增（相对上游 v2.2.0）

- **Lattice 封面墙**（`public/js/wave-wall.js`）：首页默认视图，Three.js 透视
  封面墙，封面来自首页推荐（为你挑选），点封面即播该曲。播放开始后自动
  退场，回到歌词舞台。
- **黑洞歌词视觉**（视觉预设 13「黑洞」）：粒子吸积盘 + 黑洞阴影 + 星空，
  随低音呼吸、随节拍闪烁；为 Wave 默认视觉预设。实现见
  `public/js/modules/02-visual/00-pointer-cover-particles.js` 的
  `uPreset < 13.5` 分支与 `public/js/modules/07-fx/00-preset-archive-data.js`
  的预设元数据。
- **3D 歌单架**：上游已有；Wave 默认开启 DIY 模式，右下角滑杆图标打开
  「视觉控制台」，「歌单架」一段切到「舞台」即扇形 3D 唱片架。

## 结构

- `public/` — 上游渲染层整套搬运（Three.js r128 / GSAP 均为本地 vendor，未改）；
  桌面歌词窗 `desktop-lyrics.html` 未部署。
- `public/css/wave-web.css` + `public/js/wave-web-shim.js` — 网页版覆盖层：
  隐藏未开放音源与桌面专属入口、竖屏最小补丁（沿用 radio 站二期补丁）。
- `public/js/wave-wall.js` — Lattice 封面墙（Wave 新增）。
- `worker/index.mjs` — Cloudflare Worker 入口：静态托管 + `/api/*` 翻译层。
- `wrangler.jsonc` — Worker `qianzhi-wave`，自定义域 wave.qianzhi.pw。

## 接口适配

与 radio.qianzhi.pw 完全相同：Mineradio 渲染层调用自家归一化 `/api/*`；
Worker 把它们翻译到现网 Workers 网易云 API
（`https://music.qianzhi.pw/api/netease`，XEAPI）。
登录 Cookie 只存访客浏览器（本站 `mr_session`，HttpOnly），服务端不落盘，
与 Folia 的浏览器持有模式一致。

播放规则与 radio 站一致：**游客只能播真正免费的歌**。网易云对 VIP 曲
（fee=8）不返回播放地址时，归类 `copyright_unavailable`，只出提示卡，
绝不自动弹登录框。

一期范围与未开放项见 radio/README.md（网易云搜索、播放地址、歌词、
歌单详情/分页、用户歌单、首页推荐、专辑、歌手、红心、收藏、扫码登录、
封面/音频代理；QQ / 酷狗 / 汽水 / Spotify、播客服务端分析、评论、
新建歌单、天气电台、Cuefield、桌面专属功能均未开放）。

移动端默认画质：上游 fx 默认即 `eco` 档（DPR 上限 0.95、像素预算 240 万），
外加竖屏 CSS 补丁；横屏布局未改动。

## 部署

推送到 main 且改动 `wave/**` 时由 `.github/workflows/deploy-wave.yml`
自动部署（wrangler）。仅新增本目录与该 workflow，不影响既有部署。
