import './fx4-family.css';
import { Fragment, useEffect, useId, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { useReducedMotion } from 'framer-motion';
import { familyCollapseTotalMs, familyExitDelayMs, familyMotion, familyStaggerDelayMs } from './fx4HomeHelpers';

/**
 * FamilyButton 家族按钮（第四轮 281）：主按钮本体由调用方传入（首页保留 173
 * InteractiveHoverButton），旁侧展开钮点按后在下方展开一排子动作按钮，
 * 错落弹入（下沉+缩放过冲回弹）；收起时子动作从末颗起依次退场、展开钮轻回弹。
 * 实现思路来自 Cult UI 的 FamilyButton（MIT 思路），站内自研 CSS 重写，无新依赖。
 *
 * - 主按钮与子动作的 onClick 语义与原生 button 一致，调用方导航逻辑零改动。
 * - 只动 transform/opacity；减动效只收小幅度与错落步进，展开/收起照常。
 * - aria-expanded / aria-controls 齐全，Escape 收起，点子动作后自动收起。
 */
export interface FamilyAction {
  id: string;
  label: string;
  onSelect: () => void;
}

export default function FamilyButton({ main, actions, toggleLabel = '更多', className, renderAction }: {
  /** 主按钮本体（调用方渲染，点按走自己的导航） */
  main: ReactNode;
  /** 家族子动作：展开后错落弹入的一排按钮 */
  actions: FamilyAction[];
  /** 展开钮文案，默认「更多」 */
  toggleLabel?: string;
  className?: string;
  /**
   * 子动作自定义渲染（可选）。不传时保持原来的普通按钮（含错落入场动画）。
   * 传了时由调用方渲染每个动作，第三个参数是点选该动作的回调（先执行
   * onSelect 再收起，与默认按钮一致）。首页用它把子动作换成液态玻璃按钮。
   */
  renderAction?: (action: FamilyAction, index: number, onSelect: () => void) => ReactNode;
}) {
  const reduce = useReducedMotion();
  const reduced = Boolean(reduce);
  const motion = familyMotion(reduced);
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const closeTimerRef = useRef<number | null>(null);
  const actionsId = useId();

  useEffect(() => () => {
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
  }, []);

  function expand() {
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    setClosing(false);
    setOpen(true);
  }

  function collapse() {
    if (!open || closing) return;
    setClosing(true);
    closeTimerRef.current = window.setTimeout(() => {
      setOpen(false);
      setClosing(false);
      closeTimerRef.current = null;
    }, familyCollapseTotalMs(actions.length, reduced));
  }

  function handleToggle() {
    if (open && !closing) collapse();
    else expand();
  }

  function handleAction(action: FamilyAction) {
    action.onSelect();
    collapse();
  }

  const vars = {
    '--fx4-fam-enter': `${motion.enterMs}ms`,
    '--fx4-fam-exit': `${motion.exitMs}ms`,
    '--fx4-fam-rise': `${motion.risePx}px`,
    '--fx4-fam-from-scale': motion.fromScale,
    '--fx4-fam-over-scale': motion.overshootScale,
    '--fx4-fam-bounce-scale': motion.toggleBounceScale,
  } as CSSProperties;

  return (
    <div
      className={['fx4-family', className].filter(Boolean).join(' ')}
      style={vars}
      onKeyDown={event => { if (event.key === 'Escape') collapse(); }}
    >
      <div className="fx4-family-top">
        <div className="fx4-family-main">{main}</div>
        <button
          type="button"
          className={`fx4-family-toggle${open ? ' is-open' : ''}${closing ? ' is-bouncing' : ''}`}
          aria-expanded={open && !closing}
          aria-controls={actionsId}
          aria-label={`${open && !closing ? '收起' : '展开'}更多动作：${actions.map(action => action.label).join('、')}`}
          onClick={handleToggle}
        >
          <span>{toggleLabel}</span>
          <span className="fx4-family-toggle-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
              <path d="M12 5v14" />
              <path d="M5 12h14" />
            </svg>
          </span>
        </button>
      </div>
      {open && (
        <div
          id={actionsId}
          className={`fx4-family-actions${closing ? ' is-closing' : ''}`}
          role="group"
          aria-label="更多动作"
        >
          {actions.map((action, index) => (
            renderAction ? (
              <Fragment key={action.id}>{renderAction(action, index, () => handleAction(action))}</Fragment>
            ) : (
              <button
                key={action.id}
                type="button"
                className="fx4-family-action"
                style={{
                  '--fx4-fam-delay': `${familyStaggerDelayMs(index, reduced)}ms`,
                  '--fx4-fam-exit-delay': `${familyExitDelayMs(index, actions.length, reduced)}ms`,
                } as CSSProperties}
                onClick={() => handleAction(action)}
              >
                {action.label}
              </button>
            )
          ))}
        </div>
      )}
    </div>
  );
}
