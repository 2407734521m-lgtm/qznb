import './fx4-number.css';
import { useEffect, useRef, type ComponentPropsWithoutRef } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  digitSlideDirection,
  normalizeCount,
  slidingDigitDurationMs,
  slidingDigitOffsetPct,
  splitDigits,
} from './fx4NumberHelpers';

/**
 * 滑动数字（367 SlidingNumber）：值变化时每一位旧字滑出、新字滑入，
 * 方向随增减（变大自下滚入、变小自上落下，倒计时递减即向下落）。
 * 首次挂载不播动画，只在数字真正变化时滑动；只动 transform / opacity。
 * prefers-reduced-motion 时收小行程并加快，不整卡静止。
 * 与 366 的区别：366 是入视逐位滚轮计数，这里是持续变化值的逐位切换。
 */

interface SlidingNumberProps extends ComponentPropsWithoutRef<'span'> {
  value: number;
  /** 最少位数（左补零），默认 0 不补，与原倒计时文本一致 */
  pad?: number;
}

export default function SlidingNumber({
  value,
  pad = 0,
  className,
  ...props
}: SlidingNumberProps) {
  const reduce = Boolean(useReducedMotion());
  const prevRef = useRef(value);
  const direction = digitSlideDirection(prevRef.current, value);

  useEffect(() => {
    prevRef.current = value;
  }, [value]);

  const digits = splitDigits(value, pad);
  const durationS = slidingDigitDurationMs(reduce) / 1000;
  const offsetPct = slidingDigitOffsetPct(reduce);
  // direction=1（变大）：新字自下方滚入、旧字向上滑出；-1 反之；0 不动。
  // 走 variants + custom：退场字也能拿到本次变化的方向，不吃上一帧的旧值。
  const glyphVariants = {
    enter: (dir: number) => ({ y: dir === 0 ? '0%' : `${dir * offsetPct}%`, opacity: 0 }),
    center: { y: '0%', opacity: 1 },
    exit: (dir: number) => ({ y: dir === 0 ? '0%' : `${-dir * offsetPct}%`, opacity: 0 }),
  };

  return (
    <span
      className={['fx4-sliding-number', className].filter(Boolean).join(' ')}
      {...props}
    >
      <span className="fx4-sr-only">{normalizeCount(value)}</span>
      <span aria-hidden="true">
        {digits.map((digit, i) => {
          const fromRight = digits.length - 1 - i;
          return (
            <span key={`digit-${fromRight}`} className="fx4-slidedigit">
              <AnimatePresence initial={false} custom={direction}>
                <motion.span
                  key={digit}
                  className="fx4-slidedigit-glyph"
                  custom={direction}
                  variants={glyphVariants}
                  initial="enter"
                  animate="center"
                  exit="exit"
                  transition={{ duration: durationS, ease: [0.22, 1, 0.36, 1] }}
                >
                  {digit}
                </motion.span>
              </AnimatePresence>
            </span>
          );
        })}
      </span>
    </span>
  );
}
