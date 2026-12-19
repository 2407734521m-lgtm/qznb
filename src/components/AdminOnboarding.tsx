import { adminErrorMessage } from '../lib/errorMessage';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { confirmDialog } from '../lib/dialog';
import { alog } from '../pages/admin/shared';
import { useScrollLock } from '../lib/useScrollLock';

type Unconfirmed = {
  profile_id: string;
  display_name: string | null;
  username: string | null;
  email: string | null;
  created_at: string;
  has_profile: boolean;
  joined: boolean;
  last_nudge_at: string | null;
};

type NoFirstPost = {
  profile_id: string;
  display_name: string | null;
  username: string | null;
  email: string | null;
  created_at: string;
  joined: boolean;
  posts_count: number;
  comments_count: number;
  love_count: number;
  song_count: number;
  last_nudge_at: string | null;
};

type Dormant = {
  profile_id: string;
  display_name: string | null;
  username: string | null;
  email: string | null;
  created_at: string;
  joined: boolean;
  last_sign_in_at: string | null;
  presence_updated_at: string | null;
  last_nudge_at: string | null;
};

type Lists = {
  unconfirmed: Unconfirmed[];
  no_first_post: NoFirstPost[];
  dormant: Dormant[];
};

type NudgeKind = 'nudge_dormant' | 'nudge_no_first_post';

const COOLDOWN_DAYS = 3;

const panel: React.CSSProperties = {
  background: 'var(--admin-surface, #ffffff)',
  border: '1px solid var(--admin-border, #e2e8f0)', borderRadius: 16, padding: 15, marginBottom: 11,
  boxShadow: 'var(--admin-shadow-card, 0 8px 24px rgba(15,23,42,.045))',
};
const muted: React.CSSProperties = { color: 'var(--admin-muted, #64748b)', fontSize: 11.5, lineHeight: 1.7 };
const btn: React.CSSProperties = {
  border: '1px solid var(--admin-border, #e2e8f0)', borderRadius: 10, padding: '10px 14px', minHeight: 44,
  background: 'var(--admin-surface-muted, #f8fafc)', color: 'var(--admin-text, #172033)', fontSize: 12, cursor: 'pointer',
};

function stamp(value: string | null) {
  if (!value) return '暂无记录';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '暂无记录' : date.toLocaleString();
}

function nameOf(row: { display_name: string | null; username: string | null; email: string | null }) {
  return row.display_name || row.username || row.email || '未命名';
}

function cooldownLeft(lastNudgeAt: string | null): number {
  if (!lastNudgeAt) return 0;
  const sent = Date.parse(lastNudgeAt);
  if (!Number.isFinite(sent)) return 0;
  const leftMs = sent + COOLDOWN_DAYS * 864e5 - Date.now();
  return leftMs > 0 ? Math.ceil(leftMs / 864e5) : 0;
}

const PRESET: Record<NudgeKind, { title: string; body: string }> = {
  nudge_dormant: { title: '好久不见', body: '好久不见，班级站有新动态，回来看看。' },
  nudge_no_first_post: { title: '发你的第一条动态', body: '欢迎来到班级站！发你的第一条动态，和大家打个招呼吧。' },
};

