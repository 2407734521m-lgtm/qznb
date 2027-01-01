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


## Dinggao — 液态玻璃悬浮 Dock（D1）

- Site: https://dinggao.design/
- Sources: `motion-liquid-dock.html`（免费 MIT 成品，本地原版见 `~/workspace/dinggao-free/`）
- Local adaptations:
  - Dock 的划过放大 + CSS 透镜（PR #1081，`dockMagnify.ts`）已于 2026-12-13 随 glisse TabBar 可拖透镜上线而整套删掉（见下条 glisse），不再复用；Dock 固定浅色不变。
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

## Dinggao — 磁力游标精密刻度尺（D4 批次）

- Site: https://dinggao.design/
- Adapted sources (free MIT pieces, single-file demos, zero external links):
  `motion-vernier-scrubber.html` (precision magnetic vernier scrubber).
- Local adaptations:
  - `src/components/dg/dgScrubber.ts` + `src/components/dg/DgVernierScrubber.tsx` + `src/components/dg/dg.css` — the
    scrubber ported as a real 2D Canvas control (49 ticks with Gaussian proximity physics, fixed needle;
    drag-right seeks forward per progress-bar convention, tap jumps to the tapped position); wired to the
    fullscreen player progress (`src/components/MusicFullscreenPlayer.tsx`) under the same contract as
    ElasticSlider (onPreview writes only a ref, onCommit seeks, onCancel, labelRef direct time-label writes);
    2D canvas unavailable falls back to ElasticSlider.
  - The scrubber lands on the fullscreen player panel dark glass surface, so the original dark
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

## discourse/discourse — 成员信用分 / 信任等级（工单 #55 第 12 批，2026-12-20）

- Repository: https://github.com/discourse/discourse（2026-12-20 实查，4.8 万星）
- License: **GPL-2.0**。仓库根 `LICENSE.txt` 原文（Copyright 2014-2026 Civilized Discourse Construction Kit, Inc.）与 GitHub API 的 license 字段（spdx_id GPL-2.0）一致；**清单里记的 GPL-2.0 与实查一致**。
- 直接抄（按用户 2026-12-19 “直接照搬”口径与 2026-12-20 13:21 纠正“不要自己写代码、去抄”）：Discourse 是 Ruby on Rails + Ember 栈，没法原样跑在本站 TypeScript + Supabase 架构上，按原样逐行移植成 SQL，只改必须适配本站的地方（表名、列名、RPC 名、uuid 主键）。
- Ported verbatim from upstream:
  - `lib/trust_level.rb` — `TrustLevel.levels`：`Enum.new(:newuser, :basic, :member, :regular, :leader, start: 0)` → 等级 0~4（新手 / 初级 / 成员 / 活跃 / 领袖）；`TrustLevel.calculate` 先取 `manual_locked_trust_level` 再取 max → `internal_credit_level`：manual_level 非空直接取；4 级（领袖）只走手动锁定，不自动晋升。
  - `app/models/trust_level3_requirements.rb` — 晋升 3 级须近 6 个月无处罚（`FORGIVENESS_PERIOD = 6 个月`）→ 分数 >= 90 且近 6 个月无 report_upheld / mute 事件才到 3 级，否则最高 2 级；降级回落容差（`LOW_WATER_MARK = 0.9`）→ 限制阈值 < 60 与恢复阈值 >= 70 分开，防横跳。
  - `app/services/user_silencer.rb` — `UserSilencer.silence`：staff 不可禁言；`silenced_till` 默认 1000 年后（无限期，直到手动解除）；`unsilence` 清掉 → 自动限制走 `interaction_suspend`（expires_at NULL 永久），恢复时只解除 `credit_auto=true` 的自动限制行。
  - `app/services/spam_rule/auto_silence.rb` — 只对信任等级 < 1 的用户生效，垃圾分与举报人数同时达标才禁言 → 跌破限制阈值（< 60）自动限制。
  - `app/models/user_history.rb` — 处罚记录（`UserHistory.actions` 的 `silence_user` 等）→ `credit_events` 账本（event_type / points / ref_type / ref_id / reason）。
- Local adaptations（只改必须适配处）：
  - Discourse 本身没有数字信用分：初始分 100、举报成立 -10、禁言 -15、每日回分 +2（须连续 7 天无违规）、限制 < 60、恢复 >= 70、新人沙盒 7 天、举报权重按等级 1/2/3/5/8，全是本站适配，数值只进 `credit_settings` 配置表、不进代码；见后端契约 `docs/wo55-big12-credit-contract.md` §3。
  - 新人沙盒：上游新用户默认信任等级 0、不能发图 / 发链接 → `credit_posts_sandbox` 触发器（等级 0 发图 / 发链接报 42501，管理员豁免）。
  - 举报权重：上游 `SpamRule::AutoSilence` 按举报人数与垃圾分综合判定，本站先以举报人等级权重记分（`reports.weight`，INSERT 触发器填）。
  - 申诉：本站现有 `member_create_appeal('discipline')` + `admin_decide_appeal` 已支持纪律申诉，本批不另建表；自动限制行本身就是 `interaction_suspend` 纪律处理，满足申诉前置条件。
  - 自动限制不走 `admin_apply_member_moderation`：该 RPC 只授 super_admin 且内部查 `my_role()`，service_role / 触发器路径调不动；自动限制是等价的直接插行（字段与该 RPC 插的行一致），审计与通知与该 RPC 同款。
  - 未移植：垃圾分计算、系统私信通知、TL3 行为阈值（访问 / 阅读 / 回帖 / 点赞）、reviewable 审核队列联动；见后端契约 §9。
- Local implementation: `supabase/migrations/20261220170000_wo55_big12_credit.sql`（表、配置、RPC、触发器）、`scripts/test-credit-sql.mjs`（PGlite 回归，15 组全过）、`docs/wo55-big12-credit-contract.md`（后端契约）、`supabase/functions/credit-daily-recovery/index.ts`（每日回分 Edge Function）。

                    GNU GENERAL PUBLIC LICENSE
                       Version 2, June 1991

 Copyright (C) 1989, 1991 Free Software Foundation, Inc.,
 51 Franklin Street, Fifth Floor, Boston, MA 02110-1301 USA
 Everyone is permitted to copy and distribute verbatim copies
 of this license document, but changing it is not allowed.

                            Preamble

  The licenses for most software are designed to take away your
freedom to share and change it.  By contrast, the GNU General Public
License is intended to guarantee your freedom to share and change free
software--to make sure the software is free for all its users.  This
General Public License applies to most of the Free Software
Foundation's software and to any other program whose authors commit to
using it.  (Some other Free Software Foundation software is covered by
the GNU Lesser General Public License instead.)  You can apply it to
your programs, too.

  When we speak of free software, we are referring to freedom, not
price.  Our General Public Licenses are designed to make sure that you
have the freedom to distribute copies of free software (and charge for
this service if you wish), that you receive source code or can get it
if you want it, that you can change the software or use pieces of it
in new free programs; and that you know you can do these things.

  To protect your rights, we need to make restrictions that forbid
anyone to deny you these rights or to ask you to surrender the rights.
These restrictions translate to certain responsibilities for you if you
distribute copies of the software, or if you modify it.

  For example, if you distribute copies of such a program, whether
gratis or for a fee, you must give the recipients all the rights that
you have.  You must make sure that they, too, receive or can get the
source code.  And you must show them these terms so they know their
rights.

  We protect your rights with two steps: (1) copyright the software, and
(2) offer you this license which gives you legal permission to copy,
distribute and/or modify the software.

  Also, for each author's protection and ours, we want to make certain
that everyone understands that there is no warranty for this free
software.  If the software is modified by someone else and passed on, we
want its recipients to know that what they have is not the original, so
that any problems introduced by others will not reflect on the original
authors' reputations.

  Finally, any free program is threatened constantly by software
patents.  We wish to avoid the danger that redistributors of a free
program will individually obtain patent licenses, in effect making the
program proprietary.  To prevent this, we have made it clear that any
patent must be licensed for everyone's free use or not licensed at all.

  The precise terms and conditions for copying, distribution and
modification follow.

                    GNU GENERAL PUBLIC LICENSE
   TERMS AND CONDITIONS FOR COPYING, DISTRIBUTION AND MODIFICATION

  0. This License applies to any program or other work which contains
a notice placed by the copyright holder saying it may be distributed
under the terms of this General Public License.  The "Program", below,
refers to any such program or work, and a "work based on the Program"
means either the Program or any derivative work under copyright law:
that is to say, a work containing the Program or a portion of it,
either verbatim or with modifications and/or translated into another
language.  (Hereinafter, translation is included without limitation in
the term "modification".)  Each licensee is addressed as "you".

Activities other than copying, distribution and modification are not
covered by this License; they are outside its scope.  The act of
running the Program is not restricted, and the output from the Program
is covered only if its contents constitute a work based on the
Program (independent of having been made by running the Program).
Whether that is true depends on what the Program does.

  1. You may copy and distribute verbatim copies of the Program's
source code as you receive it, in any medium, provided that you
conspicuously and appropriately publish on each copy an appropriate
copyright notice and disclaimer of warranty; keep intact all the
notices that refer to this License and to the absence of any warranty;
and give any other recipients of the Program a copy of this License
along with the Program.

You may charge a fee for the physical act of transferring a copy, and
you may at your option offer warranty protection in exchange for a fee.

  2. You may modify your copy or copies of the Program or any portion
