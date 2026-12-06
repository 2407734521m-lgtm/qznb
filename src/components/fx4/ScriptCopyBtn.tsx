import './fx4-copy.css';
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { useReducedMotion } from 'framer-motion';
import { COPY_RESET_MS, copyMotion, nextCopyState } from './fx4HomeHelpers';
import type { CopyState } from './fx4HomeHelpers';

/**
 * ScriptCopyBtn 脚本复制钮（第四轮 343）：点按复制文案/链接，成功后图标变对勾、
 * 文案变「已复制」并回弹一下，2 秒后复位；失败显示「复制失败，再试一次」。
 * 实现思路来自 Cult UI 的 ScriptCopyBtn（MIT 思路），站内自研 CSS 重写，无新依赖。
 *
 * - 复制走 navigator.clipboard，旧环境回退临时 textarea + execCommand。
 * - 只动 transform/opacity；减动效只收小回弹幅度，反馈照常。
 * - 图标双层交叉淡化（复制图→对勾），文案切换以 key 重触发回弹动画。
 */
async function writeClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
    throw new Error('clipboard api unavailable');
  } catch {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);
      return ok;
    } catch {
      return false;
    }
  }
}

export default function ScriptCopyBtn({ getText, label = '复制本站链接', copiedLabel = '已复制', failedLabel = '复制失败，再试一次', className }: {
  /** 点按时取要复制的文本（惰性求值，保证链接为当前地址） */
  getText: () => string;
  label?: string;
  copiedLabel?: string;
  failedLabel?: string;
  className?: string;
}) {
  const reduce = useReducedMotion();
  const motion = copyMotion(Boolean(reduce));
  const [state, setState] = useState<CopyState>('idle');
  const resetTimerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (resetTimerRef.current !== null) window.clearTimeout(resetTimerRef.current);
  }, []);

  async function handleCopy() {
    const ok = await writeClipboard(getText());
    setState(current => nextCopyState(current, ok ? 'success' : 'fail'));
    if (resetTimerRef.current !== null) window.clearTimeout(resetTimerRef.current);
    resetTimerRef.current = window.setTimeout(() => {
      setState(current => nextCopyState(current, 'reset'));
      resetTimerRef.current = null;
    }, COPY_RESET_MS);
  }

  const shownLabel = state === 'copied' ? copiedLabel : state === 'failed' ? failedLabel : label;
  const vars = {
    '--fx4-copy-pop-ms': `${motion.popMs}ms`,
    '--fx4-copy-pop-scale': motion.popScale,
  } as CSSProperties;

  return (
    <button
      type="button"
      className={['fx4-copy-btn', state === 'copied' ? 'is-copied' : '', state === 'failed' ? 'is-failed' : '', className].filter(Boolean).join(' ')}
      style={vars}
      aria-live="polite"
      onClick={() => void handleCopy()}
    >
      <span className="fx4-copy-icon" aria-hidden="true">
        <span className="fx4-copy-icon-copy">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="9" y="9" width="11" height="11" rx="2.5" />
            <path d="M5 15V6a2 2 0 0 1 2-2h9" />
          </svg>
        </span>
        <span className="fx4-copy-icon-check">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="m4.5 12.5 5 5 10-11" />
          </svg>
        </span>
      </span>
      <span key={state} className="fx4-copy-label">{shownLabel}</span>
    </button>
  );
}
