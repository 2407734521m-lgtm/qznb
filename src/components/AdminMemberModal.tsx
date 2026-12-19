import { adminErrorMessage } from '../lib/errorMessage';
import { lastSeenAt } from '../lib/lastSeen';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { supabase } from '../lib/supabase';
import { useSignedUrl } from '../lib/media';
import { useScrollLock } from '../lib/useScrollLock';

type Props = {
  memberId: string;
  onClose: () => void;
  onChanged: () => void; // 改完后刷新列表
  isSuper: boolean;
};

type ActivityData = {
  sessions?: { active_count?: number; latest_activity_at?: string | null };
  counts?: { posts?: number; comments?: number; photos?: number; board_messages?: number; reports_submitted?: number; moderation_actions?: number };
  timeline?: Array<{ event_type: string; happened_at: string; summary: string }>;
};

type Full = {
  id: string; username: string; display_name: string | null; real_name: string | null;
  role: string; joined: boolean; created_at: string;
  age: number | null; personality: string | null; signature: string | null;
  bio: string | null; hobbies: string | null; avatar_path: string | null;
  intro_video_path: string | null; intro_video_status: string;
};

/** 管理员点进成员的详情：看基础信息 + 高级修改 + 视频查看
 * Pro 重做（只换外皮，不改行为）：深色内区块换成 antd 原版浅色（#ffffff 面板 /
 * #fdf2f8 统计格 / #be123c 警示红），portal、滚动锁与编辑逻辑一字不动。
 * 版式借 twentyhq/twenty 的 CRM 记录页（约 62.2k stars）：头像头 +
 * 基础信息行 + 内容与纪律九宫格 + 活动时间线。 */