of it, thus forming a work based on the Program, and copy and
distribute such modifications or work under the terms of Section 1
above, provided that you also meet all of these conditions:

    a) You must cause the modified files to carry prominent notices
    stating that you changed the files and the date of any change.

    b) You must cause any work that you distribute or publish, that in
    whole or in part contains or is derived from the Program or any
    part thereof, to be licensed as a whole at no charge to all third
    parties under the terms of this License.

    c) If the modified program normally reads commands interactively
    when run, you must cause it, when started running for such
    interactive use in the most ordinary way, to print or display an
    announcement including an appropriate copyright notice and a
    notice that there is no warranty (or else, saying that you provide
    a warranty) and that users may redistribute the program under
    these conditions, and telling the user how to view a copy of this
    License.  (Exception: if the Program itself is interactive but
    does not normally print such an announcement, your work based on
    the Program is not required to print an announcement.)

These requirements apply to the modified work as a whole.  If
identifiable sections of that work are not derived from the Program,
and can be reasonably considered independent and separate works in
themselves, then this License, and its terms, do not apply to those
sections when you distribute them as separate works.  But when you
distribute the same sections as part of a whole which is a work based
on the Program, the distribution of the whole must be on the terms of
this License, whose permissions for other licensees extend to the
entire whole, and thus to each and every part regardless of who wrote it.

Thus, it is not the intent of this section to claim rights or contest
your rights to work written entirely by you; rather, the intent is to
exercise the right to control the distribution of derivative or
collective works based on the Program.

In addition, mere aggregation of another work not based on the Program
with the Program (or with a work based on the Program) on a volume of
a storage or distribution medium does not bring the other work under
the scope of this License.

  3. You may copy and distribute the Program (or a work based on it,
under Section 2) in object code or executable form under the terms of
Sections 1 and 2 above provided that you also do one of the following:

    a) Accompany it with the complete corresponding machine-readable
    source code, which must be distributed under the terms of Sections
    1 and 2 above on a medium customarily used for software interchange; or,

    b) Accompany it with a written offer, valid for at least three
    years, to give any third party, for a charge no more than your
    cost of physically performing source distribution, a complete
    machine-readable copy of the corresponding source code, to be
    distributed under the terms of Sections 1 and 2 above on a medium
    customarily used for software interchange; or,

    c) Accompany it with the information you received as to the offer
    to distribute corresponding source code.  (This alternative is
    allowed only for noncommercial distribution and only if you
    received the program in object code or executable form with such
    an offer, in accord with Subsection b above.)

The source code for a work means the preferred form of the work for
making modifications to it.  For an executable work, complete source
code means all the source code for all modules it contains, plus any
associated interface definition files, plus the scripts used to
control compilation and installation of the executable.  However, as a
special exception, the source code distributed need not include
anything that is normally distributed (in either source or binary
form) with the major components (compiler, kernel, and so on) of the
operating system on which the executable runs, unless that component
itself accompanies the executable.

If distribution of executable or object code is made by offering
access to copy from a designated place, then offering equivalent
access to copy the source code from the same place counts as
distribution of the source code, even though third parties are not
compelled to copy the source along with the object code.

  4. You may not copy, modify, sublicense, or distribute the Program
except as expressly provided under this License.  Any attempt
otherwise to copy, modify, sublicense or distribute the Program is
void, and will automatically terminate your rights under this License.
However, parties who have received copies, or rights, from you under
this License will not have their licenses terminated so long as such
parties remain in full compliance.

  5. You are not required to accept this License, since you have not
signed it.  However, nothing else grants you permission to modify or
distribute the Program or its derivative works.  These actions are
prohibited by law if you do not accept this License.  Therefore, by
modifying or distributing the Program (or any work based on the
Program), you indicate your acceptance of this License to do so, and
all its terms and conditions for copying, distributing or modifying
the Program or works based on it.

  6. Each time you redistribute the Program (or any work based on the
Program), the recipient automatically receives a license from the
original licensor to copy, distribute or modify the Program subject to
these terms and conditions.  You may not impose any further
restrictions on the recipients' exercise of the rights granted herein.
You are not responsible for enforcing compliance by third parties to
this License.

  7. If, as a consequence of a court judgment or allegation of patent
infringement or for any other reason (not limited to patent issues),
conditions are imposed on you (whether by court order, agreement or
otherwise) that contradict the conditions of this License, they do not
excuse you from the conditions of this License.  If you cannot
distribute so as to satisfy simultaneously your obligations under this
License and any other pertinent obligations, then as a consequence you
may not distribute the Program at all.  For example, if a patent
license would not permit royalty-free redistribution of the Program by
all those who receive copies directly or indirectly through you, then
the only way you could satisfy both it and this License would be to
refrain entirely from distribution of the Program.

If any portion of this section is held invalid or unenforceable under
any particular circumstance, the balance of the section is intended to
apply and the section as a whole is intended to apply in other
circumstances.

It is not the purpose of this section to induce you to infringe any
patents or other property right claims or to contest validity of any
such claims; this section has the sole purpose of protecting the
integrity of the free software distribution system, which is
implemented by public license practices.  Many people have made
generous contributions to the wide range of software distributed
through that system in reliance on consistent application of that
system; it is up to the author/donor to decide if he or she is willing
to distribute software through any other system and a licensee cannot
impose that choice.

This section is intended to make thoroughly clear what is believed to
be a consequence of the rest of this License.

  8. If the distribution and/or use of the Program is restricted in
certain countries either by patents or by copyrighted interfaces, the
original copyright holder who places the Program under this License
may add an explicit geographical distribution limitation excluding
those countries, so that distribution is permitted only in or among
countries not thus excluded.  In such case, this License incorporates
the limitation as if written in the body of this License.

  9. The Free Software Foundation may publish revised and/or new versions
of the General Public License from time to time.  Such new versions will
be similar in spirit to the present version, but may differ in detail to
address new problems or concerns.

Each version is given a distinguishing version number.  If the Program
specifies a version number of this License which applies to it and "any
later version", you have the option of following the terms and conditions
either of that version or of any later version published by the Free
Software Foundation.  If the Program does not specify a version number of
this License, you may choose any version ever published by the Free Software
Foundation.

  10. If you wish to incorporate parts of the Program into other free
programs whose distribution conditions are different, write to the author
to ask for permission.  For software which is copyrighted by the Free
Software Foundation, write to the Free Software Foundation; we sometimes
make exceptions for this.  Our decision will be guided by the two goals
of preserving the free status of all derivatives of our free software and
of promoting the sharing and reuse of software generally.

                            NO WARRANTY

  11. BECAUSE THE PROGRAM IS LICENSED FREE OF CHARGE, THERE IS NO WARRANTY
FOR THE PROGRAM, TO THE EXTENT PERMITTED BY APPLICABLE LAW.  EXCEPT WHEN
OTHERWISE STATED IN WRITING THE COPYRIGHT HOLDERS AND/OR OTHER PARTIES
PROVIDE THE PROGRAM "AS IS" WITHOUT WARRANTY OF ANY KIND, EITHER EXPRESSED
OR IMPLIED, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE.  THE ENTIRE RISK AS
TO THE QUALITY AND PERFORMANCE OF THE PROGRAM IS WITH YOU.  SHOULD THE
PROGRAM PROVE DEFECTIVE, YOU ASSUME THE COST OF ALL NECESSARY SERVICING,
REPAIR OR CORRECTION.

  12. IN NO EVENT UNLESS REQUIRED BY APPLICABLE LAW OR AGREED TO IN WRITING
WILL ANY COPYRIGHT HOLDER, OR ANY OTHER PARTY WHO MAY MODIFY AND/OR
REDISTRIBUTE THE PROGRAM AS PERMITTED ABOVE, BE LIABLE TO YOU FOR DAMAGES,
INCLUDING ANY GENERAL, SPECIAL, INCIDENTAL OR CONSEQUENTIAL DAMAGES ARISING
OUT OF THE USE OR INABILITY TO USE THE PROGRAM (INCLUDING BUT NOT LIMITED
TO LOSS OF DATA OR DATA BEING RENDERED INACCURATE OR LOSSES SUSTAINED BY
YOU OR THIRD PARTIES OR A FAILURE OF THE PROGRAM TO OPERATE WITH ANY OTHER
PROGRAMS), EVEN IF SUCH HOLDER OR OTHER PARTY HAS BEEN ADVISED OF THE
POSSIBILITY OF SUCH DAMAGES.

                     END OF TERMS AND CONDITIONS

            How to Apply These Terms to Your New Programs

  If you develop a new program, and you want it to be of the greatest
possible use to the public, the best way to achieve this is to make it
free software which everyone can redistribute and change under these terms.

  To do so, attach the following notices to the program.  It is safest
to attach them to the start of each source file to most effectively
convey the exclusion of warranty; and each file should have at least
the "copyright" line and a pointer to where the full notice is found.

    <one line to give the program's name and a brief idea of what it does.>
    Copyright (C) <year>  <name of author>

    This program is free software; you can redistribute it and/or modify
    it under the terms of the GNU General Public License as published by
    the Free Software Foundation; either version 2 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU General Public License for more details.

    You should have received a copy of the GNU General Public License along
    with this program; if not, write to the Free Software Foundation, Inc.,
    51 Franklin Street, Fifth Floor, Boston, MA 02110-1301 USA.

Also add information on how to contact you by electronic and paper mail.

If the program is interactive, make it output a short notice like this
when it starts in an interactive mode:

    Gnomovision version 69, Copyright (C) year name of author
    Gnomovision comes with ABSOLUTELY NO WARRANTY; for details type `show w'.
    This is free software, and you are welcome to redistribute it
    under certain conditions; type `show c' for details.

The hypothetical commands `show w' and `show c' should show the appropriate
parts of the General Public License.  Of course, the commands you use may
be called something other than `show w' and `show c'; they could even be
mouse-clicks or menu items--whatever suits your program.