export default function AdminOnboarding({
  me, setMsg,
}: { me: string; setMsg: (message: string) => void }) {
  const [lists, setLists] = useState<Lists | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [nudgeTarget, setNudgeTarget] = useState<{ id: string; name: string; kind: NudgeKind } | null>(null);
  // 定向催回小弹窗打开时锁住背后页面滚动（本页是后台页签，不是弹窗本身）。
  useScrollLock(nudgeTarget !== null);
  const [nudgeTitle, setNudgeTitle] = useState('');
  const [nudgeBody, setNudgeBody] = useState('');
  const [nudgeBusy, setNudgeBusy] = useState(false);
  // wo55-214 按姓名/用户名/邮箱同时过滤三组名单。
  const [query, setQuery] = useState('');
  const filteredLists = useMemo(() => {
    if (!lists) return null;
    const q = query.trim().toLowerCase();
    if (!q) return lists;
    const match = (row: { display_name: string | null; username: string | null; email: string | null }) =>
      [row.display_name, row.username, row.email].some(v => (v ?? '').toLowerCase().includes(q));
    return {
      unconfirmed: lists.unconfirmed.filter(match),
      no_first_post: lists.no_first_post.filter(match),
      dormant: lists.dormant.filter(match),
    };
  }, [lists, query]);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase.rpc('admin_onboarding_lists');
    setLoading(false);
    if (error) {
      setMsg('迎新跟进名单加载失败：' + adminErrorMessage(error));
      return;
    }
    const parsed = (data ?? {}) as Partial<Lists>;
    setLists({
      unconfirmed: parsed.unconfirmed ?? [],
      no_first_post: parsed.no_first_post ?? [],
      dormant: parsed.dormant ?? [],
    });
  }, [setMsg]);

  useEffect(() => { void load(); }, [load]);

  async function resendConfirm(row: Unconfirmed) {
    if (!row.email) {
      setMsg('该账号没有邮箱记录，无法重发确认邮件。');
      return;
    }
    const left = cooldownLeft(row.last_nudge_at);
    if (left > 0) {
      setMsg('冷却期内不能重复发送，还剩 ' + left + ' 天。');
      return;
    }
    if (!(await confirmDialog('向「' + nameOf(row) + '」（' + row.email + '）重发邮箱确认邮件？', { confirmText: '重发确认邮件' }))) return;
    setBusyId(row.profile_id);
    const { error } = await supabase.auth.resend({ type: 'signup', email: row.email });
    if (error) {
      setBusyId(null);
      const msg = /rate|limit|too many|seconds/i.test(error.message)
        ? '发送太频繁，已被邮件服务限流，请稍后再试。'
        : '重发确认邮件失败：' + adminErrorMessage(error);
      setMsg(msg);
      return;
    }
    if (row.has_profile) {
      const { error: nudgeError } = await supabase.rpc('admin_record_nudge', { p_profile_id: row.profile_id, p_kind: 'resend_confirm' });
      if (nudgeError) {
        setBusyId(null);
        setMsg('确认邮件已发送，但冷却记录写入失败：' + adminErrorMessage(nudgeError));
        await load();
        return;
      }
    }
    setBusyId(null);
    await alog('onboarding_resend_confirm', { target: row.profile_id });
    setMsg('已向「' + nameOf(row) + '」重发确认邮件。');
    await load();
  }

  function openNudge(row: { profile_id: string; display_name: string | null; username: string | null; email: string | null }, kind: NudgeKind) {
    setNudgeTarget({ id: row.profile_id, name: nameOf(row), kind });
    setNudgeTitle(PRESET[kind].title);
    setNudgeBody(PRESET[kind].body);
  }

  async function sendNudge() {
    if (!nudgeTarget) return;
    const title = nudgeTitle.trim();
    const body = nudgeBody.trim();
    if (!title && !body) {
      setMsg('催回弹窗标题和正文至少填写一项。');
      return;
    }
    if (!me) {
      setMsg('管理员会话已失效，请重新登录。');
      return;
    }
    const { data: eligibleMember, error: memberError } = await supabase
      .from('profiles')
      .select('id')
      .eq('id', nudgeTarget.id)
      .eq('joined', true)
      .maybeSingle();
    if (memberError || !eligibleMember) {
      setMsg(memberError ? '无法确认该成员状态：' + adminErrorMessage(memberError) : '该成员当前未加入班级，不能向其发送弹窗。');
      return;
    }
    setNudgeBusy(true);
    const { error } = await supabase.from('admin_broadcasts').insert({
      kind: 'popup',
      title,
      body,
      button_label: '知道了',
      audience: 'selected',
      created_by: me,
      options: [],
      target_ids: [nudgeTarget.id],
      visual_style: 'standard',
      max_impressions: 1,
      repeat_interval_hours: 24,
      starts_at: null,
      expires_at: new Date(Date.now() + 7 * 864e5).toISOString(),
    });
    if (error) {
      setNudgeBusy(false);
      setMsg('催回弹窗发布失败：' + adminErrorMessage(error));
      return;
    }
    const { error: nudgeError } = await supabase.rpc('admin_record_nudge', { p_profile_id: nudgeTarget.id, p_kind: nudgeTarget.kind });
    setNudgeBusy(false);
    if (nudgeError) {
      setMsg('催回弹窗已发布，但冷却记录写入失败：' + adminErrorMessage(nudgeError));
      setNudgeTarget(null);
      await load();
      return;
    }
    await alog('onboarding_nudge', { target: nudgeTarget.id, kind: nudgeTarget.kind });
    setMsg('已向「' + nudgeTarget.name + '」发送定向催回弹窗。');
    setNudgeTarget(null);
    await load();
  }

  function nudgeButton(row: { profile_id: string; display_name: string | null; username: string | null; email: string | null; joined: boolean; last_nudge_at: string | null }, kind: NudgeKind) {
    const left = cooldownLeft(row.last_nudge_at);
    const disabled = left > 0 || !row.joined || busyId === row.profile_id;
    return (
      <button
        style={{ ...btn, borderColor: '#d6a24a88', color: '#9a6a1a', opacity: disabled ? .55 : 1 }}
        disabled={disabled}
        onClick={() => openNudge(row, kind)}
      >
        {!row.joined ? '未加入班级' : left > 0 ? '冷却中 · 还剩 ' + left + ' 天' : '定向催回'}
      </button>
    );
  }

  return (
    <div style={panel}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
        <div>
          <h3 style={{ margin: '0 0 5px', fontSize: 16 }}>迎新跟进</h3>
          <p style={{ ...muted, margin: 0 }}>未确认邮箱、注册 3 天还没发首帖、7 天没登录的成员名单。催回后 3 天冷却，冷却期内不能重复催。</p>
        </div>
        <button style={btn} disabled={loading} onClick={() => void load()}>{loading ? '加载中' : '刷新'}</button>
      </div>

      {/* wo55-214 按姓名/用户名/邮箱搜索，同时过滤下方三组名单。 */}
      <div data-wo="wo55-214" style={{ marginTop: 12 }}>
        <input
          value={query}
          onChange={event => setQuery(event.target.value)}
          placeholder="按姓名、用户名或邮箱搜索三组名单"
          aria-label="按姓名、用户名或邮箱搜索迎新跟进名单"
          style={{ width: '100%', boxSizing: 'border-box', border: '1px solid var(--admin-border, #dbe2ea)', borderRadius: 11, padding: '11px 12px', background: 'var(--admin-surface-muted, #f8fafc)', color: 'var(--admin-text, #172033)', font: 'inherit', fontSize: 13 }}
        />
      </div>

      {loading && !lists && <p style={{ ...muted, textAlign: 'center', padding: 16 }}>正在读取迎新跟进名单…</p>}

      {filteredLists && <>
        <h4 style={{ margin: '16px 0 8px', fontSize: 14 }}>未确认邮箱（{filteredLists.unconfirmed.length}）</h4>
        {filteredLists.unconfirmed.length === 0 && <p style={{ ...muted, margin: 0 }}>暂无</p>}
        {filteredLists.unconfirmed.map(row => {
          const left = cooldownLeft(row.last_nudge_at);
          return (
            <div key={row.profile_id} style={{ border: '1px solid var(--admin-border, #e2e8f0)', borderRadius: 12, padding: 12, marginBottom: 8 }}>
              <div style={{ fontSize: 13.5, fontWeight: 700, overflowWrap: 'anywhere' }}>
                {nameOf(row)}{!row.has_profile && <span style={{ ...muted, marginLeft: 6 }}>无档案</span>}
              </div>
              <div style={{ ...muted, overflowWrap: 'anywhere' }}>{row.email || '未取得邮箱记录'} · 注册于 {stamp(row.created_at)}</div>
              {row.last_nudge_at && <div style={muted}>上次重发：{stamp(row.last_nudge_at)}</div>}
              <div style={{ marginTop: 8 }}>
                <button
                  style={{ ...btn, opacity: left > 0 || busyId === row.profile_id ? .55 : 1 }}
                  disabled={left > 0 || busyId === row.profile_id}
                  onClick={() => void resendConfirm(row)}
                >
                  {busyId === row.profile_id ? '发送中…' : left > 0 ? '冷却中 · 还剩 ' + left + ' 天' : '重发确认邮件'}
                </button>
              </div>
            </div>
          );
        })}

        <h4 style={{ margin: '16px 0 8px', fontSize: 14 }}>注册满 3 天还没发首帖（{filteredLists.no_first_post.length}）</h4>
        {filteredLists.no_first_post.length === 0 && <p style={{ ...muted, margin: 0 }}>暂无</p>}
        {filteredLists.no_first_post.map(row => (
          <div key={row.profile_id} style={{ border: '1px solid var(--admin-border, #e2e8f0)', borderRadius: 12, padding: 12, marginBottom: 8 }}>
            <div style={{ fontSize: 13.5, fontWeight: 700, overflowWrap: 'anywhere' }}>{nameOf(row)}</div>
            <div style={{ ...muted, overflowWrap: 'anywhere' }}>
              @{row.username || '—'} · 注册于 {stamp(row.created_at)} · 动态 {row.posts_count} · 评论 {row.comments_count} · 表白 {row.love_count} · 歌声 {row.song_count}
            </div>
            {row.last_nudge_at && <div style={muted}>上次催回：{stamp(row.last_nudge_at)}</div>}
            <div style={{ marginTop: 8 }}>{nudgeButton(row, 'nudge_no_first_post')}</div>
          </div>
        ))}

        <h4 style={{ margin: '16px 0 8px', fontSize: 14 }}>沉睡成员 · 7 天没登录（{filteredLists.dormant.length}）</h4>
        {filteredLists.dormant.length === 0 && <p style={{ ...muted, margin: 0 }}>暂无</p>}
        {filteredLists.dormant.map(row => (
          <div key={row.profile_id} style={{ border: '1px solid var(--admin-border, #e2e8f0)', borderRadius: 12, padding: 12, marginBottom: 8 }}>
            <div style={{ fontSize: 13.5, fontWeight: 700, overflowWrap: 'anywhere' }}>{nameOf(row)}</div>
            <div style={{ ...muted, overflowWrap: 'anywhere' }}>
              @{row.username || '—'} · 最近登录 {stamp(row.last_sign_in_at)} · 最近活跃 {stamp(row.presence_updated_at)}
            </div>
            {row.last_nudge_at && <div style={muted}>上次催回：{stamp(row.last_nudge_at)}</div>}
            <div style={{ marginTop: 8 }}>{nudgeButton(row, 'nudge_dormant')}</div>
          </div>
        ))}
      </>}

      {nudgeTarget && (
        <div
          role="presentation"
          onClick={event => { if (event.target === event.currentTarget && !nudgeBusy) setNudgeTarget(null); }}
          style={{ position: 'fixed', inset: 0, zIndex: 260, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 'max(16px, env(safe-area-inset-top)) 16px max(16px, env(safe-area-inset-bottom))', background: 'rgba(15, 23, 42, .48)', overscrollBehavior: 'contain' }}
        >
          <section
            role="dialog" aria-modal="true" aria-labelledby="admin-onboarding-nudge-title" className="admin-modal-card"
            onClick={event => event.stopPropagation()}
            style={{ width: '100%', maxWidth: 480, maxHeight: 'min(760px, calc(100dvh - 32px))', overflowY: 'auto', border: '1px solid var(--admin-border, #e2e8f0)', borderRadius: 18, padding: 18, background: 'var(--admin-surface, #fff)', color: 'var(--admin-text, #172033)', boxShadow: '0 24px 70px rgba(15, 23, 42, .2)' }}
          >
            <h3 id="admin-onboarding-nudge-title" style={{ margin: 0, fontSize: 17 }}>定向催回</h3>
            <p style={{ ...muted, margin: '5px 0 0' }}>仅发送给：<strong>{nudgeTarget.name}</strong>。对方下次打开网站或软件版时看到，弹窗 7 天内有效。</p>
            <div style={{ display: 'grid', gap: 8, marginTop: 16 }}>
              <label htmlFor="admin-onboarding-nudge-title-input" style={muted}>弹窗标题 · 最多 60 字</label>
              <input
                id="admin-onboarding-nudge-title-input" value={nudgeTitle} maxLength={60}
                onChange={event => setNudgeTitle(event.target.value)}
                style={{ width: '100%', boxSizing: 'border-box', border: '1px solid var(--admin-border, #dbe2ea)', borderRadius: 11, padding: '11px 12px', background: 'var(--admin-surface-muted, #f8fafc)', color: 'var(--admin-text, #172033)', font: 'inherit', fontSize: 13 }}
              />
              <label htmlFor="admin-onboarding-nudge-body-input" style={muted}>弹窗正文 · 最多 500 字</label>
              <textarea
                id="admin-onboarding-nudge-body-input" value={nudgeBody} maxLength={500} rows={4}
                onChange={event => setNudgeBody(event.target.value)}
                style={{ width: '100%', boxSizing: 'border-box', border: '1px solid var(--admin-border, #dbe2ea)', borderRadius: 11, padding: '11px 12px', background: 'var(--admin-surface-muted, #f8fafc)', color: 'var(--admin-text, #172033)', font: 'inherit', fontSize: 13, resize: 'vertical', lineHeight: 1.65 }}
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 5 }}>
                <button type="button" style={btn} disabled={nudgeBusy} onClick={() => setNudgeTarget(null)}>取消</button>
                <button
                  type="button" disabled={nudgeBusy || (!nudgeTitle.trim() && !nudgeBody.trim())}
                  onClick={() => void sendNudge()}
                  style={{ ...btn, border: 0, color: '#fff', background: 'var(--admin-accent, #536bd5)', opacity: nudgeBusy || (!nudgeTitle.trim() && !nudgeBody.trim()) ? .55 : 1, fontWeight: 700 }}
                >
                  {nudgeBusy ? '发送中…' : '发送催回弹窗'}
                </button>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
