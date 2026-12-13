import { adminErrorMessage } from '../lib/errorMessage';
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { card, h3, mut } from '../pages/admin/shared';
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

const FILTERS: [string, string][] = [
  ['all', '全部'],
  ['success', '下载成功'],
  ['failed', '下载失败'],
  ['unavailable', '下不了'],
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
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<Record<string, number>>({ all: 0, success: 0, failed: 0, unavailable: 0 });
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);

  const aliveRef = useRef(true);

  // 服务端筛选：状态 / 日期范围 / 成员名（site_username 模糊匹配）。
  const buildQuery = useCallback((status: string, head = false) => {
    let query = supabase.from('music_download_logs').select(head ? 'id' : COLUMNS, { count: 'exact', head });
    if (status !== 'all') query = query.eq('status', status);
    if (dateFrom) query = query.gte('created_at', new Date(dateFrom + 'T00:00:00').toISOString());
    if (dateTo) query = query.lte('created_at', new Date(dateTo + 'T23:59:59').toISOString());
    if (memberApplied.trim()) query = query.ilike('site_username', '%' + memberApplied.trim().replace(/[%_]/g, '') + '%');
    return query;
  }, [dateFrom, dateTo, memberApplied]);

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

  function changeFilter(next: string) {
    setFilter(next);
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

  return (
    <div>
      <div style={card}>
        <h3 style={h3}>音乐下载记录</h3>
        <p style={mut}>只读。记录来自「千栀音乐下载」下载页与 App：每次下载成功、失败、下不了都会记一条。服务端筛选分页，每页 {PAGE_SIZE} 条，共 {total} 条。</p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
          {FILTERS.map(([k, label]) => (
            <button
              key={k}
              type="button"
              aria-pressed={filter === k}
              onClick={() => changeFilter(k)}
              style={{
                border: '1px solid #e2e8f0', borderRadius: 999, padding: '6px 14px', fontSize: 13,
                background: filter === k ? '#f6c453' : '#fff', color: filter === k ? '#4a3716' : '#22314a', cursor: 'pointer',
              }}
            >
              {label}（{counts[k] ?? 0}）
            </button>
          ))}
        </div>
        <div className="opsx-filter-row">
          <div className="opsx-field">
            <label style={{ ...mut, display: 'block', marginBottom: 4 }}>开始日期</label>
            <DateTimeField mode="date" value={dateFrom} onChange={v => changeDate(v, dateTo)} placeholder="开始日期" />
          </div>
          <div className="opsx-field">
            <label style={{ ...mut, display: 'block', marginBottom: 4 }}>结束日期</label>
            <DateTimeField mode="date" value={dateTo} onChange={v => changeDate(dateFrom, v)} placeholder="结束日期" />
          </div>
          <div className="opsx-field">
            <label style={{ ...mut, display: 'block', marginBottom: 4 }}>成员名</label>
            <input
              value={memberQuery}
              onChange={e => setMemberQuery(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') applyMemberSearch(); }}
              placeholder="输入成员名后点搜索"
              style={{ width: '100%', boxSizing: 'border-box', font: 'inherit', fontSize: 13.5, padding: '9px 11px', border: '1px solid #d5dae0', borderRadius: 10 }}
            />
          </div>
        </div>
        <div className="opsx-filter-row">
          <button type="button" className="mini" onClick={applyMemberSearch}>搜索成员</button>
          <button type="button" className="mini ghost" onClick={() => { setMemberQuery(''); setMemberApplied(''); setDateFrom(''); setDateTo(''); setPage(0); }}>清除筛选</button>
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
        </div>
      </div>

      {loading && <div style={card}><p style={mut}>正在读取…</p></div>}
      {!loading && err && <div style={card}><p style={mut}>{err}</p></div>}
      {!loading && !err && rows.length === 0 && <div style={card}><p style={mut}>暂无符合条件的记录。有人在下载页点过下载后，这里会出现记录。</p></div>}

      {/* 主列：成员 / 歌曲 / 时间 / 状态；次要列（歌 ID、大小、设备、原因）折叠进展开行。 */}
      {rows.map(r => {
        const expanded = expandedId === r.id;
        return (
          <div key={r.id} style={card}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 14 }}>{r.song_name || '（未知歌名）'}{r.artist ? ' — ' + r.artist : ''}</strong>
              <span className={'opsx-badge ' + (r.status === 'success' ? 'opsx-badge-ok' : r.status === 'failed' ? 'opsx-badge-bad' : 'opsx-badge-warn')}>
                {STATUS_LABEL[r.status] || r.status}
              </span>
            </div>
            <p style={{ ...mut, margin: '6px 0 0' }}>
              成员：{r.site_username || '—'} · {new Date(r.created_at).toLocaleString()}
            </p>
            <div style={{ marginTop: 8 }}>
              <button type="button" className="mini ghost" onClick={() => setExpandedId(expanded ? null : r.id)}>
                {expanded ? '收起详情' : '查看详情'}
              </button>
            </div>
            {expanded && (
              <div style={{ marginTop: 10 }}>
                <dl style={{ margin: 0, fontSize: 12.5, lineHeight: 1.9 }}>
                  <div><dt style={{ display: 'inline', color: '#64748b' }}>歌 ID：</dt><dd style={{ display: 'inline', margin: 0 }}>{r.song_id}</dd></div>
                  <div><dt style={{ display: 'inline', color: '#64748b' }}>大小：</dt><dd style={{ display: 'inline', margin: 0 }}>{fmtSize(r.file_size)}</dd></div>
                  <div><dt style={{ display: 'inline', color: '#64748b' }}>设备：</dt><dd style={{ display: 'inline', margin: 0 }}>{r.device_label || '—'}</dd></div>
                  {r.error && <div><dt style={{ display: 'inline', color: '#b0404f' }}>失败原因：</dt><dd style={{ display: 'inline', margin: 0 }}>{r.error}</dd></div>}
                </dl>
                <div style={{ ...mut, fontSize: 11.5, margin: '8px 0 4px' }}>原始记录（只读 JSON）</div>
                <pre className="opsx-mono" style={{ margin: 0, padding: '9px 11px', background: '#f8fafc', border: '1px solid #eef2f7', borderRadius: 10, whiteSpace: 'pre-wrap' }}>
                  {JSON.stringify(r, null, 2)}
                </pre>
              </div>
            )}
          </div>
        );
      })}

      {!loading && !err && total > 0 && (
        <div style={card}>
          <div className="opsx-pager">
            <button type="button" className="mini ghost" disabled={page === 0} onClick={() => setPage(p => Math.max(0, p - 1))}>上一页</button>
            <span style={mut}>第 {page + 1} / {pageCount} 页 · 共 {total} 条</span>
            <button type="button" className="mini ghost" disabled={page + 1 >= pageCount} onClick={() => setPage(p => Math.min(pageCount - 1, p + 1))}>下一页</button>
          </div>
        </div>
      )}
    </div>
  );
}
