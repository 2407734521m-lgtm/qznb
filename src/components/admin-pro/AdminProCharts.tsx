/**
 * 纯 SVG 图表（自研，不装 recharts）。
 * 配色走 Ant Design Pro 官方原版：主文字 rgba(0,0,0,0.88)、主色 #1677ff、浅灰网格 #f0f0f0，
 * 辅色沿用 antd 预设色：绿 #52c41a、青 #13c2c2、粉 #eb2f96、紫 #722ed1。
 * 主图高 220px、图例放底部；窄屏只缩不溢出。
 */

export const GROVE_INK = 'rgba(0,0,0,0.88)';
export const GROVE_AMBER = '#1677ff';
export const GROVE_GRID = '#f0f0f0';
export const GROVE_MUTED = 'rgba(0,0,0,0.45)';
export const CHART_COLORS = ['#1677ff', '#52c41a', '#13c2c2', '#eb2f96', '#722ed1'];

export function Sparkline({ data, color = GROVE_AMBER }: { data: number[]; color?: string }) {
  const w = 100;
  const h = 30;
  const vs = data.length > 1 ? data : [0, data[0] ?? 0];
  const max = Math.max(...vs, 1);
  const line = `M${vs.map((v, i) => `${((i / (vs.length - 1)) * w).toFixed(1)},${(h - 4 - (v / max) * (h - 10)).toFixed(1)}`).join(' L')}`;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="admin-pro-spark" aria-hidden="true">
      <path d={`${line} L${w},${h} L0,${h} Z`} fill={color} fillOpacity="0.12" />
      <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export type AreaSeries = { key: string; label: string; color: string; values: number[] };

/** 多序列面积/折线图：横轴为 labels（日期），纵轴自动取整刻度。 */
export function AreaChart({
  labels,
  series,
  height = 220,
  ariaLabel,
}: {
  labels: string[];
  series: AreaSeries[];
  height?: number;
  ariaLabel: string;
}) {
  const width = 640;
  const left = 36;
  const right = 12;
  const top = 12;
  const bottom = 30;
  const n = Math.max(labels.length, 1);
  const allValues = series.flatMap(item => item.values);
  const maxValue = Math.max(0, ...allValues);
  const tickStep = Math.max(1, Math.ceil(maxValue / 4));
  const axisMax = Math.max(1, Math.ceil(maxValue / tickStep) * tickStep);
  const ticks = Array.from({ length: Math.round(axisMax / tickStep) + 1 }, (_, i) => i * tickStep);
  const x = (i: number) => left + (n <= 1 ? 0 : (i / (n - 1)) * (width - left - right));
  const y = (value: number) => height - bottom - (value / axisMax) * (height - top - bottom);
  const labelIndexes = [...new Set([0, Math.floor((n - 1) / 3), Math.floor(((n - 1) * 2) / 3), n - 1])];
  return (
    <div className="admin-pro-chart">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={ariaLabel}
        className="admin-pro-chart-svg"
        style={{ height }}
      >
        {ticks.map(tick => (
          <g key={tick}>
            <line x1={left} x2={width - right} y1={y(tick)} y2={y(tick)} stroke={GROVE_GRID} strokeDasharray="3 5" />
            <text x={left - 7} y={y(tick) + 3} fill={GROVE_MUTED} fontSize="10" textAnchor="end">
              {tick.toLocaleString('zh-CN')}
            </text>
          </g>
        ))}
        {series.map(item => {
          const points = item.values.map((value, i) => `${x(i).toFixed(1)},${y(value).toFixed(1)}`).join(' ');
          const area = `M${points} L${x(item.values.length - 1).toFixed(1)},${height - bottom} L${x(0).toFixed(1)},${height - bottom} Z`;
          return (
            <g key={item.key}>
              <path d={area} fill={item.color} fillOpacity="0.10" />
              <polyline points={points} fill="none" stroke={item.color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            </g>
          );
        })}
        {labelIndexes.map(i => (
          <text key={i} x={x(i)} y={height - 8} fill={GROVE_MUTED} fontSize="10" textAnchor="middle">
            {labels[i] ?? ''}
          </text>
        ))}
      </svg>
      <div className="admin-pro-chart-legend">
        {series.map(item => (
          <span key={item.key} className="admin-pro-chart-legend-item">
            <i style={{ background: item.color }} aria-hidden="true" />
            {item.label}
          </span>
        ))}
      </div>
    </div>
  );
}

/** 垂直柱状图：values 与 labels 一一对应。 */
export function BarChart({
  labels,
  values,
  color = GROVE_AMBER,
  height = 220,
  ariaLabel,
}: {
  labels: string[];
  values: number[];
  color?: string;
  height?: number;
  ariaLabel: string;
}) {
  const width = 640;
  const left = 36;
  const right = 12;
  const top = 12;
  const bottom = 30;
  const n = Math.max(values.length, 1);
  const maxValue = Math.max(1, ...values);
  const tickStep = Math.max(1, Math.ceil(maxValue / 4));
  const axisMax = Math.ceil(maxValue / tickStep) * tickStep;
  const ticks = Array.from({ length: Math.round(axisMax / tickStep) + 1 }, (_, i) => i * tickStep);
  const slot = (width - left - right) / n;
  const y = (value: number) => height - bottom - (value / axisMax) * (height - top - bottom);
  const labelIndexes = [...new Set([0, Math.floor((n - 1) / 3), Math.floor(((n - 1) * 2) / 3), n - 1])];
  return (
    <div className="admin-pro-chart">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={ariaLabel}
        className="admin-pro-chart-svg"
        style={{ height }}
      >
        {ticks.map(tick => (
          <g key={tick}>
            <line x1={left} x2={width - right} y1={y(tick)} y2={y(tick)} stroke={GROVE_GRID} strokeDasharray="3 5" />
            <text x={left - 7} y={y(tick) + 3} fill={GROVE_MUTED} fontSize="10" textAnchor="end">
              {tick.toLocaleString('zh-CN')}
            </text>
          </g>
        ))}
        {values.map((value, i) => {
          const barHeight = Math.max(value > 0 ? 2 : 0, height - bottom - y(value));
          return (
            <rect
              key={i}
              x={left + i * slot + Math.max(2, slot * 0.18)}
              y={y(value)}
              width={Math.max(2, slot * 0.64)}
              height={barHeight}
              rx="3"
              fill={color}
              fillOpacity={i === values.length - 1 ? 0.95 : 0.65}
            />
          );
        })}
        {labelIndexes.map(i => (
          <text key={i} x={left + i * slot + slot / 2} y={height - 8} fill={GROVE_MUTED} fontSize="10" textAnchor="middle">
            {labels[i] ?? ''}
          </text>
        ))}
      </svg>
    </div>
  );
}

/** 环形占比图：中心总数 + 底部图例。 */
export function DonutChart({
  segments,
  centerLabel,
}: {
  segments: { label: string; value: number; color: string }[];
  centerLabel: string;
}) {
  const total = segments.reduce((sum, item) => sum + item.value, 0);
  const radius = 38;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  return (
    <div className="admin-pro-donut">
      <svg viewBox="0 0 100 100" className="admin-pro-donut-svg" role="img" aria-label={`占比总计 ${total.toLocaleString('zh-CN')}`}>
        <circle cx="50" cy="50" r={radius} fill="none" stroke={GROVE_GRID} strokeWidth="15" />
        {segments.map(item => {
          const length = total > 0 ? (item.value / total) * circumference : 0;
          const el = (
            <circle
              key={item.label}
              cx="50"
              cy="50"
              r={radius}
              fill="none"
              stroke={item.color}
              strokeWidth="15"
              strokeDasharray={`${Math.max(length - 1.5, 0.1)} ${circumference}`}
              strokeDashoffset={-offset}
              strokeLinecap="round"
              transform="rotate(-90 50 50)"
            />
          );
          offset += length;
          return el;
        })}
        <text x="50" y="48" textAnchor="middle" fill={GROVE_INK} fontSize="15" fontWeight="800">
          {total.toLocaleString('zh-CN')}
        </text>
        <text x="50" y="62" textAnchor="middle" fill={GROVE_MUTED} fontSize="8">
          {centerLabel}
        </text>
      </svg>
      <div className="admin-pro-chart-legend">
        {segments.map(item => (
          <span key={item.label} className="admin-pro-chart-legend-item">
            <i style={{ background: item.color }} aria-hidden="true" />
            {item.label} {total > 0 ? `${Math.round((item.value / total) * 100)}%` : '—'}
          </span>
        ))}
      </div>
    </div>
  );
}

export type HBarItem = { key: string; label: string; value: number; onClick?: () => void };

/**
 * 横向条形榜单：名称 + 条形 + 数值。
 * 390px 时只留名称与数值（条形由 CSS 藏掉），不留重型元素。
 */
export function HBarList({ items, ariaLabel }: { items: HBarItem[]; ariaLabel: string }) {
  const max = Math.max(1, ...items.map(item => item.value));
  return (
    <div className="admin-pro-hbar-list" role="list" aria-label={ariaLabel}>
      {items.map(item => {
        const inner = (
          <>
            <span className="admin-pro-hbar-label">{item.label}</span>
            <span className="admin-pro-hbar-track" aria-hidden="true">
              <i style={{ width: `${Math.max(item.value > 0 ? 2 : 0, Math.round((item.value / max) * 100))}%` }} />
            </span>
            <strong className="admin-pro-hbar-value">{item.value.toLocaleString('zh-CN')}</strong>
          </>
        );
        return item.onClick ? (
          <button key={item.key} type="button" role="listitem" className="admin-pro-hbar-row is-clickable" onClick={item.onClick}>
            {inner}
          </button>
        ) : (
          <div key={item.key} role="listitem" className="admin-pro-hbar-row">
            {inner}
          </div>
        );
      })}
      {items.length === 0 && <p className="admin-pro-empty">暂无数据</p>}
    </div>
  );
}
