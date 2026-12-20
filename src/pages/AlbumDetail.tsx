import { errorMessage } from '../lib/errorMessage';
import { isSiteAdmin } from '../lib/roles';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { motion, useMotionValueEvent, useReducedMotion, useScroll, useTransform } from 'framer-motion';
import { supabase } from '../lib/supabase';
import { useAuth } from '../auth';
import { useSignedUrl, useThumbSignedUrls, uploadMediaWithProgress, downscaleImage, makeThumbFile, uploadThumbBestEffort } from '../lib/media';
import { withRetry } from '../lib/retry';
import { confirmDialog, slideConfirmDialog, alertDialog } from '../lib/dialog';
import FileUpload from '../components/fx3/FileUpload';
import MultiStepLoader from '../components/fx3/MultiStepLoader';
import HoverBorderGradient from '../components/fx3/HoverBorderGradient';
import {
  ALBUM_UPLOAD_STEPS,
  albumUploadOverallProgress,
  albumUploadStepIndex,
  type AlbumUploadPhase,
} from '../components/fx3/fx3ControlsHelpers';
import { toast } from 'sonner';
import { DelayedPageSkeleton } from '../components/fx/Skeleton';
import BlurImg from '../components/fx/BlurImg';
import AppealButton from '../components/AppealButton';
import { GlassCarousel, GlassCarouselControls, GlassCarouselIndicators, GlassCarouselItem, GlassCarouselNext, GlassCarouselPlay, GlassCarouselPrevious, GlassCarouselSlides } from '../components/liquid-glass/glass-carousel';
import { TrashLidIcon } from '../components/fx6/icons/FreeFxIcons';
import { openPhotoGallery } from '../components/photoGallery';
import './Album.afilmory.css'; // Afilmory 式瀑布流版式（只借版式，样式自写）

type P = { id: number; photo_url: string; caption: string | null; uploaded_by: string | null; hidden_at?: string | null; hidden_reason?: string | null };

const HERO_H = 248;
const BAR_H = 56;
const COLLAPSE = HERO_H - BAR_H;
const clamp01 = (v: number, a: number, b: number) => Math.min(1, Math.max(0, (v - a) / (b - a)));

