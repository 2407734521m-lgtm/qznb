import { adminErrorMessage } from '../lib/errorMessage';
import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSignedUrls } from '../lib/media';
import { confirmDialog, promptDialog } from '../lib/dialog';
import { mut, rowBtn, timeAgo } from '../pages/admin/shared';
import AdminProTable from './admin-pro/AdminProTable';

/**
 * 内容管理（批次1-C）：相册照片 / 时间线 / 心愿 / 时光胶囊的统一审核。
 * 隐藏、恢复、删除（软删）、撤销删除全部走 admin_moderate_content RPC，
 * 权限与审计在后端完成；胶囊只显示元数据，永不显示内容。
 */

// Pro 重做：集合切换 + 状态筛选 + 表格（payloadcms/payload 的内容集合
// 管理思路，约 46.2k stars，MIT，只借版式、不装 Payload）：四集合改
// chips 切换，行内搜当前页、状态药丸、行内操作；服务端分页与 RPC 口径
// 一字不动。胶囊仍只显示元数据。
const CONTENT_STATUS_PILL: Record<string, string> = {
  visible: 'is-healthy',
  hidden: 'is-warning',
  deleted: 'is-error',
};

type Kind = 'album_photo' | 'timeline' | 'wish' | 'capsule';
type StatusFilter = 'all' | 'visible' | 'hidden' | 'deleted';
type Action = 'hide' | 'restore' | 'delete' | 'undelete';

interface ContentRow {
  id: number;
  created_at: string;
  hidden_at: string | null;
  hidden_reason: string | null;
  deleted_at: string | null;
  authorId: string | null;
  title: string;
  summary: string;
  extra: string;
  photoPath: string | null;
}

const PAGE_SIZE = 20;

const KINDS: [Kind, string][] = [
  ['album_photo', '相册照片'],
  ['timeline', '时间线'],
  ['wish', '心愿'],
  ['capsule', '时光胶囊'],
];

const STATUS_FILTERS: [StatusFilter, string][] = [
  ['all', '全部'],
  ['visible', '正常'],
  ['hidden', '已隐藏'],
  ['deleted', '已删除'],
];

const btnStyle: React.CSSProperties = { minHeight: 44, padding: '0 14px' };

function statusOf(row: ContentRow): 'visible' | 'hidden' | 'deleted' {
  if (row.deleted_at) return 'deleted';
  if (row.hidden_at) return 'hidden';
  return 'visible';
}

function statusBadge(row: ContentRow) {
  const status = statusOf(row);
  if (status === 'deleted') return { text: '已删除', color: '#b91c1c', bg: 'rgba(185,28,28,.10)' };
  if (status === 'hidden') return { text: '已隐藏', color: '#b45309', bg: 'rgba(180,83,9,.12)' };
  return { text: '正常', color: '#15803d', bg: 'rgba(21,128,61,.10)' };
}

