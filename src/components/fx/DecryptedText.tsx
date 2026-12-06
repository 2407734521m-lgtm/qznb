import './fx2.css';
import { randomCharFor, useScrambleOnce } from './scramble';

/**
 * 解密显字（DecryptedText）：改编自 React Bits DecryptedText（MIT + Commons Clause，
 * 可用在产品里、不可转售组件本身），自研纯文本帧实现，零新依赖。
 * 字符自左向右逐个定格，进视口播一次；幽灵层撑布局防抖动；
 * prefers-reduced-motion 直接显最终文本。许可口径见 THIRD_PARTY_NOTICES.md。
 */
export function decryptFrame(text: string, progress: number, rand: () => number = Math.random): string {
  if (progress >= 1) return text;
  const chars = Array.from(text);
  const revealed = Math.floor(Math.max(0, progress) * chars.length);
  return chars.map((ch, i) => (i < revealed ? ch : randomCharFor(ch, rand))).join('');
}

export default function DecryptedText({ text, durationMs = 900, className }: {
  text: string;
  durationMs?: number;
  className?: string;
}) {
  const { ref, display } = useScrambleOnce<HTMLSpanElement>(text, decryptFrame, durationMs);
  return (
    <span ref={ref} className={['fx2-scramble', className].filter(Boolean).join(' ')} aria-label={text}>
      <span className="fx2-scramble-ghost" aria-hidden="true">{text}</span>
      <span className="fx2-scramble-live" aria-hidden="true">{display}</span>
    </span>
  );
}
