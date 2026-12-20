/**
 * Telegram 式删除粒子：Vanilla Disintegrate（scatter 预设）+ SnapDOM。
 *
 * 三处落点共用同一入口：私信撤回（Chat.tsx）、我的动态删帖（MePosts.tsx）、
 * 我的收藏取消收藏（MeFavorites.tsx）。只换呈现；5 秒撤销窗口与确认流程
 * 原样保留。
 *
 * 时序（Telegram 做法，点删除消息立刻就没了，粒子只是遗影慢慢飞散）：
 * 点确认的瞬间就真删——调用方在点确认时立刻把行隐身、发出 RPC，
 * onCommit（detach）时把消息从列表拿掉；粒子用删除前抓的快照在原位
 * 飞散 1100ms。绝不先播动画、播完才删。
 * 删帖/取消收藏本来就是 detach 时提交；私信撤回以前是播完再调 RPC，
 * 现在同样在 onCommit 里真删。
 *
 * 注意（2026-12-20 云浏览器实测复查出的根因）：库的 detach 确实在
 * 动画开始时调，但“动画开始”本身在现抓快照之后——remove() 内部先
 * await preparation.take()（SnapDOM 现抓，实测约 1 秒）才到 commit/
 * detach。所以只靠 onCommit 不够：快照必须在菜单打开时预抓
 * （prepareDisintegrateFor），点确认时行还要先隐身兜底；否则点确认
 * 后约 1 秒内气泡像素纹丝不动，消息根本没“立刻消失”。
 * prepareDisintegrate() 只预下载 JS 分块，不抓快照，别再把它当预抓。
 *
 * 再注意（2026-12-20 第二轮复验根因）：预抓本身也靠不住——库的
 * prepare() 即使内部快照被静默取消（AbortError 直接吞掉）也会正常
 * resolve，resolve 不等于库里真有缓存。之前在 resolve 时记
 * preparedSnapshots 是假成功，还会拦住重试：等预抓 2 秒那组，预抓
 * 没跑完就被 take() 废掉再现抓一遍，等于抓了两次，detach 被拖到约
 * 2 秒，反而比不等预抓的快手速组更慢。所以现在只记“正在抓”
 * （preparingSnapshots），不记“已抓好”，去重交给库自己；行隐身后
 * 立即读 computed opacity 验证（见 Chat.tsx withdrawMessage），没隐
 * 掉就直接拿掉消息，不再把“立刻消失”押在预抓和 detach 上。
 *
 * 安全网（按优先级）：
 * 1. 元素不存在/不可见/已不在文档里 → 直接提交，不播动画。
 * 2. 用户要求减弱动效 → 直接提交，不播动画。
 * 3. WebGL2 不可用 → WAAPI 淡出 + 轻微上浮（只动 opacity/transform），再提交。
 * 4. 粒子库中途抛错/快照失败/分块加载失败 → 记 console.warn，走 300ms
 *    淡出兜底（用户能看到行在消失），提交仍执行，绝不无声 resolve、不卡住、不黑屏。
 * 5. 动画收尾超时（2.5s）→ 不再等它，先放行后续流程。
 *
 * 批量：同时跑的动画按 40ms 错开起播（9 条一起删也不一次全爆），
 * WebGL2 上下文池上限 2 个。手机与桌面走同一份上游 scatter 飞散，
 * 不再按指针粗细改粒子大小。无声音、无 Tailwind、无新增动画引擎。
 *
 * 体积：粒子库（vanilla-disintegrate + SnapDOM，约 428KB / gzip 146KB）
 * 用动态 import 懒加载，只在第一次点删时才下载，不进三个页面的首屏分块。
 */
import type Disintegrator from 'vanilla-disintegrate/snapdom';
import type {
  EffectDefinition,
  FallbackEffectDefinition,
  ParticleOptions,
} from 'vanilla-disintegrate/snapdom';

