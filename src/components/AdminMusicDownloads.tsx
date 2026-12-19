import { adminErrorMessage } from '../lib/errorMessage';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import DateTimeField from './DateTimeField';

// RBACStack 的日志表版式（只借筛选/分页/导出版式，不搬其 Node/MySQL 后端；
// 许可证核实见回报：LICENSE 文件与 GitHub 元数据均为 Apache-2.0，
// README 自称 MIT，与 LICENSE 文件冲突，以 LICENSE 文件为准）。
// 数据仍走本站 music_download_logs 只读查询，服务端筛选分页。
type Row = {
  id: number;
  created_at: string;
  song_id: string;
  song_name: string;
  artist: string;
  status: string;
  file_size: number | null;
  error: string | null;
  device_label: string;
  site_user_id: string | null;
  site_username: string | null;
};

const STATUS_LABEL: Record<string, string> = {
  success: '下载成功',
  failed: '下载失败',
  unavailable: '下不了',
};

// wo55-323：下载记录按状态筛选 chips：全部 / 下载成功 / 下载失败 /
// 下不了 / 其他。「下不了」是原有的一档（status='unavailable'），原样保留；
// 「其他」= status 既不是 success 也不是 failed 也不是 unavailable 的记录，
// 服务端用三次 .not('status','eq',…) 排除，不在代码里枚举其他状态值。条数口径：服务端 exact 计数，与当前日期范围 /
// 成员搜索 / 歌名搜索 / 设备筛选 / 文件大小分档同一筛选口径（只排除状态
// 筛选本身），不是当前页 20 条的计数；与设备筛选、文件大小分档、歌名搜索、
// 下载时间排序叠加生效。
const FILTERS: [string, string][] = [
  ['all', '全部'],
  ['success', '下载成功'],
  ['failed', '下载失败'],
  ['unavailable', '下不了'],
  ['other', '其他'],
];

const PAGE_SIZE = 20;
const COLUMNS = 'id, created_at, song_id, song_name, artist, status, file_size, error, device_label, site_user_id, site_username';

function fmtSize(n: number | null) {
  if (n == null) return '—';
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1024 / 1024).toFixed(1) + ' MB';
}

