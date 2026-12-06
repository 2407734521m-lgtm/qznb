import './fx4-shred.css';
import { useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { useReducedMotion } from 'framer-motion';
import { shredDurationMs, shredStripCount, shredStripMotion } from './fx4ShredHelpers';

/**
 * ShredderCard 碎纸机删除反馈（fx4 310）：删除请求成功后，卡片被切成竖条碎落消散。
 * 机制：active 变真时把当前卡片 DOM 克隆成 N 条竖向切片（每条 overflow hidden +
 * 内层整宽偏移，等价 clip-path 竖切），原卡 visibility:hidden 保留占位——
 * 行高与滚动位置全程不变，虚拟列表测量零改动；切片依次下落旋转淡出（≤600ms）。
 * 只做呈现：删除确认与删除请求都在父级原路径完成，本组件不发请求、不改数据；
 * 请求失败时父级根本不置 active，卡片原样显示并走既有错误提示。
 * 克隆体 aria-hidden + pointer-events none，动画结束随卡片移除一起卸载。
 * 叠卡模式（ScrollStack）与虚拟列表共用同一卡片渲染，碎纸在两种模式下同法处理：
 * 切片层绝对定位在卡片内、不改变卡高，叠卡的粘性/被盖测量不受影响。
 */
export default function ShredderCard({ active, children }: {
  /** 父级在删除请求成功后置真；动画播完由父级走既有移除路径 */
  active: boolean;
  children: ReactNode;
}) {
  const reduce = useReducedMotion() ?? false;
  const contentRef = useRef<HTMLDivElement | null>(null);
  const stripsRef = useRef<HTMLDivElement | null>(null);
  const [shredding, setShredding] = useState(false);
  const builtRef = useRef(false);

  useLayoutEffect(() => {
    if (!active) {
      builtRef.current = false;
      setShredding(false);
      return undefined;
    }
    if (builtRef.current) return undefined;
    const content = contentRef.current;
    const layer = stripsRef.current;
    if (!content || !layer) return undefined;
    builtRef.current = true;

    const width = content.offsetWidth;
    const height = content.offsetHeight;
    const count = shredStripCount(reduce);
    const stripWidth = width / count;
    layer.replaceChildren();
    for (let i = 0; i < count; i += 1) {
      const motion = shredStripMotion(i, count, reduce);
      const strip = document.createElement('div');
      strip.className = 'fx4-shred__strip';
      strip.style.left = `${i * stripWidth}px`;
      strip.style.width = `${stripWidth + 1}px`;
      strip.style.height = `${height}px`;
      strip.style.setProperty('--fx4-shred-fall', `${motion.fallPx}px`);
      strip.style.setProperty('--fx4-shred-rot', `${motion.rotateDeg}deg`);
      strip.style.animationDelay = `${motion.delayMs}ms`;
      strip.style.animationDuration = `${motion.durationMs}ms`;
      const inner = document.createElement('div');
      inner.className = 'fx4-shred__strip-inner';
      inner.style.width = `${width}px`;
      inner.style.height = `${height}px`;
      inner.style.transform = `translateX(${-i * stripWidth}px)`;
      const clone = content.cloneNode(true) as HTMLElement;
      clone.removeAttribute('id');
      clone.querySelectorAll('[id]').forEach(node => node.removeAttribute('id'));
      // 克隆体里的视频不许自己播起来（切片只是静态纸面，播 600ms 就卸载）。
      clone.querySelectorAll('video').forEach(video => {
        video.removeAttribute('autoplay');
        video.muted = true;
        video.pause();
      });
      inner.appendChild(clone);
      strip.appendChild(inner);
      layer.appendChild(strip);
    }
    // 切片建好后再隐藏原卡，避免一帧空白；原卡仍在流内占位，行高不变。
    setShredding(true);
    return undefined;
  }, [active, reduce]);

  const style = { '--fx4-shred-dur': `${shredDurationMs(reduce)}ms` } as CSSProperties;
  return (
    <div
      className={`fx4-shred${shredding ? ' is-shredding' : ''}`}
      style={style}
      aria-hidden={shredding || undefined}
    >
      <div className="fx4-shred__content" ref={contentRef}>{children}</div>
      <div className="fx4-shred__slot" aria-hidden="true" />
      <div className="fx4-shred__strips" ref={stripsRef} aria-hidden="true" />
    </div>
  );
}
