import './fx3-dialog2.css';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { ReactNode } from 'react';
import { morphCardWidth, morphTransition } from './fx3Dialog2';

/**
 * 变形对话框（MorphingDialog，动效图鉴 130）：触发卡片与详情浮层共用 layoutId，
 * framer-motion 把卡片的位置/尺寸/圆角连续变形到浮层，关闭时原路变回。
 * 用法：触发端渲染 <motion.button layoutId={id}>（展开期间换成等高占位），
 * 本组件在 open 时渲染同 layoutId 的卡片；两者须在同一 LayoutGroup 内。
 * 浮层走 portal 挂 body（宿主 transform 不会困住 fixed 定位）；
 * Esc / 点蒙层关闭，打开后焦点进关闭按钮（焦点回触发端由调用方在关闭时处理）。
 * 只动呈现：内容与业务动作全由调用方传入，本组件不持有任何数据逻辑。
 */

export interface MorphingDialogProps {
  open: boolean;
  onClose: () => void;
  /** 与触发端共享的 layoutId */
  layoutId: string;
  /** 浮层无障碍标签 */
  label: string;
  closeLabel?: string;
  children: ReactNode;
}

export default function MorphingDialog({
  open,
  onClose,
  layoutId,
  label,
  closeLabel = '关闭',
  children,
}: MorphingDialogProps) {
  const reduceMotion = Boolean(useReducedMotion());
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') onClose(); }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  // 打开后焦点进关闭按钮，方便键盘/读屏用户立刻能关。
  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => closeRef.current?.focus({ preventScroll: true }), 60);
    return () => window.clearTimeout(t);
  }, [open]);

  const width = typeof window !== 'undefined' ? morphCardWidth(window.innerWidth) : 420;

  if (typeof document === 'undefined') return null;
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          key="fx3-morph-overlay"
          className="fx3-morph-overlay"
          onClick={onClose}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduceMotion ? 0.12 : 0.22, ease: [0.22, 1, 0.36, 1] }}
        >
          <motion.div
            layoutId={layoutId}
            className="fx3-morph-card"
            style={{ width, borderRadius: 24 }}
            onClick={e => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label={label}
            transition={morphTransition(reduceMotion)}
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: reduceMotion ? 0.1 : 0.24, delay: reduceMotion ? 0 : 0.08 }}
            >
              {children}
              <div className="fx3-morph-member-foot" style={{ padding: '0 20px 18px' }}>
                <button
                  ref={closeRef}
                  type="button"
                  className="fx3-morph-close"
                  onClick={onClose}
                >
                  {closeLabel}
                </button>
              </div>
            </motion.div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