function csvCell(value: string) {
  return '"' + value.replace(/"/g, '""') + '"';
}

export default function AdminMusicDownloads({ setMsg }: { setMsg?: (s: string) => void }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [filter, setFilter] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [memberQuery, setMemberQuery] = useState('');
  const [memberApplied, setMemberApplied] = useState('');
  // wo55-213 歌名搜索（服务端 ilike('song_name')），复用成员搜索的应用模式。
  const [songQuery, setSongQuery] = useState('');
  const [songApplied, setSongApplied] = useState('');
  // wo55-274：下载记录按设备筛选（device_label 分组 chips，附条数；与状态
  // 筛选/日期范围/成员与歌名搜索叠加，走服务端筛选；device_label 为空或
  // 缺失的归为「未知设备」，内部键 '__unknown__'）。
  const [deviceFilter, setDeviceFilter] = useState('all');
  const [deviceCounts, setDeviceCounts] = useState<Record<string, number>>({});
  // wo55-279：下载记录按文件大小分档筛选（<10MB / 10–50MB / >50MB，
  // 服务端筛选；file_size 单位为字节，空值不进任何一档，只在「全部大小」
  // 里出现；与状态/日期/成员/歌名/设备筛选叠加）。
  const [sizeFilter, setSizeFilter] = useState<'all' | 'small' | 'medium' | 'large'>('all');
  // wo55-316：下载记录按下载时间排序切换（默认最新在前，与服务端查询的
  // 默认顺序一致；只改当前页的展示顺序，不改服务端查询与分页，时间缺
  // 失或非法时排最后）。
  const [timeSortNewest, setTimeSortNewest] = useState(true);
  const [sizeCounts, setSizeCounts] = useState<Record<string, number>>({ all: 0, small: 0, medium: 0, large: 0 });
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<Record<string, number>>({ all: 0, success: 0, failed: 0, unavailable: 0, other: 0 });
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);

  const aliveRef = useRef(true);

  // 服务端筛选：状态 / 日期范围 / 成员名（site_username 模糊匹配）。
  // wo55-274：再按设备筛选（device_label 精确匹配；未知设备 = device_label
  // 为空或缺失）。cols 供设备分组统计复用同一筛选口径（不含设备筛选本身，
  // 见下方 skipDevice）。
  // wo55-279：再按文件大小分档筛选（file_size 单位为字节：small <10MB，
  // medium 10–50MB，large >50MB；空值不进任何一档）；大小分档统计复用
  // 同一筛选口径（不含大小筛选本身，见下方 skipSize）。
  const buildQuery = useCallback((status: string, head = false, cols?: string, skipDevice = false, skipSize = false) => {
    let query = supabase.from('music_download_logs').select(cols ?? (head ? 'id' : COLUMNS), { count: 'exact', head });
    // wo55-323：「其他」排除 success / failed / unavailable 三档，不枚举其他状态值。
    if (status === 'other') query = query.not('status', 'eq', 'success').not('status', 'eq', 'failed').not('status', 'eq', 'unavailable');
    else if (status !== 'all') query = query.eq('status', status);
    if (dateFrom) query = query.gte('created_at', new Date(dateFrom + 'T00:00:00').toISOString());
    if (dateTo) query = query.lte('created_at', new Date(dateTo + 'T23:59:59').toISOString());
    if (memberApplied.trim()) query = query.ilike('site_username', '%' + memberApplied.trim().replace(/[%_]/g, '') + '%');
    // wo55-213 歌名走服务端 ilike('song_name')。
    if (songApplied.trim()) query = query.ilike('song_name', '%' + songApplied.trim().replace(/[%_]/g, '') + '%');
    if (!skipDevice && deviceFilter !== 'all') {
      if (deviceFilter === '__unknown__') query = query.or('device_label.is.null,device_label.eq.');
      else query = query.eq('device_label', deviceFilter);
    }
    if (!skipSize && sizeFilter !== 'all') {
      if (sizeFilter === 'small') query = query.lt('file_size', 10 * 1024 * 1024);
      else if (sizeFilter === 'medium') query = query.gte('file_size', 10 * 1024 * 1024).lt('file_size', 50 * 1024 * 1024);
      else query = query.gte('file_size', 50 * 1024 * 1024);
    }
    return query;
  }, [dateFrom, dateTo, memberApplied, songApplied, deviceFilter, sizeFilter]);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error, count } = await buildQuery(filter)
      .order('created_at', { ascending: false })
      .range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
    if (!aliveRef.current) return;
    if (error) {
      setErr('读取失败：' + adminErrorMessage(error));
      setRows([]);
      setTotal(0);
    } else {
      setErr('');
      setRows(((data ?? []) as unknown) as Row[]);
      setTotal(count ?? 0);
    }
    // 各状态计数（同一日期/成员筛选口径下），供筛选药丸显示。
    const countResults = await Promise.all(
      FILTERS.map(([key]) => buildQuery(key, true)),
    );
    if (!aliveRef.current) return;
    const nextCounts: Record<string, number> = {};
    FILTERS.forEach(([key], index) => {
      nextCounts[key] = countResults[index].count ?? 0;
    });
    setCounts(nextCounts);
    // wo55-274：设备分组条数（同一状态/日期/成员/歌名筛选口径下，不含设备
    // 筛选本身；只取前 1000 条的 device_label 分组统计，见下方提示）。
    const { data: devData } = await buildQuery(filter, false, 'device_label', true).limit(1000);
    if (!aliveRef.current) return;
    const nextDeviceCounts: Record<string, number> = {};
    ((devData ?? []) as { device_label?: string | null }[]).forEach(r => {
      const key = r.device_label && r.device_label.trim() ? r.device_label : '__unknown__';
      nextDeviceCounts[key] = (nextDeviceCounts[key] ?? 0) + 1;
    });
    setDeviceCounts(nextDeviceCounts);
    // wo55-279：文件大小分档条数（同一状态/日期/成员/歌名/设备筛选口径下，
    // 不含大小筛选本身；只取前 1000 条的 file_size 分组统计，见下方提示；
    // file_size 为空的记录只计入「全部大小」，不进三档）。
    const { data: sizeData } = await buildQuery(filter, false, 'file_size', false, true).limit(1000);
    if (!aliveRef.current) return;
    const nextSizeCounts: Record<string, number> = { all: 0, small: 0, medium: 0, large: 0 };
    ((sizeData ?? []) as { file_size?: number | null }[]).forEach(r => {
      nextSizeCounts.all++;
      if (r.file_size == null) return;
      if (r.file_size < 10 * 1024 * 1024) nextSizeCounts.small++;
      else if (r.file_size < 50 * 1024 * 1024) nextSizeCounts.medium++;
      else nextSizeCounts.large++;
    });
    setSizeCounts(nextSizeCounts);
    setLoading(false);
  }, [buildQuery, filter, page]);

  useEffect(() => {
    aliveRef.current = true;
    void load();
    return () => { aliveRef.current = false; };
  }, [load]);

  // 30 秒自动刷新开关（RBACStack 日志表的自动刷新思路）。
  useEffect(() => {
    if (!autoRefresh) return;
    const timer = window.setInterval(() => { void load(); }, 30000);
    return () => window.clearInterval(timer);
  }, [autoRefresh, load]);

  function applyMemberSearch() {
    setPage(0);
    setMemberApplied(memberQuery);
  }

  // wo55-213 搜歌名时回到第 1 页。
  function applySongSearch() {
    setPage(0);
    setSongApplied(songQuery);
  }

  function changeFilter(next: string) {
    setFilter(next);
    setPage(0);
  }

  // wo55-274：切设备筛选时回到第 1 页。
  function changeDevice(next: string) {
    setDeviceFilter(next);
    setPage(0);
  }

  // wo55-279：切文件大小分档时回到第 1 页。
  function changeSize(next: 'all' | 'small' | 'medium' | 'large') {
    setSizeFilter(next);
    setPage(0);
  }

  function changeDate(from: string, to: string) {
    setDateFrom(from);
    setDateTo(to);
    setPage(0);
  }

  async function exportCsv() {
    setExporting(true);
    try {
      const { data, error } = await buildQuery(filter)
        .order('created_at', { ascending: false })
        .limit(1000);
      if (error) throw error;
      const list = ((data ?? []) as unknown) as Row[];
      const header = ['时间', '成员', '歌曲', '歌手', '歌 ID', '状态', '大小', '设备', '失败原因'];
      const lines = [header.map(csvCell).join(',')];
      list.forEach(r => {
        lines.push([
          new Date(r.created_at).toLocaleString(),
          r.site_username ?? '',
          r.song_name ?? '',
          r.artist ?? '',
          r.song_id ?? '',
          STATUS_LABEL[r.status] || r.status,
          fmtSize(r.file_size),
          r.device_label ?? '',
          r.error ?? '',
        ].map(csvCell).join(','));
      });
      const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = '音乐下载记录_' + new Date().toISOString().slice(0, 10) + '.csv';
      a.click();
      URL.revokeObjectURL(url);
      if (setMsg) setMsg('已导出 ' + list.length + ' 条下载记录（CSV，最多 1000 条）。');
    } catch (e) {
      if (setMsg) setMsg('导出失败：' + adminErrorMessage(e));
    } finally {
      setExporting(false);
    }
  }

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  // wo55-316：当前页下载记录按下载时间重排（只改展示顺序；时间缺失或
  // 非法时排最后，不影响分页与服务端查询）。
  const sortedRows = useMemo(() => {
    return [...rows].sort((a, b) => {
      const ta = new Date(a.created_at).getTime();
      const tb = new Date(b.created_at).getTime();
      const na = Number.isNaN(ta);
      const nb = Number.isNaN(tb);
      if (na && nb) return 0;
      if (na) return 1;
      if (nb) return -1;
      return timeSortNewest ? tb - ta : ta - tb;
    });
  }, [rows, timeSortNewest]);

  // wo55-274：设备 chips 选项（按条数降序）；当前选中的设备即使在其他筛选
  // 下暂无记录也保留在选项里，避免筛选中途选项消失。全部设备的条数取各
  // 设备分组之和（前 1000 条内统计，见下方提示）。
  const deviceOptions = useMemo(() => {
    const keys = Object.keys(deviceCounts);
    if (deviceFilter !== 'all' && !keys.includes(deviceFilter)) keys.push(deviceFilter);
    return keys.sort((a, b) => (deviceCounts[b] ?? 0) - (deviceCounts[a] ?? 0));
  }, [deviceCounts, deviceFilter]);
  const deviceAllCount = useMemo(() => Object.values(deviceCounts).reduce((sum, n) => sum + n, 0), [deviceCounts]);

  return (
    <div>
      <div className="admin-pro-panel">
        <h2 className="admin-pro-panel-title">音乐下载记录</h2>
        <p className="admin-pro-panel-sub">只读。记录来自「千栀音乐下载」下载页与 App：每次下载成功、失败、下不了都会记一条。服务端筛选分页，每页 {PAGE_SIZE} 条，共 {total} 条。</p>
        {/* wo55-323：下载记录按状态筛选 chips（全部 / 下载成功 / 下载失败 / 下不了 / 其他，附服务端 exact 条数；与设备/大小分档/歌名搜索/下载时间排序叠加）。 */}
        <div data-wo="wo55-323" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }} role="group" aria-label="按下载状态筛选下载记录">
          {FILTERS.map(([k, label]) => (
            <button
              key={k}
              type="button"
              aria-pressed={filter === k}
              onClick={() => changeFilter(k)}
              className={'admin-pro-chip' + (filter === k ? ' is-active' : '')}
            >
              {label}（{counts[k] ?? 0}）
            </button>
          ))}
        </div>
        {/* wo55-274：下载记录按设备筛选 chips（全部 + 各设备，附条数；与状态/日期/搜索叠加）。 */}
        <div data-wo="wo55-274" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }} role="group" aria-label="按设备筛选下载记录">
          <button
            type="button"
            aria-pressed={deviceFilter === 'all'}
            onClick={() => changeDevice('all')}
            className={'admin-pro-chip' + (deviceFilter === 'all' ? ' is-active' : '')}
          >
            全部设备（{deviceAllCount}）
          </button>
          {deviceOptions.map(key => (
            <button
              key={key}
              type="button"
              aria-pressed={deviceFilter === key}
              onClick={() => changeDevice(key)}
              className={'admin-pro-chip' + (deviceFilter === key ? ' is-active' : '')}
            >
              {key === '__unknown__' ? '未知设备' : key}（{deviceCounts[key] ?? 0}）
            </button>
          ))}
        </div>
        {/* wo55-279：下载记录按文件大小分档筛选 chips（全部 + 三档，附条数；服务端筛选，与状态/日期/搜索/设备叠加；大小为空的记录不进任何一档）。 */}
        <div data-wo="wo55-279" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }} role="group" aria-label="按文件大小筛选下载记录">
          <button
            type="button"
            aria-pressed={sizeFilter === 'all'}
            onClick={() => changeSize('all')}
            className={'admin-pro-chip' + (sizeFilter === 'all' ? ' is-active' : '')}
          >
            全部大小（{sizeCounts.all}）
          </button>
          <button
            type="button"
            aria-pressed={sizeFilter === 'small'}
            onClick={() => changeSize('small')}
            className={'admin-pro-chip' + (sizeFilter === 'small' ? ' is-active' : '')}
          >
            小于 10MB（{sizeCounts.small}）
          </button>
          <button
            type="button"
            aria-pressed={sizeFilter === 'medium'}
            onClick={() => changeSize('medium')}
            className={'admin-pro-chip' + (sizeFilter === 'medium' ? ' is-active' : '')}
          >
            10–50MB（{sizeCounts.medium}）
          </button>
          <button
            type="button"
            aria-pressed={sizeFilter === 'large'}
            onClick={() => changeSize('large')}
            className={'admin-pro-chip' + (sizeFilter === 'large' ? ' is-active' : '')}
          >
            大于 50MB（{sizeCounts.large}）
          </button>
        </div>
        {total > 1000 && <p className="admin-pro-panel-sub" style={{ margin: '6px 0 0' }}>设备与文件大小分档条数均按当前筛选的前 1000 条统计；总数超过 1000 条时可能不完整。</p>}
        <div className="opsx-filter-row">
          <div className="opsx-field">
            <label className="admin-pro-panel-sub" style={{ display: 'block', marginBottom: 4 }}>开始日期</label>
            <DateTimeField mode="date" value={dateFrom} onChange={v => changeDate(v, dateTo)} placeholder="开始日期" />
          </div>
          <div className="opsx-field">
            <label className="admin-pro-panel-sub" style={{ display: 'block', marginBottom: 4 }}>结束日期</label>
            <DateTimeField mode="date" value={dateTo} onChange={v => changeDate(dateFrom, v)} placeholder="结束日期" />
          </div>
          <div className="opsx-field">
            <label className="admin-pro-panel-sub" style={{ display: 'block', marginBottom: 4 }}>成员名</label>
            <input
              value={memberQuery}
              onChange={e => setMemberQuery(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') applyMemberSearch(); }}
              placeholder="输入成员名后点搜索"
              style={{ width: '100%', boxSizing: 'border-box', font: 'inherit', fontSize: 13.5, padding: '9px 11px', border: '1px solid #d5dae0', borderRadius: 10 }}
            />
          </div>
          {/* wo55-213 歌名搜索框，放在成员名输入框旁。 */}
          <div className="opsx-field" data-wo="wo55-213">
            <label className="admin-pro-panel-sub" style={{ display: 'block', marginBottom: 4 }}>歌名</label>
            <input
              value={songQuery}
              onChange={e => setSongQuery(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') applySongSearch(); }}
              placeholder="输入歌名后点搜索"
              style={{ width: '100%', boxSizing: 'border-box', font: 'inherit', fontSize: 13.5, padding: '9px 11px', border: '1px solid #d5dae0', borderRadius: 10 }}
            />
          </div>
        </div>
        <div className="opsx-filter-row">
          <button type="button" className="mini" onClick={applyMemberSearch}>搜索成员</button>
          <button type="button" className="mini" onClick={applySongSearch}>搜索歌名</button>
          <button type="button" className="mini ghost" onClick={() => { setMemberQuery(''); setMemberApplied(''); setSongQuery(''); setSongApplied(''); setDateFrom(''); setDateTo(''); setDeviceFilter('all'); setSizeFilter('all'); setPage(0); }}>清除筛选</button>
          <button type="button" className="mini ghost" onClick={() => { setMsg && setMsg(''); void load(); }}>刷新</button>
          <button type="button" className="mini ghost" disabled={exporting} onClick={() => void exportCsv()}>
            {exporting ? '导出中…' : '导出 CSV'}
          </button>
          <button
            type="button"
            className={autoRefresh ? 'mini' : 'mini ghost'}
            aria-pressed={autoRefresh}
            onClick={() => setAutoRefresh(v => !v)}
          >
            {autoRefresh ? '自动刷新：开（30 秒）' : '自动刷新：关'}
          </button>
          {/* wo55-316：下载记录按下载时间排序切换（最新在前 / 最早在前；只改当前页展示顺序）。 */}
          <button type="button" className="mini ghost" data-wo="wo55-316" aria-pressed={!timeSortNewest}
            onClick={() => setTimeSortNewest(v => !v)}
            title="下载时间排序：切换下载记录按下载时间的排序（只改当前页展示顺序）">
            {timeSortNewest ? '下载时间最新在前 ↓' : '下载时间最早在前 ↑'}
          </button>
        </div>
      </div>

      {loading && <div className="admin-pro-panel"><p className="admin-pro-panel-sub">正在读取…</p></div>}
      {!loading && err && <div className="admin-pro-panel"><p className="admin-pro-panel-sub">{err}</p></div>}
      {!loading && !err && rows.length === 0 && <div className="admin-pro-panel"><p className="admin-pro-panel-sub">暂无符合条件的记录。有人在下载页点过下载后，这里会出现记录。</p></div>}

      {/* 主列：成员 / 歌曲 / 时间 / 状态；次要列（歌 ID、大小、设备、原因）折叠进展开行。 */}
      {/* wo55-316：列表按 sortedRows 渲染（下载时间排序只改当前页展示顺序）。 */}
      {sortedRows.map(r => {
        const expanded = expandedId === r.id;
        return (
          <div key={r.id} className="admin-pro-panel">
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 14 }}>{r.song_name || '（未知歌名）'}{r.artist ? ' — ' + r.artist : ''}</strong>
              <span className={'admin-pro-status-pill ' + (r.status === 'success' ? 'is-healthy' : r.status === 'failed' ? 'is-error' : 'is-warning')}>
                {STATUS_LABEL[r.status] || r.status}
              </span>
            </div>
            <p className="admin-pro-panel-sub" style={{ margin: '6px 0 0' }}>
              成员：{r.site_username || '—'} · {new Date(r.created_at).toLocaleString()}
            </p>
            <div style={{ marginTop: 8 }}>
              <button type="button" className="mini ghost" onClick={() => setExpandedId(expanded ? null : r.id)}>
                {expanded ? '收起详情' : '查看详情'}
              </button>
            </div>
            {expanded && (
              <div style={{ marginTop: 10 }}>
                <dl className="admin-pro-detail-list">
                  <div className="admin-pro-detail-row"><span>歌 ID</span><span>{r.song_id}</span></div>
                  <div className="admin-pro-detail-row"><span>大小</span><span>{fmtSize(r.file_size)}</span></div>
                  <div className="admin-pro-detail-row"><span>设备</span><span>{r.device_label || '—'}</span></div>
                  {r.error && <div className="admin-pro-detail-row"><span>失败原因</span><span>{r.error}</span></div>}
                </dl>
                <div className="admin-pro-panel-sub" style={{ fontSize: 11.5, margin: '8px 0 4px' }}>原始记录（只读 JSON）</div>
                <pre className="opsx-mono" style={{ margin: 0, padding: '9px 11px', background: '#f8fafc', border: '1px solid #eef2f7', borderRadius: 10, whiteSpace: 'pre-wrap' }}>
                  {JSON.stringify(r, null, 2)}
                </pre>
              </div>
            )}
          </div>
        );
      })}

      {!loading && !err && total > 0 && (
        <div className="admin-pro-panel">
          <div className="opsx-pager">
            <button type="button" className="mini ghost" disabled={page === 0} onClick={() => setPage(p => Math.max(0, p - 1))}>上一页</button>
            <span className="admin-pro-panel-sub">第 {page + 1} / {pageCount} 页 · 共 {total} 条</span>
            <button type="button" className="mini ghost" disabled={page + 1 >= pageCount} onClick={() => setPage(p => Math.min(pageCount - 1, p + 1))}>下一页</button>
          </div>
        </div>
      )}
    </div>
  );
}
