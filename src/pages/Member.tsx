import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams, Link } from 'react-router-dom';
import { LayoutGroup, motion, useReducedMotion } from 'framer-motion';
import { supabase } from '../lib/supabase';
import { useSignedUrl, uploadThumbBestEffort, thumbPathFor } from '../lib/media';
import { useAuth } from '../auth';
import AvatarCropper from '../components/AvatarCropper';
import Photo from '../components/Photo';
import { setShot, takeShot, shotFrom, flyTo } from '../lib/transition';
import GameBadge from '../components/GameBadge';
import CreditSection from '../components/CreditSection';
import { GlassBadge } from '../components/liquid-glass';
import { GlassCard } from '../components/liquid-glass/glass-card';
import { gameBadgeText } from '../data/games';
import { alertDialog, confirmDialog, promptDialog } from '../lib/dialog';
import { DM_APP_ONLY_MESSAGE } from '../components/DmAppOnlyNotice';
import { isInApp } from '../lib/installedApp';
import { hasPendingReport } from '../lib/moderation';
import { DelayedPageSkeleton } from '../components/fx/Skeleton';
import MorphingDialog from '../components/fx3/MorphingDialog';
import FlipCard from '../components/fx4/FlipCard';
import MetallicPaint from '../components/fx4/MetallicPaint';
import HeroVideoDialog from '../components/fx4/HeroVideoDialog';
import { flipBackText } from '../components/fx4/fx4CardHelpers';
import CheckboxBounce from '../components/fx4/CheckboxBounce';
import { profileTiltReady, useTiltCard } from '../components/fx/TiltCard';
import OrbitingCircles, { selectOrbitPeople } from '../components/fx/OrbitingCircles';
import ContainerScroll from '../components/fx/ContainerScroll';
import { parseSocial } from '../data/social';
import { addFavorite, isFavorited, unfavoriteWithUndo } from '../lib/favorites';
import type { Dir } from '../lib/transition';
import './Member.polish.css';
import type { MemberListItem } from '../types/profile';

const REV: Record<Dir, Dir> = { left: 'right', right: 'left', down: 'down' };

type RelationshipState = {
  friend_status: string | null;
  friend_requester: string | null;
  blocked_by_me: boolean;
  blocked_me: boolean;
};

