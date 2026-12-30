import { useCallback, useEffect, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import BlurImg from './fx/BlurImg';
import { twimgVariants } from '../lib/responsiveImage';

/** 动态配图是视频（.mp4/.webm/.mov/.m4v，或 video.twimg.com 直链）时按动图处理：静音循环自动播放。 */
export function isVideoUrl(url?: string | null): boolean {
  if (!url) return false;
  const clean = url.split(/[?#]/)[0].toLowerCase();
  if (/\.(mp4|webm|mov|m4v|ogv)$/.test(clean)) return true;
  if (/^https?:\/\/video\.twimg\.com\//.test(url)) return true;
  return false;
}

export default function PostMedia({ url, fallbackUrl, className = '', style, autoPlayVideo = true }: {
  url?: string;
  /** 列表小图 404 时回落的原图地址；视频直接传原图、不用小图。 */
  fallbackUrl?: string;
  className?: string;
  style?: React.CSSProperties;
  /** P3-14：游客列表视频默认不自动播；登录版默认自动播，不变。 */
  autoPlayVideo?: boolean;
}) {
  const reduce = useReducedMotion();
  // P3-16：图片双失败（小图 + 原图）时置 true，显示失败占位。
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [url]);
  // 只靠 autoPlay 属性在部分手机浏览器/WebView 里播不起来：这里直接把 muted 写进
  // 元素属性再调 play()，播不起来也不报错；点视频可以暂停/继续。
  const videoRef = useCallback((el: HTMLVideoElement | null) => {
    if (!el || reduce || !autoPlayVideo) return;
    el.muted = true;
    const result = el.play();
    if (result) result.catch(() => {});
  }, [reduce, autoPlayVideo]);
  if (!url) return null;
  if (isVideoUrl(url)) {
    return (
      <video
        ref={videoRef}
        className={className || 'bdimg'}
        style={{ width: '100%', borderRadius: 12, display: 'block', ...style }}
        src={url}
        autoPlay={autoPlayVideo && !reduce}
        loop
        muted
        playsInline
        controls={reduce || !autoPlayVideo ? true : undefined}
        preload={autoPlayVideo ? 'metadata' : 'none'}
        onClick={event => {
          const video = event.currentTarget;
          if (video.paused) void video.play();
          else video.pause();
        }}
      />
    );
  }
  // P3-16：小图与原图双失败时显示“图片加载失败”占位，不留空。
  if (failed) {
    return (
      <div role="status" className={className || 'bdimg'} style={{ display: 'grid', placeItems: 'center', width: '100%', minHeight: 180, borderRadius: 12, background: '#f1f2f3', color: '#9aa1a9', fontSize: 12, ...style }}>
        图片加载失败
      </div>
    );
  }
  // 推特原图直链按显示尺寸取小图：卡片手机上只显示约 332px，没必要拉 1200px 原图。
  const variants = twimgVariants(url);
  return (
    <BlurImg
      className={className || 'bdimg'}
      src={variants?.src ?? url}
      srcSet={variants?.srcSet}
      sizes={variants?.sizes}
      fallbackSrc={variants ? undefined : fallbackUrl}
      alt=""
      style={style}
      onError={() => setFailed(true)}
    />
  );
}
