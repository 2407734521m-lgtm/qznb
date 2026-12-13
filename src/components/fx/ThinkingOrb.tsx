import { useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import GyroOrb from '../dg/GyroOrb';
import './ThinkingOrb.css';

/**
 * 思考态（Dinggao D5 升级）：三颗小球换成 3D 陀螺仪光学谐振器
 * （Dinggao 免费 MIT 成品 motion-gyro-resonator，dinggao.design，
 * 实现在 src/components/dg/GyroOrb.tsx，浅色站适配）。
 * 只换思考态视觉，不改状态语义：系统开了减少动态效果时陀螺静止不动
 * （只绘一帧），只留文字说明状态，状态本身不能丢。
 * 2D canvas 不可用时回退到原来的三颗小球（形态借 Libraries.dev
 * thinking-orbs，未抄源码、不装包）。
 */

/** 减动效时不播动画，返回静态态。useReducedMotion 可能返回 null，按未减动效算。 */
export function resolveThinkingOrbMotion(reduceMotion: boolean | null): { animate: boolean } {
  return { animate: !reduceMotion };
}

export interface ThinkingOrbProps {
  /** 读屏与可见文案，默认“正在加载…”。 */
  label?: string;
}

export default function ThinkingOrb({ label = '正在加载…' }: ThinkingOrbProps) {
  const reduceMotion = useReducedMotion();
  const { animate } = resolveThinkingOrbMotion(reduceMotion);
  const [canvasUnsupported, setCanvasUnsupported] = useState(false);
  return (
    <div className="fx-thinking-orb" role="status" aria-label={label}>
      {canvasUnsupported ? (
        <span className="fx-thinking-orb-dots" aria-hidden="true">
          {[0, 1, 2].map(i => (
            <motion.span
              key={i}
              className="fx-thinking-orb-dot"
              initial={false}
              animate={animate ? { y: [0, -6, 0], opacity: [0.35, 1, 0.35] } : { y: 0, opacity: 0.6 }}
              transition={animate
                ? { duration: 1.2, repeat: Infinity, delay: i * 0.18, ease: 'easeInOut' }
                : { duration: 0.01 }}
            />
          ))}
        </span>
      ) : (
        <GyroOrb animate={animate} onUnsupported={() => setCanvasUnsupported(true)} />
      )}
      <span className="fx-thinking-orb-label">{label}</span>
    </div>
  );
}
