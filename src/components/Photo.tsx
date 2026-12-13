import { useState } from 'react';
import { useSignedUrl, useThumbSignedUrl } from '../lib/media';
import BlurImg from './fx/BlurImg';

// 通用照片：私有 bucket 用签名链接；无照片时显示名字首字。
// 共享元素过渡由调用方用 lib/transition.ts 的 FLIP 手动驱动。
// thumbSuffix 传入时（如列表小头像 '128'）优先用小图、失败回落原图；不传则直接用原图（个人资料大头像）。
export default function Photo({ id, path, name, bucket = 'avatars', className = '', signedUrl, thumbSuffix }:
  { id: string; path?: string | null; name: string; bucket?: string; className?: string; signedUrl?: string; thumbSuffix?: string }) {
  const { thumbUrl, fullUrl } = useThumbSignedUrl(bucket, thumbSuffix && signedUrl === undefined ? path : null, thumbSuffix ?? '128');
  const fallbackUrl = useSignedUrl(bucket, !thumbSuffix && signedUrl === undefined ? path : null);
  const url = signedUrl ?? thumbUrl ?? fullUrl ?? fallbackUrl;
  const [bad, setBad] = useState(false);
  return (
    <div className={`photo ${className}`} data-photo={id}>
      {url && !bad
        ? <BlurImg src={url} fallbackSrc={thumbUrl ? (fullUrl ?? undefined) : undefined} alt={name} draggable={false} onError={() => setBad(true)} />
        : <span className="photo-fallback">{name.slice(0, 1).toUpperCase()}</span>}
    </div>
  );
}
