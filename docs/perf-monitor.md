# 前端监控（RUM + 报错上报）

## 现状（查过才写，2026-12-31）

| 能力 | 之前 | 现在 |
| --- | --- | --- |
| 健康检查探针 | 只有 `src/lib/healthProbe.ts`：邮件函数可达性判定（classifyNotifyProbe，405=可达），且只在测试里被引用，没有定时巡查、没有探针密钥归属定论 | 本批补齐：新增公开探针 Edge Function `site-health`（GET 回 `{status, time, db, db_ms}`，DB 不可达回 503；verify_jwt=false 供外部巡查轮询，只读不写数据）。探针密钥归属仍待用户定，见 operations.md；定时巡查仍走以后自托管的 Uptime Kuma，本批只留对接位 |
| 首屏耗时（LCP/FCP/TTFB/INP/CLS） | 无采集。`performance.now()` 只在动画/手势组件里做本地计时 | 本批新增：web-vitals 实测上报 |
| 滑动帧率 | 无采集 | 本批新增：rAF 采样，长帧统计 |
| 弱网表现 | 无采集 | 本批新增：`navigator.connection`（effectiveType/downlink/rtt/saveData）随每条指标上报；本地跑分脚本含 Slow 3G 档 |
| 报错上报 | 只有 `ErrorBoundary` 就地显示 + `console.error`，不上报 | 本批新增：window.onerror / unhandledrejection / 资源失败 / React 边界统一上报 |

## 用的开源方案（这是 GitHub 上面的项目）

1. **GoogleChrome/web-vitals 6.2.3，Apache-2.0** — `https://github.com/GoogleChrome/web-vitals`
   官方 Core Web Vitals 库，`onLCP/onINP/onCLS/onFCP/onTTFB`，阈值照搬库自带
   （LCP 2500/4000ms、INP 200/500ms、CLS 0.1/0.25、FCP 1800/3000ms、TTFB 800/1800ms）。
   用法：npm 装包直接调用，不抄源码、不改源码。
2. **帧率/弱网/报错**：浏览器标准 API（`requestAnimationFrame`、
   `PerformanceObserver`、`navigator.connection`、`window.onerror`），无第三方依赖。
3. **上报后端**：本站自己的 Supabase，不经过任何第三方监控服务。

## 做了什么

- `src/lib/perfMonitor.ts`：采集器。web-vitals 五项指标 + FPS 汇总（页面切走时报一次）
  + 网络类型 + 全局报错捕获；5 秒批量上报，失败静默。
- `src/lib/perfMonitor.test.ts`：14 项单测（阈值、脱敏、帧率汇总、去重）；
  与 healthProbe 8 项一起跑，共 22 项全过。
- `src/main.tsx`：启动时 `initPerfMonitor()` 一次。
- `src/components/ErrorBoundary.tsx`：`componentDidCatch` 增加上报（原有显示逻辑不动）。
- `supabase/functions/site-health/index.ts`：公开健康探针（GET，verify_jwt=false）。
  只读：service_role 对 profiles 做 head 查询验数据库可达，只回 ok/fail，
  不返回行数与任何用户数据；DB 失败回 503。部署脚本
  `~/workspace/tools/deploy-site-health.py`（走 Management API，
  沿用 dispatch-notification 的部署路线）。**已部署并实测通过
  （2026-12-31）：直连与经 api.qianzhi.pw 反代均回 200
  `{"status":"ok","db":"ok"}`，db_ms 1612ms（冷启动）/ 949ms；
  POST 回 405。**
- `supabase/migrations/20261231021500_perf_monitor.sql`：新建 `perf_events` /
  `client_errors`，insert-only（anon/authenticated 只写），select 只给 service_role。
  只新增两张空表，不改现有表/数据。**待执行 SQL：此迁移需在生产库执行。**
- `scripts/perf-benchmark.mjs`：本地跑分（vite preview + Playwright Chromium，
  390px 视口，正常档与 Slow 3G + 4x CPU 档），只测本地构建，不碰线上。
- `package.json`：新增依赖 `web-vitals ^6.2.3`（Apache-2.0）。

## 隐私

只采指标数值与脱敏后的路由/报错文本。URL 查询串、邮箱、QQ 号/手机号/验证码、
32 位以上 token 形长串一律替换或截断（`scrubUrl/scrubMessage`，有单测）；
路由里的数字 id 与 UUID 折成 `:id`。不采用户 ID、昵称、消息内容。

## 怎么看数据（管理员，service_role 跑 SQL）

```sql
-- 各指标近 7 天 p75
select kind, percentile_cont(0.75) within group (order by value) as p75,
  count(*) from public.perf_events
  where created_at > now() - interval '7 days' group by kind;
-- 报错 TOP
select message, count(*) c from public.client_errors
  where created_at > now() - interval '7 days'
  group by message order by c desc limit 20;
-- 弱网分档 p75 LCP
select effective_type, percentile_cont(0.75) within group (order by value) as p75_lcp
  from public.perf_events where kind='lcp' and created_at > now() - interval '7 days'
  group by effective_type;
```

