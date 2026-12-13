import { errorMessage } from '../lib/errorMessage';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useReducedMotion } from 'framer-motion';
import { supabase } from '../lib/supabase';
import { withRetry } from '../lib/retry';
import { useAuth } from '../auth';
import { useThumbSignedUrls } from '../lib/media';
import { GridSkeleton, useDelayedLoading } from '../components/fx/Skeleton';
import BlurImg from '../components/fx/BlurImg';
import { AlbumFolderCard } from '../components/fx/Folder';
import CircularGallery from '../components/fx/CircularGallery';
import ParallaxScroll from '../components/fx/ParallaxScroll';
import AppleCardsCarousel from '../components/fx3/AppleCardsCarousel';
import DraggableCardWall from '../components/fx3/DraggableCard';
import BlurFade from '../components/fx3/BlurFade';
import FolderFloat from '../components/fx4/FolderFloat';
import AccordionGallery from '../components/fx4/AccordionGallery';
import DomeGallery from '../components/fx4/DomeGallery';
import BranchedMenu from '../components/fx4/BranchedMenu';
import LetterPullup from '../components/fx4/LetterPullup';
import TextEffect from '../components/fx4/TextEffect';
import { heroSubtitleBaseMs, splitGraphemes } from '../components/fx4/fx4TextHelpers';
import './Album.afilmory.css'; // Afilmory 式瀑布流版式（只借版式，样式自写）

type A = { id: number; title: string; category: string; cover_url: string | null; created_at: string; n?: number; first_photo?: string | null };
const CATS = ['班级日常', '军训', '运动会', '春游', '聚会', '毕业', '自定义'];

function Cover({ url, title }: { url?: string; title: string }) {
  if (url) return <BlurImg src={url} alt="" />;
  // 没封面也没照片时显示相册名首字，不留空白灰块。
  return <span style={{ fontSize: 34 }}>{(title || '?').slice(0, 1)}</span>;
}

const ALBUM_HERO_TITLE = '班级相册';