export default function Member() {
  const { id = '' } = useParams(); const nav = useNavigate(); const reduce = useReducedMotion();
  const locState = (useLocation().state as { m?: MemberListItem; img?: string; no?: number } | null);
  const [m, setM] = useState<any>(locState?.m ?? null);
  const [err, setErr] = useState('');
  const [flying, setFlying] = useState(false);
  const [entered, setEntered] = useState(false);
  const flyingRef = useRef(false);
  flyingRef.current = flying;
  // 效果批次2 P7：成员卡倾斜 + 全息光泽。倾斜只作用 hero 内层容器
  // （.mp-hero-inner）；飞入完成且入场动画结束前门控关闭，静止恒等。
  // 批次 3 的 72 ContainerScroll 作用外层 wrapper（enabled={entered}），互不写同一 transform。
  const tilt = useTiltCard({ ready: profileTiltReady({ flying, entered, reducedMotion: !!reduce }) });
  const [enterDir, setEnterDir] = useState<Dir>('down');
  const [upMsg, setUpMsg] = useState('');
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const [fstat, setFstat] = useState<RelationshipState | null>(null);
  // 收藏态（favorites 表，target_type='member'）：null 为未加载。
  const [favorited, setFavorited] = useState<boolean | null>(null);
  // 收藏态的 ref 镜像：撤销窗口到期时再判一次——5 秒内又重新收藏过
  // 就跳过删除，别把刚插回去的行删掉。
  const favoritedRef = useRef(false);
  const setFav = (value: boolean) => {
    favoritedRef.current = value;
    setFavorited(value);
  };
  // A7：loadFriend 失败时 fstat 保持 null，原先一直显示“正在读取好友状态…”且只能整页刷新；
  // 现记一次失败态，给用户一个重试入口。
  const [fstatFailed, setFstatFailed] = useState(false);
  const [fbusy, setFbusy] = useState(false);
  const [sendEmailReminder, setSendEmailReminder] = useState(false);
  const [gbadge, setGbadge] = useState<{ game_name: string; game_uid: string | null; rank: string | null } | null>(null);
  const [allBadges, setAllBadges] = useState<Array<{ profile_id: string; game_name: string; game_uid: string | null; rank: string | null }>>([]);
  const [myGame, setMyGame] = useState<{ game_name: string; game_uid: string | null; rank: string | null; status: string } | null>(null);
  const [preview, setPreview] = useState(false);
  // 130 MorphingDialog：点头像卡变形展开成员详情浮层（只换呈现，数据仍是本页已加载的公开资料）
  const [morphOpen, setMorphOpen] = useState(false);
  const morphBtnRef = useRef<HTMLButtonElement | null>(null);
  const morphWasOpen = useRef(false);
  useEffect(() => {
    if (morphOpen) { morphWasOpen.current = true; return; }
    if (morphWasOpen.current) {
      morphWasOpen.current = false;
      morphBtnRef.current?.focus({ preventScroll: true });
    }
  }, [morphOpen]);
  const [dirMap, setDirMap] = useState<Record<string, { name: string; avatar: string | null }>>({});
  const [gx, setGx] = useState<'game' | 'social' | null>(null);
  const uid = useAuth().session?.user.id;
  const isMe = !!uid && uid === id;
  const photoRef = useRef<HTMLElement | null>(null);
  const imgUrl = useSignedUrl('avatars', m?.avatar_path);
  const [videoPath, setVideoPath] = useState<string | null>(null);
  const videoUrl = useSignedUrl('videos', videoPath);

  useEffect(() => {
    supabase.rpc('member_detail', preview ? { uid: id, p_as_visitor: true } : { uid: id }).then(({ data, error }) => {
      if (error || !data?.length) setErr('无法加载该成员，可能尚未加入班级。'); else setM(data[0]);
    });
    supabase.rpc('member_video', { uid: id }).then(({ data }) => {
      if (data?.length && data[0].path) setVideoPath(data[0].path);
    });
  }, [id, preview]);

  useEffect(() => {
    const el = document.documentElement; const t = m?.theme ?? {};
    el.dataset.theme = t.theme ?? 'aurora';
    return () => { delete el.dataset.theme; };
  }, [m?.theme]);

  // 切换成员时入场门控重置，倾斜等新头像落定后再启用。
  useEffect(() => { setEntered(false); }, [id]);

  // 进入：共享元素飞入
  useEffect(() => {
    if (reduce || !m) return;
    const s = takeShot();
    if (s?.dir) setEnterDir(s.dir);
    if (!s || !photoRef.current) return;
    const target = photoRef.current;
    // 等照片 URL 就绪再飞，避免幽灵图与目标错位
    const t = setTimeout(() => {
      setEntered(false);
      setFlying(true);
      flyTo(s, target, { onDone: () => setFlying(false) });
    }, 60);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m?.id, imgUrl]);

  function goBack() {
    if (!reduce && photoRef.current) {
      const s = shotFrom(photoRef.current, imgUrl ?? '', name);
      if (s) { s.key = id; s.dir = REV[enterDir]; setShot(s); }
    }
    nav(-1);
  }

  // 好友与拉黑状态由受限 RPC 返回，不直接读取关系表。
  async function loadFriend() {
    if (!uid || uid === id) return;
    setFstatFailed(false);
    const { data, error } = await supabase.rpc('relationship_state', { target: id });
    if (error) {
      setFstat(null);
      setFstatFailed(true);
      setUpMsg('好友状态暂时无法读取，请稍后刷新。');
      return;
    }
    setFstatFailed(false);
    setFstat(((data ?? []) as RelationshipState[])[0] ?? {
      friend_status: null, friend_requester: null, blocked_by_me: false, blocked_me: false,
    });
  }
  useEffect(() => { loadFriend(); }, [id, uid]);
  useEffect(() => {
    if (!uid || uid === id) { favoritedRef.current = false; setFavorited(null); return; }
    let alive = true;
    isFavorited(uid, 'member', id).then(value => {
      if (!alive) return;
      favoritedRef.current = value;
      setFavorited(value);
    });
    return () => { alive = false; };
  }, [id, uid]);
  useEffect(() => {
    supabase.rpc('game_badges', preview ? { p_as_visitor: true } : {}).then(({ data }) => {
      const rows = ((data ?? []) as Array<{ profile_id: string; game_name: string; game_uid: string | null; rank: string | null }>);
      setAllBadges(rows);
      const b = rows.find(x => x.profile_id === id);
      setGbadge(b ?? null);
    });
  }, [id, preview]);
  // 本人补位数据：game_badges 不再返回未公开的本人徽章，本人普通视图直查自己的游戏资料
  useEffect(() => {
    if (!isMe) { setMyGame(null); return; }
    supabase.from('game_profiles').select('game_name, game_uid, rank, status')
      .eq('profile_id', id).maybeSingle().then(({ data }) => setMyGame((data as any) ?? null));
  }, [id, isMe]);
  // 同游戏列表的名字/头像来自成员目录
  useEffect(() => {
    supabase.rpc('member_directory', { q: '', lim: 100, skip: 0 }).then(({ data }) => {
      const mp: Record<string, { name: string; avatar: string | null }> = {};
      ((data ?? []) as any[]).forEach(x => { mp[x.id] = { name: x.display_name ?? x.username ?? '同学', avatar: x.avatar_path ?? null }; });
      setDirMap(mp);
    });
  }, []);

  async function addFriend() {
    if (fbusy) return; setFbusy(true); setUpMsg('');
    const reminderRequested = sendEmailReminder;
    const { data, error } = await supabase.rpc('send_friend_request', { target: id });
    setFbusy(false);
    if (error) return setUpMsg('请求失败：' + error.message);
    if (data === 'accepted') setUpMsg('对方已申请你，已成为好友 ✓');
    else if (data === 'already_friends') setUpMsg('已经是好友了');
    else if (data === 'already_pending') setUpMsg('已申请，等待对方通过');
    else {
      let suffix = '';
      if (reminderRequested) {
        setSendEmailReminder(false);
        try {
          const { data: emailResult, error: emailError } = await supabase.functions.invoke('friend-request-email', { body: { target: id } });
          if (emailError) suffix = ' 但邮件提醒暂时发送失败。';
          else if (emailResult?.sent === true) suffix = ' 邮件提醒已提交。';
          else if (emailResult?.reason === 'recipient_email_unavailable') suffix = ' 对方没有可用的已验证邮箱，未发送邮件。';
          else if (emailResult?.reason === 'rate_limited') suffix = ' 邮件提醒已达到发送频率限制，未发送邮件。';
          else suffix = ' 邮件提醒暂未发送。';
        } catch { suffix = ' 但邮件提醒暂时发送失败。'; }
      }
      setUpMsg('好友申请已发送 ✓' + suffix);
    }
    loadFriend();
  }

  async function withdrawFriend() {
    if (fbusy) return;
    if (!(await confirmDialog(`撤回给「${name}」的好友申请？`, { confirmText: '撤回申请' }))) return;
    setFbusy(true); setUpMsg('');
    const { data, error } = await supabase.rpc('withdraw_friend_request', { target: id });
    setFbusy(false);
    if (error) return setUpMsg('撤回失败：' + error.message);
    setUpMsg(data === 'withdrawn' ? '已撤回好友申请' : '申请状态已变化');
    loadFriend();
  }
  async function goChat() {
    // 2026-12-26：私信仅 App 提供——网站版不建会话、不跳聊天页。
    if (!isInApp()) { void alertDialog(DM_APP_ONLY_MESSAGE, { confirmText: '知道了' }); return; }
    if (fbusy) return; setFbusy(true);
    const { data, error } = await supabase.rpc('get_or_create_conversation', { other: id });
    setFbusy(false);
    if (error) return setUpMsg('打开聊天失败：' + error.message);
    nav(`/chat/${data}`, { state: { name } });
  }

  async function toggleFavorite() {
    if (!uid || isMe) return;
    if (favorited) {
      // 取消收藏：主页留在原地，只走 5 秒撤销链路（与我的收藏同一套）；
      // 粒子不播——remove() 的语义是元素离场。库里还没删，点撤销即恢复。
      unfavoriteWithUndo({
        profileId: uid,
        targetType: 'member',
        targetId: id,
        onRemoveFromView: () => setFav(false),
        onRestoreView: () => setFav(true),
        shouldCommit: () => !favoritedRef.current,
        onCommitFailed: () => { setFav(true); setUpMsg('取消收藏失败，请稍后重试。'); },
      });
      return;
    }
    const { error } = await addFavorite(uid, 'member', id);
    if (error) return setUpMsg('收藏失败：' + error.message);
    setFav(true);
    setUpMsg('已收藏 ✓ 可在「我的 → 我的收藏」里查看。');
  }

  async function relationshipAction(action: 'remove_friend' | 'block_member' | 'unblock_member') {
    if (fbusy) return;
    const title = action === 'remove_friend'
      ? `确定解除与「${name}」的好友关系吗？历史消息不会删除，但双方将暂时无法继续进入这段私聊；重新成为好友后可恢复访问。`
      : action === 'block_member'
        ? `确定拉黑「${name}」吗？双方将无法互相申请好友，也无法查看或发送彼此的私聊。取消拉黑不会自动恢复好友关系。`
        : `确定解除对「${name}」的拉黑吗？解除后不会自动恢复好友关系。`;
    if (!(await confirmDialog(title, { danger: true, confirmText: action === 'remove_friend' ? '确认解除好友' : action === 'block_member' ? '确认拉黑' : '确认解除拉黑' }))) return;

    setFbusy(true);
    setUpMsg('');
    try {
      let error: { message: string } | null = null;
      if (action === 'remove_friend') {
        const result = await supabase.rpc('remove_friend', { target: id });
        error = result.error;
      } else if (action === 'block_member') {
        const result = await supabase.rpc('block_member', { target: id });
        error = result.error;
      } else {
        const result = await supabase.rpc('unblock_member', { target: id });
        error = result.error;
      }
      if (error) {
        setUpMsg('操作失败：' + error.message);
        return;
      }
      await loadFriend();
      setUpMsg(action === 'remove_friend'
        ? '已解除好友关系。'
        : action === 'block_member'
          ? '已拉黑该成员。双方私聊访问已停止。'
          : '已解除拉黑。需要重新发送好友申请才能恢复好友关系。');
    } catch (error) {
      console.error('member relationship action failed', error);
      setUpMsg('操作失败，请检查网络后重试。');
    } finally {
      setFbusy(false);
    }
  }
  async function reportMember() {
    if (!uid || isMe || fbusy) return;
    setFbusy(true);
    try {
      const reason = await promptDialog('举报该成员，请填写具体原因（最多 200 字）：');
      if (!reason || !reason.trim()) return;
      const normalizedReason = reason.trim().slice(0, 200);
      if (normalizedReason.length < 3) {
        await alertDialog('请至少填写 3 个字的举报原因。');
        return;
      }

      // F7：举报去重走共用 hasPendingReport（与动态/表白墙同一实现）。
      if (await hasPendingReport(uid, 'member', id)) {
        await alertDialog('你已经提交过针对该成员的待处理举报，请等待管理员审核。');
        return;
      }

      const { error } = await supabase.from('reports').insert({
        reporter_id: uid,
        target_type: 'member',
        target_id: id,
        reason: normalizedReason,
      });
      if (error) {
        await alertDialog('举报提交失败：' + error.message);
        return;
      }
      await alertDialog('举报已提交，管理员会核实处理。请勿重复提交。');
    } catch (error) {
      console.error('member report failed', error);
      await alertDialog('网络暂时不可用，举报未能提交，请稍后重试。');
    } finally {
      setFbusy(false);
    }
  }

  function pickPhoto(f?: File) {
    if (!f || !isMe) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(f.type)) return setUpMsg('仅支持 JPG / PNG / WebP');
    if (f.size > 2 * 1024 * 1024) return setUpMsg('图片不能超过 2MB');
    setUpMsg('');
    setCropSrc(URL.createObjectURL(f));
  }
  function closeCrop() { if (cropSrc) URL.revokeObjectURL(cropSrc); setCropSrc(null); }

  async function uploadCropped({ full, thumb }: { full: Blob; thumb: Blob | null }) {
    closeCrop(); setUpMsg('上传中…');
    const path = `${id}/${crypto.randomUUID()}.jpg`;
    const up = await supabase.storage.from('avatars').upload(path, full, { contentType: 'image/jpeg' });
    if (up.error) return setUpMsg('上传失败：' + up.error.message);
    // 小图尽力上传：失败不阻塞，原图仍可用、列表回落原图。
    await uploadThumbBestEffort('avatars', path, thumb, '128');
    const { error } = await supabase.from('profiles').update({ avatar_path: path }).eq('id', id);
    if (error) return setUpMsg('保存失败：' + error.message);
    if (m?.avatar_path) {
      const oldThumb = thumbPathFor(m.avatar_path, '128');
      await supabase.storage.from('avatars').remove(oldThumb ? [m.avatar_path, oldThumb] : [m.avatar_path]);
    }
    setM({ ...m, avatar_path: path }); setUpMsg('已更新 ✓');
  }

  if (err) return <div className="page"><div className="center"><div className="card">{err}</div></div></div>;
  if (m === null) return <div className="page"><DelayedPageSkeleton /></div>;
  const name = m?.display_name ?? m?.username ?? '';
  const selfView = isMe && !preview;
  const ownBadge = isMe && !preview && !gbadge && myGame?.status === 'approved'
    ? { game_name: myGame.game_name, game_uid: myGame.game_uid, rank: myGame.rank } : null;
  const effBadge = gbadge ?? ownBadge;
  const ownPrivate = !!ownBadge;
  const ownStatusNote = isMe && !preview && !effBadge && myGame && myGame.status !== 'approved'
    ? (myGame.status === 'pending' ? '游戏称号 · 等待复核' : '游戏称号 · 需要修改') : null;
  const sameGame = effBadge
    ? allBadges.filter(b => b.game_name === effBadge.game_name && b.profile_id !== id)
        .sort((a, b) => (dirMap[a.profile_id]?.name ?? '').localeCompare(dirMap[b.profile_id]?.name ?? '', 'zh'))
    : [];
  const rows = m ? ([['性格', m.personality], ['年龄', m.age], ['个性签名', m.signature],
    ['简介', m.bio], ['兴趣爱好', m.hobbies], ['联系方式', m.contact]] as [string, any][])
    .filter(([, v]) => v) : [];
  // 个性签名放到 hero 名字下方当状态行（参考图版式），资料卡里不再重复。
  const sig = m?.signature ? String(m.signature) : '';
  const infoRows = rows.filter(([k]) => k !== '个性签名');
  // fx4 批次1：270 翻卡背面大字取材（签名优先、其次简介），只用已加载资料
  const flipBack = flipBackText(sig, m?.bio ? String(m.bio) : '', name);
  // P5 轨道环绕：目录中除本页成员外的前 8 位同学（目录为空时不渲染轨道层）。
  const orbitPeople = selectOrbitPeople(
    Object.entries(dirMap).map(([pid, v]) => ({ id: pid, name: v.name, avatarPath: v.avatar })),
    id,
  );

  const itemProps = (i: number) => {
    // 资料卡从下方轻轻升入
    const init = reduce ? { opacity: 0 } : { opacity: 0, y: 16 };
    return {
      initial: init,
      animate: { opacity: 1, x: 0, y: 0 },
      transition: { duration: reduce ? 0 : 0.45, delay: reduce ? 0 : 0.22 + i * 0.06, ease: [0.22, 1, 0.36, 1] as [number, number, number, number] },
    };
  };

  const actIcon = (paths: React.ReactNode) => (
    <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths}</svg>
  );

  return (
    <div className="page member-profile-page kb2 kb2-member">
      <LayoutGroup id="fx3-member-morph">
      <button className="backbtn member-backbtn" onClick={goBack}>← 返回</button>
      {preview && (
        <div className="mp-preview-bar" role="status">
          <span>这是其他成员看到的样子</span>
          <button type="button" onClick={() => setPreview(false)}>退出预览</button>
        </div>
      )}
      <GlassCard className="mp-hero" material="clear" optics={{ tintColor: '#1d4066' }} style={{ backgroundColor: '#1d4066' }}>
        {/* P5 轨道环绕层：独立于倾斜层（内层容器的兄弟节点，不写倾斜 transform），pointer-events:none 不挡点按 */}
        <OrbitingCircles className="mp-orbit-layer" people={orbitPeople}
          renderAvatar={person => <Photo id={person.id} path={person.avatarPath ?? null} name={person.name || '同学'} thumbSuffix="128" />} />
        {/* P7 分层约定：倾斜只作用此内层容器（.mp-hero-inner）；批次 3 的 72 ContainerScroll 作用外层 wrapper，互不写同一 transform；轨道层在 wrapper 外 */}
        <ContainerScroll enabled={entered}>
        <motion.div className="mp-hero-inner fx-tilt-host"
          style={tilt.enabled ? tilt.tiltStyle : undefined}
          onPointerMove={tilt.onPointerMove}
          onPointerDown={tilt.onPointerDown}
          onPointerUp={tilt.onPointerUp}
          onPointerCancel={tilt.onPointerCancel}
          onPointerLeave={tilt.onPointerLeave}>
        {tilt.enabled && <motion.span className="tilt-glare" aria-hidden="true" style={{ background: tilt.glare }} />}
        {tilt.enabled && <motion.span className="fx2-profile-holo" aria-hidden="true" style={{ backgroundPosition: tilt.holoPosition }} />}
        {/* 照片位置（编辑资料「我的主页外观」）：此前只存不读，现按 layout 排版 */}
        <div className={`mp-profile-top mp-layout-${['left', 'right', 'center'].includes(m?.theme?.layout) ? m.theme.layout : 'left'}`}>
        {morphOpen ? (
          <div className="mp-avatar fx3-morph-placeholder" aria-hidden="true" />
        ) : (
          <motion.button
            ref={el => { photoRef.current = el; morphBtnRef.current = el; }}
            type="button"
            layoutId="fx3-member-morph"
            className="mp-avatar fx3-morph-trigger"
            onClick={() => setMorphOpen(true)}
            aria-label={`查看${name || '成员'}的详情`}
            aria-haspopup="dialog"
            initial={reduce || morphWasOpen.current ? false : { opacity: 0.72, scale: 0.985 }}
            animate={{ opacity: flying ? 0 : 1, scale: 1 }}
            transition={{ duration: reduce ? 0 : 0.38, ease: [0.22, 1, 0.36, 1] }}
            onAnimationComplete={() => { if (!flyingRef.current) setEntered(true); }}
            style={{ visibility: flying ? 'hidden' : 'visible', transformOrigin: 'center', borderRadius: 19 }}>
            <Photo id={id} path={m?.avatar_path} name={name || '?'} />
          </motion.button>
        )}
          <div className="mp-profile-identity">
        <h1 className="mp-name">{name || '…'}</h1>
        {sig && <p className="mp-sig">{sig}</p>}
        {m?.profile_title && <div className="mp-title-chip"><span aria-hidden="true">✦</span><span>{m.profile_title}</span></div>}
        {/* 液态玻璃第一批：身份区游戏称号徽章换 GlassBadge（文案仍是 gameBadgeText 的「游戏名 · 段位」；
            GlassBadge 自身 pointer-events-none 且无 onClick，所以包一层 button 保留点按查看详情；
            段位档位色与游戏图标随旧 GameBadge 一起换掉——玻璃徽章只按自身蓝色绘制。
            同页下方「同玩此游戏」列表里的 GameBadge（size sm）本次不动）
            静止显示：GlassBadge 默认是流动文字——玻璃引擎在 canvas 里按 speed 平铺滚动文案
            （glass-badge.tsx 的 step 累加 offset、paint 循环填字），宿主再宽也会滑出视口、
            两端裁切；PR #1153 只压住了无 WebGL 回退层的 CSS 跑马灯，引擎跑起来时回退层是
            visibility:hidden，管不到 canvas。成员页这处要可读不要流动：speed={0} 冻结 offset，
            文案落在宿主内静止完整显示；dotColor="transparent" 去掉平铺分隔点，否则 x=0 那份
            的分隔点会在胶囊左缘留 2px 白点。上游组件一字未动，只传公开 props。 */}
        {effBadge && <div className="mp-badge-row"><button type="button" className="mp-badge-glass-btn" onClick={() => setGx(gx === 'game' ? null : 'game')} aria-label="查看游戏称号详情"><GlassBadge speed={0} dotColor="transparent">{gameBadgeText(effBadge.game_name, effBadge.rank)}</GlassBadge></button>{ownPrivate && <span className="mp-private-note">仅自己可见</span>}</div>}
        {ownStatusNote && <div className="mp-game-status-note">{ownStatusNote}</div>}
        {typeof locState?.no === 'number' && <div className="mp-stamp" aria-hidden="true">NO. {String(locState.no).padStart(2, '0')}</div>}
          </div>
        </div>
        {!isMe && fstat?.blocked_me && <p className="mp-note">对方已限制联系，无法互相申请好友或私聊。</p>}
        {!preview && (
        <div className="mp-actions">
          {selfView && (
            <label className="mp-act">
              <span className="mp-act-circle">{actIcon(<><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" /><circle cx="12" cy="13" r="4" /></>)}</span>
              <span className="mp-act-label">上传照片</span>
              <input type="file" hidden accept="image/jpeg,image/png,image/webp"
                onChange={e => { pickPhoto(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
          )}
          {selfView && (
            <button type="button" className="mp-act" onClick={() => setPreview(true)}>
              <span className="mp-act-circle">{actIcon(<><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" /></>)}</span>
              <span className="mp-act-label">预览访客视角</span>
            </button>
          )}
          {!isMe && uid && !fstat && (fstatFailed ? (
            <span className="mp-loading">好友状态读取失败 <button type="button" className="mini ghost" style={{ marginLeft: 6 }} onClick={() => void loadFriend()}>重试</button></span>
          ) : (
            <span className="mp-loading">正在读取好友状态…</span>
          ))}
          {!isMe && uid && fstat && !fstat.blocked_me && (
            fstat.blocked_by_me ? (
              <button type="button" className="mp-act" disabled={fbusy} onClick={() => void relationshipAction('unblock_member')}>
                <span className="mp-act-circle">{actIcon(<><rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 9.9-1" /></>)}</span>
                <span className="mp-act-label">解除拉黑</span>
              </button>
            ) : fstat.friend_status === 'accepted' ? (
              <button type="button" className="mp-act primary" disabled={fbusy} onClick={goChat}>
                <span className="mp-act-circle">{actIcon(<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />)}</span>
                <span className="mp-act-label">发消息</span>
              </button>
            ) : fstat.friend_status === 'pending' && fstat.friend_requester === uid ? (
              <button type="button" className="mp-act" disabled={fbusy} onClick={withdrawFriend}>
                <span className="mp-act-circle">{actIcon(<><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /></>)}</span>
                <span className="mp-act-label">撤回申请</span>
              </button>
            ) : fstat.friend_status === 'pending' ? (
              <button type="button" className="mp-act primary" onClick={() => nav('/friends?tab=reqs')}>
                <span className="mp-act-circle">{actIcon(<><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.73 21a2 2 0 0 1-3.46 0" /></>)}</span>
                <span className="mp-act-label">去处理</span>
              </button>
            ) : (
              <button type="button" className="mp-act primary" disabled={fbusy} onClick={addFriend}>
                <span className="mp-act-circle">{actIcon(<><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="8.5" cy="7" r="4" /><line x1="20" y1="8" x2="20" y2="14" /><line x1="23" y1="11" x2="17" y2="11" /></>)}</span>
                <span className="mp-act-label">加好友</span>
              </button>
            )
          )}
          {!isMe && uid && m && fstat && !fstat.blocked_me && !fstat.blocked_by_me && (
            <Link to={`/questions/${id}`} className="mp-act">
              <span className="mp-act-circle">{actIcon(<><path d="M5 5h14v11H9l-4 4V5Z" /><path d="M9 9h6M9 12h4" /></>)}</span>
              <span className="mp-act-label">匿名提问</span>
            </Link>
          )}
          {!isMe && uid && (
            <button type="button" className="mp-act" onClick={() => void toggleFavorite()} aria-pressed={!!favorited}>
              <span className="mp-act-circle">{actIcon(<path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />)}</span>
              <span className="mp-act-label">{favorited ? '已收藏' : '收藏'}</span>
            </button>
          )}
          {selfView && (
            <Link to="/questions" className="mp-act">
              <span className="mp-act-circle">{actIcon(<><path d="M5 5h14v11H9l-4 4V5Z" /><path d="M9 9h6M9 12h4" /></>)}</span>
              <span className="mp-act-label">我的提问箱</span>
            </Link>
          )}
          {m && (
            <Link to={`/timeline/${id}`} className="mp-act">
              <span className="mp-act-circle">{actIcon(<><path d="M3 3v5h5" /><path d="M3.05 13A9 9 0 1 0 6 5.3L3 8" /><path d="M12 7v5l4 2" /></>)}</span>
              <span className="mp-act-label">时间线</span>
            </Link>
          )}
          {effBadge && (
            <button type="button" className={'mp-act' + (gx === 'game' ? ' on' : '')} onClick={() => setGx(gx === 'game' ? null : 'game')}>
              <span className="mp-act-circle">{actIcon(<><line x1="6" y1="12" x2="10" y2="12" /><line x1="8" y1="10" x2="8" y2="14" /><line x1="15" y1="13" x2="15.01" y2="13" /><line x1="18" y1="11" x2="18.01" y2="11" /><path d="M17.32 5H6.68a4 4 0 0 0-3.98 3.6C2.7 8.8 2.68 9 2.68 9.2L2.68 19a2 2 0 0 0 3.6 1.4L8.5 18h7l2.22 2.6A2 2 0 0 0 21.32 19l0-9.8c0-.2-.02-.4-.02-.6A4 4 0 0 0 17.32 5z" /></>)}</span>
              <span className="mp-act-label">游戏</span>
            </button>
          )}
          {m?.social && (
            <button type="button" className={'mp-act' + (gx === 'social' ? ' on' : '')} onClick={() => setGx(gx === 'social' ? null : 'social')}>
              <span className="mp-act-circle">{actIcon(<><circle cx="12" cy="12" r="4" /><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-3.92 7.94" /></>)}</span>
              <span className="mp-act-label">社交</span>
            </button>
          )}
        </div>
        )}
        </motion.div>
        </ContainerScroll>
      </GlassCard>
      {!isMe && uid && fstat && !fstat.blocked_me && !fstat.blocked_by_me && !fstat.friend_status && (
        <label className="mp-email-option">
          <CheckboxBounce checked={sendEmailReminder} onChange={e => setSendEmailReminder(e.target.checked)} ariaLabel="同时发送邮件提醒" />
          <span>同时发送邮件提醒（仅对这次申请生效）</span>
        </label>
      )}
      {upMsg && <p className="mp-msg">{upMsg}</p>}
      {/* 工单 #55 第 12 批（516 + 518）：只给本人看自己的完整信用区；
          看他人时无公开读等级 RPC，本批不渲染他人信用区（契约 §8.1）。 */}
      {selfView && <CreditSection />}
      {gx === 'game' && effBadge && (
        <motion.section className="mp-card" {...itemProps(1)}>
          <div className="mp-game-title">游戏称号</div>
          {ownPrivate && <p className="mp-private-note" style={{ margin: '0 0 8px' }}>仅自己可见，其他成员看不到你的游戏称号</p>}
          <div className="mp-row"><div className="mp-k">游戏</div><div className="mp-v">{effBadge.game_name}</div></div>
          {effBadge.rank && <div className="mp-row"><div className="mp-k">段位</div><div className="mp-v">{effBadge.rank}</div></div>}
          {effBadge.game_uid && <div className="mp-row"><div className="mp-k">游戏 ID</div><div className="mp-v">{effBadge.game_uid}</div></div>}
          <div className="mp-same-game">
            <div className="mp-same-game-title">同样玩这款游戏的同学{sameGame.length > 12 ? `（共 ${sameGame.length} 位）` : ''}</div>
            {sameGame.length === 0 ? (
              <p className="mp-same-game-empty">暂时没有其他同学玩这款游戏</p>
            ) : (
              <div className="mp-same-game-list">
                {sameGame.slice(0, 12).map(b => (
                  <button key={b.profile_id} type="button" className="mp-same-game-row"
                    onClick={() => nav(`/members/${b.profile_id}`)}>
                    <span className="mp-same-game-avatar"><Photo id={b.profile_id} path={dirMap[b.profile_id]?.avatar ?? null} name={dirMap[b.profile_id]?.name ?? '同学'} thumbSuffix="128" /></span>
                    <span className="mp-same-game-name">{dirMap[b.profile_id]?.name ?? '同学'}</span>
                    <GameBadge gameName={b.game_name} rank={b.rank} size="sm" effect="static" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </motion.section>
      )}
      {gx === 'social' && m?.social && (
        <motion.section className="mp-card" {...itemProps(1)}>
          {parseSocial(m.social).map((it, i) => (
            <div className="mp-row" key={i}><div className="mp-k">{it.p || '账号'}</div><div className="mp-v">{it.a}</div></div>
          ))}
        </motion.section>
      )}
      {infoRows.length > 0 ? (
        /* fx4 批次1：270 翻卡——正面资料行、背面签名大字（入场仍走原 itemProps） */
        <motion.section {...itemProps(2)}>
          <FlipCard
            front={infoRows.map(([k, v]) => (
              <div className="mp-row" key={k}><div className="mp-k">{k}</div><div className="mp-v">{v}</div></div>
            ))}
            backText={flipBack.text}
            backSource={flipBack.source}
            backName={name || '这位同学'}
            backDecor={flipped => <MetallicPaint active={flipped} />}
          />
        </motion.section>
      ) : !videoUrl && (
        <motion.p className="mp-empty" {...itemProps(2)}>这位同学暂未公开更多个人资料。</motion.p>
      )}
      {videoUrl && (
        <motion.section className="mp-card mp-video-card" {...itemProps(3)}>
          <div className="mp-k">自我介绍视频</div>
          {/* fx4 批次3：258 HeroVideoDialog——点封面变形展开弹窗播放（URL 获取与播放逻辑不变） */}
          <HeroVideoDialog videoUrl={videoUrl} memberName={name} />
        </motion.section>
      )}
      {!isMe && uid && m && (
        <div className="mp-danger-row">
          {fstat && !fstat.blocked_me && !fstat.blocked_by_me && fstat.friend_status === 'accepted' && (
            <button type="button" className="mp-text-btn" disabled={fbusy} onClick={() => void relationshipAction('remove_friend')}>解除好友</button>
          )}
          {fstat && !fstat.blocked_me && !fstat.blocked_by_me && (
            <button type="button" className="mp-text-btn danger" disabled={fbusy} onClick={() => void relationshipAction('block_member')}>拉黑</button>
          )}
          <button type="button" className="mp-text-btn danger" disabled={fbusy} onClick={() => void reportMember()}>举报此成员</button>
        </div>
      )}
      <MorphingDialog
        open={morphOpen}
        onClose={() => setMorphOpen(false)}
        layoutId="fx3-member-morph"
        label={`${name || '成员'}的详情`}
      >
        <div className="fx3-morph-member">
          <div className="fx3-morph-member-photo">
            <Photo id={id} path={m?.avatar_path} name={name || '?'} />
          </div>
          <h2 className="fx3-morph-member-name">{name || '…'}</h2>
          {sig && <p className="fx3-morph-member-sig">{sig}</p>}
          {m?.profile_title && <div className="fx3-morph-member-title"><span aria-hidden="true">✦</span><span>{m.profile_title}</span></div>}
          {infoRows.length > 0 ? (
            <div className="fx3-morph-member-rows">
              {infoRows.map(([k, v]) => (
                <div className="fx3-morph-member-row" key={k}>
                  <div className="fx3-morph-member-k">{k}</div>
                  <div className="fx3-morph-member-v">{v}</div>
                </div>
              ))}
            </div>
          ) : (
            <p className="fx3-morph-member-empty">这位同学暂未公开更多个人资料。</p>
          )}
        </div>
      </MorphingDialog>
      {cropSrc && <AvatarCropper src={cropSrc} onCancel={closeCrop} onDone={uploadCropped} />}
      </LayoutGroup>
    </div>
  );
}
