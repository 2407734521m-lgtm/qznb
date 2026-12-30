# 去 AI 味主站审计（第 1 批，2026-12-31）

基底：origin/main 23041f99（PR #1223 合并后）。方向：用户 2026-12-20 四条。
对照：管理后台第 1 批（qznb-admin PR #39）的做法——先落全局 token，再动
高频面、只换真彩 emoji；不发明新风格、不动功能、不动权限、不动数据。

## 审计数字（基底实测）

- 真彩 emoji（U+1F000–1FAFF / 杂项符号区）：src 内 135 处出现。
  - UI 铬（已换，见下）：NazmulChats 📌/🔕、MyFeedCard 💬。
  - 未动（原因见“未动清单”）：games.ts 30 个游戏图标、social.ts 10 个平台图标、
    imessageTapbacks 5 个表情回应、Chat.tsx 快捷贴纸 14 个、Friends.tsx ⚠/✉
    通知类型字形（单色 dingbat，非真彩）。
- 其余 ♥ / ✓ / ✕ / ✦ / ✳ / ♡ / → 等是单色文字符号（随文字颜色走），不是
  真彩 emoji，留着（与管理后台第 1 批只换真彩 emoji 的口径一致）。
- CSS 十六进制色：src 内 1537 个不同值（全仓量级与 DESIGN.md 审计的量级一致），
  全量收敛是多批的活，本批只把两个面的色值收到 §3.1 令牌上。
- DESIGN.md §3.1 的 --qz-* 令牌此前没有任何地方定义，各组件全靠回退值；
  本批在 styles-deai.css 里按 §3.1/§3.2/§3.3 原样定义，视觉零变化。

## 本批改了什么

1. `src/styles-deai.css`（新增）：:root 定义 --qz-* 颜色/间距/圆角/字体令牌
   （DESIGN.md §3.1–§3.3 原值）+ `.deai-num` 等宽数字工具类；main.tsx 在
   styles-ui-foundation.css 之后引入，只定义变量、不覆盖现有样式。
2. `src/components/SettingIcon.tsx`：复用站内已有的 1.8px 单色线性图标组件，
   新增 pin / bellOff / heart / comment 四个（中性灰 tone，不带彩块）。
3. `src/components/nazmul/NazmulChats.tsx`：会话行的 📌 → pin 线性图标、
   🔕 → bellOff 线性图标，aria-label 不变。
4. `src/components/MyFeedCard.tsx` + `MyFeedCard.css`：♥/💬 → heart/comment
   线性图标；卡片 padding 14px 16px → 16px、圆角 18 → 12、边框青色
   rgba(179,221,224,.78) → --qz-border、底色 #fffefb → 白；三种标签
   （靛蓝/玫红/青绿）合成同一枚中性标签、只用文字区分；计数等宽数字；
   “查看”链接色 #1d8790 → 暖橙 --qz-accent-warm。
5. `src/components/PostList.layout.css`（首页动态流三栏 + 空状态）：间距收进
   §3.3 节奏（壳 padding 12/14 → 16、圆角 14 → 12、侧栏 gap 12 → 16、
   导航 padding 9px → 8px、面板 padding 14 → 16、统计行 padding 6px → 8px、
   空状态 gap 18 → 16、margin 18px 0 14px → 16px 0、圆角 16 → 12、
   按钮 min-height 35 → 32）；统计数字等宽；色值改引 --qz-*（值一致）。
   排布、断点、数据逻辑一律不动。

## 文案核对（第 4 条）

首页欢迎轮换（“欢迎来到 Class Memory / 这里是咱们班的社区 / 记录日常，
写下心意 / 记录班级的每一天”）、邀请文案（“邀请同学一起来 Class Memory，
把链接发到班群吧”）都是真实业务文案，未发现 AI 填充式文案；本批不改文案。
登录/游客首屏文案待第 2 批逐页核对。

## 未动清单（方向不明或超出本批）

- games.ts / social.ts 的 emoji 图标：是用户认游戏/认平台的标识，换成通用
  线性图标会降辨识度；等用户定是画一套单色平台标还是保留。
- 表情回应（imessageTapbacks）与快捷贴纸：属于用户自己发的内容表达，
  不是 UI 铬，按内容留着。
- 全仓 1537 色收敛、其余 28 个样式表、图表细化：主站首屏没有管理后台那种
  统计图表；全量收敛分批做，本批只收了两个面。
- 印泥红 #b0404f（左栏选中态等）：DESIGN.md 待定事项，等用户定去留。
- 首页番茄钟小圆钮：另一条线在单独删，本批没碰。
- 游客端、Stage 4、微信桥、Tailscale、GitHub 账单：不在本批范围，没动。

## 待执行 SQL / 待配置

无。本批纯前端，无新表、无迁移、无 RLS 改动、无 Edge Function 改动。

## 待测试

- 云浏览器/真机看：首页动态流三栏、我的发布卡片、会话行置顶/免打扰图标
  （维护模式开着，主站线上核对可能被拦，以线上实查为准）。
- 390px 手机核对（本批只在桌面构建+单测层面验过）。
