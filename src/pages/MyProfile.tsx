import { errorMessage } from '../lib/errorMessage';
import { isSiteAdmin } from '../lib/roles';
import { useEffect, useRef, useState } from 'react';
import { useScrollLock } from '../lib/useScrollLock';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useSignedUrl, uploadMedia, uploadThumbBestEffort, thumbPathFor } from '../lib/media';
import { withRetry } from '../lib/retry';
import { useAuth } from '../auth';
import AvatarCropper from '../components/AvatarCropper';
import FeedbackModal from '../components/FeedbackModal';
import GamePicker, { type GameProfile, type Origin } from '../components/GamePicker';
import SocialPicker from '../components/SocialPicker';
import GameBadge from '../components/GameBadge';
import BackButton from '../components/BackButton';
import { DelayedPageSkeleton } from '../components/fx/Skeleton';
import { fetchReviewEstimates, estimateText, type ReviewEstimates } from '../lib/reviewEstimate';
import { isPhoneNumber } from '../lib/validate';
import { confirmDialog } from '../lib/dialog';
import TagInput from '../components/TagInput';
import SettingIcon, { SETTING_ICON_TONES, type SettingIconName } from '../components/SettingIcon';
import { GearSpinIcon, LockShackleIcon } from '../components/fx6/icons/FreeFxIcons';
import GlassInput from '../components/glass/GlassInput';
import GlassButton from '../components/glass/GlassButton';

const PROFILE_FIELDS = [['display_name', '名字', 'show_name'], ['age', '年龄', 'show_age'],
  ['personality', '性格', 'show_personality'], ['signature', '个性签名', 'show_signature'],
  ['bio', '个人简介', 'show_bio'], ['hobbies', '兴趣爱好', 'show_hobbies']] as const;
const CONTACT_FIELDS = [
  ['contact', '联系方式', 'show_contact', '手机号 / QQ…'],
  ['social', '社交平台', 'show_social', '微信 / 微博 / B站…'],
] as const;
const ALL_FIELDS = [...PROFILE_FIELDS, ...CONTACT_FIELDS];
const THEMES = [['aurora', '极光', '#7c9cff', '#c27cff'], ['sunset', '晚霞', '#ff8a5c', '#ff5c93'],
  ['forest', '森林', '#4ade80', '#14b8a6'], ['mono', '黑白', '#e8e8e8', '#777777'],
  ['stars', '星空', '#818cf8', '#38bdf8'], ['ocean', '海洋', '#22d3ee', '#3b82f6']];
const LAYOUTS = [['left', '照片在左'], ['right', '照片在右'], ['center', '居中']];
const PRIV_ROWS: [string, string][] = [['show_avatar', '个人照片'], ...ALL_FIELDS.map(([, label, flag]) => [flag, label] as [string, string]), ['show_game_profile', '游戏称号'], ['show_game_id', '游戏 ID'], ['show_title', '社区荣誉']];

// 通用折叠栏
// 折叠栏展开/收起状态持久化：记住，下次打开保持上次的样子
function usePersistedSec(key: string, init: boolean) {
  const [v, setV] = useState(() => {
    try { const s = localStorage.getItem(key); return s === null ? init : s === '1'; }
    catch { return init; }
  });
  const set = (u: boolean | ((o: boolean) => boolean)) => {
    setV(prev => {
      const nv = typeof u === 'function' ? (u as (o: boolean) => boolean)(prev) : u;
      try { localStorage.setItem(key, nv ? '1' : '0'); } catch {}
      return nv;
    });
  };
  return [v, set] as const;
}

// Konsta iOS 分组折叠栏：彩色图标块 + 标题 + 右侧值 + 箭头旋转，
// 展开用 grid-template-rows 0fr→1fr（xpanel 既有机制）；sid/开关/内容全保留。
function Collapsible({ icon, iconNode, title, sub, open, onToggle, children, sid }: {
  icon: SettingIconName; iconNode?: React.ReactNode; title: string; sub?: string; open: boolean; onToggle: () => void; children: React.ReactNode; sid?: string;
}) {
  const panelId = sid ? `${sid}-panel` : undefined;
  return (
    <div className="card me-edit-section" id={sid}>
      <button type="button" className="me-edit-head" onClick={onToggle}
        aria-expanded={open} aria-controls={panelId}>
        <span className="me-edit-icon" style={{ background: SETTING_ICON_TONES[icon] }}>{iconNode ?? <SettingIcon name={icon} />}</span>
        <span className="me-edit-title">{title}</span>
        <span style={{ flex: 1 }} />
        {sub && <span className="me-edit-sub">{sub}</span>}
        <span className={'me-edit-chevron' + (open ? ' open' : '')} aria-hidden="true">›</span>
      </button>
      <div id={panelId} className={'xpanel' + (open ? ' open' : '')}><div><div className="xbody me-edit-body">
        {children}
      </div></div></div>
    </div>
  );
}

