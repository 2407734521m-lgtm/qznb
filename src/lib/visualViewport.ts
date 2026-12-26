// 键盘弹起时把当前聚焦的输入框滚入可见区（P2-14）。
// Android 上 visualViewport.resize 在键盘弹出/收起时触发；scrollIntoView 会
// 沿途滚动所有可滚动祖先，登录浮层外层 + .login-wrap 双层容器都能滚到，
// 比只修某一层容器稳妥。只在有 visualViewport 的浏览器上监听，
// 不支持时静默不做（不改布局、不改滚动容器、不动登录逻辑）。
import { useEffect } from 'react';

/** 把 document.activeElement（聚焦中的输入框）滚入可见区；无聚焦元素或已是 body 时不做。 */
export function scrollActiveElementIntoView(doc: Document = document): void {
  const el = doc.activeElement as HTMLElement | null;
  if (!el || el === doc.body || el === doc.documentElement) return;
  if (typeof el.scrollIntoView !== 'function') return;
  try {
    el.scrollIntoView({ block: 'nearest', behavior: 'auto' });
  } catch {
    // 旧浏览器不支持 options 形式时忽略：键盘行为退回浏览器默认。
  }
}

/** 监听 visualViewport.resize，键盘弹起/收起时把聚焦元素滚入可见区。 */
export function useVisualViewportResizeScroll(): void {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv || typeof vv.addEventListener !== 'function') return;
    const onResize = () => { scrollActiveElementIntoView(); };
    vv.addEventListener('resize', onResize);
    return () => { vv.removeEventListener('resize', onResize); };
  }, []);
}