后台可视化页在 qznb-admin 仓另立项接（本仓不含后台）。

## 要钱的方案（全部跳过，单列）

| 方案 | 为什么跳过 |
| --- | --- |
| Sentry 云端（sentry.io） | 付费订阅；免费档有额度/保留期限制，且报错发往第三方 |
| Datadog / New Relic / Dynatrace RUM | 付费订阅，按量计费 |
| LogRocket / FullStory 会话回放 | 付费，且录屏涉及隐私 |
| UptimeRobot / Better Stack / Checkly 云端巡查 | 免费档监控数/频率有限，核心能力要付费 |
| SpeedCurve / DebugBear | 付费跑分服务 |
| GlitchTip 托管版（app.glitchtip.com） | 托管版付费；自托管版免费但需一台服务器 |
| Uptime Kuma | 本身免费开源（MIT，louislam/uptime-kuma），但需一台常驻服务器跑 Docker，本站现有免费资源（Altare 免费应用）能否常驻未验证，**本次只留对接位、不部署** |

## 自托管备选（免费开源，需服务器，等用户定再动手）

- **Uptime Kuma**（这是 GitHub 上面的项目：louislam/uptime-kuma，MIT）：
  一键 Docker，HTTP/TCP/关键词探针 20 秒一轮，90+ 通知渠道，含公开状态页。
  建议监控：`https://qianzhi.pw/`、`/api`、email-dispatch 函数、admin.qianzhi.pw，
  本批新增的探针端点 `https://api.qianzhi.pw/functions/v1/site-health`
  （期望 200 + `{"status":"ok"}`）。
  未做原因：没有已验证可常驻的服务器；Altare 免费应用是否适合跑它待验证。
- **GlitchTip**（这是 GitHub 上面的项目：glitchtip/glitchtip-backend，MIT，
  兼容 Sentry SDK/DSN）：自托管报错追踪，Django + Postgres + Redis。
  未做原因：同上，需服务器；且本站已有 Supabase 落库方案先行，本批够用就先不搭。
  若以后量大了再迁，客户端只需把 DSN 指过去，代码不用重写。

## 本地跑分实测（2026-12-31，`scripts/perf-benchmark.mjs`，Playwright Chromium，390px）

| 档 | TTFB | FCP | LCP | 滚动 FPS（稳态） |
| --- | --- | --- | --- | --- |
| 正常 | 110ms | 3712ms | 3712ms | 12（3 次卡死，最大间隔 18.1s） |
| Slow 3G + 4x CPU 节流 | 465ms | 8676ms | 8676ms | 28（2 次卡死） |

另两轮复测：正常档 LCP 7472ms / 3488ms，Slow 3G 档 LCP 9708ms / 10724ms。

**第二轮复测（2026-12-31，变基到 origin/main 2990b102 后重跑，同脚本）：**

| 档 | TTFB | FCP | LCP | 滚动 FPS（稳态） |
| --- | --- | --- | --- | --- |
| 正常 | 106ms | 3328ms | 3328ms | 20（2 次卡死，最大间隔 1.6s） |
| Slow 3G + 4x CPU 节流 | 402ms | 未采到 | 未采到 | 12（4 次卡死，最大间隔 0.8s） |

Slow 3G 档本轮 118 秒仍未见首次绘制（FCP/LCP 无记录），与第一轮
“弱网档 LCP 约 9–11 秒”不一致——本地 preview 无后端环境变量、
首屏请求直接失败重试，本机 1.5 核 VM 下弱网档波动极大，数字只作
“脚本能跑、指标能采到”的证据，不作站点真实弱网表现的结论。

**这些数字怎么读（不要直接当成真机结论）：**
- 本地 preview 没有后端环境变量，首屏调 `public_guest_landing` 直接
  `ERR_CONNECTION_REFUSED`，且本机 VM 只有 1.5 核、懒加载分块单个就要 3–4.7 秒，
  所以 LCP 偏大主要反映这台 VM 的环境，不是用户手机上的真实表现。
- 无头浏览器的 rAF 帧率采样不可靠：正常档反而比弱网档低、还出现 18 秒的
  单次停顿，是 headless 下帧回调被长任务饿死，不是页面本身的帧率。
  可信的帧率要等真机 RUM（本批已接好 `fps` 上报）攒几天数据再看。
- 结论：本地跑分只证明“跑分脚本能跑、指标能采到”，不证明站点的真实快慢；
  真实 p75 以生产 RUM 为准（迁移执行后）。

## 待测试 / 待用户真机验

- 健康探针：部署后 `curl https://api.qianzhi.pw/functions/v1/site-health`
  应回 200 + `{"status":"ok","db":"ok",...}`；POST 应回 405。
  **已实测通过（2026-12-31，见上）。**
- 生产库执行迁移后，手机真机打开首页，确认 `perf_events` 里出现 lcp/fcp/ttfb 行、
  切走页面后出现 fps 行；弱网（地铁/校园网）下 effectiveType 是否为 3g/4g。
- 人为触发一次报错（如断网点发布），确认 `client_errors` 有脱敏后的一条。
- 后台可视化页（qznb-admin 另立项）。