// 吸顶大标题头图（2026-11-07 按用户给的交互规格）：上滑时封面以 0.5 倍速度视差
// 移动并慢慢压暗，大标题缩小上移、淡入顶部毛玻璃导航条；顶部下拉时封面放大；
// 滑到一半松手，按方向/位置自动收到底或弹回展开，不停在半路。
function AlbumHero({ title, meta, coverUrl, onBack, reduce }: {
  title: string; meta: string; coverUrl: string; onBack: () => void; reduce: boolean | null;
}) {
  const { scrollY } = useScroll();
  const imgY = useTransform(scrollY, (v: number) => (reduce ? 0 : Math.max(v, 0) * 0.5));
  const imgScale = useTransform(scrollY, (v: number) => {
    if (reduce) return 1;
    if (v < 0) return 1 + Math.min(-v / 120, 1) * 0.12;
    return 1 - clamp01(v, 0, HERO_H) * 0.04;
  });
  const imgFilter = useTransform(scrollY, (v: number) =>
    `brightness(${reduce ? 1 : 1 - clamp01(v, 0, HERO_H) * 0.22})`);
  const bigTitleY = useTransform(scrollY, (v: number) => (reduce ? 0 : -34 * clamp01(v, 0, COLLAPSE)));
  const bigTitleScale = useTransform(scrollY, (v: number) => (reduce ? 1 : 1 - 0.22 * clamp01(v, 0, COLLAPSE)));
  const bigTitleOpacity = useTransform(scrollY, (v: number) => (reduce ? 1 : 1 - clamp01(v, COLLAPSE - 46, COLLAPSE)));
  const barBgOpacity = useTransform(scrollY, (v: number) => (reduce ? (v > 24 ? 1 : 0) : clamp01(v, COLLAPSE - 52, COLLAPSE)));
  const barTitleOpacity = useTransform(scrollY, (v: number) => (reduce ? (v > 24 ? 1 : 0) : clamp01(v, COLLAPSE - 34, COLLAPSE + 8)));
  const barTitleX = useTransform(scrollY, (v: number) => (reduce ? 0 : -10 + 10 * clamp01(v, COLLAPSE - 34, COLLAPSE + 8)));

  const lastY = useRef(0);
  const lastDy = useRef(0);
  const snapTimer = useRef<number | undefined>(undefined);
  const snapping = useRef(false);
  useMotionValueEvent(scrollY, 'change', (y) => {
    lastDy.current = y - lastY.current;
    lastY.current = y;
    if (reduce || snapping.current) return;
    window.clearTimeout(snapTimer.current);
    snapTimer.current = window.setTimeout(() => {
      const yy = window.scrollY;
      if (yy > 36 && yy < COLLAPSE - 2) {
        snapping.current = true;
        window.scrollTo({ top: lastDy.current > 0 || yy > COLLAPSE * 0.6 ? COLLAPSE + 4 : 0, behavior: 'smooth' });
        window.setTimeout(() => { snapping.current = false; }, 480);
      }
    }, 130);
  });

  return (
    <>
      <div style={{ position: 'relative', height: HERO_H, borderRadius: 24, overflow: 'hidden', background: '#1c2739', marginBottom: 12 }}>
        <motion.img src={coverUrl} alt="" draggable={false}
          style={{ y: imgY, scale: imgScale, filter: imgFilter, width: '100%', height: '100%', objectFit: 'cover', transformOrigin: 'center top', display: 'block' }} />
        <div aria-hidden="true" style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(8,12,20,.18) 0%, rgba(8,12,20,0) 34%, rgba(8,12,20,0) 52%, rgba(8,12,20,.55) 100%)' }} />
        <motion.div style={{ y: bigTitleY, scale: bigTitleScale, opacity: bigTitleOpacity, transformOrigin: 'left bottom', position: 'absolute', left: 18, right: 18, bottom: BAR_H + 12 }}>
          <h1 style={{ fontSize: 26, margin: '0 0 5px', color: '#fff', lineHeight: 1.25 }}>{title}</h1>
          <p style={{ margin: 0, color: 'rgba(235,242,255,.85)', fontSize: 13 }}>{meta}</p>
        </motion.div>
      </div>
      <div style={{ position: 'sticky', top: 0, zIndex: 30, height: BAR_H, marginTop: -BAR_H, display: 'flex', alignItems: 'center', gap: 10, padding: '0 6px' }}>
        <motion.div aria-hidden="true" style={{ opacity: barBgOpacity, position: 'absolute', inset: 0, background: 'rgba(252,253,255,.86)', backdropFilter: 'blur(14px) saturate(1.4)', WebkitBackdropFilter: 'blur(14px) saturate(1.4)', borderBottom: '1px solid rgba(24,32,48,.07)', borderRadius: '0 0 18px 18px' }} />
        <button type="button" onClick={onBack}
          style={{ position: 'relative', border: 0, cursor: 'pointer', background: 'rgba(10,15,24,.42)', color: '#fff', backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)', padding: '8px 13px', borderRadius: 999, fontSize: 13, fontFamily: 'inherit', flexShrink: 0 }}>
          ← 返回相册
        </button>
        <motion.span style={{ opacity: barTitleOpacity, x: barTitleX, position: 'relative', fontSize: 15, fontWeight: 700, color: '#202632', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {title}
        </motion.span>
      </div>
    </>
  );
}

function Thumb({ p, url, fallbackUrl, onView }: { p: P; url?: string; fallbackUrl?: string; onView: () => void }) {
  if (!url) return null;
  return (
    <figure className="af-figure" onClick={onView}>
      <BlurImg src={url} fallbackSrc={fallbackUrl} alt={p.caption ?? ''} />
      {p.caption && <figcaption>{p.caption}</figcaption>}
    </figure>
  );
}

export default function AlbumDetail() {
  const { id = '' } = useParams(); const nav = useNavigate(); const reduce = useReducedMotion();
  const me = useAuth().session!.user.id;
  const [album, setAlbum] = useState<any>(null);
  const [photos, setPhotos] = useState<P[]>([]);
  const photoUrls = useThumbSignedUrls('media', photos.map(p => p.photo_url), '480');
  // 看图（第 3 批）：PhotoSwipe 画廊，滑动/缩放/计数/说明/键盘由它承担。
  function openViewer(photo: P) {
    const items = photos
      .map(item => ({ src: photoUrls[item.photo_url]?.full ?? photoUrls[item.photo_url]?.thumb ?? '', caption: item.caption, id: item.id }))
      .filter(item => item.src);
    const index = Math.max(0, items.findIndex(item => item.id === photo.id));
    void openPhotoGallery(items, index);
  }
  const coverUrl = useSignedUrl('media', album?.cover_url ?? null);
  // fx4 批次4 · 214：记录最近切换方向供像素波前定向（不改变切换/循环语义）
  const [cap, setCap] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  // 液态玻璃第三批：轮播当前页（标题计数用）与拖动守卫（拖超 6px 后的点按不打开查看器）。
  const [carPage, setCarPage] = useState(0);
  const carDownX = useRef<number | null>(null);
  const carMoved = useRef(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [editAlbumOpen, setEditAlbumOpen] = useState(false);
  const [editAlbumTitle, setEditAlbumTitle] = useState('');
  const [editAlbumCategory, setEditAlbumCategory] = useState('');
  const [manageBusy, setManageBusy] = useState(false);
  const [manageNotice, setManageNotice] = useState('');
  // 查看器左右切换：当前张在 photos 里的下标，首尾循环；键盘 ←/→/Esc 同步支持。

  async function load() {
    setErr('');
    const { data: a, error: albumError } = await supabase.from('albums').select('*').eq('id', Number(id)).maybeSingle();
    if (albumError) { setErr('相册加载失败：' + albumError.message); return; }
    if (!a || a.deleted_at) {
      setAlbum(null);
      if (!a) setErr('找不到这个相册，或你没有查看权限。');
      if (a?.deleted_at) nav('/albums', { replace: true });
      return;
    }
    setAlbum(a);
    setEditAlbumTitle(a.title ?? '');
    setEditAlbumCategory(a.category ?? '');
    const { data: p, error: photoError } = await supabase.from('album_photos').select('*').eq('album_id', Number(id)).is('deleted_at', null)
      .order('created_at', { ascending: false });
    if (photoError) { setErr('照片列表加载失败：' + photoError.message); return; }
    setPhotos(((p ?? []) as P[]));
    const { data: r } = await supabase.rpc('my_role');
    setIsAdmin(isSiteAdmin(r));
  }
  useEffect(() => { load(); }, [id]);

  const [upProg, setUpProg] = useState('');
  const [upPct, setUpPct] = useState<number | null>(null);
  // 多步加载阶段（160）：只在原有 await 边界上打阶段标记，不改上传顺序与校验。
  const [upPhase, setUpPhase] = useState<AlbumUploadPhase>('idle');
  const [upIndex, setUpIndex] = useState(0);
  const [upTotal, setUpTotal] = useState(0);
  async function upload(files: FileList | File[] | null) {
    const list = Array.from(files ?? []).filter(f => f.type.startsWith('image/'));
    if (!list.length) { if (files?.length) toast.error('只能上传图片'); return; }
    setBusy(true); setErr(''); setUpProg(''); setUpPct(0);
    setUpPhase('prepare'); setUpIndex(0); setUpTotal(list.length);
    try {
      let firstPath: string | null = null;
      for (let i = 0; i < list.length; i++) {
        setUpProg(`上传中 ${i + 1}/${list.length}`);
        setUpPct(0);
        setUpIndex(i);
        setUpPhase('compress');
        const small = await downscaleImage(list[i]);
        setUpPhase('upload');
        const path = await uploadMediaWithProgress('media', small, undefined, pct => setUpPct(pct));
        // 列表小图尽力上传：失败不阻塞，列表回落原图。
        await uploadThumbBestEffort('media', path, await makeThumbFile(small, 480), '480');
        if (!firstPath) firstPath = path;
        setUpPhase('save');
        const { error } = await withRetry(() => supabase.from('album_photos')
          .insert({ album_id: Number(id), photo_url: path, caption: i === 0 ? (cap.trim() || null) : null, uploaded_by: me }));
        if (error) throw error;
      }
      if (!album?.cover_url && firstPath) await withRetry(() => supabase.from('albums').update({ cover_url: firstPath }).eq('id', Number(id)));
      setUpPhase('done');
      setCap(''); setUpProg(''); load();
      toast.success(`已上传 ${list.length} 张照片`);
    } catch (e) { toast.error('上传失败：' + errorMessage(e, '网络错误')); }
    finally { setBusy(false); setUpProg(''); setUpPct(null); setUpPhase('idle'); }
  }

  async function saveAlbum() {
    const title = editAlbumTitle.trim();
    const category = editAlbumCategory.trim();
    if (!title || title.length > 60) { alertDialog('相册名称请填写 1–60 个字。'); return; }
    if (!category || category.length > 20) { alertDialog('相册分类请填写 1–20 个字。'); return; }
    setManageBusy(true);
    try {
      // H2：非管理员改相册时限定创建者本人；管理员走原无条件路径（RLS 再作最终授权）。
      let query = supabase.from('albums').update({ title, category })
        .eq('id', Number(id));
      if (!isAdmin) query = query.eq('created_by', me);
      const { data, error } = await query.select('id').maybeSingle();
      if (error) throw error;
      if (!data) throw new Error('相册不存在或当前账号没有管理权限。');
      setEditAlbumOpen(false);
      setManageNotice('相册信息已保存。');
      await load();
    } catch (error) {
      alertDialog('保存失败：' + (error instanceof Error ? error.message : '请稍后重试。'));
    } finally { setManageBusy(false); }
  }

  async function removeAlbum() {
    const otherContributors = photos.filter(photo => photo.uploaded_by && photo.uploaded_by !== me);
    const message = otherContributors.length
      ? '该相册包含其他成员上传的照片。删除操作会将相册从公开列表移除，但不会删除任何照片或文件，以保护上传者的作品。'
      : '删除后相册会从列表移除；照片记录和文件会保留，管理员仍可恢复或进一步处理。';
    if (!(await confirmDialog(message, { danger: true, confirmText: '确认删除' }))) return;
    setManageBusy(true);
    try {
      // H2：非管理员删相册时限定创建者本人；管理员走原无条件路径（RLS 再作最终授权）。
      let query = supabase.from('albums').update({ deleted_at: new Date().toISOString() })
        .eq('id', Number(id));
      if (!isAdmin) query = query.eq('created_by', me);
      const { data, error } = await query.select('id').maybeSingle();
      if (error) throw error;
      if (!data) throw new Error('相册不存在或当前账号没有管理权限。');
      nav('/albums', { replace: true });
    } catch (error) {
      alertDialog('移除相册失败：' + (error instanceof Error ? error.message : '请稍后重试。'));
    } finally { setManageBusy(false); }
  }

  async function del(p: P) {
    if (!isAdmin && p.uploaded_by !== me) return;
    if (album.cover_url === p.photo_url && album.created_by !== me && !isAdmin) {
      alertDialog('这张照片是相册封面，请先联系相册创建者更换封面，再删除这张照片。');
      return;
    }
    // 177 复用已有 SlideToConfirm（经 slideConfirmDialog）：删照片会连存储文件一起移除，
    // 滑到底才执行，防误触；文案、取消路径、resolve 语义与 confirmDialog 完全一致。
    if (!(await slideConfirmDialog('删除这张照片？文件也会从相册存储中移除。', { danger: true, confirmText: '确认删除' }))) return;
    try {
      if (album.cover_url === p.photo_url) {
        const nextCover = photos.find(photo => photo.id !== p.id)?.photo_url ?? null;
        const { error: coverError } = await supabase.from('albums').update({ cover_url: nextCover })
          .eq('id', Number(id));
        if (coverError) throw new Error('无法先更新相册封面：' + coverError.message);
      }
      if (p.photo_url && !p.photo_url.startsWith('http://') && !p.photo_url.startsWith('https://')) {
        // F9：历史照片未必是 <uid>/ 前缀——以 uploaded_by 为准：uploaded_by === me 即本人照片，
        // 直接放行；只有 uploaded_by 为空的历史行才走前缀校验。
        if (!isAdmin && !p.uploaded_by && !p.photo_url.startsWith(`${me}/`)) throw new Error('无法确认这张照片属于当前账号，已停止删除。');
        const { error: storageError } = await supabase.storage.from('media').remove([p.photo_url]);
        if (storageError) throw new Error('照片文件清理失败：' + storageError.message);
      }
      let query = supabase.from('album_photos').delete().eq('id', p.id);
      if (!isAdmin) query = query.eq('uploaded_by', me);
      const { data, error } = await query.select('id').maybeSingle();
      if (error) throw error;
      if (!data) throw new Error('照片记录未删除，可能已不存在或当前账号没有权限。');
      await load();
      setManageNotice('照片和对应文件已删除。');
    } catch (error) {
      alertDialog('删除失败：' + (error instanceof Error ? error.message : '请稍后重试。'));
      await load();
    }
  }

  if (album === null && !err) return <div className="page"><DelayedPageSkeleton /></div>;
  if (album === null && err) return <div className="page"><div className="center" role="alert" style={{ padding: 24 }}><p>{err}</p><button className="ghost" onClick={() => void load()}>重试</button><button className="ghost" onClick={() => nav('/albums')}>返回相册</button></div></div>;

  return (
    <div className="page kb2 kb2-album">
      {coverUrl ? (
        <AlbumHero title={album.title} meta={`${album.category} · ${photos.length} 张`}
          coverUrl={coverUrl} onBack={() => nav('/albums')} reduce={reduce} />
      ) : (
        <>
          <button className="backbtn" onClick={() => nav('/albums')}>← 返回相册</button>
          <div className="hero" style={{ paddingTop: 8 }}>
            <h1 style={{ fontSize: 24 }}>{album.title}</h1>
            <p>{album.category} · {photos.length} 张</p>
          </div>
        </>
      )}
      {(album.created_by === me || isAdmin) && <div className="row" style={{ gap: 8, margin: '0 0 12px' }}>
        <HoverBorderGradient onClick={() => { setEditAlbumTitle(album.title); setEditAlbumCategory(album.category); setEditAlbumOpen(value => !value); }}>{editAlbumOpen ? '收起编辑' : '编辑相册'}</HoverBorderGradient>
        <button className="mini danger" disabled={manageBusy} onClick={() => void removeAlbum()}>删除相册</button>
      </div>}
      {editAlbumOpen && (album.created_by === me || isAdmin) && <div className="card" style={{ marginBottom: 12 }}>
        <label>相册名称</label>
        <input value={editAlbumTitle} onChange={e => setEditAlbumTitle(e.target.value)} maxLength={60} />
        <label>相册分类</label>
        <input value={editAlbumCategory} onChange={e => setEditAlbumCategory(e.target.value)} maxLength={20} />
        <button className="pri" disabled={manageBusy} onClick={() => void saveAlbum()}>{manageBusy ? '保存中…' : '保存相册信息'}</button>
      </div>}
      {manageNotice && <p role="status" style={{ fontSize: 12, color: 'var(--mut)' }}>{manageNotice}</p>}
      <div className="card" style={{ marginBottom: 6 }}>
        <label>添加照片</label>
        <input value={cap} onChange={e => setCap(e.target.value)} placeholder="给照片写句话（可选）" maxLength={200} />
        <p className="mut" style={{ fontSize: 12, margin: '4px 0 0' }}>一次选多张照片时，说明只会写到第一张照片上。</p>
        <FileUpload
          accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/avif"
          multiple
          disabled={busy}
          busyTitle={upProg || '上传中…'}
          onFiles={files => { void upload(files); }}
        />
        {busy && (
          <div style={{ marginTop: 12 }}>
            <MultiStepLoader
              steps={ALBUM_UPLOAD_STEPS}
              currentStep={albumUploadStepIndex(upPhase)}
              progress={albumUploadOverallProgress({ phase: upPhase, fileIndex: upIndex, fileTotal: upTotal, filePct: upPct ?? 0 })}
              detail={upProg ? `${upProg}${upPhase === 'upload' && upPct !== null ? ` · ${upPct}%` : ''}` : undefined}
              label="照片上传进度"
            />
          </div>
        )}
        {err && <p className="err">{err}</p>}
      </div>
      {/* 液态玻璃第三批：照片区上方 3D 预览换成上游 GlassCarousel（DepthCarousel 退役，
          PhotoSwipe 查看器不动：缩放/下滑关闭/计数/键盘 ←/→/Esc 仍由它承担）。
          点当前张打开查看器，点邻张切过去（上游固有）；拖动超 6px 后的点按忽略，
          与旧 DepthCarousel 的 dragMoved 同阈值；指示点只在 ≤12 张时显示（与旧 dots 上限一致）。
          自动推进 4200ms 与旧 depthAutoplayMs 普通档一致；减弱动效时旧档 6500ms 上游无对应入口。 */}
      {photos.length > 1 && (
        <div
          onPointerDown={e => { carDownX.current = e.clientX; carMoved.current = false; }}
          onPointerMove={e => { if (carDownX.current !== null && Math.abs(e.clientX - carDownX.current) > 6) carMoved.current = true; }}
          onPointerUp={() => { carDownX.current = null; }}
        >
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', margin: '2px 2px 8px' }}>
            <span style={{ fontSize: 14, fontWeight: 700 }}>照片预览</span>
            <span style={{ fontSize: 12, color: '#6b7280' }}>{carPage + 1} / {photos.length} · 点中心照片查看大图</span>
          </div>
          <GlassCarousel
            aria-label="照片预览"
            interval={4200}
            loop
            onPageChange={(page) => setCarPage(page)}
            slideSize="min(72vw, 300px)"
          >
            <GlassCarouselSlides>
              {photos.map(p => {
                const url = photoUrls[p.photo_url]?.thumb ?? photoUrls[p.photo_url]?.full ?? '';
                if (!url) return null;
                return (
                  <GlassCarouselItem key={p.id}>
                    {(state) => (
                      <button
                        type="button"
                        aria-label={state.active ? `查看大图：${p.caption || '照片'}` : `切换到${p.caption || '这张照片'}`}
                        onClick={() => { if (carMoved.current) return; if (state.active) openViewer(p); }}
                        style={{ display: 'block', width: '100%', aspectRatio: '4 / 3', padding: 0, border: 0, borderRadius: 20, overflow: 'hidden', background: '#e7eaee', cursor: 'pointer', position: 'relative' }}
                      >
                        <BlurImg src={url} fallbackSrc={photoUrls[p.photo_url]?.thumb ? photoUrls[p.photo_url]?.full : undefined} alt={p.caption ?? ''} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                        {state.active && p.caption && (
                          <span style={{ position: 'absolute', left: 8, right: 8, bottom: 8, fontSize: 12, lineHeight: 1.35, color: '#fff', background: 'rgba(4,6,12,.55)', borderRadius: 8, padding: '4px 8px', textAlign: 'left', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.caption}</span>
                        )}
                      </button>
                    )}
                  </GlassCarouselItem>
                );
              })}
            </GlassCarouselSlides>
            <GlassCarouselControls>
              <GlassCarouselPlay />
              {photos.length <= 12 && <GlassCarouselIndicators />}
              <GlassCarouselPrevious />
              <GlassCarouselNext />
            </GlassCarouselControls>
          </GlassCarousel>
        </div>
      )}
      <div className="af-masonry">
        {photos.map(p => (
          <div key={p.id} style={{ position: 'relative' }}>
            <Thumb p={p} url={photoUrls[p.photo_url]?.thumb ?? photoUrls[p.photo_url]?.full} fallbackUrl={photoUrls[p.photo_url]?.thumb ? photoUrls[p.photo_url]?.full : undefined} onView={() => openViewer(p)} />
            {p.hidden_at && (
              <span style={{ position: 'absolute', top: 6, left: 6, fontSize: 11, fontWeight: 700, color: '#92400e', background: 'rgba(254,243,199,.92)', borderRadius: 999, padding: '2px 8px' }}>
                已被管理员隐藏{p.hidden_reason ? `：${p.hidden_reason}` : ''}
              </span>
            )}
            {(p.uploaded_by === me || isAdmin) && (
              <button className="mini danger" style={{ position: 'absolute', top: 6, right: 6 }}
                onClick={e => { e.stopPropagation(); del(p); }}><TrashLidIcon size={13} className="fx6-gap-s" />删除</button>
            )}
            {p.hidden_at && p.uploaded_by === me && (
              <div style={{ marginTop: 6 }}>
                <AppealButton targetType="album_photo" targetId={String(p.id)} />
              </div>
            )}
          </div>
        ))}
      </div>
      {photos.length === 0 && <div className="center" style={{ minHeight: 160 }}><div className="card">空空如也，快上传第一张吧</div></div>}

    </div>
  );
}
