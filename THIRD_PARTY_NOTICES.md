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

## Telegram 手机列表 — nazmul-nhb/telegram-ui-ux-nazmul（仅结构思路，未抄代码）

- Repository: https://github.com/nazmul-nhb/telegram-ui-ux-nazmul
- Stars / license verified 2026-12-19 via the GitHub API: 0 stars；**该仓库无 LICENSE 文件**（license 端点返回 404，根目录无 LICENSE），故按「未授权」处理：**上游代码一行没抄**，只取了手机列表的界面结构思路（`src/components/Chats.jsx` 的行结构：圆头像 + 名字/时间行 + 预览行、通栏平铺行、选中行高亮底色；头像按首字母取纯色）。
- Local implementation (all written from scratch, no Tailwind, no new dependency):
  - `src/pages/Friends.tg-mobile.css` — 手机视口（≤768px）且非桌面两栏嵌入时生效的 Telegram 列表样式：白底通栏行、52px 圆头像、名字 + 一行预览、右上角时间、未读蓝徽标（沿用 styles-chat-telegram.css 的 --tg-blue #3390ec）、置顶浅灰底、选中浅蓝底、行间细分隔线、页签药丸改文件夹式文字条；桌面两栏与会话页一律不动。
  - `src/pages/Friends.tsx` — `tgAvatarColor()` 按人 id 稳定取 7 色纯色字母头像（只在手机上通过 `--im-avatar-bg` 生效），`useIsMobileList()` 与新样式同断点；`src/pages/Friends.chatcn.css` 的 `.im-list-avatar` 改走 `var(--im-avatar-bg, <原紫渐变>)`，未设时桌面一字不动。
- License: 无上游代码复制，故不附上游许可全文；结构思路来源见上。
- Not used: `iamsufiyan560/telegram_UI_CLONE`（备选，nazmul 的列表结构已够用，未对照）；`skiddgoddamn/telegram-native-ui`（任务定不采用）。

## Telegram 手机私信列表 — Roshan089/telegram（MIT，原样使用其列表组件与样式）

- Repository: https://github.com/Roshan089/telegram
- Pinned commit: b3267872ba98c1f9925cc038d0025526485406ca；License: MIT（协调员 2026-12-19 核实；该提交的仓库根目录未见 LICENSE 文件，下面的 MIT 全文按 MIT 标准文本附录，版权行以仓库所有者计）。
- Verbatim sources ported to TypeScript (only wiring changed, not the look):
  - `src/component/Sidebar.js` → `src/components/telegram/RoshanSidebar.tsx` — 侧栏结构、汉堡菜单、MUI `InputBase` 搜索条、MUI `List` 菜单、深色底 `bg-dark_theme`（#333）、搜索条 `bg-neutral-700`、灰字白名；原版 `<style jsx>`（styled-jsx，Vite 下不工作）等效换成 `src/components/telegram/roshan.css` 里的普通 CSS；原版 `h-full` + `overflow-y-auto` 内滚动去掉（本站私信页本身滚动）；原版 axios 拉演示 API 与 Previous/Next 分页不要（本站会话一次全量加载、无分页，`Typography` 因此未引入）；原版汉堡菜单里的 Saved Messages / Night Mode / Animations / Telegram Features / Report Bug 是 Roshan 演示应用的菜单、本站没有对应功能，不假装有——菜单只放本站真功能（找人、新建群聊、仅看未读、全部已读、已隐藏的会话、设置），菜单视觉沿用原版。
  - `src/component/Messagelist.js` → `src/components/telegram/RoshanMessagelist.tsx` — 行排版、圆头像、未读徽标；原版毛病在接线层修掉：`chat.id` 不再既当 img src 又当预览文字（头像接本站头像 URL、预览接最后一条消息、时间接本站时间、未读数接本站未读数）、未读为 0 不渲染徽标、stray 的 `onc` 属性去掉、头像与首字母圆盘不再同时叠加渲染。
  - `src/component/SwitchButton.js` → `src/components/telegram/RoshanSwitchButton.tsx` — Tailwind 类一字不动，只从不受控改成受控（接“仅看未读”开关）。
  - `tailwind.config.js`（`dark_theme: #333333`、`primary: #8C8C8C`）→ 根目录 `tailwind.config.js`（content 只扫 `src/components/telegram/`，`corePlugins.preflight: false`，不重置全站样式）；`src/index.css` 的 `@tailwind base/components/utilities` 不用，只引 `@tailwind utilities`（见 `roshan.css`）。
- Wiring in `src/pages/Friends.tsx`: 只在手机独立私信页（≤768px、非桌面两栏嵌入）的私信 tab 渲染 `RoshanSidebar`；桌面两栏、会话内部（`Chat.tsx`）、找人 / 好友 / 请求 / 黑名单 tab 一律不动；搜索词与本站 `query` 共用；草稿红色“草稿”前缀、置顶/免打扰小标记、群聊行、长按菜单（置顶/免打扰/隐藏）、左滑隐藏 + 5 秒撤销、已隐藏会话找回、新建群聊，全部保留并接在 Roshan 行上；Roshan 没有“私信/好友/请求/黑名单”页签，页签仍走本站原有 `im-inbox-tabs`。
- **深色说明**：原样搬就是深色（#333 底、灰字白名），与本站“私信冷调白底蓝按钮”规矩和仓库 `AGENTS.md` 的 white-first 冲突；用户 2026-12-19 亲口定“原样搬、不改样子”，故按原样搬、未擅自改浅色。
- New dependencies: `@mui/material` ^6（`List` / `InputBase`，Roshan 原版用 v5；v5 的 peer 要求 React ^17/18，与本站 React 19.3.1 冲突，故用支持 React 19 的 v6，API 相同）、`@emotion/react` + `@emotion/styled`（MUI 依赖）、`react-icons` ^5（`RxHamburgerMenu` / `TfiSearch` 与汉堡菜单图标）、`tailwindcss` ^3 + `postcss` + `autoprefixer`（dev，仅供 Roshan 组件）。
- Not copied: Roshan 的 `App.js`（两栏壳，本站已有）、`constant/index.js` 的演示数据与 `axios` 拉取、分页控件；`nazmul-nhb/telegram-ui-ux-nazmul` 无许可证，代码一行未抄（见上一条）。

MIT License

Copyright (c) Roshan089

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
