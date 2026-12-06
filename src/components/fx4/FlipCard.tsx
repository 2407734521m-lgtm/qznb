import './fx4.css';
import { useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { useReducedMotion } from 'framer-motion';
import {
  flipDurationMs,
  flipFaceAriaHidden,
  flipHintLabel,
  flipRotateYDeg,
  type FlipBackSource,
} from './fx4CardHelpers';

/**
 * FlipCard 翻卡（第四轮 270）：资料卡改为可翻面卡——正面资料行、背面个性签名/座右铭大字，
 * 点按（或回车/空格）3D rotateY 翻面。翻面只动 transform；减弱动效只加快时长，仍完整翻面。
 * 正面 children 与背面文案都由页面用已加载资料传入，数据零改动；
 * 头像 MorphingDialog（130）不在本卡内，不受影响。
 */
export default function FlipCard({
  front,
  backText,
  backSource,
  backName,
  backDecor,
}: {
  front: ReactNode;
  backText: string;
  backSource: FlipBackSource;
  backName: string;
  /** fx4 批次5（211）：背面装饰层渲染口，入参为当前是否背面朝上；翻面逻辑不变 */
  backDecor?: (flipped: boolean) => ReactNode;
}) {
  const reduce = useReducedMotion();
  const [flipped, setFlipped] = useState(false);

  function toggle() {
    setFlipped(cur => !cur);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      toggle();
    }
  }

  return (
    <div
      className="fx4-flip"
      role="button"
      tabIndex={0}
      aria-pressed={flipped}
      aria-label={flipped ? '资料卡背面，点按翻回资料' : '资料卡正面，点按翻面查看签名'}
      onClick={toggle}
      onKeyDown={onKeyDown}
    >
      <div
        className="fx4-flip-inner"
        style={{
          transform: `rotateY(${flipRotateYDeg(flipped)}deg)`,
          transitionDuration: `${flipDurationMs(Boolean(reduce))}ms`,
        }}
      >
        <div className="fx4-flip-face fx4-flip-front" aria-hidden={flipFaceAriaHidden(flipped, 'front')}>
          {front}
          <div className="fx4-flip-hint">{flipHintLabel(false, backSource)}</div>
        </div>
        <div className="fx4-flip-face fx4-flip-back" aria-hidden={flipFaceAriaHidden(flipped, 'back')}>
          {backDecor?.(flipped)}
          <div className="fx4-flip-back-mark" aria-hidden="true">✦</div>
          <div className="fx4-flip-back-text">{backText}</div>
          <div className="fx4-flip-back-name">— {backName}</div>
          <div className="fx4-flip-hint">{flipHintLabel(true, backSource)}</div>
        </div>
      </div>
    </div>
  );
}
