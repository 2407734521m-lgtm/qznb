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
  - 只取 `TabBar` 这一个组件做 Dock 透镜选页（按住透镜升起、拖动跟随、松手落最近栏切页），不引整库其他组件；接进 `src/components/FloatingDock.tsx`，非编辑态 + 非 reduced-motion 时渲染，编辑态与 reduced-motion 仍走原有普通按钮（抖动换位 / 静态点按）。
  - 强制浅色：`data-theme="light"` + 覆盖 `--lg-tab-selection`（选中底片对回本站 `rgba(38,59,79,.10)`）、`--lg-fill`（选中字色对回 `#263b4f`）；尺寸贴合现有 360×56 Dock 壳（`--lg-tab-width: 80px`、`--lg-tab-height: 48px`、`--lg-tab-inset: 4px`）。
  - 透镜层自己的 backdrop blur 关掉（`--lg-blur: 0`，玻璃底改透明）：Dock 本身已是 `.fx-glass`（带 blur），再套一层即嵌套 backdrop-blur（禁）；磨砂由本站玻璃层提供，透镜折射仍走 glisse 自己的折射层。
  - `src/App.tsx` 的长按/右键/预热三处选择器同时认 `.qz-floating-dock-tab` 与 glisse 的 `.lg-tab`；预热按 `aria-label` 找不到时按栏位文字兜底（glisse 栏位不写 aria-label）。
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

## uibrik — Jiggle Grid（Dock 抖动换位）

- Repository: https://github.com/Malay146/uibrik
- Component: `components/jiggle-grid/jiggle-grid.tsx`（Jiggle Grid）
- Local adaptations:
  - 只取“抖动换位”这个交互思路（进编辑模式 → 图标摇晃 → 拖一个、其余弹簧让位 → 松手换位、顺序立即存下），按本站重写进 `src/components/dg/dockJiggle.ts` + `src/components/FloatingDock.tsx` + `src/App.tsx`；不拷整文件，不用它的网格布局（Dock 是 4 栏横排）、不要删除功能、不引 Tailwind、不引 Motion 包（换位弹簧走本站已有的 framer-motion Reorder，抖动走纯 CSS 关键帧）。
  - 顺序只存本机 localStorage（`qz-dock-order-v1`），不走账号；面板顺序不动；选中态跟 tab id 走。
- License: MIT

MIT License

Copyright (c) 2026 uibrik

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

## domvybe — liquid dock（Dock 抖动拖拽按压判定）

- Repository: https://github.com/UlviShabanbayli/domvybe-liquid-dock
- Tutorial: https://domvybe.com/library/liquid-dock/
- Component: `js/dock.js`（drag to reorder 一节）+ `index.html`
- License verified 2026-12-13 via the GitHub page: MIT License (MIT); README 亦称 MIT。
- Local adaptations:
  - 只取“拖拽按压判定与落点”思路（鼠标移 6px 起拖；手指按住不动 320ms 起拖，320ms 前横移超 8px 取消拖；图标抬出玻璃层、按静止位置算落点、松手回弹），按本站重写进 `src/components/dg/dockJiggle.ts`（常量与 `dropIndexForX` / `clampDragCenterX` 纯函数）+ `src/components/FloatingDock.tsx`（手动指针拖拽，motion value 跟随、弹簧让位、落位才提交一次顺序）；不拷整文件，不搬它的玻璃、不搬 shader、不引新依赖、不搬 Tailwind；不要它的网格布局（Dock 是 4 栏横排）、不要删除功能。
  - 顺序只存本机 localStorage（`qz-dock-order-v1`），不走账号；framer-motion Reorder 已撤掉（触屏上换位要速度非零才触发、拖到一半停住松手会弹回原位）。
- License: MIT

MIT License

Copyright (c) UlviShabanbayli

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
