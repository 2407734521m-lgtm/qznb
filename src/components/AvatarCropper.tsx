import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Cropper, { type Area } from 'react-easy-crop';
import 'react-easy-crop/react-easy-crop.css';
import ElasticSlider from './fx/ElasticSlider';
import { useScrollLock } from '../lib/useScrollLock';

// 头像裁剪（第 3 批功能件）：react-easy-crop（MIT，GitHub 项目，已用于壁纸裁剪）
// 替代手搓的拖动/双指缩放；接口与输出不变——正方形裁剪、512x512 JPEG 原图，
// 另附同一裁剪区出的 128x128 JPEG 小图，供列表小头像用（省流量、加载快）。
export type CroppedAvatar = { full: Blob; thumb: Blob | null };
export default function AvatarCropper({ src, onDone, onCancel }:
  { src: string; onDone: (blobs: CroppedAvatar) => void; onCancel: () => void }) {
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const croppedPixelsRef = useRef<Area | null>(null);
  // 与 FeedbackModal 同理：portal 到 body 防路由容器拽偏位置，打开时锁滚动。
  useScrollLock(true);

  async function confirm() {
    const area = croppedPixelsRef.current;
    if (!area || busy) return;
    setBusy(true);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = reject;
        im.src = src;
      });
      const toJpeg = (size: number) => new Promise<Blob | null>(res => {
        const cv = document.createElement('canvas');
        cv.width = size; cv.height = size;
        cv.getContext('2d')!.drawImage(
          img, area.x, area.y, area.width, area.height, 0, 0, size, size,
        );
        cv.toBlob(res, 'image/jpeg', 0.92);
      });
      const full = await toJpeg(512);
      if (!full) return;
      // 小图失败不阻塞原图：thumb 为 null 时上传点跳过小图，列表回落原图显示。
      const thumb = await toJpeg(128);
      onDone({ full, thumb });
    } finally { setBusy(false); }
  }

  return createPortal((
    <div className="crop-mask" onClick={onCancel}>
      <div className="crop-box" onClick={e => e.stopPropagation()}>
        <Cropper
          image={src}
          crop={crop}
          zoom={zoom}
          aspect={1}
          cropShape="rect"
          showGrid
          minZoom={1}
          maxZoom={4}
          onCropChange={setCrop}
          onZoomChange={setZoom}
          onCropComplete={(_area, areaPixels) => { croppedPixelsRef.current = areaPixels; setReady(true); }}
        />
      </div>
      <div className="crop-bar" onClick={e => e.stopPropagation()}>
        <ElasticSlider min={1} max={4} step={0.01} value={zoom} ariaLabel="头像缩放" style={{ flex: 1 }}
          onPreview={value => setZoom(value)}
          onCommit={value => setZoom(value)} />
      </div>
      <div className="crop-bar" style={{ justifyContent: 'center' }} onClick={e => e.stopPropagation()}>
        <button className="ghost" onClick={onCancel}>取消</button>
        <button className="pri" style={{ width: 'auto', padding: '10px 34px' }} disabled={busy || !ready} onClick={confirm}>
          {busy ? '处理中…' : '✓ 用这张头像'}
        </button>
      </div>
      <p className="mut" style={{ fontSize: 12, margin: 0 }} onClick={e => e.stopPropagation()}>拖动照片调整位置，双指或滑杆缩放</p>
    </div>
  ), document.body);
}