export default function Album() {
  const nav = useNavigate();
  const reduce = useReducedMotion();
  const me = useAuth().session!.user.id;
  const [rows, setRows] = useState<A[]>([]);
  const [loading, setLoading] = useState(true);
  const showSkeleton = useDelayedLoading(loading);
  const [loadError, setLoadError] = useState('');
  const signedCovers = useThumbSignedUrls('media', rows.map(a => a.cover_url ?? a.first_photo ?? null), '480');
  const [show, setShow] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState('全部');
  const [title, setTitle] = useState(''); const [cat, setCat] = useState(CATS[0]); const [custom, setCustom] = useState('');
  const [err, setErr] = useState('');

  async function load() {
    setLoading(true); setLoadError('');
    try {
      const { data: a, error: albumError } = await supabase.from('albums').select('*').is('deleted_at', null).order('created_at', { ascending: false });
      if (albumError) throw albumError;
      const list = (a ?? []) as A[];
      if (list.length) {
        // 封面缺失的老相册用第一张照片兜底：cover_url 只在上传时写，
        // 早期传的照片没写过封面，列表就一直是空白灰块。
        const { data: p, error: photoError } = await supabase.from('album_photos').select('album_id, photo_url').in('album_id', list.map(x => x.id)).is('deleted_at', null).order('created_at', { ascending: true });
        if (photoError) throw photoError;
        const cnt: Record<number, number> = {};
        const first: Record<number, string> = {};
        (p ?? []).forEach((r: any) => { cnt[r.album_id] = (cnt[r.album_id] || 0) + 1; if (!first[r.album_id] && r.photo_url) first[r.album_id] = r.photo_url; });
        list.forEach(x => { x.n = cnt[x.id] || 0; x.first_photo = first[x.id] ?? null; });
      }
      setRows(list);
    } catch (e) {
      setLoadError(errorMessage(e, '相册加载失败，请稍后重试。'));
    } finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);

  const categoryOptions = ['全部', ...Array.from(new Set(rows.map(row => row.category).filter(Boolean)))];
  const visibleRows = categoryFilter === '全部' ? rows : rows.filter(row => row.category === categoryFilter);
  const galleryItems = visibleRows
    .filter(a => a.cover_url ?? a.first_photo)
    .slice(0, 8)
    .map(a => ({
      id: a.id,
      title: a.title,
      meta: `${a.category} · ${a.n ?? 0} 张`,
      coverUrl: (() => { const entry = signedCovers[(a.cover_url ?? a.first_photo) as string]; return entry?.thumb ?? entry?.full; })(),
    }));
  // fx4 批次3 · 313 分支菜单计数：由已有 rows 统计，不新增请求、不编造分类。
  const categoryCounts = categoryOptions.slice(1).map(category => ({
    category,
    count: rows.filter(row => row.category === category).length,
  }));
  // fx3 批次3：轮播（145）与照片墙（184）复用已有 rows 与签名封面，不新增请求。
  const coverOf = (a: A) => {
    const key = a.cover_url ?? a.first_photo;
    if (!key) return null;
    const entry = signedCovers[key];
    return entry?.thumb ?? entry?.full ?? null;
  };
  const carouselItems = rows.map(a => ({ id: a.id, title: a.title, category: a.category, coverUrl: coverOf(a), count: a.n ?? 0 }));
  const wallItems = rows.map(a => ({ id: a.id, title: a.title, coverUrl: coverOf(a), count: a.n ?? 0 }));
  // fx4 批次3 · 252 手风琴画廊：跟随当前筛选（visibleRows 派生自 rows），封面复用 signedCovers。
  const accordionItems = visibleRows.map(a => ({ id: a.id, title: a.title, category: a.category, coverUrl: coverOf(a), count: a.n ?? 0 }));
  // fx4 批次5 · 240 穹顶画廊：与手风琴同源（visibleRows + signedCovers），不新增请求；
  // 渲染封顶与球面排布在组件内按 fx4StageHelpers 处理。
  const domeItems = accordionItems;
  // 效果第二轮批次4 P6：视差长廊与手风琴同源（visibleRows + signedCovers），不新增请求。
  const parallaxItems = visibleRows.map(a => ({ id: a.id, title: a.title, coverUrl: coverOf(a) }));
  const openAlbum = (id: number) => nav(`/albums/${id}`);

  async function create() {
    const t = title.trim(); const c = cat === '自定义' ? custom.trim() : cat;
    if (!t) return setErr('请填写相册名称');
    if (!c) return setErr('请填写分类');
    const { error } = await withRetry(() => supabase.from('albums').insert({ title: t, category: c.slice(0, 20), created_by: me }));
    if (error) return setErr('创建失败：' + error.message);
    setTitle(''); setCustom(''); setShow(false); setErr(''); load();
  }

  return (
    <div className="page">
      <div className="hero">
        {/* fx4 批次2：326 标题逐字上拉 + 370 副文案逐词模糊入场（标题先行、副文案接棒，文案不变） */}
        <h1><LetterPullup text={ALBUM_HERO_TITLE} /></h1>
        <p><TextEffect text="定 格 每 一 个 值 得 纪 念 的 瞬 间" baseDelayMs={heroSubtitleBaseMs(splitGraphemes(ALBUM_HERO_TITLE).length, Boolean(reduce))} /></p>
      </div>
      {!loading && !loadError && carouselItems.length > 0 && (
        <AppleCardsCarousel items={carouselItems} onOpen={openAlbum} />
      )}
      <button className="pri" onClick={() => setShow(!show)}>{show ? '收起' : '＋ 新建相册'}</button>
      {show && <div className="card" style={{ marginTop: 12 }}>
        <label>相册名称</label><input value={title} onChange={e => setTitle(e.target.value)} placeholder="如：2025 春游" maxLength={60} />
        <label>分类</label>
        <div className="album-categories" role="group" aria-label="相册分类" style={{ margin: '6px 0 2px' }}>
          {CATS.map(c => <button type="button" key={c} className={cat === c ? 'on' : ''} onClick={() => setCat(c)}>{c}</button>)}
        </div>
        {cat === '自定义' && <input value={custom} onChange={e => setCustom(e.target.value)} placeholder="输入自定义分类" maxLength={20} />}
        {err && <p className="err">{err}</p>}
        <button className="pri" onClick={create}>创建相册</button>
      </div>}
      {/* fx4 批次3 · 313 分支菜单：筛选口径与原 chips 一致，只换分支呈现与展开动画 */}
      <BranchedMenu categories={categoryCounts} totalCount={rows.length}
        activeFilter={categoryFilter} onSelect={setCategoryFilter} />
      {visibleRows.length >= 3 && galleryItems.length >= 3 && (
        <CircularGallery items={galleryItems} onOpen={id => nav(`/albums/${id}`)} />
      )}
      <div className="af-album-masonry">
        {visibleRows.map((a, i) => (
          /* fx4 批次1：314 浮动文件夹造型（导航与封面逻辑原样，入场节奏沿用原 0.05s 步进） */
          <FolderFloat key={a.id} index={i} onClick={() => nav(`/albums/${a.id}`)}>
            <div className="af-cov"><Cover url={coverOf(a) ?? undefined} title={a.title} /></div>
            <div className="af-t"><h4>{a.title}</h4><p>{a.category} · {a.n ?? 0} 张</p></div>
          </FolderFloat>
        ))}
      </div>
      {/* fx4 批次5 · 240 穹顶画廊：文件夹卡网格下方、手风琴上方的新区；
          252 手风琴与 184 照片墙保留不动，三者分工见各组件注释 */}
      {!loading && !loadError && domeItems.length >= 3 && (
        <DomeGallery items={domeItems} onOpen={openAlbum} />
      )}
      {/* fx4 批次3 · 252 手风琴画廊：独立分屏区（文件夹卡网格下方、照片墙上方），不与 145/314/184 叠加 */}
      {!loading && !loadError && accordionItems.length > 1 && (
        <AccordionGallery items={accordionItems} onOpen={openAlbum} />
      )}
      {/* 效果第二轮批次4 P6：视差长廊（手风琴下方、照片墙上方的新区；封面不足 6 张组件自隐） */}
      {!loading && !loadError && (
        <ParallaxScroll items={parallaxItems} onOpen={openAlbum} />
      )}
      {!loading && !loadError && wallItems.length > 0 && (
        <BlurFade>
          <DraggableCardWall items={wallItems} onOpen={openAlbum} />
        </BlurFade>
      )}
      {showSkeleton && <GridSkeleton count={4} />}
      {!loading && loadError && <div className="card err">{loadError}<button className="mini ghost" onClick={load}>重试</button></div>}
      {!loading && !loadError && rows.length === 0 && <div className="center" style={{ minHeight: 200 }}><div className="card">还没有相册，创建一个吧</div></div>}
      {!loading && !loadError && rows.length > 0 && visibleRows.length === 0 && <div className="center" style={{ minHeight: 140 }}><div className="card">这个分类暂时没有相册。</div></div>}
    </div>
  );
}
