import './fx4-reveal.css';
import { useEffect, useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import { useReducedMotion } from 'framer-motion';
import {
  revealAriaLabel,
  revealCharDelayMs,
  revealCharMotion,
  revealContainerBlurPx,
  revealToggleHint,
  revealTotalMs,
  splitRevealChars,
} from './fx4RevealHelpers';

/**
 * TextRevealCard 显字卡（第四轮 263）：表白卡正文默认以模糊遮罩呈现，
 * 点按（或键盘回车/空格）后逐字显现全文，再点反向逐字收回。
 * 显字只是呈现层趣味：按钮 aria-label 始终包含全文，读屏可达；
 * 视觉逐字层 aria-hidden，避免读屏逐字拼读。表白发送/列表逻辑零改动。
 * 动画只动 transform / opacity / filter（容器单层 filter 去模糊 + 单字 stagger）；
 * reduced-motion 时模糊更浅、节奏更快，但仍逐字显现，不整卡静止。
 */
export default function TextRevealCard({
  text,
  initialRevealed = false,
  style,
}: {
  text: string;
  /** 深链定位到本卡时直接显字（通知跳转进来不用再点一次） */
  initialRevealed?: boolean;
  style?: CSSProperties;
}) {
  const reduce = useReducedMotion() ?? false;
  const [revealed, setRevealed] = useState(initialRevealed);

  // 深链聚焦在本卡时自动显字；用户之后仍可点按收回（只在聚焦变为 true 时触发一次）。
  useEffect(() => {
    if (initialRevealed) setRevealed(true);
  }, [initialRevealed]);

  const chars = useMemo(() => splitRevealChars(text), [text]);
  const motionParams = revealCharMotion(reduce);
  const totalMs = revealTotalMs(chars.length, reduce);
  const blurPx = revealContainerBlurPx(revealed, reduce);

  if (!text.trim()) {
    return <span style={style}>{text}</span>;
  }

  return (
    <button
      type="button"
      className="fx4-reveal"
      style={style}
      aria-expanded={revealed}
      aria-label={revealAriaLabel(text, revealed)}
      onClick={() => setRevealed(cur => !cur)}
    >
      <span
        className="fx4-reveal-text"
        aria-hidden="true"
        style={{
          filter: `blur(${blurPx}px)`,
          transitionDuration: `${totalMs + motionParams.charDurationMs}ms`,
        }}
      >
        {chars.map((ch, i) => (
          <span
            key={i}
            className="fx4-reveal-char"
            style={{
              opacity: revealed ? 1 : motionParams.opacityFrom,
              transform: revealed ? 'translateY(0)' : `translateY(${motionParams.yFromPx}px)`,
              transitionDuration: `${motionParams.charDurationMs}ms`,
              transitionDelay: `${revealCharDelayMs(i, chars.length, reduce, revealed)}ms`,
            }}
          >
            {ch}
          </span>
        ))}
      </span>
      <span className="fx4-reveal-hint" aria-hidden="true">
        {revealToggleHint(revealed)}
      </span>
    </button>
  );
}