/**
 * 上游 scatter 预设原文照抄（vanilla-disintegrate@1.6.1，MIT）：
 * node_modules/vanilla-disintegrate/dist/chunks/presets-*.js 的
 * particlePresets.scatter，上游仓库：
 * https://github.com/uvarov-frontend/vanilla-disintegrate
 * （src/presets.ts，scatter 条目，17 个字段逐字一致）。
 * scatter：细碎片从左到右依次脱落、往上飘淡出，1100ms，最接近
 * Telegram 视频里那个删除效果；之前用的 dust 是上升尘。
 *
 * 手机也不再覆盖：particleSize 按上游默认 'auto'（库内自适应取样），
 * renderQuality 不写、走库默认的资源受限 auto 档。之前手机分支把
 * particleSize 强行改成 6 + 收紧渲染预算，粒子变大变稀，蓝色气泡
 * 碎成大块蓝方块往上飘，就是录屏里那个效果。
 */
export const SCATTER_REMOVE: ParticleOptions = {
  particleSize: 'auto',
  alphaThreshold: 0,
  curve: 'burst',
  duration: 1100,
  stagger: 70,
  horizontalDrift: 42,
  horizontalTravel: [-125, 125],
  verticalTravel: [-105, 36],
  convergence: 0,
  swirl: 8,
  endScale: 0.4,
  rotation: [0, 0],
  release: 'left',
  releaseRandomness: 0.22,
  fadeStart: 0.12,
  waveTurns: 1,
  layoutRelease: 0.6,
};

/** scatter 预设标称时长 1100ms，直接用预设值。 */
export const DISINTEGRATE_DURATION_MS = 1100;
/** 动画收尾的安全上限：超过它不再等粒子，直接放行。 */
const FINISH_TIMEOUT_MS = 2500;
/** 批量删除的起播错峰（ms / 条），9 条一起删最后一条晚 320ms。 */
const STAGGER_MS = 40;
const MAX_STAGGER_MS = 320;
/** 降级淡出时长（ms）：只动 opacity/transform。 */
const FALLBACK_FADE_MS = 300;

/** 库内降级：WebGL2 渲染器起不来时，淡出快照画布（不碰原元素）。 */
const fadeFallback: FallbackEffectDefinition = {
  remove: {
    needsSnapshot: true,
    animate: (ctx) => {
      const target = ctx.visual ?? ctx.element;
      return target.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: FALLBACK_FADE_MS,
        easing: 'ease-out',
        fill: 'forwards',
      });
    },
  },
  restore: {
    needsSnapshot: false,
    animate: (ctx) =>
      ctx.element.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 200,
        easing: 'ease-out',
        fill: 'forwards',
      }),
  },
};

type DisintegratorModule = typeof import('vanilla-disintegrate/snapdom');

let sharedDisintegrator: Disintegrator | null = null;
let sharedModule: DisintegratorModule | null = null;
/** 上游 scatter 原文建成的一次性 effect：所有指针共用，建一次、复用到底。 */
let sharedEffect: EffectDefinition | null = null;
let loadPromise: Promise<Disintegrator | null> | null = null;

/** 懒加载粒子库：失败返回 null，调用方走淡出降级；失败不缓存，下次可重试。 */
async function loadDisintegrator(): Promise<Disintegrator | null> {
  if (sharedDisintegrator) return sharedDisintegrator;
  if (!loadPromise) {
    loadPromise = import('vanilla-disintegrate/snapdom')
      .then((mod) => {
        mod.configureParticleContexts({ maxContexts: 2, maxIdleContexts: 1 });
        sharedModule = mod;
        sharedEffect = mod.createParticleEffect({ remove: SCATTER_REMOVE });
        sharedDisintegrator = new mod.default({
          preset: 'scatter',
          // 无声：不拉音频、不做音频预备。
          sound: false,
          // 列表合拢走调用方现有的 framer-motion layout 动画，库不再做 reflow。
          layout: false,
          // 不做后台快照预备：删除是低频操作，点删时现抓即可。
          preparation: false,
          fallback: fadeFallback,
        });
        return sharedDisintegrator;
      })
      .catch(() => {
        loadPromise = null;
        return null;
      });
  }
  return loadPromise;
}

