import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { getSignedUrls } from '../lib/media';
import type { ProfileAdminIdentity as Profile } from '../types/profile';
import type { Database } from '../lib/database.types';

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

export default function AdminLoveWall({ setMsg }: { setMsg: (s: string) => void }) {
  const [rows, setRows] = useState<LoveWallPost[]>([]);
  const [profiles, setProfiles] = useState<Record<string, Profile>>({});
  const [filter, setFilter] = useState('pending');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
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

  async function setStatus(p: LoveWallPost, status: string) {
    if (busy) return;
    setBusy(p.id);
    setMsg('');
    const { error } = await supabase
      .from('love_wall_posts')
      .update({ status, updated_at: new Date().toISOString() })
      .eq('id', p.id);
    setBusy(null);
    if (error) {
      setMsg('处理失败：请检查管理员权限、数据库策略后重试。');
      return;
    }
    setMsg(`已将表白投稿设为「${statusLabel[status] || status}」。`);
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
    <div style={panel}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
        <div>
          <h2 style={{ margin: '0 0 6px', fontSize: 18 }}>表白墙管理</h2>
          <p style={{ color: '#667085', fontSize: 12, lineHeight: 1.65, margin: 0 }}>
            匿名只对普通用户隐藏身份。管理员可按授权查看投稿账号，用于审核和处理举报；请勿向无关人员泄露身份信息。
          </p>
        </div>
        <button onClick={() => void load()} disabled={loading || !!busy} style={action}>
          {loading ? '加载中…' : '刷新'}
        </button>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 8, marginTop: 14 }}>
        {[
          ['待审核', counts.pending, '#9a6700'],
          ['已发布', counts.published, '#167a52'],
          ['已隐藏', counts.hidden, '#667085'],
          ['未通过', counts.rejected, '#b42318'],
        ].map(([label, value, color]) => <div key={String(label)} style={statCard}>
          <div style={{ color: '#667085', fontSize: 11 }}>{label}</div>
          <div style={{ color: String(color), fontSize: 22, fontWeight: 800, marginTop: 3 }}>{value}</div>
        </div>)}
      </div>
    </div>

    <div style={{ ...panel, padding: 12 }}>
      <input
        value={query}
        onChange={e => setQuery(e.target.value)}
        placeholder="搜索内容、收件人、用户名或账号 ID"
        aria-label="搜索表白投稿"
        style={searchInput}
      />
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
        {FILTERS.map(([value, label]) => <button key={value} onClick={() => setFilter(value)}
          aria-pressed={filter === value}
          style={{ ...filterButton, background: filter === value ? '#f2f4f7' : '#f8fafc', borderColor: filter === value ? '#cbd5e1' : '#e4e7ec' }}>
          {label} <span style={{ opacity: .8 }}>{counts[value]}</span>
        </button>)}
      </div>
      <div style={{ color: '#98a2b3', fontSize: 11, marginTop: 10 }}>
        当前显示 {shown.length} 条 · 最多读取最近 500 条
      </div>
    </div>

    {loading && rows.length === 0 && <p style={{ color: '#667085', textAlign: 'center', padding: 24 }}>正在加载表白投稿…</p>}
    {!loading && shown.length === 0 && <p style={{ color: '#667085', textAlign: 'center', padding: 24 }}>没有符合条件的投稿。</p>}

    <div style={{ display: 'grid', gap: 10 }}>
      {shown.map(p => {
        const check = checkPost(p);
        return <article key={p.id} className="rv-card" style={postCard}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={tag}>{p.category || '未分类'}</span>
            <span style={{ ...tag, color: p.status === 'published' ? '#167a52' : p.status === 'pending' ? '#9a6700' : '#667085' }}>
              {statusLabel[p.status] || p.status || '未知状态'}
            </span>
            <span style={{ ...tag, color: p.is_anonymous ? '#667085' : '#667085' }}>{p.is_anonymous ? '匿名投稿' : '署名投稿'}</span>
          </div>
          <time style={{ color: '#98a2b3', fontSize: 11 }}>{new Date(p.created_at).toLocaleString()}</time>
        </div>

        <p style={{ whiteSpace: 'pre-wrap', lineHeight: 1.75, overflowWrap: 'anywhere', margin: '13px 0 6px' }}>{p.content}</p>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 4 }}>
          <span style={{ ...tag, color: check.tooLong ? '#b42318' : '#475467' }}>正文 {check.len} 字{check.tooLong ? '（超长）' : ''}</span>
          <span style={{ ...tag, color: check.hasLink ? '#9a6700' : '#475467' }}>{check.hasLink ? '含链接，请核对' : '无链接'}</span>
          <span style={{ ...tag, color: '#475467' }}>状态：{statusLabel[p.status] || p.status || '未知状态'}</span>
        </div>

        {(mediaByPost[p.id] || []).length > 0 && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6, margin: '0 0 12px' }}>
          {(mediaByPost[p.id] || []).map(m => m.kind === 'image'
            ? (m.url ? <a key={m.id} href={m.url} target="_blank" rel="noreferrer"><img src={m.url} alt="" loading="lazy" style={{ width: '100%', aspectRatio: '1 / 1', objectFit: 'cover', borderRadius: 10, display: 'block' }} /></a> : null)
            : (m.url ? <video key={m.id} src={m.url} controls playsInline preload="metadata" style={{ width: '100%', gridColumn: '1 / -1', borderRadius: 10, background: '#f2f4f7', maxHeight: 320, display: 'block' }} /> : null))}
        </div>}

        <details style={identityBox}>
          <summary style={{ cursor: 'pointer', color: '#475467', fontSize: 12, fontWeight: 700, padding: '2px 0' }}>
            查看投稿者身份与记录
          </summary>
          <div style={{ marginTop: 10, fontSize: 12, color: '#475467', lineHeight: 1.9, overflowWrap: 'anywhere' }}>
            <div><strong style={{ color: '#1f2937' }}>投稿者：</strong>{authorLabel(p)}</div>
            <div><strong style={{ color: '#1f2937' }}>用户名：</strong>{profiles[p.author_id]?.username || '未设置'}</div>
            <div><strong style={{ color: '#1f2937' }}>账号 ID：</strong>{p.author_id || '未知'}</div>
            <div><strong style={{ color: '#1f2937' }}>接收对象：</strong>{p.recipient_name || '未填写'}</div>
            <div><strong style={{ color: '#1f2937' }}>投稿编号：</strong>{p.id}</div>
          </div>
        </details>

        <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', marginTop: 12 }}>
          {p.status !== 'published' && <button disabled={busy === p.id || !!busy} onClick={() => void setStatus(p, 'published')} style={action}>审核通过并发布</button>}
          {p.status !== 'hidden' && <button disabled={busy === p.id || !!busy} onClick={() => void setStatus(p, 'hidden')} style={action}>隐藏内容</button>}
          {p.status !== 'rejected' && <button disabled={busy === p.id || !!busy} onClick={() => void setStatus(p, 'rejected')} style={dangerAction}>拒绝投稿</button>}
          {p.status !== 'pending' && <button disabled={busy === p.id || !!busy} onClick={() => void setStatus(p, 'pending')} style={action}>退回待审核</button>}
        </div>
        {busy === p.id && <div style={{ color: '#667085', fontSize: 11, marginTop: 8 }}>正在保存更改…</div>}
      </article>; })}
    </div>
  </section>;
}

