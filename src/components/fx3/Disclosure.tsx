import './fx3-controls.css';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import type { ReactNode } from 'react';
import { disclosureDurationMs } from './fx3ControlsHelpers';

/**
 * Disclosure 展开折叠（第三轮 132）：内容区高度平滑展开/收起 + 淡入。
 * 高度动画是这个效果本身（framer-motion 量高驱动 height: 0 ↔ auto），
 * 其余只动 opacity；收起动画结束后内容卸载，与原来“条件渲染”语义一致，
 * 折叠区里的开关/按钮逻辑不因常驻挂载而改变。
 * 箭头旋转由调用方给箭头元素加 fx3-disclosure-chevron 类并按 disclosureChevronDeg 旋转。
 */
export default function Disclosure({
  open,
  children,
  className,
}: {
  open: boolean;
  children?: ReactNode;
  className?: string;
}) {
  const reduceMotion = Boolean(useReducedMotion());
  const duration = disclosureDurationMs(open, reduceMotion) / 1000;
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          key="disclosure"
          className={['fx3-disclosure', className].filter(Boolean).join(' ')}
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ duration, ease: [0.22, 1, 0.36, 1] }}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