/** 预热粒子分块：只下载，不播动画。长按打开消息菜单时调一次，
 * 这样点确认撤回时分块已在手里，detach（真删点）不用等下载，
 * 消息才能在点确认那一刻就消失。失败不抛错，下次点删再试。 */
export function prepareDisintegrate(): void {
  void loadDisintegrator().catch(() => undefined);
}

/** 正在预抓的元素（按抓取时的尺寸记）：同一元素同一尺寸、同一轮
 * 只抓一次，抓完就从这里删掉。这里只记“正在抓”，绝不记“已抓好”——
 * 库的 prepare() 即使内部快照被静默取消（AbortError 直接吞掉）也会
 * 正常 resolve，resolve 不等于库里真有缓存（2026-12-20 第二轮复验
 * 根因：记“已抓好”是假成功，还会拦住重试）。去重交给库自己
 * （库内 prepared.has 会挡重复排队）。 */
const preparingSnapshots = new WeakMap<HTMLElement, { width: number; height: number }>();

function snapshotSizeMatches(
  entry: { width: number; height: number } | undefined,
  rect: { width: number; height: number },
): boolean {
  return (
    entry !== undefined &&
    Math.abs(entry.width - rect.width) < 0.5 &&
    Math.abs(entry.height - rect.height) < 0.5
  );
}

/** 菜单打开时预抓该气泡的快照：调库的 prepare()，后台抓、不阻塞。
 * 点确认时 take() 命中缓存快照，detach 几毫秒内到，消息立刻消失。
 * 同一元素同一尺寸、正在抓时只调一次；抓完就删掉在抓标记，下次
 * 菜单打开再调也重新抓——不要记“已抓好”：库的 prepare() 即使内部
 * 快照被静默取消也会正常 resolve，resolve 不等于缓存真有快照
 * （2026-12-20 第二轮复验根因），记了就是假成功，还拦住重试。
 * 预抓失败不抛错：点删时现抓兜底，行隐身仍保证立刻消失。 */
export function prepareDisintegrateFor(element: HTMLElement | null | undefined): void {
  if (!element || !element.isConnected) return;
  const rect = element.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  const size = { width: rect.width, height: rect.height };
  if (snapshotSizeMatches(preparingSnapshots.get(element), rect)) return;
  preparingSnapshots.set(element, size);
  const requestedAt = performance.now();
  void loadDisintegrator()
    .then((disintegrator) => {
      if (!disintegrator) return undefined;
      return disintegrator.prepare([element]);
    })
    .then(() => {
      preparingSnapshots.delete(element);
      // 库不暴露“快照到底缓存了没有”，这里只能报耗时，不能报
      // cached=true：prepare() 即使内部被取消也会正常 resolve。
      console.info(`[disintegrate] prepare resolved in +${Math.round(performance.now() - requestedAt)}ms, cached=? (library does not expose cache state)`);
    })
    .catch(() => {
      preparingSnapshots.delete(element);
    });
}

