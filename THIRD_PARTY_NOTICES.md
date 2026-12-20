# Open-source attributions

This file records third-party code and design references used by the administrator workspace.

## Magic UI — NumberTicker / Marquee / ShimmerButton

- Repository: https://github.com/magicuidesign/magicui
- Adapted sources: `apps/www/registry/magicui/number-ticker.tsx`, `apps/www/registry/magicui/marquee.tsx`, `apps/www/registry/magicui/shimmer-button.tsx`
- Local adaptations:
  - `src/components/fx/NumberTicker.tsx` — shared number ticker (framer-motion spring, zh-CN formatting, reduced-motion jumps straight to the final value); `src/components/admin/AdminNumberTicker.tsx` is only a thin wrapper around it, keeping the admin `admin-number-ticker` class.
  - `src/components/fx/Marquee.tsx` + `src/components/fx/fx.css` — marquee rewritten in site CSS (repeated content, CSS translate loop, pause on hover, reduced-motion stops the animation and keeps a single scrollable copy).
  - `src/components/fx/ShimmerButton.tsx` + `src/components/fx/fx.css` — shimmer button rewritten in site CSS (button face reuses the site primary-button gradient; a conic-gradient light travels around the border; reduced-motion and disabled states stop the shimmer). Used only on the primary publish button in the shared composer (`src/components/PostList.tsx`, serving Feed / Daily).
  - `src/components/fx/BorderBeam.tsx` + `src/components/fx/fx.css` — restrained, CSS-only border beam adapted from Magic UI's BorderBeam concept; used only on the newest homepage announcement card, with a single silver-blue highlight and automatic disablement for reduced-motion preferences.
