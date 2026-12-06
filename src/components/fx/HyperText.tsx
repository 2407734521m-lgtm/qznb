import './fx2.css';
import { randomCharFor, useScrambleOnce } from './scramble';

/**
 * 乱码定格字（HyperText）：改编自 Magic UI HyperText（MIT），自研纯文本帧实现。
 * 全词先乱码滚动、再逐字定格，进视口播一次；幽灵层撑布局防抖动；
 * prefers-reduced-motion 直接显最终文本。许可口径见 THIRD_PARTY_NOTICES.md。
 */
export function hyperFrame(text: string, progress: number, rand: () => number = Math.random): string {
  if (progress >= 1) return text;
  const chars = Array.from(text);
  return chars.map((ch, i) => {
    const settleAt = chars.length === 0 ? 1 : 0.15 + ((i + 1) / chars.length) * 0.75;
    return progress >= settleAt ? ch : randomCharFor(ch, rand);
  }).join('');
}

export default function HyperText({ text, durationMs = 750, className }: {
  text: string;
  durationMs?: number;
  className?: string;
}) {
  const { ref, display } = useScrambleOnce<HTMLSpanElement>(text, hyperFrame, durationMs);
  return (
    <span ref={ref} className={['fx2-scramble', className].filter(Boolean).join(' ')} aria-label={text}>
      <span className="fx2-scramble-ghost" aria-hidden="true">{text}</span>
      <span className="fx2-scramble-live" aria-hidden="true">{display}</span>
    </span>
  );
}
