import { adminErrorMessage } from '../lib/errorMessage';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import type { ProfileAdminIdentity as Profile } from '../types/profile';
import { confirmDialog } from '../lib/dialog';
import AdminStatCard from './admin-pro/AdminStatCard';

type Notice = {
  id: string | number;
  profile_id: string;
  type: string | null;
  title: string | null;
  body: string | null;
  link: string | null;
  is_read: boolean;
  created_at: string;
};

const typeLabels: Record<string, string> = {
  comment: '评论', like: '点赞', greeting: '留言', notice: '公告', admin_message: '管理员消息', moderation: '纪律处理',
  love: '表白', love_wall: '表白墙', system: '系统', feedback: '反馈进度',
};

// Pro 重做：通知中心是站内通知的收件箱（发 + 查记录），版式借
// chatwoot/chatwoot 的收件箱（约 41.4k stars）：顶部汇总卡可点切换
// 全部 / 未读 / 已读 + 搜索 + 按日期分组的列表，未读药丸 + 归档只隐藏
// 本次查看；发送表单改 Pro 面板与字段。查询、发送 RPC 与归档口径一字不动。
export default function AdminNotificationCenter({ setMsg }: { setMsg: (s: string) => void }) {
  const [rows, setRows] = useState<Notice[]>([]);
  const [profiles, setProfiles] = useState<Record<string, Profile>>({});
  const [filter, setFilter] = useState<'all' | 'unread' | 'read'>('all');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [people, setPeople] = useState<Profile[]>([]);
  const [composeOpen, setComposeOpen] = useState(false);
  const [allRecipients, setAllRecipients] = useState(true);
  const [selectedRecipients, setSelectedRecipients] = useState<string[]>([]);
  const [recipientQuery, setRecipientQuery] = useState('');
  const [noticeTitle, setNoticeTitle] = useState('');
  const [noticeBody, setNoticeBody] = useState('');
  const [noticeLink, setNoticeLink] = useState('/me/notifications');
  const [sending, setSending] = useState(false);
  // BoardUI 式收件箱：归档只隐藏本次查看、不删数据、不改已读状态，刷新后恢复。
  const [archivedIds, setArchivedIds] = useState<string[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    setMsg('');
    const { data, error } = await supabase
      .from('notifications')
      .select('id,profile_id,type,title,body,link,is_read,created_at')
      .order('created_at', { ascending: false })
      .limit(200);
    if (error) {
      setMsg('通知中心读取失败：当前管理员可能没有 notifications 表的读取权限。为保护用户隐私，本页不会尝试绕过数据库权限。');
      setLoading(false);
      setLoaded(true);
      return;
    }
    const next = (data || []) as Notice[];
    setRows(next);
    const { data: joinedPeople, error: peopleListError } = await supabase
      .from('profiles')
      .select('id,username,display_name,real_name')
      .eq('joined', true)
      .order('created_at', { ascending: false })
      .limit(1000);
    if (!peopleListError) setPeople((joinedPeople || []) as Profile[]);
    const ids = [...new Set(next.map(n => n.profile_id).filter(Boolean))];
    if (ids.length) {
      const { data: people, error: peopleError } = await supabase
        .from('profiles')
        .select('id,username,display_name,real_name')
        .in('id', ids);
      if (!peopleError) {
        setProfiles(Object.fromEntries((people || []).map(p => [p.id, p])));
      }
    } else setProfiles({});
    setLoading(false);
    setLoaded(true);
  }, [setMsg]);

  useEffect(() => { void load(); }, [load]);

  const counts = useMemo(() => ({
    all: rows.length,
    unread: rows.filter(n => !n.is_read).length,
    read: rows.filter(n => n.is_read).length,
  }), [rows]);

  const filteredPeople = useMemo(() => {
    const q = recipientQuery.trim().toLocaleLowerCase();
    return people.filter(p => !q || [p.username, p.display_name, p.real_name, p.id]
      .filter(Boolean).join(' ').toLocaleLowerCase().includes(q));
  }, [people, recipientQuery]);

  function toggleRecipient(id: string) {
    if (selectedRecipients.includes(id)) {
      setSelectedRecipients(current => current.filter(value => value !== id));
      return;
    }
    if (selectedRecipients.length >= 100) {
      setMsg('指定收件人最多 100 个。');
      return;
    }
    setSelectedRecipients(current => [...current, id]);
  }

  async function sendNotification() {
    if (!noticeTitle.trim() || noticeTitle.trim().length > 120) return setMsg('通知标题需填写，且不超过 120 字。');
    if (!noticeBody.trim() || noticeBody.trim().length > 2000) return setMsg('通知正文需填写，且不超过 2000 字。');
    const link = noticeLink.trim() || '/me/notifications';
    if (!link.startsWith('/') || link.startsWith('//') || link.length > 300) return setMsg('跳转地址必须是站内相对路径。');
    if (!people.length) return setMsg('成员名单尚未成功加载，或目前没有已加入成员，暂不能发送。');
    if (!allRecipients && !selectedRecipients.length) return setMsg('请先选择收件成员。');
    const recipientCount = allRecipients ? people.length : selectedRecipients.length;
    if (allRecipients && recipientCount > 1000) return setMsg('全体发送人数超过 1000，请改为分批指定成员。');
    if (!(await confirmDialog(
      '确认向' + (allRecipients ? '全部已加入成员' : '选中的 ' + recipientCount + ' 位成员')
      + '发送站内通知？发送后无法撤回。',
      { confirmText: '确认发送' },
    ))) return;

    setSending(true);
    const { data: sent, error } = await supabase.rpc('admin_send_notification_campaign', {
      p_title: noticeTitle.trim(),
      p_body: noticeBody.trim(),
      p_link: link,
      p_recipient_ids: allRecipients ? undefined : selectedRecipients,
    });
    setSending(false);
    if (error) {
      setMsg('发送站内通知失败：' + adminErrorMessage(error));
      return;
    }
    setMsg('站内通知已创建，成功写入 ' + sent + ' 位成员的通知列表。手机推送或邮件送达不在本功能范围内。');
    setNoticeTitle('');
    setNoticeBody('');
    setNoticeLink('/me/notifications');
    setSelectedRecipients([]);
    setComposeOpen(false);
    await load();
  }

  const shown = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    return rows.filter(n => {
      if (archivedIds.includes(String(n.id))) return false;
      if (filter === 'unread' && n.is_read) return false;
      if (filter === 'read' && !n.is_read) return false;
      if (!q) return true;
      const p = profiles[n.profile_id];
      return [n.title, n.body, n.type, n.profile_id, p?.username, p?.display_name, p?.real_name]
        .filter(Boolean).join(' ').toLocaleLowerCase().includes(q);
    });
  }, [rows, profiles, filter, query, archivedIds]);

  // 按日期分组（今天 / 昨天 / 更早），组内仍按时间倒序；未读角标沿用现有 is_read 口径。
  const grouped = useMemo(() => {
    const startOf = (d: Date) => { const c = new Date(d); c.setHours(0, 0, 0, 0); return c.getTime(); };
    const today = startOf(new Date());
    const groups: { label: string; items: Notice[] }[] = [
      { label: '今天', items: [] },
      { label: '昨天', items: [] },
      { label: '更早', items: [] },
    ];
    shown.forEach(n => {
      const t = n.created_at ? startOf(new Date(n.created_at)) : 0;
      if (t >= today) groups[0].items.push(n);
      else if (t >= today - 864e5) groups[1].items.push(n);
      else groups[2].items.push(n);
    });
    return groups.filter(g => g.items.length > 0);
  }, [shown]);

  return <section className="admin-notifications-page">
    <div className="admin-pro-panel">
      <div className="admin-pro-panel-head">
        <div>
          <h2 className="admin-pro-panel-title" style={{ fontSize: 16 }}>发送站内通知</h2>
          <p className="admin-pro-panel-sub">通知会出现在成员的通知中心，不代表系统推送或邮件送达。</p>
        </div>
        <button type="button" className="mini ghost" onClick={() => setComposeOpen(value => !value)}>{composeOpen ? '收起' : '新建通知'}</button>
      </div>
      {composeOpen && <div style={{ display: 'grid', gap: 10 }}>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12.5, color: '#2b2113' }}>
          <input type="checkbox" checked={allRecipients} onChange={e => setAllRecipients(e.target.checked)} />
          发送给全部已加入成员（最多 1000 人）
        </label>
        {!allRecipients && <>
          <div className="admin-pro-field" style={{ marginBottom: 0 }}>
            <label htmlFor="admin-notice-recipient-query">搜索收件成员</label>
            <input id="admin-notice-recipient-query" value={recipientQuery} onChange={e => setRecipientQuery(e.target.value)} placeholder="搜索昵称、用户名…" />
          </div>
          <div style={{ color: '#7a6a55', fontSize: 12 }}>已选 {selectedRecipients.length}/100 人</div>
          <div className="admin-pro-list" style={{ maxHeight: 150, overflowY: 'auto' }}>
            {filteredPeople.map(person => <label key={person.id} className="admin-pro-list-row" style={{ cursor: 'pointer' }}>
              <input type="checkbox" checked={selectedRecipients.includes(person.id)} onChange={() => toggleRecipient(person.id)} />
              <strong>{person.display_name || person.real_name || person.username || '未命名成员'}</strong>
              <span style={{ fontSize: 11, color: '#7a6a55', flexShrink: 0 }}>@{person.username || person.id.slice(0, 8)}</span>
            </label>)}
            {!filteredPeople.length && <p className="admin-pro-empty">没有匹配成员。</p>}
          </div>
        </>}
        <div className="admin-pro-field" style={{ marginBottom: 0 }}>
          <label htmlFor="admin-notice-title">通知标题 · 最多 120 字</label>
          <input id="admin-notice-title" value={noticeTitle} onChange={e => setNoticeTitle(e.target.value)} maxLength={120} placeholder="通知标题（最多 120 字）" />
        </div>
        <div className="admin-pro-field" style={{ marginBottom: 0 }}>
          <label htmlFor="admin-notice-body">通知正文 · 最多 2000 字</label>
          <textarea id="admin-notice-body" value={noticeBody} onChange={e => setNoticeBody(e.target.value)} maxLength={2000} rows={4} placeholder="通知正文（最多 2000 字）" style={{ width: '100%', resize: 'vertical' }} />
        </div>
        <div className="admin-pro-field" style={{ marginBottom: 0 }}>
          <label htmlFor="admin-notice-link">站内跳转路径</label>
          <input id="admin-notice-link" value={noticeLink} onChange={e => setNoticeLink(e.target.value)} maxLength={300} placeholder="站内跳转路径，例如 /me/notifications" />
        </div>
        <div className="admin-pro-actions-row" style={{ marginBottom: 0 }}>
          <button className="pri" style={{ width: 'auto', padding: '10px 22px', opacity: sending ? .6 : 1 }} disabled={sending} onClick={() => void sendNotification()}>{sending ? '发送中…' : '确认发送站内通知'}</button>
        </div>
      </div>}
    </div>

    <div className="admin-pro-stat-grid">
      <AdminStatCard label="最近记录" value={counts.all} unit="条" hint="最近最多 200 条" onClick={() => setFilter('all')} />
      <AdminStatCard label="未读" value={counts.unread} unit="条" hint="点卡只看未读" onClick={() => setFilter('unread')} />
      <AdminStatCard label="已读" value={counts.read} unit="条" hint="点卡只看已读" onClick={() => setFilter('read')} />
    </div>

    <div className="admin-pro-panel">
      <div className="admin-pro-panel-head">
        <div>
          <h2 className="admin-pro-panel-title" style={{ fontSize: 16 }}>站内通知中心</h2>
          <p className="admin-pro-panel-sub">查看现有通知的创建与已读状态。此处的“已创建”不代表手机推送或邮件一定送达。</p>
        </div>
        <button type="button" className="mini ghost" disabled={loading} onClick={() => void load()}>{loading ? '刷新中…' : '刷新'}</button>
      </div>
      <div className="admin-pro-table-toolbar" style={{ marginBottom: 0 }}>
        <label className="admin-pro-table-search">
          <span aria-hidden="true">搜</span>
          <input value={query} onChange={e => setQuery(e.target.value)}
            placeholder="搜索通知标题、内容、成员或账号 ID"
            aria-label="搜索通知记录" />
        </label>
        {([
          ['all', '全部', counts.all],
          ['unread', '未读', counts.unread],
          ['read', '已读', counts.read],
        ] as const).map(([v, label, count]) => <button key={v} type="button"
          className={['admin-pro-chip', filter === v ? 'is-active' : ''].join(' ')}
          aria-pressed={filter === v} onClick={() => setFilter(v)}>{label} {count}</button>)}
      </div>
      <p className="admin-pro-panel-note">最近最多 200 条记录；发送操作只新增站内通知，不修改或删除历史通知。</p>
    </div>

    {loading && <p className="admin-pro-empty">正在读取通知记录…</p>}
    {!loading && loaded && shown.length === 0 && <p className="admin-pro-empty">{rows.length ? '没有符合条件的通知。' : '没有可读取的通知记录，或当前账号没有读取权限。'}</p>}
    {archivedIds.length > 0 && <p className="admin-pro-panel-note">已归档 {archivedIds.length} 条（仅本次查看隐藏，不删数据、不改已读状态） <button type="button" className="mini ghost" style={{ marginLeft: 6 }} onClick={() => setArchivedIds([])}>恢复全部</button></p>}
    {grouped.map(g => (
      <div key={g.label}>
        <div style={{ color: '#7a6a55', fontSize: 11, fontWeight: 700, margin: '14px 0 8px' }}>{g.label} · {g.items.length} 条{g.items.some(n => !n.is_read) ? ` · 未读 ${g.items.filter(n => !n.is_read).length}` : ''}</div>
        <div style={{ display: 'grid', gap: 10 }}>
          {g.items.map(n => {
        const p = profiles[n.profile_id];
        return <article key={String(n.id)} className="admin-pro-panel" style={{ marginBottom: 0, opacity: n.is_read ? .82 : 1 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 750, fontSize: 14, overflowWrap: 'anywhere' }}>{n.title || '（无标题）'}</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 7 }}>
                <span className="admin-pro-status-pill is-waiting">{typeLabels[n.type || ''] || n.type || '未分类'}</span>
                <span className={['admin-pro-status-pill', n.is_read ? 'is-healthy' : 'is-warning'].join(' ')}>{n.is_read ? '已读' : '未读'}</span>
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6, flexShrink: 0 }}>
              <time style={{ color: '#7a6a55', fontSize: 10, whiteSpace: 'nowrap' }}>{n.created_at ? new Date(n.created_at).toLocaleString() : '时间未知'}</time>
              <button type="button" className="mini ghost" onClick={() => setArchivedIds(prev => [...prev, String(n.id)])}>归档</button>
            </div>
          </div>
          {n.body && <details style={{ marginTop: 10, borderTop: '1px solid rgba(43,33,19,.08)', paddingTop: 9 }}>
            <summary style={{ cursor: 'pointer', color: '#1677ff', fontSize: 12 }}>展开通知内容</summary>
            <p className="admin-pro-cell-text" style={{ marginTop: 6 }}>{n.body}</p>
          </details>}
          <details style={{ marginTop: 8 }}>
            <summary style={{ cursor: 'pointer', color: '#7a6a55', fontSize: 11 }}>查看接收对象</summary>
            <div className="admin-pro-detail-list" style={{ marginTop: 6 }}>
              <div className="admin-pro-detail-row"><span>成员</span><span>{p?.display_name || p?.real_name || p?.username || '未找到对应资料'}</span></div>
              <div className="admin-pro-detail-row"><span>用户名</span><span>{p?.username || '未设置'}</span></div>
              <div className="admin-pro-detail-row"><span>接收者 ID</span><span>{n.profile_id || '未知'}</span></div>
              <div className="admin-pro-detail-row"><span>通知 ID</span><span>{String(n.id)}</span></div>
              {n.link && <div className="admin-pro-detail-row"><span>站内跳转</span><span>{n.link}</span></div>}
            </div>
          </details>
        </article>;
          })}
        </div>
      </div>
    ))}
  </section>;
}