- License: MIT (full text below)
- Changes: adapted to the existing React + Framer Motion dependency, Chinese number formatting, local reduced-motion preference, and qznb visual styles (cold-white paper tokens: #f7f8f8 / #ffffff / #1f2a3a / #7a8894 / #e5e8ea / #b0404f). No Tailwind, no magicui package installed.

MIT License

Copyright (c) Magic UI

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Starter Blog — longform timeline layout

- Repository: https://github.com/timlrx/tailwind-nextjs-starter-blog
- Stars / license verified 2026-11-14 via the GitHub API: 10,554 stars, MIT License.
- Borrowed layout ideas only (from `layouts/PostLayout.tsx`): date meta above a large title, author row (avatar + name), prose body line-height with a comfortable reading measure, meta info arranged in a side column on wide screens, and hairline dividers before tags / comments.
- Local rewrites (no upstream code copied, no Tailwind, no new dependency):
  - `src/pages/Board.starterblog.css` — announcement board longform: cold-white paper, 17px / 800 titles, 15px / 1.85 body, 68ch measure, admin announcements with a seal-red left rule and a desktop meta sidebar.
  - `src/pages/Timeline.starterblog.css` — timeline: cold-white spine and seal-red node dots, year section headings with hairline rules, date meta lines, longform title / body.
  - `src/components/PostList.longform.css` — shared long-post prose for Feed / Daily (same 15px / 1.85 body, meta author row, hairline dividers above actions and comments).
- License: MIT (full text below)

MIT License

Copyright (c) 2021-2025 Timothy Lin

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## scaffold-master

- Repository: https://github.com/wbr664393425-lgtm/scaffold-master
- License: MIT
- Adapted concepts: grouped application shell, fixed/collapsible sidebar, topbar, command palette, dashboard bento layout, compact metrics, and panel hierarchy.
- Implementation: reworked for qznb's React + TypeScript + Supabase architecture; Vue, Spring Boot, MySQL, and Redis runtime code was not imported.

MIT License

Copyright (c) 2026 wbr664393425-lgtm

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Other references evaluated

- React Bits: https://github.com/DavidHDev/react-bits — its MIT + Commons Clause terms were reviewed; no component source was copied into this phase.
- Anime.js: https://github.com/juliangarnier/anime — no additional animation package was introduced; the existing Framer Motion dependency is used for page transitions and counters.
- Motion Sites, Uiverse, and Aceternity UI were treated as visual/interaction references only in this phase. No source files were copied from them.

## Liquid Glass dependency

- `simple-liquid-glass` 5.7.0 — https://github.com/lucaperullo/simple-liquid-glass — MIT. Used as an npm dependency for the React liquid-glass navigation and Dock surfaces; no upstream source files were copied into this repository.

- `webgl-liquid-glass` source — https://github.com/clayharmon/webgl-liquid-glass — MIT. Adapted and vendored under `src/components/liquid-glass-dock/`; upstream source files retain attribution headers, and the full MIT license is included above.

MIT License

Copyright (c) 2026 Clay Harmon

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.


## Liquid Glass — bilalgursen/liquid-glass（22 个组件，演示页 /liquid-glass）

- Source: https://github.com/bilalgursen/liquid-glass — MIT. 演示视频里的 LeiBox（leishifu666/LeiBox，Custom license）只是转载/集成的壳，本站没有抄 LeiBox 的代码，抄的是上游 liquid-glass 本身。
- Copied verbatim into `src/components/liquid-glass/`（40 个文件，字节与上游 main 分支一致，文件头署名保留）：`index.ts`、`engine.ts`、`glass-layer.tsx`、`glass-gather.ts`、`glass-sweep.ts`、`glass-wave-model.ts`、`glass-wave-renderer.ts`、`dom-snapshot.ts`；`glass-accordion.tsx`、`glass-action-button.tsx`、`glass-badge.tsx`、`glass-button-group.tsx`、`glass-button.tsx`、`glass-card.tsx`、`glass-carousel.tsx`、`glass-counter.tsx`、`glass-date-reel.tsx`、`glass-dialog.tsx`、`glass-dropdown-menu.tsx`、`glass-input.tsx`、`glass-lens.tsx`、`glass-menu.tsx`、`glass-popover.tsx`、`glass-popup.tsx`、`glass-search.tsx`、`glass-select.tsx`、`glass-slide-to-confirm.tsx`、`glass-tabs.tsx`、`glass-toast.tsx`；`controls/Checkbox.tsx`、`controls/Icon.tsx`、`controls/RangeSlider.tsx`、`controls/Switch.tsx`、`controls/shared.ts`、`controls/glass/draw.ts`、`controls/glass/physics.ts`、`controls/glass/refractionMap.ts`、`controls/glass/runtime.ts`、`controls/glass/tokens.ts`、`controls/glass/useGlassCanvas.ts`。
- Documented components (22, per upstream `src/docs/content.ts` ITEMS — 与视频说的 22 个一致，不多不少）：GlassButton、GlassActionButton、GlassTabs、GlassBadge、GlassSlideToConfirm、GlassCard、GlassButtonGroup、RangeSlider、Switch、Checkbox、GlassSelect、GlassDropdownMenu、GlassPopover、GlassMenu、GlassSearch、GlassInput、GlassDialog、GlassAccordion、GlassToaster、GlassDateReel、GlassCarousel、sweepPage。另有 building blocks GlassLens、GlassPopup、GlassCounter、GlassLayer（随同一批文件一起抄进来了）。注意：上游把 GlassCarousel 列为 HELD/PARKED（官网暂不上架），文件本身在仓库里，本站照用户要求 22 个全抄，演示页里也有它。
- Adaptations（只在对不上本站的地方做最小适配，外观不动）：
  - 本站无 Tailwind：组件里的 Tailwind v4 工具类由 `scripts/generate-liquid-glass-utils.py` 翻译成等价自研 CSS，生成 `src/components/liquid-glass/liquid-glass-utils.css`；无全局 preflight/复位。`dark:` 变体已丢弃（本站用户端白色主题为最终设计，浅色唯一；浅色系统下 dark: 本来也不生效）。
  - 依赖按上游同款 npm 安装，不改源码：`@ui-sdk/core` 0.1.0-beta.13 与 `@ui-sdk/react` 0.1.0-beta.13（Apache-2.0，组件的行为层：按钮/菜单/弹窗/选择等 primitives）；`@hugeicons/react` 1.1.10 与 `@hugeicons/core-free-icons` 4.4.0（MIT，仅演示页图标用）。
  - 演示页 `src/pages/LiquidGlass.tsx`（路由 `/liquid-glass`，懒加载；发现页加真实入口卡片）是本站自己写的演示用法与本地静态数据，不是上游演示代码的复制；上游演示里的土耳其语/宗教内容未采用。每组演示只在滚动进入视口附近时挂载，离开即卸载，22 个 WebGL 面不同时全开。
  - 网页版 only：React + WebGL2 组件，原生 Compose 软件版做不了也不上。
- License: MIT

MIT License

Copyright (c) 2026 Bilal Abdullah Gürşen

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.


## Dinggao — 液态玻璃悬浮 Dock / 灵动岛液态融合（D1）

- Site: https://dinggao.design/
- Sources: `motion-liquid-dock.html`, `motion-dynamic-island.html`（免费 MIT 成品，本地原版见 `~/workspace/dinggao-free/`）
- Local adaptations:
  - Dock 的划过放大 + CSS 透镜（PR #1081，`dockMagnify.ts`）已于 2026-12-13 随 glisse TabBar 可拖透镜上线而整套删掉（见下条 glisse），不再复用；Dock 固定浅色不变。
  - `src/components/dg/islandFusion.ts` + `src/components/dg/DgIslandFusion.tsx` + `src/components/dg/dg.css` — 灵动岛取 smin 融球机制，以 SVG gooey（feGaussianBlur + alpha 对比）在展开/收起转场期间叠一层药丸剪影 + 拉出液滴，转场结束卸载；展开卡 248 上限与 5 根 EQ 原样不动。
- License: MIT

## glisse — TabBar 可拖透镜（Dock 透镜选页）

- Repository: https://github.com/0kzh/glisse
- Package: `glisse@1.0.2`（npm 安装，零运行时依赖；样式随包走 `glisse/styles.css`）
- Component: `TabBar`（`Segments` 的薄壳）
- License verified 2026-12-13 via the GitHub page: MIT License (MIT).
- Local adaptations:
  - 只取 `TabBar` 这一个组件做 Dock 透镜选页（按住透镜升起、拖动跟随、松手落最近栏切页），不引整库其他组件；接进 `src/components/FloatingDock.tsx`，非 reduced-motion 时渲染，reduced-motion 仍走原有普通按钮（静态点按）。
  - 强制浅色：`data-theme="light"` + 覆盖 `--lg-tab-selection`（选中底片对回本站 `rgba(38,59,79,.10)`）、`--lg-fill`（选中字色对回 `#263b4f`）；尺寸贴合现有 360×56 Dock 壳（`--lg-tab-width: 80px`、`--lg-tab-height: 48px`、`--lg-tab-inset: 4px`）。
  - 透镜层自己的 backdrop blur 关掉（`--lg-blur: 0`，玻璃底改透明）：Dock 本身已是 `.fx-glass`（带 blur），再套一层即嵌套 backdrop-blur（禁）；磨砂由本站玻璃层提供，透镜折射仍走 glisse 自己的折射层。
  - `src/App.tsx` 的预热选择器同时认 `.qz-floating-dock-tab` 与 glisse 的 `.lg-tab`；预热按 `aria-label` 找不到时按栏位文字兜底（glisse 栏位不写 aria-label）。
  - 注意：glisse 的折射层在 Chrome 里走 WebGL2 小 canvas（只盖 Dock 区域），Safari / Firefox 下无 WebGL 折射、只有磨砂；这是上游的已知限制，不是本站的 bug。
- License: MIT

MIT License

Copyright (c) 2026 Kelvin Zhang

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Chat liquid-glass optical filter

- Repository: https://github.com/dpawlikowski/liquid-glass
- License: MIT
- Adaptation: the chat page uses the upstream CSS/SVG liquid-glass technique (SVG `feTurbulence` + `feDisplacementMap` and a live `backdrop-filter` reference). The filter parameters and all page styling were adjusted for a white canvas, mobile performance, and qznb's existing chat markup. No upstream React runtime or package dependency was added.

MIT License

Copyright (c) 2026 liquid-glass contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Aceternity UI — 3D 倾斜卡（效果思路）

- 来源：https://ui.aceternity.com（3D Card Effect；免费组件约 100+ 个，Tailwind + Motion 构建）
- 许可：自定义许可，无公开组件仓库（组件以 copy-paste / shadcn registry 分发，无 npm 包）；免费组件可用于自己或客户的最终产品，不得转售或再分发源码。2026-11-14 按官网口径核对。
- 本地实现（全部自写，上游代码一行没抄，无 Tailwind、无新依赖）：
  - `src/components/fx/TiltCard.tsx` + `src/components/fx/TiltCard.css` — `useTiltCard()`：沿用站内已有的 framer-motion（MotionValue + useSpring 平滑），透视 900px、倾斜幅度仅 ±4°（原版深色大光晕 + 大幅度不适合本站，改成冷白纸面弱光晕：白色径向渐变最高 0.16 透明度）。
  - 只在发现页第一张卡「指尖生花」试点（`src/pages/Explore.tsx`），其余卡片、Dock、点击/跳转行为一律不动。
  - 触摸降级：只在细指针 + 可悬停设备上启用（`(hover: hover) and (pointer: fine)`），且只响应鼠标指针；触摸设备完全不倾斜、不注册触摸处理、不挡点击与滚动。
  - 减弱动效：`prefers-reduced-motion` 时倾斜与光晕全关（组件内 `useReducedMotion` 判断 + CSS 兜底）。
- License: 无上游代码复制，故不附上游许可全文；效果思路来源见上。

## 效果第二轮批次1 — React Bits / Magic UI / Aceternity UI（效果思路）

- 来源：React Bits（https://github.com/DavidHDev/react-bits，MIT + Commons Clause：可用在产品里、不可转售/再分发组件本身）、Magic UI（https://github.com/magicuidesign/magicui，MIT）、Aceternity UI（https://ui.aceternity.com，免费组件可用于最终产品、不得转售或再分发源码）。
- 本地实现（全部自写，上游代码一行没抄，无 Tailwind、无新依赖，动画只动 transform/opacity 并尊重 prefers-reduced-motion）：
  - `src/components/fx/DecryptedText.tsx`（React Bits DecryptedText 思路）— 解密显字，登录/公告标题。
  - `src/components/fx/TrueFocus.tsx`（React Bits TrueFocus 思路）— 词语聚焦，首页口号。
  - `src/components/fx/ScrollVelocity.tsx`（React Bits ScrollVelocity 思路）— 滚动速度字分隔带，首页/发现页。
  - `src/components/fx/HyperText.tsx`（Magic UI HyperText 思路）— 乱码定格字，活动/话题标题。
  - `src/components/fx/PulsatingButton.tsx`（Magic UI PulsatingButton 思路）— 脉冲按钮，表白/报名 CTA。
  - `src/components/fx/AvatarCircles.tsx`（Magic UI AvatarCircles 思路）— 头像叠圈，首页成员区。
  - `src/components/fx/AnimatedCircularProgress.tsx`（Magic UI AnimatedCircularProgressBar 思路）— 环形进度，成长页/上传处。
  - `src/components/fx/MovingBorder.tsx`（Aceternity MovingBorder 思路）— 移动边框，活动卡。
  - `src/components/fx/GlowingEffect.tsx`（Aceternity GlowingEffect 思路）— 描边辉光，帖子卡/活动卡。
  - 共享样式 `src/components/fx/fx2.css`；ShinyText 沿用既有 `src/components/fx/ShinyText.tsx`（React Bits 思路，此前已记录）。
- License: 无上游代码复制，故不附上游许可全文；效果思路来源见上。

## 效果第二轮批次2 — React Bits / Magic UI（效果思路）

- 来源：React Bits（https://github.com/DavidHDev/react-bits，MIT + Commons Clause：可用在产品里、不可转售/再分发组件本身）、Magic UI（https://github.com/magicuidesign/magicui，MIT）。
- 本地实现（全部自写，上游代码一行没抄，无 Tailwind、无新依赖，动画只动 transform/opacity 并尊重 prefers-reduced-motion；中成本效果一屏一处、触屏降级、离屏/滚动暂停）：
  - `src/components/fx/BounceCards.tsx`（React Bits BounceCards 思路）— 弹跳卡堆，首页推荐入口。
  - `src/components/fx/MagicBentoGrid.tsx`（React Bits MagicBento 思路）— 魔力便当格，升级首页「去逛逛」（入口/计数/路由不变，粒子降级砍掉）。
  - `src/components/fx/StackCards.tsx`（React Bits Stack 思路）— 叠卡抽换，表白墙抽卡浏览。
  - `src/components/fx/Folder.tsx`（React Bits Folder 思路）— 文件夹展开，相册卡与个人主页资料夹。
  - `src/components/fx/ElasticSlider.tsx`（React Bits ElasticSlider 思路）— 弹性滑杆，播放进度/粒子/壁纸/头像缩放/设置滑杆（拖动零重渲染、松手提交）。
  - `src/components/fx/OrbitingCircles.tsx`（Magic UI OrbitingCircles 思路）— 轨道环绕，成员页头像轨道。
  - `src/components/fx/TiltCard.tsx` 扩展（React Bits ProfileCard 思路）— 立体人物卡全息光泽与倾斜入场分层，成员详情 hero。
  - 共享样式追加于 `src/components/fx/fx2.css` 批次 2 小节。
- License: 无上游代码复制，故不附上游许可全文；效果思路来源见上。

## 效果第二轮批次3 — React Bits / Magic UI / Motion Primitives / Aceternity UI（效果思路）

- 来源：React Bits（https://github.com/DavidHDev/react-bits，MIT + Commons Clause：可用在产品里、不可转售/再分发组件本身）、Magic UI（https://github.com/magicuidesign/magicui，MIT）、Motion Primitives（https://github.com/ibelick/motion-primitives，MIT）、Aceternity UI（https://ui.aceternity.com，免费层可用在产品里、不可再分发组件本身）。
- 本地实现（全部自写，上游代码一行没抄，无 Tailwind、无新依赖；全中成本：一屏一处、触屏等价动态、离屏/滚动暂停；全部真动态，prefers-reduced-motion 减弱幅度保留弱动态）：

  - `src/components/fx/CircularGallery.tsx`（React Bits CircularGallery 思路）— 环形画廊，相册精选区拖拽旋转浏览。
  - `src/components/fx/PixelReveal.tsx`（React Bits PixelCard 思路）— 像素显影，时光胶囊开封信纸与相册大图一次性显影。
  - `src/components/fx/GooeyNav.tsx`（React Bits GooeyNav 思路）— 果冻导航，发现页分类切换指示器。
  - `src/components/fx/Magnet.tsx`（Motion Primitives Magnetic 思路）— 磁吸按钮包裹，首页写表白/胶囊封存/相册选择照片。
  - `src/components/fx/AnimatedBeam.tsx`（Magic UI AnimatedBeam 思路）— 光束连接，活动页三节点流程条。
  - `src/components/fx/IconCloud.tsx`（Magic UI IconCloud 思路）— 图标云球，发现页功能云（桌面 canvas 球面、触屏图标阵列轻浮动）。
  - `src/components/fx/ContainerScroll.tsx`（Aceternity UI ContainerScroll 思路）— 展开滚动，成员详情 hero 随滚动展开（与倾斜内层分层）。
  - 共享样式追加于 `src/components/fx/fx2.css` 批次 3 小节。
- License: 无上游代码复制，故不附上游许可全文；效果思路来源见上。

## 效果第二轮批次4 — React Bits / Magic UI / Aceternity UI（效果思路）

- 来源：React Bits（https://github.com/DavidHDev/react-bits，MIT + Commons Clause：可用在产品里、不可转售/再分发组件本身）、Magic UI（https://github.com/magicuidesign/magicui，MIT）、Aceternity UI（https://ui.aceternity.com，免费层可用在产品里、不可再分发组件本身）。
- 本地实现（全部自写，上游代码一行没抄，无 Tailwind、无新依赖；中成本一屏一处、重效果只许首屏一处；全部真动态，prefers-reduced-motion 减弱幅度保留弱动态；canvas 均带 DPR/帧率上限与离屏/滚动暂停）：

  - `src/components/fx/Iridescence.tsx`（React Bits Iridescence 思路）— 虹彩薄膜，首页首屏横幅背景（替换原极光静态色晕，二选一）。
  - `src/components/fx/Waves.tsx`（React Bits Waves 思路）— 波浪线场，歌声墙页眉背景（指针弯曲/点按隆起）。
  - `src/components/fx/RippleGrid.tsx`（React Bits RippleGrid 思路）— 涟漪网格，发现页成员墙区点阵层（涟漪短暂活跃，与碰撞光束错峰）。
  - `src/components/fx/WarpBackground.tsx`（Magic UI WarpBackground 思路）— 时空隧道，时光胶囊页眉星点背景。
  - `src/components/fx/ParallaxScroll.tsx`（Aceternity UI ParallaxScroll 思路）— 视差长廊，相册封面三列滚动速度差。
  - `src/components/fx/Vortex.tsx`（Aceternity UI Vortex 思路）— 漩涡星云，登录首屏唯一重效果（替换原极光+光束双背景，二选一）。
  - 71 TracingBeam 与已上线 fx3 FxTimeline（154）功能重复，按重复选一保留已上线者，本批不新增实现。
  - 共享样式追加于 `src/components/fx/fx2.css` 批次 4 小节。
- License: 无上游代码复制，故不附上游许可全文；效果思路来源见上。

## Message UI — iMessage screen effects

- Repository: https://github.com/theswerd/imessage-ui
- Adapted source: `registry/imessage/screen-effects.tsx` → `src/components/ScreenEffectCanvas.tsx`
- Adaptation: connected the deterministic canvas renderer to qznb's message DOM anchors and send/receive lifecycle; replaced Tailwind utilities with local CSS, capped the canvas pixel ratio at 2 for mobile performance, and kept the canvas inside the chat viewport with pointer events disabled.
- License: MIT (full text below)

MIT License

Copyright (c) 2026 Ben Swerdlow and contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## wavesurfer.js

- Repository: https://github.com/katspaugh/wavesurfer.js
- Package: `wavesurfer.js@7.12.12`
- Usage: interactive voice-message waveform rendering, seeking and playback progress.
- License: BSD-3-Clause. Used as a dependency; no upstream application UI is copied.

## Dinggao — liquid glass motion studies (D3 batch: glass interaction)

- Site: https://dinggao.design/
- Adapted sources (free MIT pieces, single-file demos, zero external links):
  `motion-liquid-pill.html` (liquid glass morphing action capsule),
  `motion-liquid-magnifier.html` (liquid glass orbital magnifier),
  `motion-specular-command.html` (specular command bar).
- Local adaptations:
  - `src/components/dg/DgLiquidPill.tsx` + `src/components/dg/dg.css` — the capsule
    rewritten in pure CSS/DOM as a multi-step button (idle → working with an
    indeterminate liquid wave sweep → done with a drawn checkmark and pulse ring);
    no WebGL, transform/opacity only. Wired to the bulk-email send button
    (`src/components/AdminBulkEmail.tsx`), whose existing confirm/send flow,
    labels and admin button styling are unchanged.
  - `src/components/dg/DgImageMagnifier.tsx` + `src/components/dg/dg.css` — the
    magnifier rewritten in pure DOM as a draggable circular lens layer over the
    existing chat image viewer (`src/pages/Chat.tsx`); spherical rim highlights
    and caustics are CSS only, no new viewer is created.
  - `src/components/dg/dg.css` (`.dg-specular-frame` / `.dg-specular-beam`) — the
    specular highlight rewritten as a CSS-only orbiting border beam (same
    `@property` angle-spin technique as the local BorderBeam) on the admin
    command palette frame (`src/components/AdminWorkspace.tsx`); palette
    function and search logic are unchanged.
- License: MIT (Dinggao free pieces; no copyright notice is embedded in the
  upstream single-file demos, so attribution is recorded here).

## Dinggao — 双液滴光学透镜 / 陀螺仪谐振器 / 谐振微点波场（D5 批次）

- Site: https://dinggao.design/
- Adapted sources (free MIT pieces, single-file demos, zero external links):
  `motion-dual-droplet.html` (WebGL2 dual-droplet optical SDF lens),
  `motion-gyro-resonator.html` (3D gyroscopic optical resonator),
  `motion-harmonic-wave.html` (3D harmonic micro-dot wave field).
- Local adaptations:
  - `src/components/dg/DualDropletLens.tsx` + `src/components/dg/dg.css` — the lens
    ported with its original WebGL2 SDF refraction shaders intact (smooth-min
    merged droplets, rim refraction + core magnification, RGB chromatic
    dispersion, caustics, dual Fresnel rims, optical contour); backdrop texture
    redrawn on an offscreen 2D canvas with the site name "Class Memory" in
    place of the original "Liquid"; wired below the Home title
    (`src/pages/Home.tsx`); DPR capped at 1.5 (original 2), off-screen /
    scroll / hidden pause via the shared dgLoop gate, reduced-motion renders a
    single static frame, WebGL2 unavailable falls back to a plain-text card.
    Exception: the Home first screen already runs an Iridescence WebGL
    context, so this adds a second WebGL context on the same first screen —
    the user explicitly approved this exception on 2026-12-13 （破例接回）.
  - `src/components/dg/GyroOrb.tsx` + `src/components/dg/dg.css` — the resonator
    rewritten in pure 2D Canvas as three-axis gyro rings (light-theme adapted);
    wired to the thinking state (`src/components/fx/ThinkingOrb.tsx`), state
    semantics and reduced-motion single-frame fallback unchanged; 2D canvas
    unavailable falls back to the original three dots.
  - `src/components/dg/HarmonicWaveField.tsx` + `src/components/dg/dg.css` — the
    wave field rewritten in pure 2D Canvas as a dot-matrix wave band on the
    Discover page (`src/pages/Discover.tsx`); pointer ripples, off-screen pause.
- License: MIT

## Dinggao — 精密阻尼旋钮 / 磁力游标精密刻度尺（D4 批次）

- Site: https://dinggao.design/
- Adapted sources (free MIT pieces, single-file demos, zero external links):
  `motion-damped-dial.html` (precision damped dial),
  `motion-vernier-scrubber.html` (precision magnetic vernier scrubber).
- Local adaptations:
  - `src/components/dg/dgDial.ts` + `src/components/dg/DgDampedDial.tsx` + `src/components/dg/dg.css` — the dial
    ported as a real 2D Canvas control (270° arc, 60 ticks, damped needle, center % readout; no auto-play
    keyframes — the value is controlled by the caller); wired to the island expanded-card volume
    (`src/components/QianzhiMusicIslandActivity.tsx`), replacing the expanded-state range slider only; collapsed
    state, mute behavior, volume echo and disabled state unchanged; `data-qz-island-no-swipe` keeps island
    gestures from stealing the drag; `role="slider"` + arrow keys keep keyboard access; 2D canvas unavailable
    falls back to the original range input.
  - `src/components/dg/dgScrubber.ts` + `src/components/dg/DgVernierScrubber.tsx` + `src/components/dg/dg.css` — the
    scrubber ported as a real 2D Canvas control (49 ticks with Gaussian proximity physics, fixed needle;
    drag-right seeks forward per progress-bar convention, tap jumps to the tapped position); wired to the
    fullscreen player progress (`src/components/MusicFullscreenPlayer.tsx`) under the same contract as
    ElasticSlider (onPreview writes only a ref, onCommit seeks, onCancel, labelRef direct time-label writes);
    the small island progress range is untouched; 2D canvas unavailable falls back to ElasticSlider.
  - Both land on dark glass surfaces (island expanded card, fullscreen player panel), so the original dark
    palettes are kept verbatim with transparent canvas backgrounds; off-screen/scroll pause via the shared
    dgLoop gate, reduced-motion renders a single static frame.
- License: MIT

## Vanilla Disintegrate + SnapDOM — 删除粒子（dust 预设）

- Repository: https://github.com/uvarov-frontend/vanilla-disintegrate
- Packages: `vanilla-disintegrate@1.6.1` + `@zumer/snapdom@3.10.2`（npm 安装；SnapDOM 为 `vanilla-disintegrate/snapdom` 入口的可选 peer）
- License verified 2026-12-19 via the npm packages: MIT License (MIT).
- Local adaptations:
  - 只取 `dust` 预设（标称 850ms）做删除粒子，不用上游音频（`sound: false`，不拉音频文件）；封装在 `src/lib/disintegrate.ts`，三处落点共用：私信撤回（`src/pages/Chat.tsx`）、我的动态删帖（`src/pages/MePosts.tsx`）、我的收藏取消收藏（`src/pages/MeFavorites.tsx`）。
  - 只换呈现、不改删除逻辑：列表类用库的 `detach` 回调在动画开始时把条目从界面拿掉并弹出原有的 5 秒撤销 toast，真删库仍走撤销窗口到期提交；私信撤回不传提交回调，气泡原地不动，动画播完再调原有撤回 RPC，失败时气泡还在。
  - WebGL2 不可用时先退回本站 WAAPI 淡出 + 轻微上浮（只动 opacity/transform），库内另配了淡出快照画布的 fallback 兜底；减弱动效直接提交不播动画；快照失败/超时（2.5s）仍提交，绝不卡住、不黑屏。
  - 手机（粗指针）取样步长放宽（particleSize 6 + 更紧的渲染预算），批量删除按 40ms 错峰起播，WebGL2 上下文池上限 2 个；列表合拢仍走调用方现有的 framer-motion layout 动画，库的 reflow 与后台快照预备都关掉。
- License: MIT

MIT License

Copyright (c) 2026 Yury Uvarov

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

MIT License

Copyright (c) 2025 ZumerLab

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Telegram 私信列表 — nazmul-nhb/telegram-ui-ux-nazmul（原样抄外面界面，2026-12-19）

- Repository: https://github.com/nazmul-nhb/telegram-ui-ux-nazmul
- Stars / license verified 2026-12-19 via the GitHub API: 0 stars；**该仓库无 LICENSE 文件**（license 端点返回 404，根目录无 LICENSE）。按用户 2026-12-19 定（有没有许可证都抄，抄时标明）：代码原样抄，**无许可证文件**，此处不附上游许可全文。
- Verbatim sources ported from JSX to TypeScript (only wiring changed, not the look):
  - `src/components/Menubar.jsx` → `src/components/nazmul/NazmulMenubar.tsx` — 汉堡菜单 + 搜索条，结构、类名、动画（animate-slide-in/out）、点外关闭一字不动；搜索框接本站 query（受控输入）；菜单项由调用方传入——上游的 Saved Messages / My Stories / Contacts / Settings / Animations / Telegram Features / Report Bug / Switch to A version / Install App 是 nazmul 演示应用的菜单，本站没有对应功能，不假装有；菜单只放本站真功能（个人主页、找人、新建群聊、筛选、仅看未读、全部已读、已隐藏的会话、设置）；“深色模式”行沿用上游原文（RxMoon + ToggleTheme）。
  - `src/components/Chats.jsx` → `src/components/nazmul/NazmulChats.tsx` — 列表 section 与行结构（圆头像 + 名字/时间行 + 预览行、通栏平铺行、选中行高亮 `bg-chatMenuBG`、hover 底色、scrollbar-custom）一字不动；上游的 useQuery + axios 拉 beyondchats 演示 API 与每行再调 get_chat_messages 不要（本站会话一次全量加载，预览就是本站已加载的最后一条/草稿）；moment 不要（时间由调用方按本站格式传）；`getColorForFirstCharacter`（color-generator-fl，本站没装）不要，头像按首字母取纯色的思路不变，颜色用本站已有的 7 色 hash（原 Friends.tsx 的 tgAvatarColor，原样挪进组件）；上游行是 NavLink（React Router 6，`/chat/:id?chat_with=…`），本站行是按钮，点按走已有的 openConversation（带 name/isGroup 的 state 进会话页）；上游没有的功能用它的行样式承载：未读徽标、置顶/免打扰小标记、草稿红色“草稿”前缀、群聊行、点头像进对方主页；头像有照片只显示照片，没照片才显示首字母圆盘。
  - `src/components/Sidebar.jsx` → `src/components/nazmul/NazmulSidebar.tsx`、`src/pages/Telegram.jsx` → `src/components/nazmul/NazmulTelegram.tsx` — 桌面侧栏（`hidden md:block md:w-[360px]`）与手机版（`block md:hidden`）原样，props 由调用方透传；另加 `middle`（页签条夹在搜索条与列表之间）与 `list`（非私信 tab 用自己的列表替换 Chats）两个插槽——上游没有这两个位置，本站的页签（私信/消息、找人/私信/好友/请求/黑名单）没有 nazmul 对等物，只能这样接。
  - `src/providers/ThemeProvider.jsx` → `src/components/nazmul/NazmulThemeProvider.tsx` — 主题变量（`--side-bg`、`--telegram-change`、`--chat-menu-bg` 等）与深色/浅色切换原样；浅色默认（侧栏底 #fff、Telegram 蓝 #3390ec），深色只在菜单里可切；上游把主题写在 documentElement 上，本站只在私聊页挂载，卸载时清理写过的变量与 text 类，避免漏到别的页面。
  - `src/components/ToggleTheme.jsx` → `src/components/nazmul/NazmulToggleTheme.tsx` — 切换钮原样（500ms 图标淡入淡出）。
  - `src/index.css`（菜单 slide-in/out 动画部分）→ `src/components/nazmul/nazmul.css`；`tailwind.config.js`（telegram / telegramChange / sideBG / chatMenuBG、fadeIn/fadeOut、scrollbar 工具类）→ 根目录 `tailwind.config.js`（content 只扫 `src/components/nazmul/` 与 `src/pages/Friends.tsx`，`corePlugins.preflight: false`，不重置全站样式）。
- Not copied: `src/pages/Chat.jsx`（nazmul 的会话页，本站会话页 `src/pages/Chat.tsx` 不动）、`src/components/SampleChat.jsx` 的演示 API 拉取（预览位由本站数据直接填）、Google Fonts Roboto 引入（本站自有字体）、会话气泡 `.message` 样式（不在“外面界面”范围）、`src/layout/Root.jsx` / `src/routes/Routes.jsx`（本站已有路由）。
- Wiring in `src/pages/Friends.tsx`: 数据层一字不动（`my_friends` / `friend_requests` / `my_conversations` / `my_group_conversations` / `my_blocked_members` / `member_directory` / `my_hidden_conversations` 等 RPC、realtime 订阅、15 秒兜底刷新、置顶/免打扰 RPC、隐藏 5 秒撤销、草稿、未读、群聊创建、好友申请/拉黑）；原来顶栏“全部”下拉里的筛选挪进汉堡菜单、原来顶栏头像按钮挪进菜单顶部头像行；页签（私信/消息、找人/私信/好友/请求/黑名单）改成 nazmul 蓝激活态的文件夹式文字条；找人/好友/请求/黑名单/消息 tab 的行改成 nazmul 行结构，操作按钮与处理函数全保留。
- Deleted in the same change (Roshan 轮下线，见 git 历史）: `src/components/telegram/`（RoshanSidebar / RoshanMessagelist / RoshanSwitchButton / roshan.css 及其单测）、`src/pages/Friends.tg-mobile.css`（上一轮自研的 nazmul 结构思路样式，已被实抄取代）、`src/pages/Friends.chatcn.css` 与 `src/components/chatcn/`（ChatConversationItem，leonickson1/chatcn 的 MIT 提取件，桌面列表随旧壳一起删）；`tailwind.config.js` 的 Roshan 配色（`dark_theme: #333333`、`primary: #8C8C8C`）同步删除。`@mui/material` / `@emotion/react` / `@emotion/styled`（只为 Roshan 引进）同步从 package.json 移除。
- Not used: `iamsufiyan560/telegram_UI_CLONE`（备选，未对照）；`skiddgoddamn/telegram-native-ui`（任务定不采用）。

## Rocket.Chat — 班级群聊模型参考（工单 #55 第 10 批，2026-12-20）

- Repository: https://github.com/RocketChat/Rocket.Chat
- License: MIT（核心；`ee/` 与 `apps/meteor/ee/` 目录另有商业许可，未碰）。
- 只借模型思路，未抄代码：公开/私有频道、群成员与角色、已读回执、@提及、禁言、撤回、解散软删。Rocket.Chat 是 Meteor + Mongo 栈，没法原样跑在本站 Supabase 架构上；群聊复用本站已有的 conversations（type='group'）/ conversation_members / messages 表，新表只有 chat_room_reads、chat_message_mentions、chat_room_mutes，RPC 与界面全部按本站表结构与口径自己写（后端契约见 `docs/wo55-big10-chat-contract.md`）。
- Local implementation: `src/lib/groupChat.ts`（@ 解析、发送失败文案映射）、`src/pages/Chat.tsx`（群发消息、逐条已读、@ 选择器、撤回、已解散只读）、`src/pages/Friends.tsx`（群聊分组、发现公开群）。

## qcod/laravel-gamify — 积分 / 徽章 / 等级成长体系（工单 #55 第 11 批，2026-12-20）

- Repository: https://github.com/qcod/laravel-gamify（master 分支，2026-12-20 实查）
- License: **MIT**。仓库根 `LICENSE.md` 原文（Copyright (c) QCode.in <saquibeweb@gmail.com>）与 GitHub API 的 license 字段（spdx_id MIT）一致；**清单里记的 GPL-3.0 是错的，以实查为准**。
- 直接抄（按用户 2026-12-19 “直接照搬”口径与 2026-12-20 13:21 纠正“不要自己写代码、去抄”）：PHP/Laravel 包无法原样跑在本站 TypeScript + Supabase 架构上，按原样逐行移植成 SQL，只改必须适配本站的地方（表名、列名、RPC 名、uuid 主键）。
- Ported verbatim from upstream:
  - `database/migrations/create_gamify_tables.php.stub` — `reputations` 表 → `point_ledger`（name → reason、subject_type+subject_id → ref_type+ref_id、payee_id → profile_id、point → points）；`badges` 表 → `badges`（name / description / icon / level 原样）；`user_badges` 表 → `member_badges`（PK 对 + unlocked_at 即 created_at）。
  - `README` 的 `PostCreated`：`public $points = 20` → 发动态 +20；`tests/Fixtures/Fake/PointTypes/FakeCreatePostPoint.php` 的 `public $allowDuplicates = false` → 同一 subject 只记一次（唯一索引 + `ON CONFLICT DO NOTHING`）；`FakeCreatePostPoint::payee()` 返回 `subject->user` → 被点赞记给动态作者。
  - `tests/Fixtures/Badges/FirstContribution.php`：qualifier `$user->posts()->count() == 1`，描述原文 'Great! This is the begining of great things.'（拼写 beginig 为上游原文，原样保留）；`tests/Fixtures/Badges/FirstThousandPoints.php`：qualifier `$user->getPoints() >= 1000`，描述原文 'Congrats! you have reached 1000 points.'。徽章名取上游默认名（`BadgeType::getDefaultBadgeName()`），图标取上游默认图标（`getDefaultIcon()`：`images/badges/<kebab 类名>.svg`），level 均默认 1。
  - `src/Listeners/SyncBadges.php` + `src/HasBadges.php` 的 `syncBadges()`：每次积分变动后全部徽章 qualifier 跑一遍，通过即解锁、不通过即收回（`tests/Feature/BadgeTest.php` 实证：addPoint(1001) 得徽章，reducePoint(10) 后徽章数为 0）。
  - `config/gamify.php` 的 `badge_levels`（beginner=1, intermediate=2, advanced=3，默认 1）：成员等级 = 已解锁徽章的最高 level。
  - `src/HasReputations.php` 的 `givePoint()` 流程（qualifier 门控 → 写账本行 → 加余额 → 触发 `ReputationChanged`）：本站触发器函数即此流程的移植，余额改为账本求和，事件改为立即跑徽章同步；自赞排除即 `PointType::qualifier()` 门控（仿 `FakeWelcomeUserWithFalseQualifier`）。
  - `src/helpers.php` 的 `short_number()`（1K+ / 1M+ / 1B+）：前端按此规则格式化总分展示。
- Local adaptations（只改必须适配处）：
  - 表名 / 列名 / RPC 名按本站口径（`reputations` → `point_ledger` 等）；主键 uuid（上游 increments 整数）。
  - 被点赞 / 活动签到：上游无此二 PointType，分值取仓库夹具里最小的已有分值 10（`FakeCreatePostPoint` / `FakePayeeFieldPoint` 的 `$points = 10`）；见后端契约 `docs/wo55-big11-points-contract.md` §4。
  - 余额不另存缓存列：上游另在 users 表缓存 `reputation` 列（`add_reputation_on_user_table` 迁移），本站按任务 501 口径只用账本求和，不另加缓存列、避免双源。
  - `reputations.meta` 字段、删帖撤分（`undoPoint()` / `Reputation::undo()`）、`ReputationChanged` 广播未移植（本批 10 项之外，以后另立项）。
  - 徽章中文显示名建议（First Contribution → 初露锋芒；First Thousand Points → 千分达成）只写在契约里，不存库；level 名 beginner / intermediate / advanced 同样只取配置键原文。
- Local implementation: `supabase/migrations/20261220160000_wo55_big11_points.sql`（表、RPC、触发器、视图）、`scripts/test-points-sql.mjs`（PGlite 回归）、`docs/wo55-big11-points-contract.md`（后端契约）。

MIT License

Copyright (c) QCode.in <saquibeweb@gmail.com>

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
