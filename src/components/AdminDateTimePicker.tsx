import OptionSheet from './OptionSheet';

// 站内日期时间选择（批次2-B）：禁用原生日期时间选择器，用五段 OptionSheet
// 拼年月日时分。所有时间按 Asia/Shanghai 解释，输出带 +08:00 偏移的 ISO
// 字符串，不依赖浏览器本地时区猜测。

const SHEET_BTN = { padding: '8px 10px', borderRadius: 10, border: '1px solid rgba(34,49,74,.25)', background: '#fff', color: '#22314a', fontSize: 13.5 } as const;

export type ShanghaiParts = { year: number; month: number; day: number; hour: number; minute: number };

/** 把一个时刻拆成上海时区的年月日时分。 */
export function shanghaiParts(date: Date): ShanghaiParts {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(date);
  const get = (t: string) => Number(parts.find(p => p.type === t)?.value ?? 0);
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour') % 24, minute: get('minute') };
}

/** 上海时区年月日时分 → 带 +08:00 偏移的 ISO 字符串（可直接存 timestamptz）。 */
export function shanghaiISO(p: ShanghaiParts): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}:00+08:00`;
}

/** ISO 时间 → 上海时区「MM-DD HH:mm」展示。 */
export function formatShanghai(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = shanghaiParts(d);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(p.month)}-${pad(p.day)} ${pad(p.hour)}:${pad(p.minute)}`;
}

/** 默认定时时间：上海当前时间 + 1 小时（分钟归零，方便改）。 */
export function defaultScheduleISO(): string {
  const p = shanghaiParts(new Date(Date.now() + 3600_000));
  return shanghaiISO({ ...p, minute: 0 });
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

// wo55-169 hint 用途：'schedule'（默认，定时发布提示）与 'range'（日期范围
// 筛选，中性提示，不提自动发布/定时）；AdminBroadcast 与 BoardMgr 的
// 用法是真定时发布，保持默认不动。
export default function AdminDateTimePicker({ value, onChange, hint = 'schedule' }: {
  value: string;
  onChange: (iso: string) => void;
  hint?: 'schedule' | 'range';
}) {
  const cur = shanghaiParts(new Date(value));
  const nowParts = shanghaiParts(new Date());
  const maxDay = daysInMonth(cur.year, cur.month);

  function set(patch: Partial<ShanghaiParts>) {
    const next = { ...cur, ...patch };
    next.day = Math.min(next.day, daysInMonth(next.year, next.month));
    onChange(shanghaiISO(next));
  }

  const yearOptions = [0, 1, 2].map(i => ({ value: String(nowParts.year + i), label: `${nowParts.year + i} 年` }));
  const monthOptions = Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: `${i + 1} 月` }));
  const dayOptions = Array.from({ length: maxDay }, (_, i) => ({ value: String(i + 1), label: `${i + 1} 日` }));
  const hourOptions = Array.from({ length: 24 }, (_, i) => ({ value: String(i), label: `${String(i).padStart(2, '0')} 时` }));
  const minuteOptions = Array.from({ length: 60 }, (_, i) => ({ value: String(i), label: `${String(i).padStart(2, '0')} 分` }));

  const isPast = new Date(value).getTime() <= Date.now();

  return (
    <div>
      <div className="row" style={{ gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        <OptionSheet title="年份" value={String(cur.year)} options={yearOptions} onChange={v => set({ year: Number(v) })}
          buttonText={`${cur.year} 年`} buttonStyle={SHEET_BTN} />
        <OptionSheet title="月份" value={String(cur.month)} options={monthOptions} onChange={v => set({ month: Number(v) })}
          buttonText={`${cur.month} 月`} buttonStyle={SHEET_BTN} />
        <OptionSheet title="日期" value={String(cur.day)} options={dayOptions} onChange={v => set({ day: Number(v) })}
          buttonText={`${cur.day} 日`} buttonStyle={SHEET_BTN} />
        <OptionSheet title="小时" value={String(cur.hour)} options={hourOptions} onChange={v => set({ hour: Number(v) })}
          buttonText={`${String(cur.hour).padStart(2, '0')} 时`} buttonStyle={SHEET_BTN} />
        <OptionSheet title="分钟" value={String(cur.minute)} options={minuteOptions} onChange={v => set({ minute: Number(v) })}
          buttonText={`${String(cur.minute).padStart(2, '0')} 分`} buttonStyle={SHEET_BTN} />
      </div>
      {/* wo55-169 hint='range' 时底部提示改为中性筛选文案（不提自动发布、
          不提定时）；默认 'schedule' 保持现有定时发布文案不变。 */}
      <p data-wo={hint === 'range' ? 'wo55-169' : undefined} style={{ margin: '6px 0 0', fontSize: 12.5, color: hint === 'schedule' && isPast ? '#be123c' : undefined }}>
        {hint === 'range'
          ? `所选时间 ${formatShanghai(value)}（北京时间），筛选创建时间落在该区间内的记录。`
          : isPast
            ? `所选时间 ${formatShanghai(value)} 已过去，保存后会立即发布；想定时请选将来的时间。`
            : `将于 ${formatShanghai(value)}（北京时间）自动发布，到时前成员看不到。`}
      </p>
    </div>
  );
}
