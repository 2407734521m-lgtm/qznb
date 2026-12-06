import './fx.css';
import { useEffect } from 'react';
import { useReducedMotion } from 'framer-motion';
import type { CSSProperties } from 'react';

/**
 * 点赞爆裂（LikeBurst）：点赞成功瞬间从爱心位置散开 8 个小粒子，CSS keyframes 一次性播放。
 * 只由父级在「未赞 → 已赞」且服务端成功后挂载（burstKey 变化即重播），播完回调 onDone 卸载；
 * prefers-reduced-motion 时不渲染。不捕获指针，不影响按钮触控。
 */
const PARTICLES = [
  { x: '-16px', y: '-14px', size: '5px', color: '#B44355' },
  { x: '0px', y: '-20px', size: '4px', color: '#de8f3e' },
  { x: '16px', y: '-14px', size: '5px', color: '#e58aa0' },
  { x: '20px', y: '0px', size: '4px', color: '#B44355' },
  { x: '14px', y: '14px', size: '4px', color: '#de8f3e' },
  { x: '0px', y: '18px', size: '5px', color: '#e58aa0' },
  { x: '-14px', y: '14px', size: '4px', color: '#B44355' },
  { x: '-20px', y: '0px', size: '4px', color: '#de8f3e' },
] as const;

export default function LikeBurst({ burstKey, onDone }: {
  burstKey: number;
  onDone?: () => void;
}) {
  const reduce = useReducedMotion();
  useEffect(() => {
    if (reduce) {
      onDone?.();
      return undefined;
    }
    const timer = window.setTimeout(() => onDone?.(), 620);
    return () => window.clearTimeout(timer);
    // burstKey 变化即视为新一次爆裂，重新计时
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [burstKey, reduce]);
  if (reduce) return null;
  return (
    <span key={burstKey} className="fx-like-burst" aria-hidden="true">
      {PARTICLES.map((particle, i) => (
        <i
          key={i}
          className="fx-like-particle"
          style={{
            '--fx-burst-x': particle.x,
            '--fx-burst-y': particle.y,
            '--fx-burst-size': particle.size,
            '--fx-burst-color': particle.color,
          } as CSSProperties}
        />
      ))}
    </span>
  );
}
