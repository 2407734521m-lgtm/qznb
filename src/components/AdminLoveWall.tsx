import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { getSignedUrls } from '../lib/media';
import type { ProfileAdminIdentity as Profile } from '../types/profile';
import type { Database } from '../lib/database.types';
import AdminStatCard from './admin-pro/AdminStatCard';

type LoveWallPost = Database['public']['Tables']['love_wall_posts']['Row'];
const FILTERS = [
  ['pending', '待审核'],
  ['published', '已发布'],
  ['hidden', '已隐藏'],
  ['rejected', '未通过'],
  ['all', '全部'],
] as const;

const statusLabel: Record<string, string> = {
  pending: '待审核',
  published: '已发布',
  hidden: '已隐藏',
  rejected: '未通过',
};

const statusPill: Record<string, string> = {
  pending: 'is-warning',
  published: 'is-healthy',
  hidden: 'is-waiting',
  rejected: 'is-error',
};

// Pro 重做：表白墙是富文本审核队列，不用表格；版式借 Refine 的工单详情
// （约 36.1k stars，MIT）：顶部汇总卡 + 面板 + 状态药丸 + 筛选 chips +
// 逐条处理区；队列结构另借 discourse/discourse 的审核队列思路
// （约 48.2k stars，GPL-2.0）：待审核优先 + 逐条处置。匿名提示、身份
// 折叠区、媒体展示、校验标签与处置口径一字不动。
export default function AdminLoveWall({ setMsg }: { setMsg: (s: string) => void }) {
  const [rows, setRows] = useState<LoveWallPost[]>([]);
  const [profiles, setProfiles] = useState<Record<string, Profile>>({});
  const [filter, setFilter] = useState('pending');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  // wo55-205：批量审核勾选（只对当前筛选下的待审核行生效）
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [batchBusy, setBatchBusy] = useState(false);
  const [mediaByPost, setMediaByPost] = useState<Record<string, { id: string; path: string; kind: string; url?: string }[]>>({});
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    const { data, error } = await supabase
      .from('love_wall_posts')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(500);
    if (error) {
      setMsg('表白墙管理暂不可用：请检查管理员数据库权限。');
      if (!quiet) setLoading(false);
      return;
    }
    const nextRows = data ?? [];
    setRows(nextRows);
    if (nextRows.length) {
      const { data: mrows } = await supabase.rpc('love_wall_media_for_posts' as any, { p_post_ids: nextRows.map(x => x.id) });
      const mlist = ((mrows ?? []) as { id: string; post_id: string; path: string | null; kind: string; sort: number }[])
        .filter((row): row is typeof row & { path: string } => typeof row.path === 'string' && row.path.length > 0);
      if (mlist.length) {
        const signed = await getSignedUrls('media', mlist.map(m => m.path)).catch(() => ({} as Record<string, string>));
        const grouped: Record<string, { id: string; path: string; kind: string; url?: string }[]> = {};
        mlist.forEach(m => { (grouped[m.post_id] = grouped[m.post_id] || []).push({ id: m.id, path: m.path, kind: m.kind, url: signed[m.path] }); });
        setMediaByPost(grouped);
      } else setMediaByPost({});
    } else setMediaByPost({});
    const ids = [...new Set(nextRows.map(p => p.author_id).filter(Boolean))];
    if (ids.length) {
      const { data: people, error: peopleError } = await supabase
        .from('profiles')
        .select('id,username,display_name,real_name')
        .in('id', ids);
      if (!peopleError) {
        setProfiles(Object.fromEntries((people || []).map(p => [p.id, p])));
      }
    } else {
      setProfiles({});
    }
    if (!quiet) setLoading(false);
  }, [setMsg]);

  useEffect(() => { void load(); }, [load]);

  // wo55-205：切换筛选时清空批量勾选
  useEffect(() => { setSelectedIds(new Set()); }, [filter]);

  const counts = useMemo(() => ({
    pending: rows.filter(p => p.status === 'pending').length,
    published: rows.filter(p => p.status === 'published').length,
    hidden: rows.filter(p => p.status === 'hidden').length,
    rejected: rows.filter(p => p.status === 'rejected').length,
    all: rows.length,
  }), [rows]);

  const shown = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    return rows.filter(p => {
      if (filter !== 'all' && p.status !== filter) return false;
      if (!q) return true;
      const profile = profiles[p.author_id];
      const haystack = [
        p.content, p.recipient_name, p.category, p.author_id,
        profile?.display_name, profile?.real_name, profile?.username,
      ].filter(Boolean).join(' ').toLocaleLowerCase();
      return haystack.includes(q);
    });
  }, [rows, profiles, filter, query]);

  // wo55-205：单条与批量共用同一条 love_wall_posts update 逻辑，返回是否成功
  async function updatePostStatus(p: LoveWallPost, status: string): Promise<boolean> {
    const { error } = await supabase
      .from('love_wall_posts')
      .update({ status, updated_at: new Date().toISOString() })
      .eq('id', p.id);
    return !error;
  }

  async function setStatus(p: LoveWallPost, status: string) {
    if (busy) return;
    setBusy(p.id);
    setMsg('');
    const ok = await updatePostStatus(p, status);
    setBusy(null);
    if (!ok) {
      setMsg('处理失败：请检查管理员权限、数据库策略后重试。');
      return;
    }
    setMsg(`已将表白投稿设为「${statusLabel[status] || status}」。`);
    await load(true);
  }

  // wo55-205：当前筛选下的待审核行及其勾选
  const pendingShown = useMemo(() => shown.filter(p => p.status === 'pending'), [shown]);
  const selectedPending = useMemo(() => pendingShown.filter(p => selectedIds.has(p.id)), [pendingShown, selectedIds]);

  function toggleSelect(id: string) {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  // wo55-205：逐条调 update 逻辑，汇总成功/失败数
  async function batchSetStatus(status: string) {
    if (batchBusy || selectedPending.length === 0) return;
    setBatchBusy(true);
    setMsg('');
    let okCount = 0;
    let failCount = 0;
    for (const p of selectedPending) {
      if (await updatePostStatus(p, status)) okCount++;
      else failCount++;
    }
    setBatchBusy(false);
    setSelectedIds(new Set());
    setMsg(`批量${statusLabel[status] || status}完成：成功 ${okCount} 条${failCount ? `，失败 ${failCount} 条` : ''}。`);
    await load(true);
  }

  const authorLabel = (p: LoveWallPost) => {
    const profile = profiles[p.author_id];
    return profile?.display_name || profile?.real_name || profile?.username || '未找到对应资料';
  };

  // 投稿校验信息（itskaien/anon-confession 的长度与链接校验思路，MIT，
  // 只借校验维度、不搬 Telegram/指纹/PoW）：只在管理端展示，不改投稿流程。
  const checkPost = (p: LoveWallPost) => {
    const len = (p.content || '').length;
    const hasLink = /https?:\/\/|www\./i.test(p.content || '');
    return { len, hasLink, tooLong: len > 500 };
  };

  return <section>
    <div className="admin-pro-stat-grid">
      <AdminStatCard label="待审核" value={counts.pending} unit="条" hint="点卡切换到待审核" deltaInvert onClick={() => setFilter('pending')} />
      <AdminStatCard label="已发布" value={counts.published} unit="条" hint="点卡切换到已发布" onClick={() => setFilter('published')} />
      <AdminStatCard label="已隐藏" value={counts.hidden} unit="条" hint="点卡切换到已隐藏" onClick={() => setFilter('hidden')} />
      <AdminStatCard label="未通过" value={counts.rejected} unit="条" hint="点卡切换到未通过" onClick={() => setFilter('rejected')} />
    </div>

    <section className="admin-pro-panel">
      <div className="admin-pro-panel-head">
        <div><h3 className="admin-pro-panel-title">表白墙管理</h3><p className="admin-pro-panel-sub">匿名只对普通用户隐藏身份。管理员可按授权查看投稿账号，用于审核和处理举报；请勿向无关人员泄露身份信息。</p></div>
        <button className="mini ghost" onClick={() => void load()} disabled={loading || !!busy}>
          {loading ? '加载中…' : '刷新'}
        </button>
      </div>
      <label className="admin-pro-table-search" style={{ width: '100%', marginBottom: 10 }}>
        <span aria-hidden="true">搜</span>
        <input
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="搜索内容、收件人、用户名或账号 ID"
          aria-label="搜索表白投稿"
        />
      </label>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {FILTERS.map(([value, label]) => <button key={value} type="button" onClick={() => setFilter(value)}
          aria-pressed={filter === value}
          className={['admin-pro-chip', filter === value ? 'is-active' : ''].join(' ')}>
          {label} {counts[value]}
        </button>)}
      </div>
      <p className="admin-pro-panel-note">
        当前显示 {shown.length} 条 · 最多读取最近 500 条
      </p>
    </section>

    {loading && rows.length === 0 && <section className="admin-pro-panel"><p className="admin-pro-empty">正在加载表白投稿…</p></section>}
    {!loading && shown.length === 0 && <section className="admin-pro-panel"><p className="admin-pro-empty">没有符合条件的投稿。</p></section>}

    {!loading && shown.length > 0 && <section className="admin-pro-panel">
      {/* wo55-205：批量栏，只对当前筛选下的待审核行生效 */}
      {pendingShown.length > 0 && <div className="admin-pro-table-batch" role="status" data-wo="wo55-205">
        <span>已选 {selectedPending.length} / {pendingShown.length} 条待审核</span>
        <button type="button" className="mini" disabled={selectedPending.length === 0 || batchBusy || !!busy} onClick={() => void batchSetStatus('published')}>批量通过</button>
        <button type="button" className="mini ghost" disabled={selectedPending.length === 0 || batchBusy || !!busy} onClick={() => void batchSetStatus('hidden')}>批量隐藏</button>
        <button type="button" className="mini ghost" disabled={batchBusy || selectedPending.length === pendingShown.length} onClick={() => setSelectedIds(new Set(pendingShown.map(p => p.id)))}>全选待审核</button>
        {selectedPending.length > 0 && <button type="button" className="mini ghost" onClick={() => setSelectedIds(new Set())}>取消选择</button>}
      </div>}
      {shown.map(p => {
        const check = checkPost(p);
        return <article key={p.id} className="admin-pro-feedback-item">
        <div className="admin-pro-feedback-meta">
          <span className="admin-pro-status-pill is-waiting">{p.category || '未分类'}</span>
          <span className={['admin-pro-status-pill', statusPill[p.status] ?? 'is-waiting'].join(' ')}>
            {statusLabel[p.status] || p.status || '未知状态'}
          </span>
          <span className="admin-pro-status-pill is-waiting">{p.is_anonymous ? '匿名投稿' : '署名投稿'}</span>
          <time style={{ marginLeft: 'auto', color: 'rgba(0,0,0,0.65)', fontSize: 11 }}>{new Date(p.created_at).toLocaleString()}</time>
        </div>

        <div className="admin-pro-feedback-body">{p.content}</div>

        <div className="admin-pro-feedback-meta" style={{ marginBottom: 4 }}>
          <span className={['admin-pro-status-pill', check.tooLong ? 'is-error' : 'is-waiting'].join(' ')}>正文 {check.len} 字{check.tooLong ? '（超长）' : ''}</span>
          <span className={['admin-pro-status-pill', check.hasLink ? 'is-warning' : 'is-waiting'].join(' ')}>{check.hasLink ? '含链接，请核对' : '无链接'}</span>
          <span className="admin-pro-status-pill is-waiting">状态：{statusLabel[p.status] || p.status || '未知状态'}</span>
        </div>

        {(mediaByPost[p.id] || []).length > 0 && <div className="admin-pro-media-grid">
          {(mediaByPost[p.id] || []).map(m => m.kind === 'image'
            ? (m.url ? <a key={m.id} href={m.url} target="_blank" rel="noreferrer"><img src={m.url} alt="" loading="lazy" /></a> : null)
            : (m.url ? <video key={m.id} src={m.url} controls playsInline preload="metadata" /> : null))}
        </div>}

        <details className="admin-pro-note-block">
          <summary style={{ cursor: 'pointer', color: '#475467', fontSize: 12, fontWeight: 700, padding: '2px 0' }}>
            查看投稿者身份与记录
          </summary>
          <div className="admin-pro-detail-list" style={{ marginTop: 10 }}>
            <div className="admin-pro-detail-row"><span>投稿者</span><span>{authorLabel(p)}</span></div>
            <div className="admin-pro-detail-row"><span>用户名</span><span>{profiles[p.author_id]?.username || '未设置'}</span></div>
            <div className="admin-pro-detail-row"><span>账号 ID</span><span>{p.author_id || '未知'}</span></div>
            <div className="admin-pro-detail-row"><span>接收对象</span><span>{p.recipient_name || '未填写'}</span></div>
            <div className="admin-pro-detail-row"><span>投稿编号</span><span>{p.id}</span></div>
          </div>
        </details>

        <div className="admin-pro-actions-row" style={{ marginTop: 12, marginBottom: 0 }}>
          {/* wo55-205：仅待审核行可勾选进批量 */}
          {p.status === 'pending' && <label data-wo="wo55-205" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#475467', cursor: 'pointer' }}>
            <input type="checkbox" checked={selectedIds.has(p.id)} disabled={!!busy || batchBusy} onChange={() => toggleSelect(p.id)} aria-label="选择这条待审核投稿" />
            选择
          </label>}
          {p.status !== 'published' && <button className="mini" disabled={busy === p.id || !!busy} onClick={() => void setStatus(p, 'published')}>审核通过并发布</button>}
          {p.status !== 'hidden' && <button className="mini ghost" disabled={busy === p.id || !!busy} onClick={() => void setStatus(p, 'hidden')}>隐藏内容</button>}
          {p.status !== 'rejected' && <button className="mini danger" disabled={busy === p.id || !!busy} onClick={() => void setStatus(p, 'rejected')}>拒绝投稿</button>}
          {p.status !== 'pending' && <button className="mini ghost" disabled={busy === p.id || !!busy} onClick={() => void setStatus(p, 'pending')}>退回待审核</button>}
        </div>
        {busy === p.id && <div style={{ color: 'rgba(0,0,0,0.65)', fontSize: 11, marginTop: 8 }}>正在保存更改…</div>}
      </article>; })}
    </section>}
  </section>;
}
