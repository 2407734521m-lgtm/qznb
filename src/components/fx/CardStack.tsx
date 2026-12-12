// 横向滑动卡堆：自研实现，仅借思路，不复制上游代码。
// 思路来源（效果库 skill 已核实目录，React Bits 55 BounceCards / 56 Stack）：
// - React Bits Stack 叠卡抽换 / BounceCards 弹跳卡堆
//   https://github.com/DavidHDev/react-bits
// - ayushmxxn/serenity-ui 的 Swipe Card 手势卡堆
//   https://github.com/ayushmxxn/serenity-ui
// - Appllama/animated-card-stack 的玻璃洗牌卡堆思路
//   https://github.com/Appllama/animated-card-stack
// 借用的只是“层叠错位 + 拖动切卡 + 弹簧回正/吸附”的交互形态：
// 顶卡可横向拖动，松手按位移/速度切到下一张或弹回；后面的卡片
// 依次错位、缩小、露出边缘；点按仍进详情，拖过阈值才算滑动。
// 动画只动 transform/opacity，无持续动画，离屏无消耗；
// reduced-motion 时用短 tween 代替弹簧，保留切换反馈。
import { useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import type { Transition } from 'framer-motion';

export type CardStackItem = {
  key: string;
  className?: string;
  content: React.ReactNode;
};

const DRAG_THRESHOLD_PX = 72;
const FLING_VELOCITY = 550;

export default function CardStack({ label, items }: { label: string; items: CardStackItem[] }) {
  const reduce = useReducedMotion();
  const [active, setActive] = useState(0);
  const downPos = useRef<{ x: number; y: number } | null>(null);
  const dragged = useRef(false);
  const count = items.length;
  const safeCount = Math.max(count, 1);
  const transition: Transition = reduce
    ? { duration: 0.15 }
    : { type: 'spring', stiffness: 300, damping: 30, mass: 0.8 };

  const goTo = (index: number) => {
    if (count === 0) return;
    setActive(((index % count) + count) % count);
  };
  const goNext = () => goTo(active + 1);
  const goPrev = () => goTo(active - 1);

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      goNext();
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      goPrev();
    }
  };

  // 拖动与点按区分：指针按下记起点，移动超过 10px 即视为滑动，
  // 捕获阶段拦下随后触发的 click，避免拖完误跳转；下一次按下复位。
  const handlePointerDown = (event: React.PointerEvent) => {
    dragged.current = false;
    downPos.current = { x: event.clientX, y: event.clientY };
  };
  const handlePointerMove = (event: React.PointerEvent) => {
    const start = downPos.current;
    if (!start) return;
    if (Math.abs(event.clientX - start.x) > 10 || Math.abs(event.clientY - start.y) > 10) {
      dragged.current = true;
    }
  };
  const handleClickCapture = (event: React.MouseEvent) => {
    if (dragged.current) {
      event.preventDefault();
      event.stopPropagation();
      dragged.current = false;
    }
  };

  return (
    <motion.div
      className="discover-stack-wrap"
      initial={reduce ? false : { opacity: 0, y: 12 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.2 }}
      transition={reduce ? { duration: 0.01 } : { duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
    >
      <div
        className="discover-stack"
        role="group"
        tabIndex={0}
        aria-label={`${label}卡片堆，左右滑动或用方向键切换`}
        onKeyDown={handleKeyDown}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onClickCapture={handleClickCapture}
      >
        {items.map((item, index) => {
          const rel = count === 0 ? 0 : (index - active + count) % count;
          const isFront = rel === 0;
          return (
            <motion.article
              key={item.key}
              className={`discover-card discover-stack-card${isFront ? ' is-front' : ''}${item.className ? ` ${item.className}` : ''}`}
              style={{ touchAction: 'pan-y' }}
              animate={{
                x: rel * 18,
                y: rel * 10,
                scale: 1 - rel * 0.05,
                rotate: rel * 1.5,
                opacity: rel === 0 ? 1 : 0.94,
                zIndex: safeCount - rel,
              }}
              transition={transition}
              drag={isFront ? 'x' : false}
              // 约束放宽到 ±320：顶卡在约束内 1:1 跟手，onDragEnd 才能拿到
              // 真实的指针位移；约束为 0 时位移会被弹性系数压扁，
              // 拖 150px 也到不了切卡阈值。松手未过阈值时弹簧回正。
              dragConstraints={isFront ? { left: -320, right: 320 } : undefined}
              dragElastic={0.12}
              dragMomentum={false}
              whileDrag={reduce ? undefined : { scale: 1.02 }}
              onDragEnd={(_event, info) => {
                if (info.offset.x <= -DRAG_THRESHOLD_PX || info.velocity.x <= -FLING_VELOCITY) goNext();
                else if (info.offset.x >= DRAG_THRESHOLD_PX || info.velocity.x >= FLING_VELOCITY) goPrev();
              }}
            >
              {item.content}
            </motion.article>
          );
        })}
      </div>

      <div className="discover-stack-controls">
        <button
          type="button"
          className="discover-stack-arrow"
          onClick={goPrev}
          aria-label={`${label}上一张`}
        >
          <span aria-hidden="true">‹</span>
        </button>
        <div className="discover-stack-dots" aria-label={`${label}切换`}>
          {items.map((item, index) => (
            <button
              key={item.key}
              type="button"
              className={`discover-stack-dot${index === active ? ' on' : ''}`}
              aria-label={`${label}第 ${index + 1} 张`}
              aria-current={index === active}
              onClick={() => goTo(index)}
            />
          ))}
        </div>
        <span className="discover-stack-counter" aria-live="polite">
          {count === 0 ? 0 : active + 1} / {count}
        </span>
        <button
          type="button"
          className="discover-stack-arrow"
          onClick={goNext}
          aria-label={`${label}下一张`}
        >
          <span aria-hidden="true">›</span>
        </button>
      </div>
    </motion.div>
  );
}