export default function AdminMemberModal({ memberId, onClose, onChanged, isSuper }: Props) {
  useScrollLock(true);
  const [f, setF] = useState<Full | null>(null);
  const [email, setEmail] = useState('');
  const [game, setGame] = useState('');
  const [presence, setPresence] = useState('');
  const [contact, setContact] = useState('');
  const [stats, setStats] = useState('');
  const [activity, setActivity] = useState<ActivityData | null>(null);
  const [activityError, setActivityError] = useState('');
  const [activityLoading, setActivityLoading] = useState(false);
  const [edit, setEdit] = useState(false);
  const [form, setForm] = useState({ display_name: '', signature: '', bio: '', personality: '', hobbies: '', age: '' });
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [memberStats, setMemberStats] = useState<Record<string, any> | null>(null);
  const videoUrl = useSignedUrl('videos', f?.intro_video_path);
  const canEditProfile = isSuper || f?.role === 'member';

  useEffect(() => {
    (async () => {
      const { data } = await supabase.from('profiles').select(
        'id, username, display_name, real_name, role, joined, created_at, age, personality, signature, bio, hobbies, avatar_path, intro_video_path, intro_video_status'
      ).eq('id', memberId).maybeSingle();
      if (data) {
        setF(data as Full);
        setForm({
          display_name: data.display_name || '',
          signature: data.signature || '', bio: data.bio || '',
          personality: data.personality || '', hobbies: data.hobbies || '',
          age: data.age != null ? String(data.age) : '',
        });
      }
      const { data: em } = await supabase.from('profile_emails').select('email').eq('profile_id', memberId).maybeSingle();
      if (em) setEmail(em.email || '');
      const { data: gp } = await supabase.from('game_profiles').select('game_name, rank, status').eq('profile_id', memberId).maybeSingle();
      if (gp) setGame(`${gp.game_name}${gp.rank ? ' · ' + gp.rank : ''}（${gp.status === 'approved' ? '已通过' : gp.status === 'pending' ? '待审核' : '已驳回'}）`);
      if (isSuper) {
        const { data: accounts } = await supabase.rpc('admin_member_accounts');
        const accountRows = (accounts ?? []) as Array<{ id: string; location: string | null; device: string | null }>;
        const account = accountRows.find(row => row.id === memberId);
        if (account) {
          const parts = [
            account.location ? '自愿分享地区：' + account.location : '',
            account.device ? '登录设备：' + account.device : '',
          ].filter(Boolean);
          setPresence(parts.join(' · '));
        }
      }
      const { data: ct } = await supabase.from('profile_contacts').select('contact, social').eq('profile_id', memberId).maybeSingle();
      if (ct) {
        const parts: string[] = [];
        if (ct.contact) parts.push(ct.contact);
        if (ct.social) parts.push(ct.social);
        if (parts.length) setContact(parts.join('；'));
      }
      const { data: ms } = await supabase.rpc('admin_member_stats', { p_user_id: memberId });
      if (ms && typeof ms === 'object') setMemberStats(ms as Record<string, any>);
      const pc = await supabase.from('posts').select('id', { count: 'exact', head: true }).eq('author_id', memberId);
      const hc = await supabase.from('album_photos').select('id', { count: 'exact', head: true }).eq('uploaded_by', memberId);
      setStats(`${pc.count ?? 0}条动态 · ${hc.count ?? 0}张照片`);
      if (isSuper) {
        setActivityLoading(true);
        const { data: activityData, error: activityRpcError } = await supabase.rpc('admin_member_activity', { p_target: memberId });
        if (activityRpcError) setActivityError(adminErrorMessage(activityRpcError));
        else setActivity(activityData as ActivityData);
        setActivityLoading(false);
      }
    })();
  }, [memberId, isSuper]);

  async function save() {
    if (!isSuper && f?.role !== 'member') {
      setMsg('仅超级管理员可修改管理员账号资料');
      setEdit(false);
      return;
    }
    setBusy(true); setMsg('');
    const ageNum = form.age.trim() === '' ? null : parseInt(form.age, 10);
    const { error } = await supabase.rpc('admin_update_profile', {
      target: memberId,
      p_display_name: form.display_name.trim() || undefined,
      p_signature: form.signature.trim() || undefined,
      p_bio: form.bio.trim() || undefined,
      p_personality: form.personality.trim() || undefined,
      p_hobbies: form.hobbies.trim() || undefined,
      p_age: ageNum ?? undefined,
    });
    setBusy(false);
    if (error) { setMsg('保存失败：' + adminErrorMessage(error)); return; }
    setMsg('已保存');
    setEdit(false);
    onChanged();
    // 刷新本地显示
    setF(prev => prev ? { ...prev, display_name: form.display_name.trim() || prev.display_name } : prev);
  }

  const vStatus = f?.intro_video_status || 'none';

  // portal 到 body：与 AdminMemberPopupComposer 同理，页签内容块的入场
  // 动画 fill both 留下了 transform，fixed 弹窗会被它拽离视口。
  return createPortal((
    <div className="admin-modal-overlay" style={{ position: 'fixed', inset: 0, zIndex: 200, background: '#000a', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', overscrollBehavior: 'contain' }}>
      <div className="card admin-modal-card" onClick={e => e.stopPropagation()}
        style={{ width: '100%', maxWidth: 560, maxHeight: 'calc(100dvh - 24px)', overflowY: 'auto', borderRadius: '18px 18px 0 0', margin: 0 }}>
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <h3 style={{ margin: 0 }}>成员详情</h3>
          <button className="mini" onClick={onClose}>关闭</button>
        </div>
        {msg && <p className="priv-note" style={{ margin: '0 0 8px' }}>{msg}</p>}
        {!f ? <p className="mut">加载中…</p> : (<>
          <div className="row" style={{ gap: 10, alignItems: 'center', marginBottom: 12 }}>
            <div className="admin-member-avatar" style={{ fontSize: 30, fontWeight: 800, width: 52, height: 52, borderRadius: '50%',
              background: 'linear-gradient(135deg,var(--a),var(--b))', color: '#1c2030',
              display: 'grid', placeItems: 'center', flexShrink: 0 }}>
              {(f.display_name || f.username || '?').slice(0, 1)}
            </div>
            <div>
              <div style={{ fontSize: 16, fontWeight: 700 }}>{f.display_name || f.username}</div>
              <div className="mut" style={{ fontSize: 12 }}>@{f.username}{f.real_name ? ` · ${f.real_name}` : ''}</div>
            </div>
          </div>

          <h4 style={{ margin: '0 0 6px', fontSize: 13 }}>基础信息</h4>
          <div style={{ fontSize: 13, lineHeight: 1.9, marginBottom: 12 }}>
            <div>用户名：{f.username}</div>
            <div>邮箱：{email || '—'}</div>
            <div>真实姓名：{f.real_name || '—'}</div>
            {contact && <div>联系方式：{contact}</div>}
            <div>站内动态：{stats || '—'}</div>
            <div>角色：{f.role === 'super_admin' ? '超级管理员' : f.role === 'admin' ? '管理员' : '成员'}</div>
            <div>状态：{f.joined ? '已加入班级' : '未加入'}</div>
            <div>注册：{(f.created_at || '').slice(0, 16).replace('T', ' ')}</div>
            {presence && <div>位置 / 设备：{presence}</div>}
            {game && <div>游戏：{game}</div>}
          </div>

          {memberStats && (
            <section style={{ marginBottom: 14, padding: 12, borderRadius: 12, border: '1px solid rgba(236,72,153,.12)', background: '#ffffff' }}>
              <h4 style={{ margin: '0 0 8px', fontSize: 13 }}>内容与纪律</h4>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 8 }}>
                {([
                  ['动态', memberStats.posts_count],
                  ['评论', memberStats.comments_count],
                  ['表白投稿', memberStats.love_count],
                  ['歌声投稿', memberStats.song_count],
                  ['被举报', memberStats.reports_against],
                  ['提交举报', memberStats.reports_filed],
                  ['防护命中', memberStats.hits_total],
                  ['命中待复核', memberStats.hits_unresolved],
                  ['申诉', memberStats.appeals_count],
                ] as [string, number][]).map(([label, value]) => (
                  <div key={label} style={{ padding: 9, borderRadius: 9, background: '#fdf2f8' }}>
                    <div className="mut" style={{ fontSize: 11 }}>{label}</div>
                    <strong style={{ fontSize: 19, color: (label === '被举报' || label === '命中待复核') && value > 0 ? '#be123c' : undefined }}>{value ?? 0}</strong>
                  </div>
                ))}
              </div>
              <div className="mut" style={{ marginTop: 8, fontSize: 12, lineHeight: 1.8 }}>
                <div>邮箱状态：{memberStats.email_confirmed ? '已确认' : '未确认'}</div>
                <div>最近上线：{(() => { const seen = lastSeenAt({ last_sign_in_at: memberStats.last_sign_in_at ?? null, presence_updated_at: memberStats.presence_updated_at ?? null }); return seen ? new Date(seen).toLocaleString() : '暂无记录'; })()}</div>
                <div>最近登录：{memberStats.last_sign_in_at ? new Date(memberStats.last_sign_in_at).toLocaleString() : '暂无记录'}</div>
              </div>
            </section>
          )}

          {isSuper && (
            <section style={{ marginBottom: 14, padding: 12, borderRadius: 12, border: '1px solid rgba(236,72,153,.12)', background: '#ffffff' }}>
              <h4 style={{ margin: '0 0 8px', fontSize: 13 }}>账号活动与会话概览</h4>
              {activityLoading ? <p className="mut">正在读取活动记录…</p> : activityError
                ? <p style={{ color: '#be123c', fontSize: 12 }}>读取失败：{activityError}</p>
                : <>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 8 }}>
                    {[
                      ['未过期会话', activity?.sessions?.active_count ?? 0],
                      ['动态', activity?.counts?.posts ?? 0],
                      ['评论', activity?.counts?.comments ?? 0],
                      ['照片', activity?.counts?.photos ?? 0],
                      ['普通留言', activity?.counts?.board_messages ?? 0],
                      ['提交举报', activity?.counts?.reports_submitted ?? 0],
                    ].map(([label, value]) => <div key={String(label)} style={{ padding: 9, borderRadius: 9, background: '#fdf2f8' }}>
                      <div className="mut" style={{ fontSize: 11 }}>{label}</div>
                      <strong style={{ fontSize: 19 }}>{value}</strong>
                    </div>)}
                  </div>
                  <div className="mut" style={{ marginTop: 8 }}>最近会话活动：{activity?.sessions?.latest_activity_at ? new Date(activity.sessions.latest_activity_at).toLocaleString() : '暂无记录'}</div>
                  <h5 style={{ margin: '12px 0 6px', fontSize: 12 }}>最近活动时间线</h5>
                  {!activity?.timeline?.length ? <p className="mut">暂无活动记录。</p> : <div style={{ display: 'grid', gap: 7 }}>
                    {activity.timeline.map((event, index) => <div key={event.event_type + event.happened_at + index} style={{ display: 'flex', gap: 9, borderTop: '1px solid rgba(0,0,0,.08)', paddingTop: 7 }}>
                      <div style={{ minWidth: 68, color: 'rgba(0,0,0,0.65)', fontSize: 11, fontWeight: 700 }}>{event.event_type}</div>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: 12 }}>{event.summary}</div>
                        <div className="mut" style={{ fontSize: 10.5 }}>{new Date(event.happened_at).toLocaleString()}</div>
                      </div>
                    </div>)}
                  </div>}
                  <p className="mut" style={{ margin: '9px 0 0' }}>仅超级管理员可查看。会话仅显示未过期数量与最近活动时间，不显示 IP、设备标识、令牌或内容正文。</p>
                </>}
            </section>
          )}

          <h4 style={{ margin: '0 0 6px', fontSize: 13 }}>详细资料</h4>
          <div style={{ fontSize: 13, lineHeight: 1.9, marginBottom: 12 }}>
            <div>年龄：{f.age ?? '—'}</div>
            <div>性格：{f.personality || '—'}</div>
            <div>签名：{f.signature || '—'}</div>
            <div>简介：{f.bio || '—'}</div>
            <div>爱好：{f.hobbies || '—'}</div>
          </div>

          {(vStatus !== 'none' || f.intro_video_path) && (
            <>
              <h4 style={{ margin: '0 0 6px', fontSize: 13 }}>自我介绍视频</h4>
              <div style={{ marginBottom: 12 }}>
                {videoUrl ? (
                  <video src={videoUrl} controls playsInline style={{ width: '100%', borderRadius: 10, background: '#000' }} />
                ) : <p className="mut" style={{ fontSize: 12.5 }}>视频加载中…</p>}
              </div>
            </>
          )}

          <div className="row" style={{ gap: 8, marginBottom: edit ? 10 : 0 }}>
            {canEditProfile ? (
              <button className="mini" onClick={() => setEdit(e => !e)}>{edit ? '取消编辑' : '高级修改'}</button>
            ) : (
              <span className="mut" style={{ fontSize: 12 }}>管理员账号资料仅超级管理员可修改</span>
            )}
          </div>
          {edit && canEditProfile && (
            <div style={{ marginBottom: 8 }}>
              {([['display_name', '显示名'], ['age', '年龄'], ['personality', '性格'], ['signature', '签名'], ['bio', '个人简介'], ['hobbies', '兴趣爱好']] as const).map(([k, label]) => (
                <div key={k} style={{ marginBottom: 8 }}>
                  <label style={{ fontSize: 12.5 }} className="mut">{label}</label>
                  {k === 'bio' || k === 'hobbies' ? (
                    <textarea rows={2} value={form[k]} onChange={e => setForm({ ...form, [k]: e.target.value })} style={{ marginTop: 4 }} />
                  ) : (
                    <input value={form[k]} onChange={e => setForm({ ...form, [k]: e.target.value })}
                      inputMode={k === 'age' ? 'numeric' : undefined} style={{ marginTop: 4 }} />
                  )}
                </div>
              ))}
              <button className="pri" disabled={busy} onClick={save} style={{ width: '100%' }}>保存修改</button>
            </div>
          )}
        </>)}
      </div>
    </div>
  ), document.body);
}