/** 是否要求减弱动效：是则跳过粒子，直接提交。 */
export function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/** 真建一个 WebGL2 上下文试一次，拿不到就走淡出降级。 */
export function isWebGL2Available(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

/** 正在跑的动画条数：只用于批量错峰起播。 */
let activeAnimations = 0;

async function staggerStart(): Promise<void> {
  const slot = activeAnimations;
  activeAnimations += 1;
  if (slot === 0) return;
  const delay = Math.min(slot * STAGGER_MS, MAX_STAGGER_MS);
  await new Promise((resolve) => setTimeout(resolve, delay));
}

function releaseSlot(): void {
  activeAnimations = Math.max(0, activeAnimations - 1);
}

/** 降级淡出：只动 opacity/transform，播完恢复原样（调用方随后提交）。 */
async function fadeOut(element: HTMLElement): Promise<void> {
  try {
    const animation = element.animate(
      [
        { opacity: 1, transform: 'translateY(0) scale(1)' },
        { opacity: 0, transform: 'translateY(-4px) scale(0.985)' },
      ],
      { duration: FALLBACK_FADE_MS, easing: 'ease-out', fill: 'forwards' },
    );
    await animation.finished.catch(() => undefined);
    animation.cancel();
  } catch {
    // WAAPI 不可用也不卡住：直接放行。
  }
}

export interface DisintegrateOptions {
  /**
   * 库在动画开始时调用的提交回调：快照已抓完、元素正要从文档里
   * 拿掉的那一刻。调用方必须在这里立刻真删——把条目从 React 列表里
   * 拿掉并发出删除请求（私信撤回：调 delete_chat_message RPC）；
   * 随后播的粒子只是删除前快照的遗影。不传则元素原地不动，
   * 动画播完调用方要自己处理（旧的撤回流程就是这条，已废弃）。
   */
  onCommit?: () => void;
}

/**
 * 对 `element` 播一遍 scatter 粒子，播完（或降级/失败/超时）后 resolve。
 * onCommit 在动画开始（detach）时调，早于 resolve；任何情况下都不抛错、
 * 不卡住调用方；onCommit 至多调一次。
 */
export async function disintegrateElement(
  element: HTMLElement | null | undefined,
  options?: DisintegrateOptions,
): Promise<void> {
  const onCommit = options?.onCommit;
  // 复验时间线起点：点确认到 detach 的毫秒数以这里为准。
  const startedAt = performance.now();
  let committed = false;
  const commitOnce = (source: 'detach' | 'early' = 'early') => {
    if (committed) return;
    committed = true;
    if (source === 'detach') {
      // 可观测性：点确认到 detach（真删点）的毫秒数，复验以 console 为准。
      console.info(`[disintegrate] detach at +${Math.round(performance.now() - startedAt)}ms`);
    }
    try {
      onCommit?.();
    } catch {
      // 提交回调自己的错不扩散：动画流程已尽责。
    }
  };

  if (!element || !element.isConnected) {
    commitOnce();
    return;
  }
  const rect = element.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) {
    commitOnce();
    return;
  }
  if (prefersReducedMotion()) {
    commitOnce();
    return;
  }

  await staggerStart();
  try {
    if (!isWebGL2Available()) {
      await fadeOut(element);
      commitOnce();
      return;
    }
    try {
      const disintegrator = await loadDisintegrator();
      if (!disintegrator || !sharedModule || !sharedEffect) {
        // 分块加载失败：记一条可观测的警告，退回淡出，提交仍执行。
        console.warn('[disintegrate] particle chunk failed to load, falling back to fade');
        await fadeOut(element);
        commitOnce();
        return;
      }
      // 手机与桌面同一份上游 scatter 飞散，不再按指针粗细改参数。
      // 可观测性：粒子画布是否挂载、跑了多少帧（复验以 console 为准，
      // 像素统计作交叉核对）。rAF 不可用时只记帧数 0，不卡住。
      const canvasesBefore = document.querySelectorAll('canvas').length;
      let effectFrames = 0;
      let effectDone = false;
      const countFrame = () => {
        effectFrames += 1;
        if (!effectDone) requestAnimationFrame(countFrame);
      };
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(countFrame);
      const operation = disintegrator.remove(element, {
        effect: sharedEffect,
        detach: () => commitOnce('detach'),
      });
      const timeout = new Promise<void>((resolve) => {
        setTimeout(resolve, FINISH_TIMEOUT_MS);
      });
      await Promise.race([operation.finished.then(() => undefined), timeout]);
      effectDone = true;
      console.info(
        `[disintegrate] particle effect finished, canvas mounted=${document.querySelectorAll('canvas').length > canvasesBefore}, frames=${effectFrames}`,
      );
    } catch (error) {
      // 库抛错（快照失败、上下文丢失等）：先记一条可观测的警告，再走
      // 300ms 淡出兜底——用户能看到行在消失，提交仍执行，绝不无声 resolve。
      console.warn('[disintegrate] particle failed, falling back to fade', error);
      await fadeOut(element);
      commitOnce();
    }
  } finally {
    releaseSlot();
  }
}
