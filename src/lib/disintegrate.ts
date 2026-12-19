/**
 * Telegram 式删除粒子：Vanilla Disintegrate（dust 预设）+ SnapDOM。
 *
 * 三处落点共用同一入口：私信撤回（Chat.tsx）、我的动态删帖（MePosts.tsx）、
 * 我的收藏取消收藏（MeFavorites.tsx）。只换呈现，不改删除逻辑：
 * 动画播完前不真删数据，5 秒撤销窗口与确认流程原样保留。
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
 * WebGL2 上下文池上限 2 个。手机与桌面走同一份上游 dust 细尘，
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
 * 上游 dust 预设原文照抄（vanilla-disintegrate@1.6.1，MIT）：
 * node_modules/vanilla-disintegrate/dist/particles.js 的 particlePresets.dust，
 * 上游仓库：https://github.com/uvarov-frontend/vanilla-disintegrate
 * （src/presets.ts，dust 条目，17 个字段逐字一致）。
 *
 * 手机也不再覆盖：particleSize 按上游默认 'auto'（库内自适应取样），
 * renderQuality 不写、走库默认的资源受限 auto 档。之前手机分支把
 * particleSize 强行改成 6 + 收紧渲染预算，粒子变大变稀，蓝色气泡
 * 碎成大块蓝方块往上飘，就是录屏里那个效果。
 */
export const DUST_REMOVE: ParticleOptions = {
  particleSize: 'auto',
  alphaThreshold: 0,
  curve: 'settle',
  duration: 850,
  stagger: 130,
  horizontalDrift: 70,
  horizontalTravel: [40, 190],
  verticalTravel: [-210, -30],
  convergence: 0,
  swirl: 34,
  endScale: 0.55,
  rotation: [0, 0],
  release: 'left',
  releaseRandomness: 0.22,
  fadeStart: 0.3,
  waveTurns: 1,
  layoutRelease: 0.6,
};

/** dust 预设标称时长 850ms；任务要求 700–900ms，直接用预设值。 */
export const DISINTEGRATE_DURATION_MS = 850;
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
/** 上游 dust 原文建成的一次性 effect：所有指针共用，建一次、复用到底。 */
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
        sharedEffect = mod.createParticleEffect({ remove: DUST_REMOVE });
        sharedDisintegrator = new mod.default({
          preset: 'dust',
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
   * 库在动画开始时调用的提交回调（例如把条目从 React 列表里拿掉、
   * 弹出 5 秒撤销 toast）。调用方自己管数据：回调里只动界面，
   * 真删库仍走原有的撤销窗口到期提交。不传则元素原地不动，
   * 动画播完由调用方继续（私信撤回走这条：播完再调 RPC）。
   */
  onCommit?: () => void;
}

/**
 * 对 `element` 播一遍 dust 粒子，播完（或降级/失败/超时）后 resolve。
 * 任何情况下都不抛错、不卡住调用方；onCommit 至多调一次。
 */
export async function disintegrateElement(
  element: HTMLElement | null | undefined,
  options?: DisintegrateOptions,
): Promise<void> {
  const onCommit = options?.onCommit;
  let committed = false;
  const commitOnce = () => {
    if (committed) return;
    committed = true;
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
      // 手机与桌面同一份上游 dust 细尘，不再按指针粗细改参数。
      const operation = disintegrator.remove(element, {
        effect: sharedEffect,
        detach: commitOnce,
      });
      const timeout = new Promise<void>((resolve) => {
        setTimeout(resolve, FINISH_TIMEOUT_MS);
      });
      await Promise.race([operation.finished.then(() => undefined), timeout]);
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