export default function MyProfile() {
  const nav = useNavigate();
  const uid = useAuth().session!.user.id;
  const [v, setV] = useState<Record<string, string>>({}); const [priv, setPriv] = useState<Record<string, boolean>>({});
  // 折叠栏的展开/收起要记住，下次打开保持上次的样子
  const [privOpen, setPrivOpen] = usePersistedSec('ca_sec_priv', false);
  const [baseOpen, setBaseOpen] = usePersistedSec('ca_sec_base', true);
  const [lookOpen, setLookOpen] = usePersistedSec('ca_sec_look', false);
  const [gameOpen, setGameOpen] = usePersistedSec('ca_sec_game', true);
  const [notifOpen, setNotifOpen] = usePersistedSec('ca_sec_notif', false);
  // 个人中心与设置中心跳转：?sec=base|game|look|priv 自动展开并滚动
  useEffect(() => {
    const sec = new URLSearchParams(window.location.hash.split('?')[1] || '').get('sec');
    const map: Record<string, (v: boolean) => void> = {
      base: setBaseOpen, game: setGameOpen, look: setLookOpen, priv: setPrivOpen,
    };
    if (sec && map[sec]) {
      map[sec](true);
      setTimeout(() => document.getElementById('sec-' + sec)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 350);
    }
  }, []);
  const [notifs, setNotifs] = useState<any[]>([]);
  const [notifUnread, setNotifUnread] = useState(0);
  const [uname, setUname] = useState('');
  const [theme, setTheme] = useState('aurora'); const [layout, setLayout] = useState('right');
  const [avatar, setAvatar] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const [fbOpen, setFbOpen] = useState(false);
  const [gprof, setGprof] = useState<GameProfile | null>(null);
  const [reviewEst, setReviewEst] = useState<ReviewEstimates | null>(null);
  useEffect(() => {
    if (gprof?.status !== 'pending') { setReviewEst(null); return; }
    let active = true;
    void fetchReviewEstimates().then(r => { if (active) setReviewEst(r); });
    return () => { active = false; };
  }, [gprof?.status]);
  const [gpickOpen, setGpickOpen] = useState(false);
  const [gpickOrigin, setGpickOrigin] = useState<Origin | null>(null);
  function openGpick(e: React.MouseEvent<HTMLElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    setGpickOrigin({ x: r.left, y: r.top, w: r.width, h: r.height });
    setGpickOpen(true);
  }
  const loadedRef = useRef(false); const savingRef = useRef(false); const pendingRef = useRef(false);
  const latestSaveRef = useRef<{ v: any; priv: any; theme: string; layout: string; phone: string } | null>(null);
  const [role, setRole] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const avatarUrl = useSignedUrl('avatars', avatar);
  const [videoPath, setVideoPath] = useState<string | null>(null);
  const videoUrl = useSignedUrl('videos', videoPath);
  const [videoFile, setVideoFile] = useState<File | null>(null); // 待确认上传的视频（弹窗用）
  // 上传视频确认框打开时锁住背后页面滚动。
  useScrollLock(videoFile !== null);
  const [videoBusy, setVideoBusy] = useState(false);
  const [phone, setPhone] = useState('');
  const videoInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { supabase.rpc('my_role').then(({ data }) => setRole(data ?? '')); }, []);
  useEffect(() => { // 加载站内通知
    supabase.from('notifications').select('*').eq('profile_id', uid)
      .order('created_at', { ascending: false }).limit(30).then(({ data }) => {
        const list = (data ?? []) as any[];
        setNotifs(list);
        setNotifUnread(list.filter(n => !n.is_read).length);
      });
  }, [uid]);
  async function logout() {
    if (!(await confirmDialog('只退出当前设备，其他设备会继续保持登录。确定退出吗？', { danger: true, confirmText: '退出当前设备' }))) return;
    await supabase.auth.signOut({ scope: 'local' });
  }

  useEffect(() => { (async () => {
    const [p, pr, c, g] = await Promise.all([
      supabase.from('profiles').select('*').eq('id', uid).single(),
      supabase.from('profile_privacy').select('*').eq('profile_id', uid).maybeSingle(),
      supabase.from('profile_contacts').select('*').eq('profile_id', uid).maybeSingle(),
      supabase.from('game_profiles').select('game_name, game_uid, rank, status').eq('profile_id', uid).maybeSingle()]);
    if (p.error || pr.error || c.error) { setLoading(false); return setMsg('资料加载失败，请刷新重试'); }
    const all: Record<string, any> = { ...p.data, ...(c.data ?? {}) };
    setV(Object.fromEntries(ALL_FIELDS.map(([k]) => [k, all[k] == null ? '' : String(all[k])])));
    // 收尾 stage 1 第 5 项：无 profile_privacy 行时 maybeSingle 回 null，
    // 用默认值初始化开关（表白墙隐藏姓名缺省 true，与隐私设置页一致），
    // 自动保存的 upsert 会在首次保存时建行。
    const prData: Record<string, any> = (pr.data as Record<string, any> | null) ?? {};
    setPriv({
      show_name: !!prData.show_name,
      show_age: !!prData.show_age,
      show_personality: !!prData.show_personality,
      show_signature: !!prData.show_signature,
      show_bio: !!prData.show_bio,
      show_hobbies: !!prData.show_hobbies,
      show_avatar: !!prData.show_avatar,
      show_contact: !!prData.show_contact,
      show_social: !!prData.show_social,
      show_title: !!prData.show_title,
      show_game_profile: !!prData.show_game_profile,
      show_game_id: !!prData.show_game_id,
      hide_love_wall_name: prData.hide_love_wall_name !== false,
    });
    setAvatar(p.data.avatar_path); setUname(p.data.username ?? '');
    setPhone(p.data.phone ?? '');
    setVideoPath(p.data.intro_video_path ?? null);
    const rawTheme = p.data.theme;
    const themeSettings = typeof rawTheme === 'object' && rawTheme !== null && !Array.isArray(rawTheme) ? rawTheme : {};
    setTheme(typeof themeSettings.theme === 'string' ? themeSettings.theme : 'aurora');
    setLayout(typeof themeSettings.layout === 'string' ? themeSettings.layout : 'left');
    if (!g.error) setGprof((g.data as GameProfile) ?? null);
    loadedRef.current = true;
    setLoading(false);
  })(); }, [uid]);

  async function reloadGame() {
    const [{ data }, { data: pr }] = await Promise.all([
      supabase.from('game_profiles')
        .select('game_name, game_uid, rank, status').eq('profile_id', uid).maybeSingle(),
      supabase.from('profile_privacy')
        .select('show_game_profile, show_game_id').eq('profile_id', uid).maybeSingle(),
    ]);
    setGprof((data as GameProfile) ?? null);
    if (pr) setPriv(prev => ({ ...prev, show_game_profile: !!(pr as any).show_game_profile, show_game_id: !!(pr as any).show_game_id }));
  }
  async function clearGame() {
    if (!(await confirmDialog('清除游戏段位资料？成员卡片上的标签也会消失。', { danger: true, confirmText: '确认清除' }))) return;
    const { error } = await supabase.rpc('clear_game_profile');
    if (error) return setMsg('清除失败：' + error.message);
    setGprof(null); setMsg('已清除游戏资料');
  }

  const n = (s: string) => s.trim() === '' ? null : s.trim();

  // 每次渲染都更新最新快照；旧请求结束时只能继续保存最新值。
  latestSaveRef.current = { v, priv, theme, layout, phone };

  // 自动保存：改动后 1 秒自动存，不用点保存按钮
  async function doSave() {
    const snapshot = latestSaveRef.current;
    if (!snapshot) return;
    if (savingRef.current) { pendingRef.current = true; return; }
    savingRef.current = true; setSaveState('saving');
    const age = n(snapshot.v.age ?? '');
    if (age && !(Number(age) >= 5 && Number(age) <= 120)) {
      savingRef.current = false; setSaveState('idle'); setMsg('年龄需在 5–120 之间'); return;
    }
    const phoneRaw = (snapshot.phone ?? '').trim();
    if (phoneRaw && !isPhoneNumber(phoneRaw)) {
      savingRef.current = false; setSaveState('idle'); setMsg('手机号需为 11 位、以 1 开头，或留空'); return;
    }
    const r = await Promise.all([
      withRetry(() => supabase.from('profiles').update({ display_name: n(snapshot.v.display_name), age: age ? Number(age) : null,
        personality: n(snapshot.v.personality), signature: n(snapshot.v.signature), bio: n(snapshot.v.bio), hobbies: n(snapshot.v.hobbies),
        phone: phoneRaw === '' ? null : phoneRaw,
        theme: { theme: snapshot.theme, layout: snapshot.layout } }).eq('id', uid)),
      // 收尾 stage 1 第 5 项：upsert（G-5 已补 pv_ins INSERT 策略），无行
      // 账号首次自动保存即建行；以前纯 update 在无行时影响 0 行却显示已保存。
      withRetry(() => supabase.from('profile_privacy').upsert({
        profile_id: uid,
        show_name: !!snapshot.priv.show_name,
        show_age: !!snapshot.priv.show_age,
        show_personality: !!snapshot.priv.show_personality,
        show_signature: !!snapshot.priv.show_signature,
        show_bio: !!snapshot.priv.show_bio,
        show_hobbies: !!snapshot.priv.show_hobbies,
        show_avatar: !!snapshot.priv.show_avatar,
        show_contact: !!snapshot.priv.show_contact,
        show_social: !!snapshot.priv.show_social,
        show_title: !!snapshot.priv.show_title,
        show_game_profile: !!snapshot.priv.show_game_profile,
        show_game_id: !!snapshot.priv.show_game_profile && !!snapshot.priv.show_game_id,
        hide_love_wall_name: !!snapshot.priv.hide_love_wall_name,
      }, { onConflict: 'profile_id' })),
      withRetry(() => supabase.from('profile_contacts').upsert({ profile_id: uid, contact: n(snapshot.v.contact), social: n(snapshot.v.social) }, { onConflict: 'profile_id' }))]);
    savingRef.current = false;
    const err = r.find(x => x.error);
    if (err) { setSaveState('error'); setMsg('保存失败：' + err.error!.message); }
    else { setMsg(''); setSaveState('saved'); }
    if (pendingRef.current) { pendingRef.current = false; doSave(); }
  }
  useEffect(() => {
    if (!loadedRef.current) return;
    const t = setTimeout(() => { doSave(); }, 1000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v, priv, theme, layout, phone]);

  function pickAvatar(f?: File) {
    if (!f) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(f.type)) return setMsg('仅支持 JPG / PNG / WebP');
    if (f.size > 2 * 1024 * 1024) return setMsg('图片不能超过 2MB');
    setMsg('');
    setCropSrc(URL.createObjectURL(f));
  }
  function closeCrop() { if (cropSrc) URL.revokeObjectURL(cropSrc); setCropSrc(null); }

  // 自我介绍视频：选文件 → 弹窗提示 → 确认上传 → 进入审核，通过后他人可见
  function pickVideo(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    if (!['video/mp4', 'video/webm', 'video/quicktime', 'video/ogg', 'video/x-m4v', 'video/3gpp'].includes(f.type)) return setMsg('视频仅支持 MP4、WebM、MOV 等常见格式');
    if (f.size > 200 * 1024 * 1024) return setMsg('视频不能超过 200MB');
    setVideoFile(f); // 打开确认弹窗
  }
  async function confirmVideoUpload() {
    if (!videoFile) return;
    setVideoBusy(true); setMsg('视频上传中，请稍候…');
    try {
      const path = await uploadMedia('videos', videoFile);
      const { error } = await supabase.rpc('submit_intro_video', { p_path: path });
      if (error) throw error;
      setVideoPath(path); setVideoFile(null);
      setMsg('已上传');
    } catch (err) {
      setMsg('上传失败：' + errorMessage(err, '未知错误'));
    }
    setVideoBusy(false);
  }

  async function uploadCropped({ full, thumb }: { full: Blob; thumb: Blob | null }) {
    closeCrop(); setMsg('头像上传中…');
    const path = `${uid}/${crypto.randomUUID()}.jpg`;
    const up = await withRetry(() => supabase.storage.from('avatars').upload(path, full, { contentType: 'image/jpeg' }));
    if (up.error) return setMsg('上传失败：' + up.error.message);
    // 小图尽力上传：失败不阻塞，原图仍可用、列表回落原图。
    await uploadThumbBestEffort('avatars', path, thumb, '128');
    const { error } = await withRetry(() => supabase.from('profiles').update({ avatar_path: path }).eq('id', uid));
    if (error) return setMsg('保存失败：' + error.message);
    if (avatar) {
      const oldThumb = thumbPathFor(avatar, '128');
      await supabase.storage.from('avatars').remove(oldThumb ? [avatar, oldThumb] : [avatar]);
    }
    setAvatar(path); setMsg('照片已更新 ✓');
  }

  const fieldInput = (k: string, label: string, ph?: string) => (
    <label key={k}>{label}{k === 'bio'
      ? <GlassInput multiline rows={3} maxLength={1000} placeholder={ph} value={v[k] ?? ''} onChange={val => setV({ ...v, [k]: val })} />
      : k === 'hobbies'
        ? <><TagInput value={v[k] ?? ''} onChange={val => setV({ ...v, [k]: val })} placeholder="输入爱好，按回车添加，如：篮球" /><span style={{ display: 'block', fontSize: 12, opacity: .65, marginTop: 5 }}>回车生成一个标签，最多 10 个</span></>
        : <GlassInput value={v[k] ?? ''} maxLength={100} placeholder={ph} onChange={val => setV({ ...v, [k]: val })} />}</label>
  );

  if (loading) return <div className="page me-page me-edit-page"><DelayedPageSkeleton /></div>;

  return (
    <div className="page me-page me-edit-page">
      <BackButton fallback="/me" />
      {/* 头部：头像 + 名字 */}
      <div className="card me-head">
        <div className="me-ava" onClick={() => fileRef.current?.click()} title="点击更换照片">
          {avatarUrl ? <img src={avatarUrl} alt="我的照片" /> : <span>{(v.display_name || uname || '?').slice(0, 1)}</span>}
          </div>
        <div style={{ minWidth: 0 }}>
          <h2 style={{ margin: 0 }}>{v.display_name || uname || '…'}</h2>
          <p className="mut" style={{ margin: '2px 0 0', fontSize: 12.5 }}>@{uname}</p>
        </div>
        <input ref={fileRef} type="file" hidden accept="image/jpeg,image/png,image/webp"
          onChange={e => { pickAvatar(e.target.files?.[0]); e.target.value = ''; }} />
      </div>

      <Collapsible sid="sec-base" icon="account" title="基本资料" open={baseOpen} onToggle={() => setBaseOpen(o => !o)}>
        {PROFILE_FIELDS.map(([k, label]) => fieldInput(k, label))}
        {/* 自我介绍视频 */}
        <div style={{ marginTop: 12 }}>
          <label style={{ fontSize: 13, fontWeight: 700 }}>自我介绍视频</label>
          {videoUrl && (
            <video src={videoUrl} controls playsInline style={{ width: '100%', borderRadius: 10, background: '#000', marginTop: 6 }} />
          )}
          <div className="row" style={{ gap: 8, marginTop: 8 }}>
            <GlassButton type="button" variant="ghost" onClick={() => videoInputRef.current?.click()}>
              {videoPath ? '重新上传视频' : '上传自我介绍视频'}
            </GlassButton>
          </div>
          <input ref={videoInputRef} type="file" hidden accept="video/mp4,video/webm,video/quicktime,video/ogg,video/x-m4v,video/3gpp" onChange={pickVideo} />
        </div>
      </Collapsible>

      <Collapsible sid="sec-game" icon="play" title="游戏与社交" open={gameOpen} onToggle={() => setGameOpen(o => !o)}>
        <label>游戏称号</label>
        {!gprof && (<>
          <div className="mut" style={{ fontSize: 12.5, margin: '2px 0 8px' }}>状态：未添加</div>
          <GlassButton variant="ghost" style={{ width: '100%' }} onClick={openGpick}>设置游戏称号</GlassButton>
        </>)}
        {gprof && (
          <div className="gprof">
            <GameBadge gameName={gprof.game_name} rank={gprof.rank} effect="full" />
            {gprof.game_uid && <div className="mut" style={{ fontSize: 12.5, marginTop: 6 }}>游戏 ID：{gprof.game_uid}</div>}
            <div className="mut" style={{ fontSize: 12.5, margin: '4px 0 8px' }}>
              {gprof.status === 'approved' && (priv.show_game_profile ? '状态：已发布' : '状态：已发布 · 仅自己可见')}
              {gprof.status === 'pending' && '状态：等待复核中，复核完成前不对外展示'}
              {gprof.status === 'pending' && reviewEst?.game && <div style={{ marginTop: 2 }}>{estimateText(reviewEst.game, reviewEst.adminActive)}</div>}
              {gprof.status === 'rejected' && '状态：需要修改，修改后可以重新发布'}
            </div>
            <div className="row" style={{ gap: 8 }}>
              <GlassButton variant="ghost" style={{ width: 'auto', padding: '8px 18px' }} onClick={openGpick}>更换游戏称号</GlassButton>
              <GlassButton variant="ghost" style={{ width: 'auto', padding: '8px 18px' }} onClick={clearGame}>清除</GlassButton>
            </div>
          </div>
        )}
        {fieldInput('contact', '联系方式', '手机号 / QQ…')}
        <label>手机号（注册号码，可修改）
          <input value={phone} inputMode="numeric" maxLength={11} placeholder="11 位手机号，可留空" onChange={e => setPhone(e.target.value.replace(/[^0-9]/g, ''))} />
        </label>
        <label style={{ marginBottom: 6 }}>社交平台</label>
        <SocialPicker value={v.social ?? ''} onChange={s => setV({ ...v, social: s })} />
      </Collapsible>

      <Collapsible sid="sec-priv" icon="lock" iconNode={<LockShackleIcon open={privOpen} size={20} />} title="隐私设置"
        sub={`${PRIV_ROWS.filter(([f]) => f === 'show_game_id' ? !!(priv.show_game_profile && priv.show_game_id) : priv[f]).length}/${PRIV_ROWS.length} 项公开`}
        open={privOpen} onToggle={() => setPrivOpen(o => !o)}>
        <p className="priv-note">哪些资料对其他成员公开，点一下开关就行</p>
        <div className="priv-list">
          {PRIV_ROWS.map(([flag, label]) => {
            const idLocked = flag === 'show_game_id' && !priv.show_game_profile;
            const on = flag === 'show_game_id' ? !!(priv.show_game_profile && priv.show_game_id) : !!priv[flag];
            return (
              <button key={flag} type="button" className={'priv-btn' + (on ? ' on' : '')}
                disabled={idLocked} style={idLocked ? { opacity: 0.55, cursor: 'not-allowed' } : undefined}
                onClick={() => {
                  if (flag === 'show_game_profile' && priv.show_game_profile) setPriv({ ...priv, show_game_profile: false, show_game_id: false });
                  else setPriv({ ...priv, [flag]: !priv[flag] });
                }}>
                <span>{label}{idLocked && <small style={{ display: 'block', fontSize: 11, opacity: 0.75 }}>先开启游戏称号公开</small>}</span>
                <span className="sw"><span className="knob" /></span>
              </button>
            );
          })}
        </div>
        <p className="priv-note" style={{ marginTop: 12 }}>表白墙：开启后，新发布的表白默认匿名；关闭后，新帖子显示你的昵称。只影响新帖子，老帖子保持原样。</p>
        <div className="priv-list">
          <button type="button" className={'priv-btn' + (priv.hide_love_wall_name !== false ? ' on' : '')}
            onClick={() => setPriv({ ...priv, hide_love_wall_name: !(priv.hide_love_wall_name !== false) })}>
            <span>表白墙隐藏姓名</span>
            <span className="sw"><span className="knob" /></span>
          </button>
        </div>
      </Collapsible>

      <Collapsible sid="sec-look" icon="palette" title="我的主页外观" open={lookOpen} onToggle={() => setLookOpen(o => !o)}>
        <p className="priv-note">主题</p>
        <div className="theme-grid">
          {THEMES.map(([k, l, c1, c2]) => (
            <button key={k} type="button" className={'theme-chip' + (theme === k ? ' on' : '')} onClick={() => setTheme(k)}>
              <span className="dot" style={{ background: `linear-gradient(135deg,${c1},${c2})` }} />
              {l}
            </button>
          ))}
        </div>
        <p className="priv-note" style={{ marginTop: 12 }}>照片位置</p>
        <div className="seg">
          {LAYOUTS.map(([k, l]) => (
            <button key={k} type="button" className={layout === k ? 'on' : ''} onClick={() => setLayout(k)}>{l}</button>
          ))}
        </div>
        <button type="button" className="pri" style={{ width: '100%', marginTop: 12 }}
          onClick={() => window.dispatchEvent(new Event('ca:wallpaper:open'))}>换壁纸</button>
      </Collapsible>

      <Collapsible icon="bell" title={`站内通知${notifUnread ? `（${notifUnread} 条未读）` : ''}`} open={notifOpen} onToggle={() => setNotifOpen(o => !o)}>
        {notifs.length === 0 ? <p className="mut" style={{ fontSize: 13 }}>暂无通知</p> :
          notifs.map(n => (
            <div key={n.id} className="me-edit-notif" style={{ padding: '10px 0', opacity: n.is_read ? 0.65 : 1 }}>
              <div style={{ fontSize: 13.5, fontWeight: n.is_read ? 400 : 700 }}>
                {!n.is_read && <span style={{ color: '#ff4d4f', marginRight: 6 }}>●</span>}{n.title}
              </div>
              {n.body && <div className="mut" style={{ fontSize: 12.5, marginTop: 2 }}>{n.body}</div>}
              <div className="mut" style={{ fontSize: 11.5, marginTop: 2 }}>{(n.created_at || '').slice(0, 16).replace('T', ' ')}</div>
            </div>
          ))}
        <button type="button" className="mini ghost" style={{ marginTop: 10, width: '100%' }}
          onClick={() => nav('/me/notifications')}>
          查看与管理全部通知
        </button>
      </Collapsible>

      <div className="card me-edit-section">
        <div className="me-edit-account-title">账号</div>
        {isSiteAdmin(role) &&
          <button type="button" onClick={() => { window.location.href = 'https://admin.qianzhi.pw/'; }}
            className="me-edit-account-row">
            管理后台 <span className="me-edit-chevron" aria-hidden="true">›</span></button>}
        <button type="button" onClick={() => setFbOpen(true)}
          className="me-edit-account-row">
          意见反馈 <span className="me-edit-chevron" aria-hidden="true">›</span></button>
        <button type="button" onClick={logout}
          className="me-edit-account-row">
          退出登录 <span className="me-edit-chevron" aria-hidden="true">›</span></button>
      </div>

      {msg && <p className="card me-msg">{msg}</p>}
      <p className="autosave">
        {saveState === 'saving' ? (<><GearSpinIcon spin size={13} className="fx6-gap-s" />保存中…</>) : saveState === 'saved' ? '✓ 已自动保存' : saveState === 'error' ? '● 保存失败，请检查网络' : '✓ 改动会自动保存'}
      </p>
      {cropSrc && <AvatarCropper src={cropSrc} onCancel={closeCrop} onDone={uploadCropped} />}
      {fbOpen && <FeedbackModal kind="general" onClose={() => setFbOpen(false)} />}

      {gpickOpen && <GamePicker initial={gprof} origin={gpickOrigin}
        onClose={() => { setGpickOpen(false); reloadGame(); }}
        onDone={() => { setGpickOpen(false); reloadGame(); }} />}
      {/* 上传视频确认弹窗 */}
      {videoFile && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 300, background: '#000c', display: 'grid', placeItems: 'center', padding: 20, overscrollBehavior: 'contain' }}
          onClick={() => !videoBusy && setVideoFile(null)}>
          <div className="card" onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 380 }}>
            <h3 style={{ margin: '0 0 10px' }}>上传自我介绍视频</h3>
            <p style={{ fontSize: 13.5, lineHeight: 1.7, margin: '0 0 6px' }}>
              文件：{videoFile.name}<br />
              大小：{(videoFile.size / 1024 / 1024).toFixed(1)} MB
            </p>
            <div className="row" style={{ gap: 8 }}>
              <button type="button" className="ghost" style={{ flex: 1 }} disabled={videoBusy}
                onClick={() => setVideoFile(null)}>取消</button>
              <button type="button" className="pri" style={{ flex: 1 }} disabled={videoBusy}
                onClick={confirmVideoUpload}>{videoBusy ? '上传中…' : '确认上传'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
