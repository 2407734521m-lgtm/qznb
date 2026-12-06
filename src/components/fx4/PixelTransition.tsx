import './fx4-flow.css';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useReducedMotion } from 'framer-motion';
import {
  PIXEL_CELL_MS,
  pixelCellClipPath,
  pixelCellDelayMs,
  pixelCells,
  pixelTransitionTotalMs,
} from './fx4FlowHelpers';

/**
 * PixelTransition 像素转场（fx4 批次4 · 214）：相册查看器切换照片时，
 * 新图以 8×6 像素块逐格显影（波前随切换方向 + 对角分量 + 确定性抖动）。
 * 实现：旧图垫底，新图复制 48 份各裁一格 clip-path 逐格淡入（同 src 浏览器只解码一次），
 * 总时长 ≤450ms 后卸掉格层只留单张底图；只动 opacity / filter / clip-path。
 * 切换判定只看 photoId：同一张照片签名 URL 刷新不重播转场。
 * reduced-motion 时波前更平、总时长 240ms，仍逐格显影不静止。
 * 查看器的左右切换 / 键盘 / Esc 逻辑全在页面层，本组件零介入。
 */
export default function PixelTransition({ src, photoId, alt = '', direction = 1, className }: {
  src: string;
  /** 照片 id：变化才播转场 */
  photoId: number | string;
  alt?: string;
  /** 切换方向：1 下一张（波前左→右），-1 上一张（右→左） */
  direction?: 1 | -1;
  className?: string;
}) {
  const reduce = useReducedMotion() === true;
  const [current, setCurrent] = useState<{ id: number | string; src: string }>({ id: photoId, src });
  const [prevSrc, setPrevSrc] = useState<string | null>(null);
  const [revealing, setRevealing] = useState(true);
  const timerRef = useRef<number | undefined>(undefined);
  const shownRef = useRef<{ id: number | string; src: string }>({ id: photoId, src });
  const mountedRef = useRef(false);

  // 挂载即显影（打开查看器）；photoId 变化时旧图垫底重播；同 id 只换 src 不重播。
  useEffect(() => {
    const isFirst = !mountedRef.current;
    mountedRef.current = true;
    const idChanged = shownRef.current.id !== photoId;
    if (!isFirst && !idChanged) {
      // 同一张照片签名 URL 刷新：静默换 src，不重播转场
      if (shownRef.current.src !== src) {
        shownRef.current = { id: photoId, src };
        setCurrent({ id: photoId, src });
      }
      return undefined;
    }
    if (idChanged) setPrevSrc(shownRef.current.src);
    shownRef.current = { id: photoId, src };
    setCurrent({ id: photoId, src });
    setRevealing(true);
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      setRevealing(false);
      setPrevSrc(null);
    }, pixelTransitionTotalMs(reduce) + 40);
    return () => window.clearTimeout(timerRef.current);
    // reduce 变化不重播转场，只影响下一次切换的节奏
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photoId, src]);

  if (!src) return null;

  const cells = pixelCells();

  return (
    <span className={['fx4-pixel-wrap', revealing ? 'is-revealing' : 'is-done', className].filter(Boolean).join(' ')}>
      <img
        className="fx4-pixel-base"
        src={current.src}
        alt={alt}
        draggable={false}
        style={{ opacity: revealing ? 0 : 1 }}
      />
      {revealing && prevSrc && (
        <img className="fx4-pixel-old" src={prevSrc} alt="" aria-hidden="true" draggable={false} />
      )}
      {revealing && cells.map(cell => (
        <img
          key={`${current.id}-${cell.key}`}
          className="fx4-pixel-cell is-on"
          src={current.src}
          alt=""
          aria-hidden="true"
          draggable={false}
          style={{
            clipPath: pixelCellClipPath(cell.col, cell.row),
            '--fx4-pixel-delay': `${pixelCellDelayMs(cell.col, cell.row, reduce, direction)}ms`,
            '--fx4-pixel-cell-ms': `${PIXEL_CELL_MS}ms`,
          } as CSSProperties}
        />
      ))}
    </span>
  );
}
