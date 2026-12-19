import { adminErrorMessage } from '../lib/errorMessage';
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSignedUrls } from '../lib/media';
import { confirmDialog, promptDialog } from '../lib/dialog';
import { mut, rowBtn, timeAgo } from '../pages/admin/shared';
import AdminProTable from './admin-pro/AdminProTable';
import AdminDateTimePicker from './AdminDateTimePicker';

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
  // wo55-207：全库搜索关键字（服务端 ilike，胶囊本地过滤）；搜索时回到第 1 页
  const [query, setQuery] = useState('');
  // wo55-208：批量隐藏/删除进行中
  const [batchBusy, setBatchBusy] = useState(false);
  // wo55-272：内容列表按发布时间范围筛选（只影响展示：只筛当前页已加载
  // 的行，不改服务端查询、不删内容；时间取行已有的 created_at）。
  const [contentDateOpen, setContentDateOpen] = useState(false);
  const [contentFrom, setContentFrom] = useState('');
  const [contentTo, setContentTo] = useState('');
  // wo55-314：内容列表按作者筛选 chips（从当前已加载行派生作者，附各作
  // 者条数；与 wo55-207 的全库搜索、状态筛选、发布时间筛选叠加；作者名
  // 取 names 表，取不到显示「成员」，作者为空的归为「未知作者」）。
  const [authorFilter, setAuthorFilter] = useState('all');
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

  // wo55-207：ilike 通配符转义；or() 里含逗号/括号/引号的值加双引号，避免解析错位
  function escapeLike(value: string): string {
    return value.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
  }

  function ilikePattern(value: string): string {
    return `%${escapeLike(value)}%`;
  }

  function orIlike(columns: string[], value: string): string {
    const pattern = ilikePattern(value);
    const rendered = /[(),"]/.test(pattern) ? `"${pattern.replace(/"/g, '\\"')}"` : pattern;
    return columns.map(col => `${col}.ilike.${rendered}`).join(',');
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
    // wo55-207：搜索关键字（去首尾空格）；为空时不加搜索条件
    const q = query.trim();
    let nextRows: ContentRow[] = [];
    let nextTotal = 0;

    if (kind === 'album_photo') {
      // wo55-207：相册按 caption 走服务端 ilike
      const base = supabase.from('album_photos')
        .select('id, album_id, photo_url, caption, uploaded_by, created_at, hidden_at, hidden_reason, deleted_at', { count: 'exact' })
        .order('created_at', { ascending: false });
      const query = applyStatusFilter(q ? base.ilike('caption', ilikePattern(q)) : base);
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
      // wo55-207：时间线按 title/content 走服务端 ilike
      const base = supabase.from('timelines')
        .select('id, profile_id, happened_on, title, content, media_url, created_at, hidden_at, hidden_reason, deleted_at', { count: 'exact' })
        .order('created_at', { ascending: false });
      const query = applyStatusFilter(q ? base.or(orIlike(['title', 'content'], q)) : base);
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
      // wo55-207：心愿按 content 走服务端 ilike
      const base = supabase.from('wishes')
        .select('id, author_id, content, likes, created_at, hidden_at, hidden_reason, deleted_at', { count: 'exact' })
        .order('created_at', { ascending: false });
      const query = applyStatusFilter(q ? base.ilike('content', ilikePattern(q)) : base);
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
      // wo55-207：胶囊在 RPC 返回的全部元数据里本地过滤（标题/附加信息/作者/隐藏原因）
      const searched = q
        ? all.filter(row => [row.title, row.extra, row.authorId ?? '', row.hidden_reason ?? ''].join(' ').toLocaleLowerCase().includes(q.toLocaleLowerCase()))
        : all;
      const filtered = statusFilter === 'all' ? searched : searched.filter(row => statusOf(row) === statusFilter);
      nextTotal = filtered.length;
      nextRows = filtered.slice(from, to + 1);
    }

    setRows(nextRows);
    setTotal(nextTotal);
    setLoading(false);
    void loadNames(nextRows.map(row => row.authorId));
  }

  // wo55-207：搜索关键字变化时重新加载（搜索时回到第 1 页由输入框 onChange 保证）
  useEffect(() => { void load(); }, [kind, statusFilter, page, query]);

  function switchKind(next: Kind) {
    setKind(next);
    setPage(0);
    // wo55-314：切集合后作者筛选回到全部（各集合作者不同，旧筛选无意义）。
    setAuthorFilter('all');
  }

  function switchStatus(next: StatusFilter) {
    setStatusFilter(next);
    setPage(0);
    // wo55-314：切状态后作者筛选回到全部，避免旧筛选把新列表筛空。
    setAuthorFilter('all');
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

  // wo55-208：批量隐藏/删除，逐条调现有 admin_moderate_content RPC，汇总成功/失败数
  async function batchModerate(selected: ContentRow[], action: 'hide' | 'delete') {
    if (!selected.length || batchBusy) return;
    let reason: string | null = null;
    if (action === 'hide') {
      reason = await promptDialog(`批量隐藏这 ${selected.length} 条内容？成员将看不到它们（作者本人仍可见并会看到隐藏提示）。可填写统一的隐藏原因：`, {
        placeholder: '隐藏原因（可留空）',
        confirmText: '确认隐藏',
      });
      if (reason === null) return;
    } else {
      // wo55-208：批量删除前站内二次确认
      const ok = await confirmDialog(`批量删除这 ${selected.length} 条内容？这是软删除，成员将看不到它们，之后可逐条撤销删除。`, {
        danger: true,
        confirmText: '确认删除',
      });
      if (!ok) return;
    }
    setBatchBusy(true);
    setMsg('');
    let okCount = 0;
    let failCount = 0;
    for (const row of selected) {
      const { error } = await supabase.rpc('admin_moderate_content', {
        p_kind: kind,
        p_id: String(row.id),
        p_action: action,
        p_reason: reason ?? undefined,
      });
      if (error) failCount++;
      else okCount++;
    }
    setBatchBusy(false);
    setMsg(`批量${action === 'hide' ? '隐藏' : '删除'}完成：成功 ${okCount} 条${failCount ? `，失败 ${failCount} 条` : ''}。`);
    await load();
  }

  // wo55-321：批量恢复，对已选内容逐条调现有恢复逻辑，汇总成功/失败/跳过数。
  // 口径：只恢复已隐藏或已删除的已选项，未隐藏（正常）的跳过并在结果里写清跳过数；
  // 批量前用站内 confirmDialog 二次确认。
  // 注意 admin_moderate_content 的 'restore' 只清 hidden_at，不清 deleted_at
  // （见 supabase/migrations/20261205090000_admin_content_moderation.sql）：
  // 已删除的行单调 'restore' 仍是已删除、不会重新可见。因此已删除的行先调
  // 'undelete' 再调 'restore'（胶囊删除时同时置隐藏，undelete 后仍隐藏，
  // 必须再 restore 才完全可见；其余集合 restore 是无害的空操作）。单条操作栏
  // 也是同一口径：已删除行只给「撤销删除」，隐藏行只给「恢复」。
  async function batchRestore(selected: ContentRow[]) {
    if (!selected.length || batchBusy) return;
    const targets = selected.filter(row => statusOf(row) !== 'visible');
    const skipped = selected.length - targets.length;
    if (!targets.length) { setMsg(`所选 ${selected.length} 条内容都未隐藏，无需恢复。`); return; }
    const hiddenCount = targets.filter(row => statusOf(row) === 'hidden').length;
    const deletedCount = targets.length - hiddenCount;
    const ok = await confirmDialog(
      `批量恢复这 ${targets.length} 条内容？其中已隐藏 ${hiddenCount} 条将恢复可见` +
      (deletedCount ? `，已删除 ${deletedCount} 条将先撤销删除再恢复` : '') +
      `；${skipped ? `未隐藏的 ${skipped} 条将跳过。` : '恢复后成员可正常看到。'}`,
      { confirmText: '确认恢复' },
    );
    if (!ok) return;
    setBatchBusy(true);
    setMsg('');
    let okCount = 0;
    let failCount = 0;
    for (const row of targets) {
      let failed = false;
      if (statusOf(row) === 'deleted') {
        const { error: undeleteError } = await supabase.rpc('admin_moderate_content', {
          p_kind: kind,
          p_id: String(row.id),
          p_action: 'undelete',
        });
        if (undeleteError) failed = true;
        else {
          const { error: restoreError } = await supabase.rpc('admin_moderate_content', {
            p_kind: kind,
            p_id: String(row.id),
            p_action: 'restore',
          });
          if (restoreError) failed = true;
        }
      } else {
        const { error } = await supabase.rpc('admin_moderate_content', {
          p_kind: kind,
          p_id: String(row.id),
          p_action: 'restore',
        });
        if (error) failed = true;
      }
      if (failed) failCount++;
      else okCount++;
    }
    setBatchBusy(false);
    setMsg(`批量恢复完成：成功 ${okCount} 条${failCount ? `，失败 ${failCount} 条` : ''}${skipped ? `，跳过 ${skipped} 条未隐藏内容` : ''}。`);
    await load();
  }

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const kindLabel = KINDS.find(([k]) => k === kind)?.[1] ?? '';
  // wo55-207：搜索框占位文案按集合区分搜索字段
  const searchPlaceholder = kind === 'album_photo'
    ? '搜索相册照片说明文字…'
    : kind === 'timeline'
      ? '搜索时间线标题或内容…'
      : kind === 'wish'
        ? '搜索心愿内容…'
        : '搜索时光胶囊标题…';
  // wo55-272：当前页已加载行按 created_at 落在起止区间内筛选；未打开日期筛选时不过滤。
  const dateFilteredRows = contentDateOpen ? rows.filter(row => {
    const t = row.created_at ? new Date(row.created_at).getTime() : 0;
    if (contentFrom && t < new Date(contentFrom).getTime()) return false;
    if (contentTo && t > new Date(contentTo).getTime()) return false;
    return true;
  }) : rows;
  // wo55-314：再按作者点选筛选（只筛当前页已加载行；作者为空的归为「未知作者」）。
  const visibleRows = authorFilter === 'all'
    ? dateFilteredRows
    : dateFilteredRows.filter(row => (row.authorId ?? '') === authorFilter);
  // wo55-314：各作者在当前已加载行的条数（按条数降序；键是 authorId，
  // 显示名在渲染时取 names 表）。
  const authorCounts = useMemo(() => {
    const counts = new Map<string, number>();
    rows.forEach(row => {
      const key = row.authorId ?? '';
      counts.set(key, (counts.get(key) ?? 0) + 1);
    });
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [rows]);
  function authorLabel(authorId: string) {
    return authorId ? (names[authorId] ?? '成员') : '未知作者';
  }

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
        {/* wo55-207：集合 chips 下方加全库搜索框；搜索时回到第 1 页 */}
        <label className="admin-pro-table-search" style={{ width: '100%', marginTop: 10 }} data-wo="wo55-207">
          <span aria-hidden="true">搜</span>
          <input
            value={query}
            onChange={e => { setQuery(e.target.value); setPage(0); }}
            placeholder={searchPlaceholder}
            aria-label={`搜索${kindLabel}`}
          />
        </label>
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
        {/* wo55-272：内容列表按发布时间范围筛选（只筛当前页已加载行，不改数据、不删内容）。 */}
        <div data-wo="wo55-272" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10, alignItems: 'center' }} role="group" aria-label="按发布时间范围筛选">
          <button
            type="button"
            className={['admin-pro-chip', contentDateOpen ? 'is-active' : ''].join(' ')}
            aria-pressed={contentDateOpen}
            style={btnStyle}
            onClick={() => {
              if (!contentDateOpen) {
                const start = new Date(); start.setHours(0, 0, 0, 0);
                setContentFrom(start.toISOString());
                setContentTo(new Date().toISOString());
              }
              setContentDateOpen(v => !v);
            }}
          >
            按发布时间筛选
          </button>
          {contentDateOpen && <span style={{ fontSize: 12, color: '#64748b' }}>发布时间在区间内：{contentFrom ? new Date(contentFrom).toLocaleString() : '未设起点'} 至 {contentTo ? new Date(contentTo).toLocaleString() : '未设终点'}</span>}
          {contentDateOpen && <button type="button" className="mini ghost" style={btnStyle} onClick={() => { setContentDateOpen(false); setContentFrom(''); setContentTo(''); }}>清除日期筛选</button>}
        </div>
        {contentDateOpen && (
          <div data-wo="wo55-272" style={{ display: 'grid', gap: 10, marginTop: 10 }}>
            <div>
              <div style={{ fontSize: 12.5, marginBottom: 6 }}>起始日期</div>
              <AdminDateTimePicker value={contentFrom || new Date().toISOString()} onChange={setContentFrom} hint="range" />
            </div>
            <div>
              <div style={{ fontSize: 12.5, marginBottom: 6 }}>结束日期</div>
              <AdminDateTimePicker value={contentTo || new Date().toISOString()} onChange={setContentTo} hint="range" />
            </div>
            <p className="admin-pro-panel-sub" style={{ margin: 0 }}>只筛选当前页已加载行的展示，不改服务端查询、不删除内容。</p>
          </div>
        )}
        {/* wo55-314：内容列表按作者筛选 chips（从当前已加载行派生作者，附各作者条数；与状态/搜索/日期筛选叠加）。 */}
        <div data-wo="wo55-314" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10, alignItems: 'center' }} role="group" aria-label="按作者筛选">
          <span style={{ fontSize: 12.5, color: '#64748b' }}>按作者筛选：</span>
          <button
            type="button"
            className={['admin-pro-chip', authorFilter === 'all' ? 'is-active' : ''].join(' ')}
            aria-pressed={authorFilter === 'all'}
            style={btnStyle}
            onClick={() => setAuthorFilter('all')}
          >
            全部作者（{rows.length}）
          </button>
          {authorCounts.map(([authorId, count]) => (
            <button
              key={authorId || '__unknown__'}
              type="button"
              className={['admin-pro-chip', authorFilter === authorId ? 'is-active' : ''].join(' ')}
              aria-pressed={authorFilter === authorId}
              style={btnStyle}
              onClick={() => setAuthorFilter(authorId)}
            >
              {authorLabel(authorId)}（{count}）
            </button>
          ))}
        </div>
      </section>

      {loading && <section className="admin-pro-panel"><p style={mut}>正在加载{kindLabel}…</p></section>}
      {!loading && (
        <section className="admin-pro-panel">
          {/* wo55-208：表格上方批量栏（AdminProTable 内置：勾选当前页 + 已选 N 条 + 操作按钮）；key 保证切页/切集合/改搜索后勾选清空 */}
          <AdminProTable<ContentRow>
            key={`${kind}-${statusFilter}-${page}-${query}-${contentDateOpen ? contentFrom + '~' + contentTo : 'nodate'}-${authorFilter}`}
            batchActions={[
              { label: '批量隐藏', run: (selected) => void batchModerate(selected, 'hide') },
              { label: '批量删除', run: (selected) => void batchModerate(selected, 'delete') },
              // wo55-321：批量恢复——只恢复已隐藏或已删除的已选项，未隐藏的跳过并报数。
              { label: '批量恢复', run: (selected) => void batchRestore(selected) },
            ]}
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
            rows={visibleRows}
            rowKey={row => `${kind}-${row.id}`}
            // wo55-207：当前页搜索已由上方的服务端搜索框替代，这里不再只搜当前页 20 条
            pageSize={PAGE_SIZE}
            // wo55-272：日期筛选筛空当前页时说明只筛了当前页已加载行。
            // wo55-314：作者筛选筛空当前页时同样说明只筛了当前页已加载行。
            emptyText={visibleRows.length === 0 && authorFilter !== 'all' ? '该作者在当前页暂无内容（只筛选当前页已加载的行）' : contentDateOpen && visibleRows.length === 0 ? '该日期范围内当前页暂无内容（只筛选当前页已加载的行）' : `没有符合条件的${kindLabel}`}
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