You should also get your employer (if you work as a programmer) or your
school, if any, to sign a "copyright disclaimer" for the program, if
necessary.  Here is a sample; alter the names:

  Yoyodyne, Inc., hereby disclaims all copyright interest in the program
  `Gnomovision' (which makes passes at compilers) written by James Hacker.

  <signature of Ty Coon>, 1 April 1989
  Ty Coon, President of Vice

This General Public License does not permit incorporating your program into
proprietary programs.  If your program is a subroutine library, you may
consider it more useful to permit linking proprietary applications with the
library.  If this is what you want to do, use the GNU Lesser General
Public License instead of this License.

## novuhq/novu — 多渠道通知路由（工单 #55 第 13 批，2026-12-20）

- Repository: https://github.com/novuhq/novu（2026-12-20 实查）
- License: **MIT（核心）**。仓库根 `LICENSE-MIT` 原文（Copyright (c) 2019 Noti-fire Apps Ltd.）即 MIT 全文，见本节末尾；GitHub API 的 license 字段为 NOASSERTION（仓里另有 `LICENSE-ENTERPRISE` 与 `EE-PACKAGES-LICENSE`，企业包另有许可证，**本批不碰 enterprise 包**）；**清单里记的 MIT（核心）与实查一致**。
- 直接抄（按用户 2026-12-19 “直接照搬”口径与 2026-12-20 13:21 纠正“不要自己写代码、去抄”）：Novu 是 TypeScript 栈（stateless lib + cloud API），没法原样跑在本站 Supabase 架构上，按原样逐行移植成 SQL + Edge Function，只改必须适配本站的地方（表名、列名、RPC 名、uuid 主键、渠道集合）。
- Ported verbatim from upstream (main 分支，2026-12-20 实查）：
  - `packages/stateless/src/lib/template/template.interface.ts` — `ITemplate {id, themeId?, messages: IMessage[]}` → `notification_routes`：一行 = 一个模板里的一个步骤（channel + priority）；`IMessage {subject?, providerId?, channel: ChannelTypeEnum, template, textTemplate?, active?: boolean | fn, validator?}` → 步骤参与分发的条件 = 渠道已启用且成员未关掉该渠道（active 未定义即参与）；`ChannelTypeEnum` EMAIL / SMS / CHAT / PUSH → 本站 in_app / email / wechat / qq（SMS、PUSH 不做，无通道）。
  - `packages/stateless/src/lib/template/template.store.ts` — `getActiveMessages`：active 为 boolean 时按值取，undefined 时入选，function 时按调用结果取 → 路由解析时先按 priority 取行，再按渠道启用与成员偏好过滤。
  - `packages/stateless/src/lib/trigger/trigger.engine.ts` — `TriggerEngine.trigger(eventId, data)`：取模板 → 取 active 步骤 → 按序处理每条步骤（providerId 指定 Provider，否则按渠道取 Provider；缺变量保护 → 校验 → pre:send → 按 channelType 分发到 EmailHandler / SmsHandler / ChatHandler → post:send）→ Edge Function `dispatch_notification` 的 dispatch 动作：按路由顺序逐渠道尝试，先成功即停（任务书定的 fallback 语义）；每步尝试都写 `notification_deliveries` 行（对应 pre:send / post:send 的事件记录）。
  - `packages/stateless/src/lib/provider/provider.store.ts` — `ProviderStore`：addProvider / getProviderById / getProviderByChannel / getProviders → `notification_channels`：一行 = 一个已注册 Provider（channel + config）；未注册（无行或 enabled=false）时上游抛错，本站改为跳过并记 skipped（微信/QQ 依赖外部机器人在线，离线应降级而不是让整次分发失败）。
  - `packages/stateless/src/lib/provider/provider.interface.ts` — `IProvider {id, channelType}`、`IEmailProvider.sendMessage(IEmailOptions)` → `ISendMessageSuccessResponse {id?, ids?, date?}`、`IChatProvider.sendMessage(IChatOptions)`（`IChatOptions` 含 webhookUrl / content / blocks）、`IEventBody {status, date, externalId?, attempts?, response?}` → Edge Function 里的三个 Provider 与 `notification_deliveries` 的 status / attempt_count / error_code / provider_message_id。
- Local adaptations（只改必须适配处）：
  - 渠道集合：wechat / qq 是 CHAT 渠道的两个 Provider（LangBot 路线 / 官方机器人 webhook），in_app 是 Novu 云端 in-app 步骤的本站适配（stateless 库里没有 in-app 枚举）。
  - 微信/QQ 在仓库与生产库里没有任何现成调用路径：两 Provider 按 `notification_channels.config` 里的 webhook_url 通用 POST，不在代码里写死任何外部地址；未配 webhook 时该渠道跳过（skipped / not_configured），不记失败。
  - 邮件 Provider 调现有 email-dispatch（Resend，复用其 event_key 幂等与 claim 机制；本批只在白名单里加类别 `multi_channel` 与来源 `dispatch-notification`，其余一字未动）。
  - 站内信 Provider 直插 notifications 表（与 `admin_send_notification_campaign` 同款插行口径）；路由必须含 in_app（保底渠道，防通知落空）；成员偏好只开关 email / wechat / qq，in_app 不可关。
  - 默认路由（种子行）：wechat(1) → qq(2) → email(3) → in_app(4)；成员默认偏好 channels {email:false, wechat:false, qq:false}（外部渠道须成员自己打开）；见后端契约 `docs/wo55-big13-notify-contract.md` §5。
  - 未移植：digest（聚合步骤）、delay（延迟步骤）、模板变量引擎（Handlebars 渲染）、订阅者管理（SubscriberStore）、主题（ThemeStore）、多租户环境、SMS 与 PUSH 渠道；见后端契约 §7。
- Local implementation: `supabase/migrations/20261220180000_wo55_big13_notify.sql`（表、种子、RPC）、`scripts/test-notify-sql.mjs`（PGlite 回归，7 组全过）、`docs/wo55-big13-notify-contract.md`（后端契约）、`supabase/functions/dispatch-notification/index.ts`（分发 Edge Function）、`supabase/functions/email-dispatch/index.ts`（白名单 +2 项并重部署 v17）。

MIT License

Copyright (c) 2019 Noti-fire Apps Ltd.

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

## svix/svix-webhooks — 事件 Webhook 对外推送（工单 #55 第 14 批，2026-12-26）

- Repository: https://github.com/svix/svix-webhooks（2026-12-26 实查；原仓库 `svix/svix` 已更名为 `svix/svix-webhooks`）
- License: **MIT**。仓库根 `LICENSE` 原文（Copyright (c) 2021 Svix (https://www.svix.com)）即 MIT 全文，见本节末尾；GitHub API 的 license 字段为 MIT。
- 直接抄（按用户 2026-12-19 “直接照搬”口径与 2026-12-20 13:21 纠正“不要自己写代码、去抄”）：Svix 是 Rust 服务 + 多语言 SDK，没法原样跑在本站 Supabase 架构上，按原样逐行移植成 SQL + Edge Function，只改必须适配本站的地方（表名、列名、RPC 名、事件集合、Postgres 触发器代替 Svix 的应用层事件源）。
- Ported verbatim from upstream (main 分支，2026-12-26 实查）：
  - 订阅模型：订阅 = 事件类型 + 目标 URL + 密钥 → `webhook_subscriptions`：一行 = 一个订阅（event_types 多选、target_url、secret_hash + secret_vault_id、is_enabled）；Svix 的 endpoint 模型另有 version / filter / rate-limit，本批不做。
  - 签名：standard-webhooks（Svix JS SDK 直接委托它）：密钥去空白、去 `whsec_` 前缀、base64 解码得 key；待签串 = `{msgId}.{unix秒}.{payload}`；签名 = `v1,{base64(HMAC-SHA256(key, 待签串))}`；头为 `svix-id` / `svix-timestamp` / `svix-signature`；验签容差 5 分钟 → Edge Function `emit-webhook` 的发送步骤；密钥生成 `whsec_ + 32 字节随机 base64` 与上游 `EndpointSecret` 同款格式。
  - 重试：`server/svix-server/config.default.toml` 的 retry_schedule `[5, 300, 1800, 7200, 18000, 36000, 36000]` 秒 → 本批最多 3 次重试，取前 3 段（5 秒、300 秒、1800 秒），第 3 次重试失败后记 failed。
  - 投递记录：Svix 的 MessageAttempt（status / response status code / response body 摘要 / next retry）→ `webhook_deliveries`：status / http_status / response_summary / retry_count / next_retry_at；Svix 的投递状态机（pending / sending / success / failed）收敛为 pending / sending / sent / failed（sending 为排空认领态，失联 5 分钟后自动回 pending）。
- Local adaptations（只改必须适配处）：
  - 触发链路：outbox 模式——`webhook_deliveries` 即投递队列，触发器/RPC 直接写 pending 行，`emit-webhook` 每分钟由 cron 排空；不选 pg_net（仓库零先例、要新装扩展），不选写操作方直接调函数（举报与广播的写操作方是独立管理后台，触发器是唯一能覆盖全部写方的观测点）。
  - 密钥存放：Supabase Vault（`supabase_vault` 已装；`vault.create_secret` / `decrypted_secrets` 实查存在；`delete_secret` 不存在，删密钥直接删 `vault.secrets` 行）——`secret_vault_id` + `secret_hash`（SHA-256 hex 指纹），明文只经 `get_webhook_secret`（仅 service_role）读 `vault.decrypted_secrets` 的 `decrypted_secret` 列。
  - 事件源：member_joined（注册触发器）、report_upheld（reports.status pending→done，第 12 批 `credit_reports_upheld()` 同款条件）、event_full（`member_event_signup` 内 signup_count == capacity 的那一次调用）、broadcast_published（INSERT admin_broadcasts 即发布）。
  - 投递 payload 脱敏：data 只含事件本身的 id 与公开事实（member_joined 只有 total_members、report_upheld 只有 report_id、event_full 只有 event_id + title、broadcast_published 只有 broadcast_id + title），不含任何成员隐私字段；见后端契约 `docs/wo55-big14-webhook-contract.md` §2。
  - 未移植：多租户 organization、endpoint 限流、事件过滤器、签名密钥轮换（rotate）、消息重放（replay）API、统计端点；见后端契约 §8。
- Local implementation: `supabase/migrations/20261226080000_wo55_big14_webhook.sql`（表、RPC、触发器）、`scripts/test-webhook-sql.mjs`（PGlite 回归，15 组全过）、`docs/wo55-big14-webhook-contract.md`（后端契约）、`supabase/functions/emit-webhook/index.ts`（投递 Edge Function）。

The MIT License

Copyright (c) 2021 Svix (https://www.svix.com)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.

## kong/kong — 开放 API（工单 #55 第 15 批，2026-12-31）

- Repository: https://github.com/Kong/kong（2026-12-31 实查；OSS 核心确认为 Apache-2.0）
- License: **Apache-2.0**。仓库根 `LICENSE` 原文即 Apache License 2.0 全文，见本节末尾；GitHub API 的 license 字段为 Apache-2.0。
- 直接抄（按用户 2026-12-19 “直接照搬”口径与 2026-12-20 13:21 纠正“不要自己写代码、去抄”）：Kong 是 OpenResty/Nginx 网关 + Lua 插件，没法原样跑在本站 Supabase 架构上，按原样逐行移植成 SQL + Edge Function，只改必须适配本站的地方（表名、列名、RPC 名、Key 格式、权限范围集合）。
- Ported verbatim from upstream（main 分支，2026-12-31 实查）：
  - Consumer 模型：Kong 的 Consumer（消费者）+ key-auth credential（一行 = 一个 Key）→ `api_consumers`（name / purpose）+ `api_keys`（consumer_id / key_hash / key_prefix / scopes / per_minute_limit / expires_at / revoked_at）。
  - key-auth：认 `X-API-Key` 头或 `apikey` 查询参数 → Edge Function `public-api` 的 Key 提取步骤同款（头优先、查询参数次之）。
  - rate-limiting：per-consumer 限额、超限回 429 + `RateLimit-Limit` / `RateLimit-Remaining` / `RateLimit-Reset` 头 → `internal_verify_api_key` 按过去 1 分钟 `api_key_usage` 行数计数，超限回 429 + 同款三头 + `Retry-After`。
  - 验签：`verify_api_key`（541）落成 `public-api` 的验签步骤 + POST /verify 路由（只验 Key，不读业务表）。
- Local adaptations（只改必须适配处）：
  - Key 存放收紧（按 539 规格原文）：Kong 默认明文存 Key，本批库里只存 SHA-256 hex；Key 格式 `cm_live_` + 24 字节随机 hex（48 hex 字符），前缀存前 12 字符；明文只在发放那一次返回。
  - 权限范围（543）：先只开放只读类两项——`posts.read`（公开动态列表）、`members.stats`（成员统计），不开放写接口；scopes 子集约束 `scopes <@ array['posts.read', 'members.stats']`。
  - 用量（544）：`api_key_usage` 一行 = 一次调用，成功、403、429 都记；按 Key、按天汇总，429 次数单列。
  - 未移植：插件热加载、声明式配置（decK）、多工作区、OAuth2/JWT 插件；见后端契约 `docs/wo55-big15-openapi-contract.md` §9。
- Local implementation: `supabase/migrations/20261231020000_wo55_big15_openapi_recycle.sql`（表、内部函数、RPC）、`scripts/test-openapi-recycle-sql.mjs`（PGlite 回归，9 组全过）、`docs/wo55-big15-openapi-contract.md`（后端契约）、`supabase/functions/public-api/index.ts`（开放 API Edge Function，verify_jwt=false）。


                                 Apache License

                           Version 2.0, January 2004

                        http://www.apache.org/licenses/


   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION


   1. Definitions.


       "License" shall mean the terms and conditions for use, reproduction,

       and distribution as defined by Sections 1 through 9 of this document.


       "Licensor" shall mean the copyright owner or entity authorized by

       the copyright owner that is granting the License.


       "Legal Entity" shall mean the union of the acting entity and all

       other entities that control, are controlled by, or are under common

       control with that entity. For the purposes of this definition,

       "control" means (i) the power, direct or indirect, to cause the

       direction or management of such entity, whether by contract or

       otherwise, or (ii) ownership of fifty percent (50%) or more of the

       outstanding shares, or (iii) beneficial ownership of such entity.


       "You" (or "Your") shall mean an individual or Legal Entity

       exercising permissions granted by this License.


       "Source" form shall mean the preferred form for making modifications,

       including but not limited to software source code, documentation

       source, and configuration files.


       "Object" form shall mean any form resulting from mechanical

       transformation or translation of a Source form, including but

       not limited to compiled object code, generated documentation,

       and conversions to other media types.


       "Work" shall mean the work of authorship, whether in Source or

       Object form, made available under the License, as indicated by a

       copyright notice that is included in or attached to the work

       (an example is provided in the Appendix below).


       "Derivative Works" shall mean any work, whether in Source or Object

       form, that is based on (or derived from) the Work and for which the

       editorial revisions, annotations, elaborations, or other modifications

       represent, as a whole, an original work of authorship. For the purposes

       of this License, Derivative Works shall not include works that remain

       separable from, or merely link (or bind by name) to the interfaces of,

       the Work and Derivative Works thereof.


       "Contribution" shall mean any work of authorship, including

       the original version of the Work and any modifications or additions

       to that Work or Derivative Works thereof, that is intentionally

       submitted to Licensor for inclusion in the Work by the copyright owner

       or by an individual or Legal Entity authorized to submit on behalf of

       the copyright owner. For the purposes of this definition, "submitted"

       means any form of electronic, verbal, or written communication sent

       to the Licensor or its representatives, including but not limited to

       communication on electronic mailing lists, source code control systems,

       and issue tracking systems that are managed by, or on behalf of, the

       Licensor for the purpose of discussing and improving the Work, but

       excluding communication that is conspicuously marked or otherwise

       designated in writing by the copyright owner as "Not a Contribution."


       "Contributor" shall mean Licensor and any individual or Legal Entity

       on behalf of whom a Contribution has been received by Licensor and

       subsequently incorporated within the Work.


   2. Grant of Copyright License. Subject to the terms and conditions of

       this License, each Contributor hereby grants to You a perpetual,

       worldwide, non-exclusive, no-charge, royalty-free, irrevocable

       copyright license to reproduce, prepare Derivative Works of,

       publicly display, publicly perform, sublicense, and distribute the

       Work and such Derivative Works in Source or Object form.


   3. Grant of Patent License. Subject to the terms and conditions of

       this License, each Contributor hereby grants to You a perpetual,

       worldwide, non-exclusive, no-charge, royalty-free, irrevocable

       (except as stated in this section) patent license to make, have made,

       use, offer to sell, sell, import, and otherwise transfer the Work,

       where such license applies only to those patent claims licensable

       by such Contributor that are necessarily infringed by their

       Contribution(s) alone or by combination of their Contribution(s)

       with the Work to which such Contribution(s) was submitted. If You

       institute patent litigation against any entity (including a

       cross-claim or counterclaim in a lawsuit) alleging that the Work

       or a Contribution incorporated within the Work constitutes direct

       or contributory patent infringement, then any patent licenses

       granted to You under this License for that Work shall terminate

       as of the date such litigation is filed.


   4. Redistribution. You may reproduce and distribute copies of the

       Work or Derivative Works thereof in any medium, with or without

       modifications, and in Source or Object form, provided that You

       meet the following conditions:


       (a) You must give any other recipients of the Work or

           Derivative Works a copy of this License; and


       (b) You must cause any modified files to carry prominent notices

           stating that You changed the files; and


       (c) You must retain, in the Source form of any Derivative Works

           that You distribute, all copyright, patent, trademark, and

           attribution notices from the Source form of the Work,

           excluding those notices that do not pertain to any part of

           the Derivative Works; and


       (d) If the Work includes a "NOTICE" text file as part of its

           distribution, then any Derivative Works that You distribute must

           include a readable copy of the attribution notices contained

           within such NOTICE file, excluding those notices that do not

           pertain to any part of the Derivative Works, in at least one

           of the following places: within a NOTICE text file distributed

           as part of the Derivative Works; within the Source form or

           documentation, if provided along with the Derivative Works; or,

           within a display generated by the Derivative Works, if and

           wherever such third-party notices normally appear. The contents

           of the NOTICE file are for informational purposes only and

           do not modify the License. You may add Your own attribution

           notices within Derivative Works that You distribute, alongside

           or as an addendum to the NOTICE text from the Work, provided

           that such additional attribution notices cannot be construed

           as modifying the License.


       You may add Your own copyright statement to Your modifications and

       may provide additional or different license terms and conditions

       for use, reproduction, or distribution of Your modifications, or

       for any such Derivative Works as a whole, provided Your use,

       reproduction, and distribution of the Work otherwise complies with

       the conditions stated in this License.


   5. Submission of Contributions. Unless You explicitly state otherwise,

       any Contribution intentionally submitted for inclusion in the Work

       by You to the Licensor shall be under the terms and conditions of

       this License, without any additional terms or conditions.

       Notwithstanding the above, nothing herein shall supersede or modify

       the terms of any separate license agreement you may have executed

       with Licensor regarding such Contributions.


   6. Trademarks. This License does not grant permission to use the trade

       names, trademarks, service marks, or product names of the Licensor,

       except as required for reasonable and customary use in describing the

       origin of the Work and reproducing the content of the NOTICE file.


   7. Disclaimer of Warranty. Unless required by applicable law or

       agreed to in writing, Licensor provides the Work (and each

       Contributor provides its Contributions) on an "AS IS" BASIS,

       WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or

       implied, including, without limitation, any warranties or conditions

       of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A

       PARTICULAR PURPOSE. You are solely responsible for determining the

       appropriateness of using or redistributing the Work and assume any

       risks associated with Your exercise of permissions under this License.


   8. Limitation of Liability. In no event and under no legal theory,

       whether in tort (including negligence), contract, or otherwise,

       unless required by applicable law (such as deliberate and grossly

       negligent acts) or agreed to in writing, shall any Contributor be

       liable to You for damages, including any direct, indirect, special,

       incidental, or consequential damages of any character arising as a

       result of this License or out of the use or inability to use the

       Work (including but not limited to damages for loss of goodwill,

       work stoppage, computer failure or malfunction, or any and all

       other commercial damages or losses), even if such Contributor

       has been advised of the possibility of such damages.


   9. Accepting Warranty or Additional Liability. While redistributing

       the Work or Derivative Works thereof, You may choose to offer,

       and charge a fee for, acceptance of support, warranty, indemnity,

       or other liability obligations and/or rights consistent with this

       License. However, in accepting such obligations, You may act only

       on Your own behalf and on Your sole responsibility, not on behalf

       of any other Contributor, and only if You agree to indemnify,

       defend, and hold each Contributor harmless for any liability

       incurred by, or claims asserted against, such Contributor by reason

       of your accepting any such warranty or additional liability.


   END OF TERMS AND CONDITIONS


   APPENDIX: How to apply the Apache License to your work.


       To apply the Apache License to your work, attach the following

       boilerplate notice, with the fields enclosed by brackets "[]"

       replaced with your own identifying information. (Don't include

       the brackets!)  The text should be enclosed in the appropriate

       comment syntax for the file format. We also recommend that a

       file or class name and description of purpose be included on the

       same "printed page" as the copyright notice for easier

       identification within third-party archives.


   Copyright 2016-2026 Kong Inc.


   Licensed under the Apache License, Version 2.0 (the "License");

   you may not use this file except in compliance with the License.

   You may obtain a copy of the License at


       http://www.apache.org/licenses/LICENSE-2.0


   Unless required by applicable law or agreed to in writing, software

   distributed under the License is distributed on an "AS IS" BASIS,

   WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.

   See the License for the specific language governing permissions and

   limitations under the License.

## directus/directus — 回收站（工单 #55 第 16 批，2026-12-31）

- Repository: https://github.com/directus/directus（2026-12-31 实查；自 v12.0.0（2026-06-10）起 MSCL-1.0-GPL）
- License: **MSCL-1.0-GPL**（Monospace Sustainable Core License，source-available、非 OSI 开源、四周年后转 GPL-3.0）。清单记的 MSCL-1.0-GPL 与实查一致。MSCL 全文见 https://github.com/directus/directus/blob/main/LICENSE.md（本文件不全文转录 source-available 许可证；上游 LICENSE.md 即 MSCL 全文）。
- 直接抄（按用户 2026-12-19 “直接照搬”口径与 2026-12-20 13:21 纠正“不要自己写代码、去抄”）：Directus 是 Node 服务 + 自有 schema，没法原样跑在本站 Supabase 架构上，按原样逐行移植成 SQL + Edge Function，只改必须适配本站的地方（表名、列名、RPC 名、集合）。
- Ported verbatim from upstream（main 分支，2026-12-31 实查）：
  - 修订快照模型：每次内容变动记一条快照（revision 行含 collection、item、data 快照），删改可按快照恢复 → `trash_items`（kind / original_table / original_id / deleted_by / snapshot jsonb / status / deleted_at / expires_at / restored_at / purged_at）；删 = 快照（`to_jsonb` 原行）+ 置 deleted_at，30 天后每日清理才真删行 + 清存储文件。
  - 恢复：按快照恢复原行 → `restore_trash_item`（清原行 deleted_at，trash 行记 restored）；关联检查（原行没了 / 作者没了 / 照片的相册没了 → 明确报错）。
  - 恢复只许本人或超管（554）；彻底删除与批量清空只许超管；列表 admin / 超管。
- Local adaptations（只改必须适配处）：
  - Directus 本身没有回收站页，本批的恢复 RPC / 每日清理 / 后台页签 / 成员端找回是清单 550~553 的本站实现；回收站类型集合（动态 / 表白 / 公告 / 照片）与 30 天保留期是本站适配层，数值只进迁移 / tick 脚本，不进代码。
  - 同一条记录同时只能有一行活着的 trashed 行：部分唯一索引 `ti_one_live_trashed_idx (kind, original_id) where status='trashed'`（全量唯一约束会拦第二次恢复；PGlite 回归测试抓到后已修）。
  - 未移植：修订历史页、字段级快照、Flow 自动化；见后端契约 `docs/wo55-big15-openapi-contract.md` §9。
- Local implementation: `supabase/migrations/20261231020000_wo55_big15_openapi_recycle.sql`（表、RPC）、`scripts/test-openapi-recycle-sql.mjs`（PGlite 回归，9 组全过）、`docs/wo55-big15-openapi-contract.md`（后端契约）、`supabase/functions/trash-cleanup/index.ts`（每日清理 Edge Function，verify_jwt=true）。

## freescout-help-desk/freescout — 工单 SLA 与自动升级（工单 #55 第 17 批，2026-12-26）

- Repository: https://github.com/freescout-help-desk/freescout（2026-12-26 实查；拼写 `freescout-helpdesk/freescout` 为 404）
- License: **AGPL-3.0**。仓库根 `LICENSE` 原文（GNU Affero General Public License v3.0，Copyright (C) 2007 Free Software Foundation, Inc.）即 AGPL-3.0 全文，见本节末尾；GitHub API 的 license 字段为 AGPL-3.0。
- 直接抄（按用户 2026-12-19 “直接照搬”口径与 2026-12-20 13:21 纠正“不要自己写代码、去抄”）：FreeScout 是 PHP 栈，没法原样跑在本站 Supabase 架构上，按原样逐行移植成 SQL + Edge Function，只改必须适配本站的地方（表名、列名、RPC 名、事件集合、定时巡查代替 FreeScout 的应用层 SLA 检查）。
- Ported verbatim from upstream（dist 分支，2026-12-26 实查）：
  - 规则模型：工单按类型 / 优先级配时限（首次响应时限、解决时限）→ `work_order_slas`：一行 = 一个（类型，优先级）的时限（order_type、priority、first_response_minutes、resolve_minutes）；默认普通 24 小时、紧急 4 小时。
  - 提醒：快超时先提醒（剩余 ≤ 时限 25% 时发提醒，每单每种时限只提醒一次）→ `work_order_sla_events` 的 `reminder` 行 + 超管站内信（`sla_reminder`）。
  - 升级：超时后升级（升优先级），每单每种时限只升级一次 → `work_order_sla_events` 的 `escalation` 行 + 工单 `priority` 置 `urgent` + 超管站内信（`sla_escalation`）与邮件。
  - 统计：SLA 达成率进统计 → `admin_list_work_order_sla_stats`：已解决 = status='done'，处理时长 = handled_at - created_at，达成 = 在解决时限内解决。
- Local adaptations（只改必须适配处）：
  - 适用范围：SLA 只针对网站后台「给栀的工单」（`zhi_work_orders`）；首次响应 = 首次管理员动作（confirmed_at 非空或 admin_reply 非空）；解决 = status='done'。
  - 巡查：`sla_patrol()`（仅 service_role）每 5 分钟由 `sla-patrol` Edge Function 调；事件唯一键 `(order_id, deadline_kind, event_type)` 保证重跑幂等；通知只在事件真实新插时才发。
  - 邮件腿：升级邮件走 `email-dispatch`（白名单只加类别 `sla_notice` 与来源 `sla-patrol`），`eventKey='sla-escalation:<order_id>:<kind>:<admin_id>'`，每单每种超时每人恰好一封。
  - 未移植：多租户、SLA 目标按渠道/分组、升级动作除升优先级外（如转派、自动回复）、SLA 日历（工作时间）；见后端契约 §7。
- Local implementation: `supabase/migrations/20261226100000_wo55_big17_sla.sql`（表、种子、priority 列、内部函数、7 个 RPC、巡查函数）、`scripts/test-sla-sql.mjs`（PGlite 回归，9 组全过）、`docs/wo55-big17-sla-contract.md`（后端契约）、`supabase/functions/sla-patrol/index.ts`（巡查 Edge Function）。

                    GNU AFFERO GENERAL PUBLIC LICENSE
                       Version 3, 19 November 2007

 Copyright (C) 2007 Free Software Foundation, Inc. <http://fsf.org/>
 Everyone is permitted to copy and distribute verbatim copies
 of this license document, but changing it is not allowed.

                            Preamble

  The GNU Affero General Public License is a free, copyleft license for
software and other kinds of works, specifically designed to ensure
cooperation with the community in the case of network server software.

  The licenses for most software and other practical works are designed
to take away your freedom to share and change the works.  By contrast,
our General Public Licenses are intended to guarantee your freedom to
share and change all versions of a program--to make sure it remains free
software for all its users.

  When we speak of free software, we are referring to freedom, not
price.  Our General Public Licenses are designed to make sure that you
have the freedom to distribute copies of free software (and charge for
them if you wish), that you receive source code or can get it if you
want it, that you can change the software or use pieces of it in new
free programs, and that you know you can do these things.

  Developers that use our General Public Licenses protect your rights
with two steps: (1) assert copyright on the software, and (2) offer
you this License which gives you legal permission to copy, distribute
and/or modify the software.

  A secondary benefit of defending all users' freedom is that
improvements made in alternate versions of the program, if they
receive widespread use, become available for other developers to
incorporate.  Many developers of free software are heartened and
encouraged by the resulting cooperation.  However, in the case of
software used on network servers, this result may fail to come about.
The GNU General Public License permits making a modified version and
letting the public access it on a server without ever releasing its
source code to the public.

  The GNU Affero General Public License is designed specifically to
ensure that, in such cases, the modified source code becomes available
to the community.  It requires the operator of a network server to
provide the source code of the modified version running there to the
users of that server.  Therefore, public use of a modified version, on
a publicly accessible server, gives the public access to the source
code of the modified version.

  An older license, called the Affero General Public License and
published by Affero, was designed to accomplish similar goals.  This is
a different license, not a version of the Affero GPL, but Affero has
released a new version of the Affero GPL which permits relicensing under
this license.

  The precise terms and conditions for copying, distribution and
modification follow.

                       TERMS AND CONDITIONS

  0. Definitions.

  "This License" refers to version 3 of the GNU Affero General Public License.

  "Copyright" also means copyright-like laws that apply to other kinds of
works, such as semiconductor masks.

  "The Program" refers to any copyrightable work licensed under this
License.  Each licensee is addressed as "you".  "Licensees" and
"recipients" may be individuals or organizations.

  To "modify" a work means to copy from or adapt all or part of the work
in a fashion requiring copyright permission, other than the making of an
exact copy.  The resulting work is called a "modified version" of the
earlier work or a work "based on" the earlier work.

  A "covered work" means either the unmodified Program or a work based
on the Program.

  To "propagate" a work means to do anything with it that, without
permission, would make you directly or secondarily liable for
infringement under applicable copyright law, except executing it on a
computer or modifying a private copy.  Propagation includes copying,
distribution (with or without modification), making available to the
public, and in some countries other activities as well.

  To "convey" a work means any kind of propagation that enables other
parties to make or receive copies.  Mere interaction with a user through
a computer network, with no transfer of a copy, is not conveying.

  An interactive user interface displays "Appropriate Legal Notices"
to the extent that it includes a convenient and prominently visible
feature that (1) displays an appropriate copyright notice, and (2)
tells the user that there is no warranty for the work (except to the
extent that warranties are provided), that licensees may convey the
work under this License, and how to view a copy of this License.  If
the interface presents a list of user commands or options, such as a
menu, a prominent item in the list meets this criterion.

  1. Source Code.

  The "source code" for a work means the preferred form of the work
for making modifications to it.  "Object code" means any non-source
form of a work.

  A "Standard Interface" means an interface that either is an official
standard defined by a recognized standards body, or, in the case of
interfaces specified for a particular programming language, one that
is widely used among developers working in that language.

  The "System Libraries" of an executable work include anything, other
than the work as a whole, that (a) is included in the normal form of
packaging a Major Component, but which is not part of that Major
Component, and (b) serves only to enable use of the work with that
Major Component, or to implement a Standard Interface for which an
implementation is available to the public in source code form.  A
"Major Component", in this context, means a major essential component
(kernel, window system, and so on) of the specific operating system
(if any) on which the executable work runs, or a compiler used to
produce the work, or an object code interpreter used to run it.

  The "Corresponding Source" for a work in object code form means all
the source code needed to generate, install, and (for an executable
work) run the object code and to modify the work, including scripts to
control those activities.  However, it does not include the work's
System Libraries, or general-purpose tools or generally available free
programs which are used unmodified in performing those activities but
which are not part of the work.  For example, Corresponding Source
includes interface definition files associated with source files for
the work, and the source code for shared libraries and dynamically
linked subprograms that the work is specifically designed to require,
such as by intimate data communication or control flow between those
subprograms and other parts of the work.

  The Corresponding Source need not include anything that users
can regenerate automatically from other parts of the Corresponding
Source.

  The Corresponding Source for a work in source code form is that
same work.

  2. Basic Permissions.

  All rights granted under this License are granted for the term of
copyright on the Program, and are irrevocable provided the stated
conditions are met.  This License explicitly affirms your unlimited
permission to run the unmodified Program.  The output from running a
covered work is covered by this License only if the output, given its
content, constitutes a covered work.  This License acknowledges your
rights of fair use or other equivalent, as provided by copyright law.

  You may make, run and propagate covered works that you do not
convey, without conditions so long as your license otherwise remains
in force.  You may convey covered works to others for the sole purpose
of having them make modifications exclusively for you, or provide you
with facilities for running those works, provided that you comply with
the terms of this License in conveying all material for which you do
not control copyright.  Those thus making or running the covered works
for you must do so exclusively on your behalf, under your direction
and control, on terms that prohibit them from making any copies of
your copyrighted material outside their relationship with you.

  Conveying under any other circumstances is permitted solely under
the conditions stated below.  Sublicensing is not allowed; section 10
makes it unnecessary.

  3. Protecting Users' Legal Rights From Anti-Circumvention Law.

  No covered work shall be deemed part of an effective technological
measure under any applicable law fulfilling obligations under article
11 of the WIPO copyright treaty adopted on 20 December 1996, or
similar laws prohibiting or restricting circumvention of such
measures.

  When you convey a covered work, you waive any legal power to forbid
circumvention of technological measures to the extent such circumvention
is effected by exercising rights under this License with respect to
the covered work, and you disclaim any intention to limit operation or
modification of the work as a means of enforcing, against the work's
users, your or third parties' legal rights to forbid circumvention of
technological measures.

  4. Conveying Verbatim Copies.

  You may convey verbatim copies of the Program's source code as you
receive it, in any medium, provided that you conspicuously and
appropriately publish on each copy an appropriate copyright notice;
keep intact all notices stating that this License and any
non-permissive terms added in accord with section 7 apply to the code;
keep intact all notices of the absence of any warranty; and give all
recipients a copy of this License along with the Program.

  You may charge any price or no price for each copy that you convey,
and you may offer support or warranty protection for a fee.

  5. Conveying Modified Source Versions.

  You may convey a work based on the Program, or the modifications to
produce it from the Program, in the form of source code under the
terms of section 4, provided that you also meet all of these conditions:

    a) The work must carry prominent notices stating that you modified
    it, and giving a relevant date.

    b) The work must carry prominent notices stating that it is
    released under this License and any conditions added under section
    7.  This requirement modifies the requirement in section 4 to
    "keep intact all notices".

    c) You must license the entire work, as a whole, under this
    License to anyone who comes into possession of a copy.  This
    License will therefore apply, along with any applicable section 7
    additional terms, to the whole of the work, and all its parts,
    regardless of how they are packaged.  This License gives no
    permission to license the work in any other way, but it does not
    invalidate such permission if you have separately received it.

    d) If the work has interactive user interfaces, each must display
    Appropriate Legal Notices; however, if the Program has interactive
    interfaces that do not display Appropriate Legal Notices, your
    work need not make them do so.

  A compilation of a covered work with other separate and independent
works, which are not by their nature extensions of the covered work,
and which are not combined with it such as to form a larger program,
in or on a volume of a storage or distribution medium, is called an
"aggregate" if the compilation and its resulting copyright are not
used to limit the access or legal rights of the compilation's users
beyond what the individual works permit.  Inclusion of a covered work
in an aggregate does not cause this License to apply to the other
parts of the aggregate.

  6. Conveying Non-Source Forms.

  You may convey a covered work in object code form under the terms
of sections 4 and 5, provided that you also convey the
machine-readable Corresponding Source under the terms of this License,
in one of these ways:

    a) Convey the object code in, or embodied in, a physical product
    (including a physical distribution medium), accompanied by the
    Corresponding Source fixed on a durable physical medium
    customarily used for software interchange.

    b) Convey the object code in, or embodied in, a physical product
    (including a physical distribution medium), accompanied by a
    written offer, valid for at least three years and valid for as
    long as you offer spare parts or customer support for that product
    model, to give anyone who possesses the object code either (1) a
    copy of the Corresponding Source for all the software in the
    product that is covered by this License, on a durable physical
    medium customarily used for software interchange, for a price no
    more than your reasonable cost of physically performing this
    conveying of source, or (2) access to copy the
    Corresponding Source from a network server at no charge.

    c) Convey individual copies of the object code with a copy of the
    written offer to provide the Corresponding Source.  This
    alternative is allowed only occasionally and noncommercially, and
    only if you received the object code with such an offer, in accord
    with subsection 6b.

    d) Convey the object code by offering access from a designated
    place (gratis or for a charge), and offer equivalent access to the
    Corresponding Source in the same way through the same place at no
    further charge.  You need not require recipients to copy the
    Corresponding Source along with the object code.  If the place to
    copy the object code is a network server, the Corresponding Source
    may be on a different server (operated by you or a third party)
    that supports equivalent copying facilities, provided you maintain
    clear directions next to the object code saying where to find the
    Corresponding Source.  Regardless of what server hosts the
    Corresponding Source, you remain obligated to ensure that it is
    available for as long as needed to satisfy these requirements.

    e) Convey the object code using peer-to-peer transmission, provided
    you inform other peers where the object code and Corresponding
    Source of the work are being offered to the general public at no
    charge under subsection 6d.

  A separable portion of the object code, whose source code is excluded
from the Corresponding Source as a System Library, need not be
included in conveying the object code work.

  A "User Product" is either (1) a "consumer product", which means any
tangible personal property which is normally used for personal, family,
or household purposes, or (2) anything designed or sold for incorporation
into a dwelling.  In determining whether a product is a consumer product,
doubtful cases shall be resolved in favor of coverage.  For a particular
product received by a particular user, "normally used" refers to a
typical or common use of that class of product, regardless of the status
of the particular user or of the way in which the particular user
actually uses, or expects or is expected to use, the product.  A product
is a consumer product regardless of whether the product has substantial
commercial, industrial or non-consumer uses, unless such uses represent
the only significant mode of use of the product.

  "Installation Information" for a User Product means any methods,
procedures, authorization keys, or other information required to install
and execute modified versions of a covered work in that User Product from
a modified version of its Corresponding Source.  The information must
suffice to ensure that the continued functioning of the modified object
code is in no case prevented or interfered with solely because
modification has been made.

  If you convey an object code work under this section in, or with, or
specifically for use in, a User Product, and the conveying occurs as
part of a transaction in which the right of possession and use of the
User Product is transferred to the recipient in perpetuity or for a
fixed term (regardless of how the transaction is characterized), the
Corresponding Source conveyed under this section must be accompanied
by the Installation Information.  But this requirement does not apply
if neither you nor any third party retains the ability to install
modified object code on the User Product (for example, the work has
been installed in ROM).

  The requirement to provide Installation Information does not include a
requirement to continue to provide support service, warranty, or updates
for a work that has been modified or installed by the recipient, or for
the User Product in which it has been modified or installed.  Access to a
network may be denied when the modification itself materially and
adversely affects the operation of the network or violates the rules and
protocols for communication across the network.

  Corresponding Source conveyed, and Installation Information provided,
in accord with this section must be in a format that is publicly
documented (and with an implementation available to the public in
source code form), and must require no special password or key for
unpacking, reading or copying.

  7. Additional Terms.

  "Additional permissions" are terms that supplement the terms of this
License by making exceptions from one or more of its conditions.
Additional permissions that are applicable to the entire Program shall
be treated as though they were included in this License, to the extent
that they are valid under applicable law.  If additional permissions
apply only to part of the Program, that part may be used separately
under those permissions, but the entire Program remains governed by
this License without regard to the additional permissions.

  When you convey a copy of a covered work, you may at your option
remove any additional permissions from that copy, or from any part of
it.  (Additional permissions may be written to require their own
removal in certain cases when you modify the work.)  You may place
additional permissions on material, added by you to a covered work,
for which you have or can give appropriate copyright permission.

  Notwithstanding any other provision of this License, for material you
add to a covered work, you may (if authorized by the copyright holders of
that material) supplement the terms of this License with terms:

    a) Disclaiming warranty or limiting liability differently from the
    terms of sections 15 and 16 of this License; or

    b) Requiring preservation of specified reasonable legal notices or
    author attributions in that material or in the Appropriate Legal
    Notices displayed by works containing it; or

    c) Prohibiting misrepresentation of the origin of that material, or
    requiring that modified versions of such material be marked in
    reasonable ways as different from the original version; or

    d) Limiting the use for publicity purposes of names of licensors or
    authors of the material; or

    e) Declining to grant rights under trademark law for use of some
    trade names, trademarks, or service marks; or

    f) Requiring indemnification of licensors and authors of that
    material by anyone who conveys the material (or modified versions of
    it) with contractual assumptions of liability to the recipient, for
    any liability that these contractual assumptions directly impose on
    those licensors and authors.

  All other non-permissive additional terms are considered "further
restrictions" within the meaning of section 10.  If the Program as you
received it, or any part of it, contains a notice stating that it is
governed by this License along with a term that is a further
restriction, you may remove that term.  If a license document contains
a further restriction but permits relicensing or conveying under this
License, you may add to a covered work material governed by the terms
of that license document, provided that the further restriction does
not survive such relicensing or conveying.

  If you add terms to a covered work in accord with this section, you
must place, in the relevant source files, a statement of the
additional terms that apply to those files, or a notice indicating
where to find the applicable terms.

  Additional terms, permissive or non-permissive, may be stated in the
form of a separately written license, or stated as exceptions;
the above requirements apply either way.

  8. Termination.

  You may not propagate or modify a covered work except as expressly
provided under this License.  Any attempt otherwise to propagate or
modify it is void, and will automatically terminate your rights under
this License (including any patent licenses granted under the third
paragraph of section 11).

  However, if you cease all violation of this License, then your
license from a particular copyright holder is reinstated (a)
provisionally, unless and until the copyright holder explicitly and
finally terminates your license, and (b) permanently, if the copyright
holder fails to notify you of the violation by some reasonable means
prior to 60 days after the cessation.

  Moreover, your license from a particular copyright holder is
reinstated permanently if the copyright holder notifies you of the
violation by some reasonable means, this is the first time you have
received notice of violation of this License (for any work) from that
copyright holder, and you cure the violation prior to 30 days after
your receipt of the notice.

  Termination of your rights under this section does not terminate the
licenses of parties who have received copies or rights from you under
this License.  If your rights have been terminated and not permanently
reinstated, you do not qualify to receive new licenses for the same
material under section 10.

  9. Acceptance Not Required for Having Copies.

  You are not required to accept this License in order to receive or
run a copy of the Program.  Ancillary propagation of a covered work
occurring solely as a consequence of using peer-to-peer transmission
to receive a copy likewise does not require acceptance.  However,
nothing other than this License grants you permission to propagate or
modify any covered work.  These actions infringe copyright if you do
not accept this License.  Therefore, by modifying or propagating a
covered work, you indicate your acceptance of this License to do so.

  10. Automatic Licensing of Downstream Recipients.

  Each time you convey a covered work, the recipient automatically
receives a license from the original licensors, to run, modify and
propagate that work, subject to this License.  You are not responsible
for enforcing compliance by third parties with this License.

  An "entity transaction" is a transaction transferring control of an
organization, or substantially all assets of one, or subdividing an
organization, or merging organizations.  If propagation of a covered
work results from an entity transaction, each party to that
transaction who receives a copy of the work also receives whatever
licenses to the work the party's predecessor in interest had or could
give under the previous paragraph, plus a right to possession of the
Corresponding Source of the work from the predecessor in interest, if
the predecessor has it or can get it with reasonable efforts.

  You may not impose any further restrictions on the exercise of the
rights granted or affirmed under this License.  For example, you may
not impose a license fee, royalty, or other charge for exercise of
rights granted under this License, and you may not initiate litigation
(including a cross-claim or counterclaim in a lawsuit) alleging that
any patent claim is infringed by making, using, selling, offering for
sale, or importing the Program or any portion of it.

  11. Patents.

  A "contributor" is a copyright holder who authorizes use under this
License of the Program or a work on which the Program is based.  The
work thus licensed is called the contributor's "contributor version".

  A contributor's "essential patent claims" are all patent claims
owned or controlled by the contributor, whether already acquired or
hereafter acquired, that would be infringed by some manner, permitted
by this License, of making, using, or selling its contributor version,
but do not include claims that would be infringed only as a
consequence of further modification of the contributor version.  For
purposes of this definition, "control" includes the right to grant
patent sublicenses in a manner consistent with the requirements of
this License.

  Each contributor grants you a non-exclusive, worldwide, royalty-free
patent license under the contributor's essential patent claims, to
make, use, sell, offer for sale, import and otherwise run, modify and
propagate the contents of its contributor version.

  In the following three paragraphs, a "patent license" is any express
agreement or commitment, however denominated, not to enforce a patent
(such as an express permission to practice a patent or covenant not to
sue for patent infringement).  To "grant" such a patent license to a
party means to make such an agreement or commitment not to enforce a
patent against the party.

  If you convey a covered work, knowingly relying on a patent license,
and the Corresponding Source of the work is not available for anyone
to copy, free of charge and under the terms of this License, through a
publicly available network server or other readily accessible means,
then you must either (1) cause the Corresponding Source to be so
available, or (2) arrange to deprive yourself of the benefit of the
patent license for this particular work, or (3) arrange, in a manner
consistent with the requirements of this License, to extend the patent
license to downstream recipients.  "Knowingly relying" means you have
actual knowledge that, but for the patent license, your conveying the
covered work in a country, or your recipient's use of the covered work
in a country, would infringe one or more identifiable patents in that
country that you have reason to believe are valid.

  If, pursuant to or in connection with a single transaction or
arrangement, you convey, or propagate by procuring conveyance of, a
covered work, and grant a patent license to some of the parties
receiving the covered work authorizing them to use, propagate, modify
or convey a specific copy of the covered work, then the patent license
you grant is automatically extended to all recipients of the covered
work and works based on it.

  A patent license is "discriminatory" if it does not include within
the scope of its coverage, prohibits the exercise of, or is
conditioned on the non-exercise of one or more of the rights that are
specifically granted under this License.  You may not convey a covered
work if you are a party to an arrangement with a third party that is
in the business of distributing software, under which you make payment
to the third party based on the extent of your activity of conveying
the work, and under which the third party grants, to any of the
parties who would receive the covered work from you, a discriminatory
patent license (a) in connection with copies of the covered work
conveyed by you (or copies made from those copies), or (b) primarily
for and in connection with specific products or compilations that
contain the covered work, unless you entered into that arrangement,
or that patent license was granted, prior to 28 March 2007.

  Nothing in this License shall be construed as excluding or limiting
any implied license or other defences to infringement that may
otherwise be available to you under applicable patent law.

  12. No Surrender of Others' Freedom.

  If conditions are imposed on you (whether by court order, agreement or
otherwise) that contradict the conditions of this License, they do not
excuse you from the conditions of this License.  If you cannot convey a
covered work so as to satisfy simultaneously your obligations under this
License and any other pertinent obligations, then as a consequence you may
not convey it at all.  For example, if you agree to terms that obligate you
to collect a royalty for further conveying from those to whom you convey
the Program, the only way you could satisfy both those terms and this
License would be to refrain entirely from conveying the Program.

  13. Remote Network Interaction; Use with the GNU General Public License.

  Notwithstanding any other provision of this License, if you modify the
Program, your modified version must prominently offer all users
interacting with it remotely through a computer network (if your version
supports such interaction) an opportunity to receive the Corresponding
Source of your version by providing access to the Corresponding Source
from a network server at no charge, through some standard or customary
means of facilitating copying of software.  This Corresponding Source
shall include the Corresponding Source for any work covered by version 3
of the GNU General Public License that is incorporated pursuant to the
following paragraph.

  Notwithstanding any other provision of this License, you have
permission to link or combine any covered work with a work licensed
under version 3 of the GNU General Public License into a single
combined work, and to convey the resulting work.  The terms of this
License will continue to apply to the part which is the covered work,
but the work with which it is combined will remain governed by version
3 of the GNU General Public License.

  14. Revised Versions of this License.

  The Free Software Foundation may publish revised and/or new versions of
the GNU Affero General Public License from time to time.  Such new versions
will be similar in spirit to the present version, but may differ in detail to
address new problems or concerns.

  Each version is given a distinguishing version number.  If the
Program specifies that a certain numbered version of the GNU Affero General
Public License "or any later version" applies to it, you have the
option of following the terms and conditions either of that numbered
version or of any later version published by the Free Software
Foundation.  If the Program does not specify a version number of the
GNU Affero General Public License, you may choose any version ever published
by the Free Software Foundation.

  If the Program specifies that a proxy can decide which future
versions of the GNU Affero General Public License can be used, that proxy's
public statement of acceptance of a version permanently authorizes you
to choose that version for the Program.

  Later license versions may give you additional or different
permissions.  However, no additional obligations are imposed on any
author or copyright holder as a result of your choosing to follow a
later version.

  15. Disclaimer of Warranty.

  THERE IS NO WARRANTY FOR THE PROGRAM, TO THE EXTENT PERMITTED BY
APPLICABLE LAW.  EXCEPT WHEN OTHERWISE STATED IN WRITING THE COPYRIGHT
HOLDERS AND/OR OTHER PARTIES PROVIDE THE PROGRAM "AS IS" WITHOUT WARRANTY
OF ANY KIND, EITHER EXPRESSED OR IMPLIED, INCLUDING, BUT NOT LIMITED TO,
THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR
PURPOSE.  THE ENTIRE RISK AS TO THE QUALITY AND PERFORMANCE OF THE PROGRAM
IS WITH YOU.  SHOULD THE PROGRAM PROVE DEFECTIVE, YOU ASSUME THE COST OF
ALL NECESSARY SERVICING, REPAIR OR CORRECTION.

  16. Limitation of Liability.

  IN NO EVENT UNLESS REQUIRED BY APPLICABLE LAW OR AGREED TO IN WRITING
WILL ANY COPYRIGHT HOLDER, OR ANY OTHER PARTY WHO MODIFIES AND/OR CONVEYS
THE PROGRAM AS PERMITTED ABOVE, BE LIABLE TO YOU FOR DAMAGES, INCLUDING ANY
GENERAL, SPECIAL, INCIDENTAL OR CONSEQUENTIAL DAMAGES ARISING OUT OF THE
USE OR INABILITY TO USE THE PROGRAM (INCLUDING BUT NOT LIMITED TO LOSS OF
DATA OR DATA BEING RENDERED INACCURATE OR LOSSES SUSTAINED BY YOU OR THIRD
PARTIES OR A FAILURE OF THE PROGRAM TO OPERATE WITH ANY OTHER PROGRAMS),
EVEN IF SUCH HOLDER OR OTHER PARTY HAS BEEN ADVISED OF THE POSSIBILITY OF
SUCH DAMAGES.

  17. Interpretation of Sections 15 and 16.

  If the disclaimer of warranty and limitation of liability provided
above cannot be given local legal effect according to their terms,
reviewing courts shall apply local law that most closely approximates
an absolute waiver of all civil liability in connection with the
Program, unless a warranty or assumption of liability accompanies a
copy of the Program in return for a fee.

                     END OF TERMS AND CONDITIONS

            How to Apply These Terms to Your New Programs

  If you develop a new program, and you want it to be of the greatest
possible use to the public, the best way to achieve this is to make it
free software which everyone can redistribute and change under these terms.

  To do so, attach the following notices to the program.  It is safest
to attach them to the start of each source file to most effectively
state the exclusion of warranty; and each file should have at least
the "copyright" line and a pointer to where the full notice is found.

    <one line to give the program's name and a brief idea of what it does.>
    Copyright (C) <year>  <name of author>

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published
    by the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <http://www.gnu.org/licenses/>.

Also add information on how to contact you by electronic and paper mail.

  If your software can interact with users remotely through a computer
network, you should also make sure that it provides a way for users to
get its source.  For example, if your program is a web application, its
interface could display a "Source" link that leads users to an archive
of the code.  There are many ways you could offer source, and different
solutions will be better for different programs; see section 13 for the
specific requirements.

  You should also get your employer (if you work as a programmer) or school,
if any, to sign a "copyright disclaimer" for the program, if necessary.
For more information on this, and how to apply and follow the GNU AGPL, see
<http://www.gnu.org/licenses/>.

## surveyjs/survey-library — 问卷调查填答（工单 #72，2027-01-01）

- Repository: https://github.com/surveyjs/survey-library
- Stars / license verified 2027-01-01 via GitHub: 4,960 stars, MIT License.
- 用法：npm 安装 `survey-react-ui@3.6.0`（自带 `survey-core@3.6.0`），不是把上游源码抄进仓库。本站问题 JSON 经 `src/lib/surveys.ts` 的 `toSurveyJsJson` 转 SurveyJS 模型 JSON 渲染填答（一题一页、跳转走 triggers、提交前预览已答的题）；答案经 `surveyJsDataToAnswers` 转回本站格式调 `submit_survey_response` 提交；结果公示仍用本站自写的聚合视图（SurveyJS Dashboard 是付费产品，没用；Survey Creator 也是付费的，没用，题目仍由管理员在后台建）。
- 本地改动：只改适配本站的部分——模型 JSON 由本站问题结构生成、界面语言设为简体中文、完成时在 `onCompleting` 里先补齐跳转跳过的题（后端要求全部题目必填）再提交；SurveyJS 自带主题样式原样用，没重写它的外观。
- License: MIT (full text below)

MIT License

Copyright (c) 2015 Devsoft Baltic OÜ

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

## 2027 跨年 — 8 个 GitHub 项目（原样照搬，public/new-year/，2026-12-31）

- 落地方式：8 个项目原样照搬进 `public/new-year/<序号>-<简称>/`，只改存放路径，倒计时目标时间与代码一字未改；总览页 `public/new-year/index.html` 是 03 号 wuenzo179-dev/nye-2027 的 `index.html` 原样复件（sha256 与上游一致，见下条），本站没有自写总览页——2026-12-31 用户指自写总览页丑、令直接抄代码后改成这样。总览页与 8 个效果页都是静态页，不经过 React 路由、登录与维护页拦截；网页版 only，软件版不上。8 个效果的入口：总览页即 03 号页；其余 7 个在 `public/new-year/01-liumingming/`、`02-shijin/`、`04-mashukui/`、`05-xy2027/`、`06-fireworks-wish/`、`07-magicnum/`、`08-morningstar/`。
- 逐项（核对时间 2026-12-31 17:08，克隆自各仓库 main 分支）：
  1. `01-liumingming/` — https://github.com/liumingming66/2027-new-year-effect — MIT（LICENSE 已随文件带入，Copyright (c) 2026 liumingming66）。抄入 `index.html`。原页面引用的 `Alan Walker-Faded.mp3` 原仓库里没有，未带入；另一处酷狗直链保留原样。
  2. `02-shijin/` — https://github.com/shijin-a/wish-newyear-2027 — **无 LICENSE 文件**（仓库根目录没有，按用户口径照抄并标明）。抄入 `index.html`。原页面引用的 `assets/audio/bgm.mp3` 原仓库里没有，未带入。
  3. `03-wuenzo/` — https://github.com/wuenzo179-dev/nye-2027 — **无 LICENSE 文件**。抄入已构建的 `index.html`（自含全部代码与 WebAudio 合成音效，不依赖音频文件）；`src/` 是同一份源码的未构建版，未带入；`og.png` 只在 og:image 里指向原作者的 GitHub Pages 地址，未带入。
  4. `04-mashukui/` — https://github.com/mashukui/happy-new-year-2027 — **无 LICENSE 文件**。抄入 `index.html`（WebAudio 合成音效，不依赖音频文件）；`docs/preview.jpg` 未带入。
  5. `05-xy2027/` — https://github.com/xiaoniu666-hui/xy2027 — **无 LICENSE 文件**。抄入 `index.html`（WebAudio 合成音效，不依赖音频文件）；同目录 3.5MB 歌曲 mp3 未带入（页面本身不引用它）。双人同步走公共 MQTT（`wss://broker.emqx.io:8084/mqtt`），原页面自带“仅供演示，请勿发送敏感信息”提示，总览页同样写明。
  6. `06-fireworks-wish/` — https://github.com/Yvsleyen00941/fireworks-wish — MIT（LICENSE 已随文件带入，Copyright (c) 2026 Yorben Vander Sleyen）。抄入 `index.html`、`fireworks.js`、`page.js`、`texts.js`、`ui.js`、`style.css`；`media/` 下的两张 webp 与 card.jpg 原页面未引用（只有一条注释提到 card.jpg 的占位），未带入。
  7. `07-magicnum/` — https://github.com/wangyiyong/NewYearMagicNum — **无 LICENSE 文件**。抄入 `NewYearMagicNum.html` 并改名为 `index.html`（仅改名，内容一字未改）。手势识别走 MediaPipe CDN，需要摄像头权限。
  8. `08-morningstar/` — https://github.com/Morningstar777-star/Happy-New-Year-2027 — MIT（LICENSE 已随文件带入，Copyright (c) 2026-2027 Yashraj Patil (Morningstar777-star)）。抄入 `index.html` 与 `favicon.svg`；`start.mp3` / `celebration.mp3`（共约 12MB）与 `docs/` 演示素材（约 13MB）未带入，打开后无声；其余 favicon png 未带入。
- 校验：抄入的 14 个代码文件与 3 份 LICENSE 文件经 sha256 核对，与上游克隆件字节一致。
- License: 3 个 MIT（见上），5 个无许可证文件（见上，不附上游许可全文）。
