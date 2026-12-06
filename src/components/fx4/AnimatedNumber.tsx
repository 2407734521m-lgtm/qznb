import './fx4-number.css';
import { useEffect, useState, type ComponentPropsWithoutRef } from 'react';
import { useReducedMotion } from 'framer-motion';
import { useFx4InView } from './useFx4InView';
import {
  animatedNumberLabel,
  digitWheelDelayMs,
  digitWheelDurationMs,
  digitWheelOffsetEm,
  groupedTokens,
} from './fx4NumberHelpers';

/**
 * 动画数字（366 AnimatedNumber）：每一位是独立滚轮（0-9 纵列），
 * 进视口触发一次、逐位错峰滚动到目标位；离屏不重播，值后续变化时滚轮平滑续滚。
 * 与 11 NumberTicker（弹簧插值整值）/ 110 CountUp（缓动插值整值）不同：
 * 这里是逐位滚轮位移，只动 transform；千分位分隔符静态呈现。
 * prefers-reduced-motion 时只加快滚动与收小错峰，不整卡静止。
 * 数据逻辑零改动：value 由调用方按原口径传入。
 */

const WHEEL_DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

function DigitWheel({ digit, started, delayMs, durationMs }: {
  digit: number;
  started: boolean;
  delayMs: number;
  durationMs: number;
}) {
  const [shown, setShown] = useState(0);

  // 入视（或数字变化）后下一帧把滚轮滚到目标位，transition 负责滚动过程。
  useEffect(() => {
    if (!started) return undefined;
    const raf = window.requestAnimationFrame(() => setShown(digit));
    return () => window.cancelAnimationFrame(raf);
  }, [started, digit]);

  return (
    <span className="fx4-digitwheel">
      <span
        className="fx4-digitwheel-strip"
        style={{
          transform: `translateY(${digitWheelOffsetEm(shown)}em)`,
          transitionDuration: `${durationMs}ms`,
          transitionDelay: `${delayMs}ms`,
        }}
      >
        {WHEEL_DIGITS.map(d => (
          <span key={d} className="fx4-digitwheel-digit">{d}</span>
        ))}
      </span>
    </span>
  );
}

interface AnimatedNumberProps extends ComponentPropsWithoutRef<'span'> {
  value: number;
  prefix?: string;
  suffix?: string;
}

export default function AnimatedNumber({
  value,
  prefix = '',
  suffix = '',
  className,
  ...props
}: AnimatedNumberProps) {
  const reduce = Boolean(useReducedMotion());
  const { ref, inView } = useFx4InView<HTMLSpanElement>({ once: true });
  const tokens = groupedTokens(value);
  const durationMs = digitWheelDurationMs(reduce);
  // 滚轮按「从右数第几位」取 key：位数增减时个位滚轮身份不变、平滑续滚。
  const digitTotal = tokens.filter(t => t.type === 'digit').length;
  let digitSeen = 0;

  return (
    <span
      ref={ref}
      className={['fx4-animated-number', className].filter(Boolean).join(' ')}
      {...props}
    >
      <span className="fx4-sr-only">{animatedNumberLabel(value, prefix, suffix)}</span>
      <span aria-hidden="true">
        {prefix}
        {tokens.map((token, i) => {
          if (token.type === 'sep') {
            return <span key={`sep-${i}`} className="fx4-animated-number-sep">{token.char}</span>;
          }
          const fromRight = digitTotal - 1 - digitSeen;
          const fromLeft = digitSeen;
          digitSeen += 1;
          return (
            <DigitWheel
              key={`digit-${fromRight}`}
              digit={token.digit}
              started={inView}
              delayMs={digitWheelDelayMs(fromLeft, reduce)}
              durationMs={durationMs}
            />
          );
        })}
        {suffix}
      </span>
    </span>
  );
}
