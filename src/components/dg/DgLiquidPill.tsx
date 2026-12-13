import { useEffect } from 'react';
import type { CSSProperties, MouseEventHandler } from 'react';
import './dg.css';
import { ensureFxScrollPause } from '../fx/scrollPause';

/**
 * 液态玻璃形变操作胶囊（Dinggao motion-liquid-pill 的轻量落站版）。
 * 原版是全屏 WebGL2 演示：紧凑 Deploy → 展开 Syncing（液体波浪填充 + 百分比）
 * → 紧凑 Complete（对勾描画 + 脉冲环）。这里只取效果本身，用纯 CSS 重写：
 * 工作态波带扫动（不定进度，不编造百分比）、换态高光一扫、完成态对勾描画 +
 * 脉冲环；只动 transform/opacity。按钮面、禁用、点击逻辑一律由调用方原样传入。
 */
export type DgLiquidPillPhase = 'idle' | 'working' | 'done';

export interface DgLiquidPillProps {
  phase: DgLiquidPillPhase;
  idleLabel: string;
  workingLabel: string;
  doneLabel: string;
  /** 待确认态（沿用调用方已有的 is-confirming 语义，只换文案，不改流程） */
  confirming?: boolean;
  disabled?: boolean;
  onClick: MouseEventHandler<HTMLButtonElement>;
  /** 调用方原有的按钮类名与行内样式，原样保留（后台样式合约优先） */
  className?: string;
  style?: CSSProperties;
  ariaLabel?: string;
}

const LABELS: Record<DgLiquidPillPhase, 'idleLabel' | 'workingLabel' | 'doneLabel'> = {
  idle: 'idleLabel',
  working: 'workingLabel',
  done: 'doneLabel',
};

export default function DgLiquidPill({
  phase,
  idleLabel,
  workingLabel,
  doneLabel,
  confirming = false,
  disabled = false,
  onClick,
  className = '',
  style,
  ariaLabel,
}: DgLiquidPillProps) {
  useEffect(() => {
    ensureFxScrollPause();
  }, []);

  const label = { idleLabel, workingLabel, doneLabel }[LABELS[phase]];

  return (
    <span className="dg-liquid-pill-wrap">
      <button
        type="button"
        className={`dg-liquid-pill ${className}${confirming ? ' is-confirming' : ''}`.trim()}
        data-phase={phase}
        disabled={disabled}
        onClick={onClick}
        style={style}
        aria-label={ariaLabel}
        aria-live="polite"
      >
        <span className="dg-liquid-pill-wave" aria-hidden="true" />
        {phase === 'working' && <span key="sheen" className="dg-liquid-pill-sheen" aria-hidden="true" />}
        <span key={phase} className="dg-liquid-pill-label">
          {phase === 'done' && (
            <svg className="dg-liquid-pill-check" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M3 8.5 L6.5 12 L13 4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}
          {label}
        </span>
      </button>
      {phase === 'done' && <span key="ring" className="dg-liquid-pill-ring" aria-hidden="true" />}
    </span>
  );
}
