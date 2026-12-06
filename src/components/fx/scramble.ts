import { useEffect, useRef, useState } from 'react';

/**
 * 文字扰动入场共享逻辑（解密显字 / 乱码定格共用）：进视口播一次，
 * prefers-reduced-motion 时直接显示最终文本；rAF 驱动、卸载清理。
 * 改编自 React Bits DecryptedText / Magic UI HyperText 的思路，自研实现。
 */
const LATIN_POOL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789#%&@$*+=<>';
const CJK_POOL = '青春班级记忆时光故事心意梦想星光晚霞操场教室同桌朋友未来';

export function randomCharFor(ch: string, rand: () => number = Math.random): string {
  if (/\s/.test(ch)) return ch;
  const pool = ch.codePointAt(0)! > 0x2e7f ? CJK_POOL : LATIN_POOL;
  return pool[Math.min(pool.length - 1, Math.floor(rand() * pool.length))];
}

export type ScrambleFrame = (text: string, progress: number, rand?: () => number) => string;

export function useScrambleOnce<T extends HTMLElement>(text: string, frame: ScrambleFrame, durationMs: number) {
  const ref = useRef<T | null>(null);
  const [display, setDisplay] = useState(() => frame(text, 0));

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setDisplay(text);
      return;
    }
    let raf = 0;
    let started = false;
    const run = () => {
      if (started) return;
      started = true;
      const start = performance.now();
      const tick = (t: number) => {
        const progress = Math.min(1, (t - start) / durationMs);
        setDisplay(frame(text, progress));
        if (progress < 1) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    };
    let observer: IntersectionObserver | undefined;
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(([entry]) => {
        if (entry?.isIntersecting) {
          observer?.disconnect();
          run();
        }
      }, { threshold: 0.2 });
      observer.observe(el);
    } else {
      run();
    }
    return () => {
      observer?.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [text, frame, durationMs]);

  return { ref, display };
}
