import { useEffect, useRef, useState, type RefObject } from 'react';
import { resolveNavCompact } from './fx4NavHelpers';

/**
 * 359 ResizableNavbar：监听滚动，超过阈值把吸顶条切到收缩态，滚回顶部恢复。
 * - rAF 节流：滚动事件只排一帧，帧内读一次 scrollY；
 * - 只在状态跨阈值时 setState（迟滞状态机在 fx4NavHelpers，引用比对兜底）；
 * - scrollContainerRef 传了就读容器 scrollTop，否则读窗口 scrollY。
 *   监听挂在 window 捕获阶段：容器滚动不冒泡，但捕获能收到，容器晚挂载也不漏。
 */
export function useResizableNav(scrollContainerRef?: RefObject<HTMLElement | null>): boolean {
  const [compact, setCompact] = useState(false);
  const compactRef = useRef(false);

  useEffect(() => {
    let raf = 0;
    const read = () => {
      raf = 0;
      const container = scrollContainerRef?.current;
      const y = container ? container.scrollTop : window.scrollY;
      const next = resolveNavCompact(y, compactRef.current);
      if (next !== compactRef.current) {
        compactRef.current = next;
        setCompact(next);
      }
    };
    const schedule = () => {
      if (!raf) raf = window.requestAnimationFrame(read);
    };
    schedule();
    window.addEventListener('scroll', schedule, { passive: true, capture: true });
    window.addEventListener('resize', schedule);
    return () => {
      window.removeEventListener('scroll', schedule, { capture: true });
      window.removeEventListener('resize', schedule);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [scrollContainerRef]);

  return compact;
}
