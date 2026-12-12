import { useEffect } from 'react';

/**
 * 弹窗 / 抽屉打开时的滚动锁（全站共用）。
 *
 * 根因（2026-12-12 用户真机反馈：后台菜单栏、位置征集弹窗等打开后，
 * 后面页面还跟着滑）：
 * - 大多数弹窗根本没锁滚动；
 * - 少数锁了的（AdminWorkspace、OptionSheet、Chat 图片预览）只写
 *   `document.body.style.overflow = 'hidden'`，但 styles.css:4 规定了
 *   `html,body{overflow-x:hidden}`：html 的 overflow 非 visible 时，
 *   视口滚动改由 html 接管，body 的 overflow 再也锁不住纵向滚动
 *   （Playwright 实测：只锁 body 时 scrollY 300→600，照样能滚）。
 * 所以必须 html 与 body 一起锁。
 *
 * 引用计数：多个弹窗/抽屉叠加时（例如确认框盖在反馈弹窗上），
 * 只有最后一个关闭时才恢复，避免先关的那个把还在的弹窗的锁解掉。
 * 加锁只改 overflow / overscroll-behavior，不动 scrollTop，关闭后
 * 回到原来的滚动位置；同时把 overscroll-behavior 收到 none，拦住
 * 触屏下拉刷新与滚动链。
 */

export type ScrollLockDocument = {
  documentElement: { style: { overflow: string; overscrollBehavior: string } };
  body: { style: { overflow: string; overscrollBehavior: string } };
};

type SavedOverflow = {
  htmlOverflow: string;
  htmlOverscroll: string;
  bodyOverflow: string;
  bodyOverscroll: string;
};

let lockCount = 0;
let saved: SavedOverflow | null = null;

function resolveDocument(doc?: ScrollLockDocument | Document | null): ScrollLockDocument | null {
  if (doc) return doc as ScrollLockDocument;
  if (typeof document === 'undefined') return null;
  return document as unknown as ScrollLockDocument;
}

export function lockScroll(doc?: ScrollLockDocument | Document | null): void {
  const target = resolveDocument(doc);
  if (!target) return;
  if (lockCount === 0) {
    saved = {
      htmlOverflow: target.documentElement.style.overflow,
      htmlOverscroll: target.documentElement.style.overscrollBehavior,
      bodyOverflow: target.body.style.overflow,
      bodyOverscroll: target.body.style.overscrollBehavior,
    };
    target.documentElement.style.overflow = 'hidden';
    target.documentElement.style.overscrollBehavior = 'none';
    target.body.style.overflow = 'hidden';
    target.body.style.overscrollBehavior = 'none';
  }
  lockCount += 1;
}

export function unlockScroll(doc?: ScrollLockDocument | Document | null): void {
  const target = resolveDocument(doc);
  if (!target || lockCount === 0) return;
  lockCount -= 1;
  if (lockCount === 0 && saved) {
    target.documentElement.style.overflow = saved.htmlOverflow;
    target.documentElement.style.overscrollBehavior = saved.htmlOverscroll;
    target.body.style.overflow = saved.bodyOverflow;
    target.body.style.overscrollBehavior = saved.bodyOverscroll;
    saved = null;
  }
}

/** 弹窗/抽屉打开时传入 true；卸载或关闭时自动解锁。 */
export function useScrollLock(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    lockScroll();
    return () => { unlockScroll(); };
  }, [active]);
}
