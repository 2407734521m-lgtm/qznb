import { useEffect, useRef, useState } from 'react';
import { ensureFxScrollPause } from '../fx/scrollPause';

/**
 * fx4 离屏暂停底座：元素在视口内且页面可见时 inView 为 true，
 * 离屏 / 切后台自动 false，供持续型动画（浮动、铃铛微摆）暂停。
 * 与 fx PulsatingButton 同口径：IntersectionObserver + visibilitychange，
 * 并复用 fx 的滚动暂停（.fx-scrolling）。once=true 时入视一次后保持 true。
 */
export function useFx4InView<T extends HTMLElement>(options?: { once?: boolean; rootMargin?: string }) {
  const once = options?.once ?? false;
  const rootMargin = options?.rootMargin ?? '80px';
  const ref = useRef<T | null>(null);
  const [inView, setInView] = useState(false);

  useEffect(() => {
    ensureFxScrollPause();
    const element = ref.current;
    if (!element) return undefined;
    if (typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return undefined;
    }
    let intersecting = false;
    const sync = () => setInView(intersecting && !document.hidden);
    const observer = new IntersectionObserver(([entry]) => {
      intersecting = Boolean(entry?.isIntersecting);
      sync();
      if (intersecting && once) observer.disconnect();
    }, { rootMargin });
    observer.observe(element);
    document.addEventListener('visibilitychange', sync);
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', sync);
    };
  }, [once, rootMargin]);

  return { ref, inView };
}
