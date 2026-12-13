import type { ReactNode } from 'react';
import { Sparkline } from './AdminProCharts';

/**
 * 指标卡（Ant Design Pro Analysis / Workplace 的指标卡版式）：
 * 名称 + 大数值 + 环比箭头与说明 + 迷你趋势线。
 * delta 为 null 时只显示文字说明，不编造涨跌。
 */
export default function AdminStatCard({
  label,
  value,
  unit,
  deltaPct,
  deltaLabel,
  deltaInvert = false,
  hint,
  spark,
  sparkColor,
  onClick,
}: {
  label: string;
  value: ReactNode;
  unit?: string;
  deltaPct?: number | null;
  deltaLabel?: string;
  /** 为 true 时上涨算坏事（例如待处理、举报），颜色反向。 */
  deltaInvert?: boolean;
  hint?: string;
  spark?: number[];
  sparkColor?: string;
  onClick?: () => void;
}) {
  const showDelta = deltaPct !== null && deltaPct !== undefined;
  const up = showDelta && deltaPct > 0;
  const flat = showDelta && deltaPct === 0;
  const good = flat || (deltaInvert ? !up : up);
  const inner = (
    <>
      <div className="admin-pro-stat-top">
        <span className="admin-pro-stat-label">{label}</span>
        {showDelta && (
          <span className={['admin-pro-delta', good ? 'is-good' : 'is-bad'].join(' ')}>
            {flat ? '—' : up ? '↑' : '↓'}
            {` ${Math.abs(deltaPct).toFixed(1)}%`}
          </span>
        )}
      </div>
      <div className="admin-pro-stat-value">
        {value}
        {unit ? <small>{unit}</small> : null}
      </div>
      <div className="admin-pro-stat-hint">{deltaLabel ?? hint ?? ''}</div>
      {spark && spark.length > 1 ? <Sparkline data={spark} color={sparkColor} /> : null}
    </>
  );
  return onClick ? (
    <button type="button" className="admin-pro-stat-card is-clickable" onClick={onClick} aria-label={`${label}，查看详情`}>
      {inner}
    </button>
  ) : (
    <article className="admin-pro-stat-card">{inner}</article>
  );
}