const panel: React.CSSProperties = {
  background: '#ffffff', color: '#1f2937',
  border: '1px solid #e4e7ec', borderRadius: 16, padding: 15, marginBottom: 12,
};
const statCard: React.CSSProperties = {
  border: '1px solid #e7ebf0', borderRadius: 12, padding: '10px 12px',
  background: '#f8fafc', minWidth: 0,
};
const searchInput: React.CSSProperties = {
  width: '100%', minWidth: 0, boxSizing: 'border-box', padding: '11px 12px',
  borderRadius: 12, border: '1px solid #e4e7ec', background: '#ffffff',
  color: '#1f2937', fontSize: 13, outline: 'none',
};
const filterButton: React.CSSProperties = {
  border: '1px solid #e4e7ec', borderRadius: 999, padding: '8px 11px',
  background: '#ffffff', color: '#344054', fontSize: 12, cursor: 'pointer',
};
const postCard: React.CSSProperties = {
  border: '1px solid #e4e7ec', borderRadius: 15, background: '#ffffff', color: '#1f2937', padding: 14,
  boxShadow: '0 4px 16px rgba(15,23,42,.04)',
};
const identityBox: React.CSSProperties = {
  border: '1px solid #e4e7ec', borderRadius: 12, padding: '10px 11px', background: '#f8fafc',
};
const tag: React.CSSProperties = {
  border: '1px solid #e4e7ec', background: '#ffffff', borderRadius: 999,
  padding: '4px 8px', color: '#475467', fontSize: 10,
};
const action: React.CSSProperties = {
  border: '1px solid #d0d5dd', borderRadius: 10, padding: '9px 11px',
  background: '#f8fafc', color: '#344054', fontSize: 12, cursor: 'pointer',
};
const dangerAction: React.CSSProperties = {
  ...action, borderColor: '#f2c7cd', background: '#fff5f5', color: '#b42318',
};
