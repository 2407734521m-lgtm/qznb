import { useCallback, useEffect, useState } from 'react';
import './fx.css';

/**
 * 模糊到清晰（动效图鉴 01）：图片从 blur(14px) + 透明开始，
 * 加载完成后模糊程度和透明度一起回到正常，640ms cubic-bezier(0.16, 1, 0.3, 1)。
 * 已缓存的图片也能正确入场（ref 里检查 complete）。
 */
export default function BlurImg({ src, srcSet, sizes, fallbackSrc, alt = '', className = '', style, loading = 'lazy', draggable, onError }: {
  src: string;
  srcSet?: string;
  sizes?: string;
  /** 小图 404/缺图时的回落地址（原图）：小图失败先切原图，原图也失败才调 onError。 */
  fallbackSrc?: string;
  alt?: string;
  className?: string;
  style?: React.CSSProperties;
  loading?: 'lazy' | 'eager';
  draggable?: boolean;
  onError?: () => void;
}) {
  const [loaded, setLoaded] = useState(false);
  const [currentSrc, setCurrentSrc] = useState(src);
  const [triedFallback, setTriedFallback] = useState(false);
  // src 换了（列表复用/签名刷新）就回到新地址、重新走模糊入场。
  useEffect(() => { setCurrentSrc(src); setTriedFallback(false); setLoaded(false); }, [src]);
  const ref = useCallback((el: HTMLImageElement | null) => {
    if (el && el.complete && el.naturalWidth > 0) setLoaded(true);
  }, []);
  return (
    <img
      ref={ref}
      src={currentSrc}
      srcSet={triedFallback ? undefined : srcSet}
      sizes={sizes}
      alt={alt}
      className={`${className} fx-blur-in${loaded ? ' fx-in' : ''}`}
      style={style}
      loading={loading}
      decoding="async"
      draggable={draggable}
      onLoad={() => setLoaded(true)}
      onError={() => {
        if (fallbackSrc && !triedFallback && currentSrc !== fallbackSrc) {
          setTriedFallback(true);
          setLoaded(false);
          setCurrentSrc(fallbackSrc);
          return;
        }
        onError?.();
      }}
    />
  );
}
