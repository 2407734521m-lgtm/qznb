import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { MODAL_SPRING, MODAL_SPRING_REDUCED } from '../fx3/fx3Dialog2';
import GlassButton from './GlassButton';
import './glass.css';

export type GlassDialogProps = {
  /** 受控打开状态（原库 defineModel<boolean>）。 */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  confirmLabel?: string;
  /** 不设则无取消按钮。 */
  cancelLabel?: string;
  /** 危险确认：确认按钮走莓红样式（原库 destructive 由调用方在 actions 里自配；
      这里收成 danger prop，样式与 DialogHost 的 danger 一致）。 */
  danger?: boolean;
  /** true 用 alert 语义：更窄、不可点遮罩关闭、不可 Esc 关闭，须明确确认/取消。 */
  alert?: boolean;
  /** true 时面板用 absolute 嵌在父容器内而非 fixed 全屏（不与 modal=false 混用）。 */
  inline?: boolean;
  /** 遮罩黑度（默认 0.3；≤0 不渲染 backdrop）。 */
  dim?: number;
  /** 标题/描述之下的内容区。 */
  children?: ReactNode;
  /** 自定义操作区（不传则默认一排按钮：取消 + 确认 / 仅确认）。 */
  actions?: ReactNode;
  /** 区分确认与取消：原库不区分（只走 v-model 关闭）；React 侧用这两个回调区分。 */
  onConfirm?: () => void;
  onCancel?: () => void;
};

/**
 * GlassDialog（原库 GlassDialog.vue 的 React 版）。
 * 内容载体 GlassCard（本批之外）先以 .glass-piece 面板占位；基座用
 * AnimatePresence + framer-motion（MODAL_SPRING），不用 Radix。
 * 入场 scale 0.92→1（弹簧 omega 16 / zeta 0.6 的 0.6s 采样由 MODAL_SPRING
 * 近似，过冲由 framer 弹簧自然产生），离场 scale 0.97 + 淡出 0.15s。
 * 遮罩 dim 默认 0.3；面板圆角取本批 26px（原库 38px 待 Dialog 精修批对齐）。
 * 确认按钮走共享暖橙 .qz-btn-warm（不用近黑）；Cmd+. 触发一次合成 Escape。
 * 队列/Promise API 仍在 lib/dialog.tsx 的 DialogHost，本组件是直接受控的
 * 表现层，不另起弹窗队列。
 */
export default function GlassDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = '确定',
  cancelLabel,
  danger = false,
  alert = false,
  inline = false,
  dim = 0.3,
  children,
  actions,
  onConfirm,
  onCancel,
}: GlassDialogProps) {
  const reduce = useReducedMotion();
  const spring = reduce ? MODAL_SPRING_REDUCED : MODAL_SPRING;

  useEffect(() => {
    if (!open) return undefined;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape' && !alert) { onOpenChange(false); onCancel?.(); }
      if (e.metaKey && e.key === '.' && !alert) {
        e.preventDefault();
        onOpenChange(false);
        onCancel?.();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, alert, onOpenChange, onCancel]);

  function close(viaConfirm: boolean) {
    if (viaConfirm) onConfirm?.();
    else onCancel?.();
    onOpenChange(false);
  }

  const card = (
    <motion.div
      key="glass-dialog-card"
      className={[
        'glass-piece',
        'glass-dialog-card',
        alert ? 'glass-dialog-card--alert' : '',
        inline ? 'glass-dialog-card--inline' : '',
      ].filter(Boolean).join(' ')}
      role={alert ? 'alertdialog' : 'dialog'}
      aria-modal="true"
      aria-label={title}
      initial={{ opacity: 0, scale: 0.92 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.15, ease: [0.23, 1, 0.32, 1] } }}
      transition={spring}
      onClick={e => e.stopPropagation()}
    >
      <h2 className="glass-dialog-title">{title}</h2>
      {description ? <p className="glass-dialog-desc">{description}</p> : null}
      {children ? <div className="glass-dialog-body">{children}</div> : null}
      {actions ?? (
        <div className="glass-dialog-actions">
          {cancelLabel ? (
            <GlassButton variant="ghost" size="md" onClick={() => close(false)}>
              {cancelLabel}
            </GlassButton>
          ) : null}
          <GlassButton
            variant={danger ? 'ghost' : 'warm'}
            size="md"
            className={danger ? 'glass-btn--danger' : undefined}
            onClick={() => close(true)}
          >
            {confirmLabel}
          </GlassButton>
        </div>
      )}
    </motion.div>
  );

  if (inline) {
    return (
      <AnimatePresence initial={false}>
        {open ? card : null}
      </AnimatePresence>
    );
  }

  return createPortal(
    <AnimatePresence initial={false}>
      {open ? (
        <motion.div
          key="glass-dialog-overlay"
          className="glass-dialog-overlay"
          style={dim <= 0 ? { background: 'transparent' } : { background: `rgba(4,6,12,${Math.min(1, dim)})` }}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.15, ease: [0.23, 1, 0.32, 1] } }}
          transition={{ duration: reduce ? 0.01 : 0.18, ease: [0.22, 1, 0.36, 1] }}
          onClick={() => { if (!alert) close(false); }}
        >
          {card}
        </motion.div>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}