export default function AdminContentManager({ setMsg, setUndoableMsg }: {
  setMsg: (s: string) => void;
  setUndoableMsg?: (s: string, auditId: number) => void;
}) {
  const [kind, setKind] = useState<Kind>('album_photo');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<ContentRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});

  const photoUrls = useSignedUrls('media', rows.map(row => row.photoPath));

  async function loadNames(authorIds: (string | null)[]) {
    const ids = [...new Set(authorIds.filter((id): id is string => !!id))];
    if (!ids.length) return;
    const { data } = await supabase.rpc('member_directory', { q: '', lim: 200, skip: 0 });
    const map: Record<string, string> = {};
    ((data ?? []) as any[]).forEach((x: any) => { map[x.id] = x.display_name ?? x.username; });
    setNames(prev => ({ ...prev, ...map }));
  }

  function applyStatusFilter<T extends { is: (col: string, val: null) => T; not: (col: string, op: string, val: null) => T }>(query: T): T {
    if (statusFilter === 'visible') return query.is('hidden_at', null).is('deleted_at', null);
    if (statusFilter === 'hidden') return query.not('hidden_at', 'is', null).is('deleted_at', null);
    if (statusFilter === 'deleted') return query.not('deleted_at', 'is', null);
    return query;
  }

  async function load() {
    setLoading(true);
    const from = page * PAGE_SIZE;
    const to = from + PAGE_SIZE - 1;
    let nextRows: ContentRow[] = [];
    let nextTotal = 0;

    if (kind === 'album_photo') {
      const query = applyStatusFilter(
        supabase.from('album_photos')
          .select('id, album_id, photo_url, caption, uploaded_by, created_at, hidden_at, hidden_reason, deleted_at', { count: 'exact' })
          .order('created_at', { ascending: false }),
      );
      const { data, count, error } = await query.range(from, to);
      if (error) { setMsg('相册照片加载失败：' + adminErrorMessage(error)); setLoading(false); return; }
      nextTotal = count ?? 0;
      nextRows = (data ?? []).map((r: any) => ({
        id: r.id,
        created_at: r.created_at,
        hidden_at: r.hidden_at,
        hidden_reason: r.hidden_reason,
        deleted_at: r.deleted_at,
        authorId: r.uploaded_by,
        title: r.caption?.trim() ? r.caption : `相册 #${r.album_id} 的照片`,
        summary: r.caption?.trim() ? `相册 #${r.album_id}` : '无说明文字',
        extra: `照片 #${r.id}`,
        photoPath: r.photo_url,
      }));
    } else if (kind === 'timeline') {
      const query = applyStatusFilter(
        supabase.from('timelines')
          .select('id, profile_id, happened_on, title, content, media_url, created_at, hidden_at, hidden_reason, deleted_at', { count: 'exact' })
          .order('created_at', { ascending: false }),
      );
      const { data, count, error } = await query.range(from, to);
      if (error) { setMsg('时间线加载失败：' + adminErrorMessage(error)); setLoading(false); return; }
      nextTotal = count ?? 0;
      nextRows = (data ?? []).map((r: any) => ({
        id: r.id,
        created_at: r.created_at,
        hidden_at: r.hidden_at,
        hidden_reason: r.hidden_reason,
        deleted_at: r.deleted_at,
        authorId: r.profile_id,
        title: r.title || '（无标题）',
        summary: (r.content ?? '').slice(0, 120) || '无文字内容',
        extra: `发生于 ${r.happened_on}${r.media_url ? ' · 带媒体' : ''}`,
        photoPath: null,
      }));
    } else if (kind === 'wish') {
      const query = applyStatusFilter(
        supabase.from('wishes')
          .select('id, author_id, content, likes, created_at, hidden_at, hidden_reason, deleted_at', { count: 'exact' })
          .order('created_at', { ascending: false }),
      );
      const { data, count, error } = await query.range(from, to);
      if (error) { setMsg('心愿加载失败：' + adminErrorMessage(error)); setLoading(false); return; }
      nextTotal = count ?? 0;
      nextRows = (data ?? []).map((r: any) => ({
        id: r.id,
        created_at: r.created_at,
        hidden_at: r.hidden_at,
        hidden_reason: r.hidden_reason,
        deleted_at: r.deleted_at,
        authorId: r.author_id,
        title: (r.content ?? '').slice(0, 60) || '（空心愿）',
        summary: (r.content ?? '').slice(0, 120),
        extra: `点赞 ${r.likes ?? 0}`,
        photoPath: null,
      }));
    } else {
      const { data, error } = await supabase.rpc('admin_list_time_capsules_meta');
      if (error) { setMsg('时光胶囊加载失败：' + adminErrorMessage(error)); setLoading(false); return; }
      const all: ContentRow[] = ((data ?? []) as any[]).map((r: any) => ({
        id: r.id,
        created_at: r.created_at,
        hidden_at: r.hidden_at,
        hidden_reason: r.hidden_reason,
        deleted_at: r.deleted_at,
        authorId: r.author_id,
        title: r.title || '（无标题）',
        summary: '胶囊内容不在后台显示',
        extra: `开启于 ${r.open_at} · ${r.is_public ? '公开' : '私密'}`,
        photoPath: null,
      }));
      const filtered = statusFilter === 'all' ? all : all.filter(row => statusOf(row) === statusFilter);
      nextTotal = filtered.length;
      nextRows = filtered.slice(from, to + 1);
    }

    setRows(nextRows);
    setTotal(nextTotal);
    setLoading(false);
    void loadNames(nextRows.map(row => row.authorId));
  }

  useEffect(() => { void load(); }, [kind, statusFilter, page]);

  function switchKind(next: Kind) {
    setKind(next);
    setPage(0);
  }

  function switchStatus(next: StatusFilter) {
    setStatusFilter(next);
    setPage(0);
  }

  async function moderate(row: ContentRow, action: Action) {
    let reason: string | null = null;
    if (action === 'hide') {
      reason = await promptDialog('隐藏这条内容？成员将看不到它（作者本人仍可见并会看到隐藏提示）。可填写隐藏原因：', {
        placeholder: '隐藏原因（可留空）',
        confirmText: '确认隐藏',
      });
      if (reason === null) return;
    } else if (action === 'delete') {
      const ok = await confirmDialog(
        kind === 'capsule'
          ? '删除这封胶囊？删除后成员不可见；胶囊删除会同时隐藏，撤销删除后还需点「恢复」才完全可见。'
          : '删除这条内容？这是软删除，成员将看不到它，之后可撤销删除。',
        { danger: true, confirmText: '确认删除' },
      );
      if (!ok) return;
    } else if (action === 'restore') {
      if (!(await confirmDialog('恢复这条内容？恢复后成员可正常看到。', { confirmText: '确认恢复' }))) return;
    } else {
      if (!(await confirmDialog('撤销删除？内容将回到删除前的状态。', { confirmText: '确认撤销' }))) return;
    }

    setBusyId(row.id);
    const { data, error } = await supabase.rpc('admin_moderate_content', {
      p_kind: kind,
      p_id: String(row.id),
      p_action: action,
      p_reason: reason ?? undefined,
    });
    setBusyId(null);
    if (error) { setMsg('操作失败：' + adminErrorMessage(error)); return; }
    const doneText: Record<Action, string> = {
      hide: '已隐藏。',
      restore: '已恢复。',
      delete: '已删除（软删，可撤销）。',
      undelete: '已撤销删除。',
    };
    const auditId = (data as any)?.audit_id;
    if (setUndoableMsg && typeof auditId === 'number') setUndoableMsg(doneText[action], auditId);
    else setMsg(doneText[action]);
    await load();
  }

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const kindLabel = KINDS.find(([k]) => k === kind)?.[1] ?? '';

  return (
    <div>
      <section className="admin-pro-panel">
        <div className="admin-pro-panel-head">
          <div><h3 className="admin-pro-panel-title">内容管理</h3><p className="admin-pro-panel-sub">相册照片 / 时间线 / 心愿 / 时光胶囊统一审核。隐藏后只有作者本人与管理员能看到（作者会看到「已被管理员隐藏」提示）；删除是软删除，可撤销。时光胶囊只显示标题等元数据，内容不在后台展示。所有操作都会写入审计日志。</p></div>
          <span className="admin-pro-panel-count">共 {total} 条</span>
        </div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          {KINDS.map(([k, label]) => (
            <button key={k} type="button" className={['admin-pro-chip', kind === k ? 'is-active' : ''].join(' ')} aria-pressed={kind === k} style={btnStyle} onClick={() => switchKind(k)}>
              {label}
            </button>
          ))}
        </div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
          {STATUS_FILTERS.map(([s, label]) => (
            <button key={s} type="button" className={['admin-pro-chip', statusFilter === s ? 'is-active' : ''].join(' ')} aria-pressed={statusFilter === s} style={btnStyle} onClick={() => switchStatus(s)}>
              {label}
            </button>
          ))}
          <button className="mini ghost" style={btnStyle} disabled={loading} onClick={() => void load()}>
            {loading ? '刷新中…' : '刷新'}
          </button>
        </div>
      </section>

      {loading && <section className="admin-pro-panel"><p style={mut}>正在加载{kindLabel}…</p></section>}
      {!loading && (
        <section className="admin-pro-panel">
          <AdminProTable<ContentRow>
            columns={[
              { key: 'content', label: '内容', render: row => {
                const thumb = row.photoPath ? photoUrls[row.photoPath] : undefined;
                return <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                  {kind === 'album_photo' && (
                    thumb
                      ? <img src={thumb} alt="" style={{ width: 72, height: 72, objectFit: 'cover', borderRadius: 12, flex: '0 0 auto' }} />
                      : <div style={{ width: 72, height: 72, borderRadius: 12, flex: '0 0 auto', display: 'grid', placeItems: 'center', background: 'var(--admin-surface-muted, #f1f5f9)', color: 'var(--admin-muted, #64748b)', fontSize: 12 }}>加载中</div>
                  )}
                  <div style={{ minWidth: 0 }}>
                    <div className="admin-pro-cell-text"><strong>{row.title}</strong></div>
                    {row.summary && row.summary !== row.title && (
                      <div className="admin-pro-cell-text" style={{ fontWeight: 400 }}>{row.summary}</div>
                    )}
                    <div className="admin-pro-cell-sub">{row.extra}</div>
                  </div>
                </div>;
              } },
              { key: 'author', label: '作者', render: row => <span className="admin-pro-cell-text">{names[row.authorId ?? ''] ?? '成员'}</span> },
              { key: 'status', label: '状态', render: row => {
                const badge = statusBadge(row);
                const status = statusOf(row);
                return <>
                  <span className={['admin-pro-status-pill', CONTENT_STATUS_PILL[status] ?? 'is-waiting'].join(' ')}>{badge.text}</span>
                  {row.hidden_at && (
                    <div className="admin-pro-cell-sub">隐藏于 {timeAgo(row.hidden_at)}{row.hidden_reason ? ` · 原因：${row.hidden_reason}` : ''}</div>
                  )}
                  {row.deleted_at && (
                    <div className="admin-pro-cell-sub">删除于 {timeAgo(row.deleted_at)}</div>
                  )}
                </>;
              } },
              { key: 'created_at', label: '时间', render: row => <span className="admin-pro-cell-text">{timeAgo(row.created_at)}</span> },
              { key: 'actions', label: '操作', render: row => {
                const status = statusOf(row);
                const busy = busyId === row.id;
                return <div style={rowBtn}>
                  {status === 'visible' && (
                    <>
                      <button className="mini ghost" style={btnStyle} disabled={busy} onClick={() => void moderate(row, 'hide')}>隐藏</button>
                      <button className="mini ghost" style={btnStyle} disabled={busy} onClick={() => void moderate(row, 'delete')}>删除</button>
                    </>
                  )}
                  {status === 'hidden' && (
                    <>
                      <button className="mini" style={btnStyle} disabled={busy} onClick={() => void moderate(row, 'restore')}>恢复</button>
                      <button className="mini ghost" style={btnStyle} disabled={busy} onClick={() => void moderate(row, 'delete')}>删除</button>
                    </>
                  )}
                  {status === 'deleted' && (
                    <button className="mini" style={btnStyle} disabled={busy} onClick={() => void moderate(row, 'undelete')}>撤销删除</button>
                  )}
                  {busy && <span style={mut}>处理中…</span>}
                </div>;
              } },
            ]}
            rows={rows}
            rowKey={row => `${kind}-${row.id}`}
            searchKeys={row => [row.title, row.summary, row.extra, names[row.authorId ?? ''] ?? ''].join(' ')}
            searchPlaceholder={`搜索当前页的${kindLabel}：标题、内容或作者…`}
            pageSize={PAGE_SIZE}
            emptyText={`没有符合条件的${kindLabel}`}
            ariaLabel={`${kindLabel}列表`}
          />
          <div className="admin-pro-table-pager">
            <button className="mini ghost" style={btnStyle} disabled={page <= 0 || loading} onClick={() => setPage(p => Math.max(0, p - 1))}>上一页</button>
            <span style={mut}>第 {page + 1} / {pageCount} 页 · 共 {total} 条</span>
            <button className="mini ghost" style={btnStyle} disabled={page + 1 >= pageCount || loading} onClick={() => setPage(p => p + 1)}>下一页</button>
          </div>
        </section>
      )}
    </div>
  );
}
