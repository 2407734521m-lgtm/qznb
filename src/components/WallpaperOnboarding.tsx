import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import Cropper, { type Area } from 'react-easy-crop';
import 'react-easy-crop/react-easy-crop.css';
import bgUrl from '../assets/bg.jpg';
import { useScrollLock } from '../lib/useScrollLock';
import ElasticSlider from './fx/ElasticSlider';
import { getWallpaper, setWallpaper, markOnboarded, GRADIENTS, type Wallpaper } from '../lib/wallpaper';
import { analyzeWallpaper } from '../lib/wallpaperMaterial';
import { isDefaultWhiteWallpaper, smartDefaults, type WallpaperTokens } from '../lib/wallpaperTheme';

// 登录后全屏过渡：选壁纸 + 调参数（实时预览）。
// Material You 适配（2026-12-12）：预览区叠真实 UI 样张（标题/卡片/Dock），
// 选图即看到界面跟着壁纸变色的效果；上传先走 react-easy-crop 裁剪
// （拖动缩放、比例按视口宽高比夹取）再进预览；选新壁纸且没手动调过
// 滑杆时按 tone 给 blur/dark 智能默认值。
export default function WallpaperOnboarding({ onDone }: { onDone: () => void }) {
  useScrollLock(true);
  const [w, setW] = useState<Wallpaper>(getWallpaper);
  const [tokens, setTokens] = useState<WallpaperTokens | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  // ElasticSlider 预览直写预览区 filter 与数值标签，提交时才 setW。
  const previewRef = useRef<HTMLDivElement>(null);
  const blurLabelRef = useRef<HTMLSpanElement>(null);
  const darkLabelRef = useRef<HTMLSpanElement>(null);
  const previewValsRef = useRef({ blur: w.blur, dark: w.dark });
  previewValsRef.current = { blur: w.blur, dark: w.dark };
  // 用户手动调过滑杆后，智能默认值不再覆盖。
  const slidersTouchedRef = useRef(false);
  // 刚选了新壁纸、等分析结果套智能默认值。
  const pendingSmartRef = useRef(false);

  // 裁剪步状态
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const croppedPixelsRef = useRef<Area | null>(null);

  const applyPreviewFilter = () => {
    const el = previewRef.current;
    if (!el) return;
    const { blur, dark } = previewValsRef.current;
    el.style.filter = `blur(${blur}px) brightness(${100 - dark}%)`;
  };

  // 壁纸变化即分析（图片下采样/渐变色标），样张实时跟随；纯白默认无 token。
  useEffect(() => {
    let live = true;
    analyzeWallpaper(w, bgUrl).then((t) => {
      if (!live) return;
      setTokens(t);
      if (pendingSmartRef.current && !slidersTouchedRef.current) {
        pendingSmartRef.current = false;
        if (t) {
          const smart = smartDefaults(t.tone, w.kind);
          setW((old) => ({ ...old, ...smart }));
        }
      }
    }).catch(() => { if (live) setTokens(null); });
    return () => { live = false; };
    // 只在壁纸来源变化时分析，blur/dark 调节不重跑。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [w.kind, w.src]);

  const previewBg: React.CSSProperties = w.kind === 'grad'
    ? { background: w.src }
    : { backgroundImage: `url(${w.src === 'default' ? bgUrl : w.src})` };

  function pickSource(next: Partial<Wallpaper>) {
    pendingSmartRef.current = true;
    setW((old) => ({ ...old, ...next }));
  }

  function pickUpload(f: File | undefined) {
    if (!f) return;
    const url = URL.createObjectURL(f);
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    croppedPixelsRef.current = null;
    setCropSrc(url);
  }

  function cancelCrop() {
    if (cropSrc) URL.revokeObjectURL(cropSrc);
    setCropSrc(null);
  }

  function confirmCrop() {
    const area = croppedPixelsRef.current;
    if (!cropSrc || !area) return cancelCrop();
    const img = new Image();
    img.onload = () => {
      const r = Math.min(1, 1080 / Math.max(area.width, area.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(area.width * r));
      c.height = Math.max(1, Math.round(area.height * r));
      c.getContext('2d')!.drawImage(
        img, area.x, area.y, area.width, area.height, 0, 0, c.width, c.height,
      );
      URL.revokeObjectURL(cropSrc);
      setCropSrc(null);
      pickSource({ src: c.toDataURL('image/jpeg', 0.82), kind: 'img' });
    };
    img.onerror = cancelCrop;
    img.src = cropSrc;
  }

  function done(save: boolean) {
    if (save) setWallpaper(w);
    markOnboarded();
    onDone();
  }

  const thumb = (active: boolean): React.CSSProperties => ({
    width: 56, height: 56, borderRadius: 14, border: active ? '2px solid #fff' : '1px solid #ffffff2e',
    cursor: 'pointer', flexShrink: 0, overflow: 'hidden',
    boxShadow: active ? '0 0 0 2px #ffffffaa, 0 6px 18px #0009' : 'none',
  });

  // 样张配色：有 token 用适配色，纯白默认用现行默认色。Dock 例外：按用户指令固定之前的白色，预览与真 Dock 一致。
  const sample = tokens ? {
    ink: tokens.ink, muted: tokens.muted, surface: tokens.surface,
    border: tokens.border, accent: tokens.accent, onAccent: tokens.onAccent,
    dock: 'linear-gradient(145deg, rgba(255,255,255,.86), rgba(244,248,254,.72))', accentSoft: tokens.accentSoft, onAccentSoft: tokens.onAccentSoft,
  } : {
    ink: '#202733', muted: '#737d8b', surface: '#ffffff', border: '#e7eaee',
    accent: '#526b8c', onAccent: '#ffffff', dock: 'linear-gradient(145deg, rgba(255,255,255,.86), rgba(244,248,254,.72))',
    accentSoft: '#eef2f7', onAccentSoft: '#202733',
  };
  const cropAspect = Math.min(1.6, Math.max(0.45, window.innerWidth / Math.max(1, window.innerHeight)));

  return (
    <motion.div
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.35 }}
      style={{ position: 'fixed', inset: 0, zIndex: 200, overflow: 'hidden', overscrollBehavior: 'contain' }}
    >
      {/* 实时预览背景 */}
      <div ref={previewRef} style={{
        position: 'absolute', inset: 0, ...previewBg,
        backgroundSize: 'cover', backgroundPosition: 'center',
        filter: `blur(${w.blur}px) brightness(${100 - w.dark}%)`, transform: 'scale(1.12)',
      }} />
      {/* 自动遮罩预览（与正式站 .app-bg-scrim 同一渐变） */}
      {tokens && <div style={{ position: 'absolute', inset: 0, background: tokens.scrimGradient }} />}
      <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg,transparent 55%,#000a)' }} />

      {/* 真实 UI 样张：标题 + 一行字 + 卡片 + Dock 药丸，选图即见适配效果 */}
      <div aria-hidden="true" style={{
        position: 'absolute', left: 20, right: 20,
        top: 'calc(env(safe-area-inset-top, 0px) + 28px)',
        color: sample.ink, pointerEvents: 'none',
      }}>
        <div style={{ fontSize: 26, fontWeight: 700, letterSpacing: '-.02em' }}>班级动态</div>
        <div style={{ fontSize: 13.5, color: sample.muted, marginTop: 4 }}>换壁纸后，整个界面都会跟着变色</div>
        <div style={{
          marginTop: 16, borderRadius: 16, padding: '14px 16px',
          background: sample.surface, border: `1px solid ${sample.border}`,
        }}>
          <div style={{ fontSize: 15, fontWeight: 650 }}>一张卡片的样子</div>
          <div style={{ fontSize: 13, color: sample.muted, marginTop: 3 }}>卡片带上壁纸的色调，文字保持清楚</div>
          <div style={{
            display: 'inline-block', marginTop: 10, padding: '6px 14px', borderRadius: 9,
            background: sample.accent, color: sample.onAccent, fontSize: 13, fontWeight: 600,
          }}>主按钮</div>
        </div>
        <div style={{
          marginTop: 16, marginInline: 'auto', width: 'min(320px, 100%)', height: 52,
          borderRadius: 26, background: sample.dock, border: '1px solid rgba(255,255,255,.96)',
          display: 'flex', alignItems: 'center', justifyContent: 'space-around',
          fontSize: 11.5, color: 'rgba(44,62,80,.94)',
        }}>
          <span style={{
            padding: '6px 12px', borderRadius: 16, fontWeight: 650,
            background: 'rgba(38,59,79,.10)', color: '#263b4f',
          }}>首页</span>
          <span>动态</span>
          <span>成员</span>
          <span>我的</span>
        </div>
      </div>

      <motion.div
        initial={{ y: 60, opacity: 0, scale: 0.96 }} animate={{ y: 0, opacity: 1, scale: 1 }}
        transition={{ type: 'spring', stiffness: 260, damping: 26, delay: 0.12 }}
        style={{
          position: 'absolute', left: 16, right: 16, bottom: 'max(24px, env(safe-area-inset-bottom))',
          background: 'rgba(16,18,32,.72)', backdropFilter: 'blur(24px)', WebkitBackdropFilter: 'blur(24px)',
          border: '1px solid #ffffff22', borderRadius: 24, padding: 20,
          boxShadow: '0 24px 70px #000c', color: '#fff',
        }}
      >
        <div style={{ fontSize: 18, fontWeight: 800 }}>选一张壁纸</div>
        <div style={{ fontSize: 12.5, margin: '4px 0 12px', color: 'rgba(255,255,255,.72)' }}>这是你以后打开班级的样子，界面颜色会自动跟着壁纸走；随时可以在「我的 → 外观」里换</div>

        <div style={{ display: 'flex', gap: 10, overflowX: 'auto', paddingBottom: 4 }}>
          <div title="纯白" onClick={() => pickSource({ src: '#ffffff', kind: 'grad', blur: 0, dark: 0 })}
            style={{ ...thumb(isDefaultWhiteWallpaper(w)), background: '#ffffff' }} />
          <div title="默认樱花" onClick={() => pickSource({ src: 'default', kind: 'img' })}
            style={{ ...thumb(w.kind === 'img' && w.src === 'default'), backgroundImage: `url(${bgUrl})`, backgroundSize: 'cover', backgroundPosition: 'center' }} />
          {GRADIENTS.map((g, i) => (
            <div key={i} title={'渐变 ' + (i + 1)} onClick={() => pickSource({ src: g, kind: 'grad' })}
              style={{ ...thumb(w.kind === 'grad' && w.src === g), background: g }} />
          ))}
          <div title="上传自己的" onClick={() => fileRef.current?.click()}
            style={{ ...thumb(w.kind === 'img' && w.src !== 'default'), display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22, color: '#fff', background: '#ffffff14' }}>＋</div>
        </div>
        <input ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }}
          onChange={e => { pickUpload(e.target.files?.[0]); e.target.value = ''; }} />

        <div style={{ marginTop: 12, display: 'grid', gap: 8 }}>
          <div className="row"><span style={{ width: 44, fontSize: 13 }}>模糊</span>
            <ElasticSlider min={0} max={24} value={w.blur} ariaLabel="壁纸模糊" style={{ flex: 1 }}
              labelRef={blurLabelRef} formatLabel={value => String(value)}
              onPreview={value => { previewValsRef.current.blur = value; applyPreviewFilter(); }}
              onCommit={value => { slidersTouchedRef.current = true; setW(old => ({ ...old, blur: value })); }} />
            <span ref={blurLabelRef} style={{ width: 30, textAlign: 'right', fontSize: 12, color: 'rgba(255,255,255,.72)' }}>{w.blur}</span></div>
          <div className="row"><span style={{ width: 44, fontSize: 13 }}>暗度</span>
            <ElasticSlider min={0} max={85} value={w.dark} ariaLabel="壁纸暗度" style={{ flex: 1 }}
              labelRef={darkLabelRef} formatLabel={value => String(value)}
              onPreview={value => { previewValsRef.current.dark = value; applyPreviewFilter(); }}
              onCommit={value => { slidersTouchedRef.current = true; setW(old => ({ ...old, dark: value })); }} />
            <span ref={darkLabelRef} style={{ width: 30, textAlign: 'right', fontSize: 12, color: 'rgba(255,255,255,.72)' }}>{w.dark}</span></div>
        </div>

        <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
          <button className="ghost" style={{ flex: 1, padding: '12px 0', color: '#fff', borderColor: '#ffffff3a', background: '#ffffff14' }} onClick={() => done(false)}>跳过</button>
          <button className="pri" style={{ flex: 2, padding: '12px 0' }} onClick={() => done(true)}>进入班级 →</button>
        </div>
      </motion.div>

      {/* 上传裁剪步：拖动缩放选位置，比例按视口夹取，主体不被切掉 */}
      {cropSrc && (
        <div style={{ position: 'absolute', inset: 0, zIndex: 10, background: '#0b0e16' }}>
          <div style={{ position: 'absolute', inset: '0 0 132px' }}>
            <Cropper
              image={cropSrc}
              crop={crop}
              zoom={zoom}
              aspect={cropAspect}
              minZoom={1}
              maxZoom={4}
              showGrid={false}
              onCropChange={setCrop}
              onZoomChange={setZoom}
              onCropComplete={(_area, areaPixels) => { croppedPixelsRef.current = areaPixels; }}
            />
          </div>
          <div style={{
            position: 'absolute', left: 16, right: 16,
            bottom: 'max(20px, env(safe-area-inset-bottom))', color: '#fff',
          }}>
            <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 4 }}>调整壁纸位置</div>
            <div style={{ fontSize: 12.5, color: 'rgba(255,255,255,.72)', marginBottom: 10 }}>拖动图片、双指缩放，把想留下的部分框进来</div>
            <div className="row" style={{ marginBottom: 12 }}>
              <span style={{ width: 44, fontSize: 13 }}>缩放</span>
              <input type="range" min={1} max={4} step={0.01} value={zoom} aria-label="裁剪缩放"
                onChange={e => setZoom(+e.target.value)} style={{ flex: 1 }} />
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <button className="ghost" style={{ flex: 1, padding: '12px 0', color: '#fff', borderColor: '#ffffff3a', background: '#ffffff14' }} onClick={cancelCrop}>取消</button>
              <button className="pri" style={{ flex: 2, padding: '12px 0' }} onClick={confirmCrop}>就用这张</button>
            </div>
          </div>
        </div>
      )}
    </motion.div>
  );
}
