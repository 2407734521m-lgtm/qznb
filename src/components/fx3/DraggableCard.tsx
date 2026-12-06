import './fx3-cards.css';
import { useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import BlurImg from '../fx/BlurImg';
import { isDragClick, pickWallItems, wallSlot, wallTiltDeg } from './fx3CardsHelpers';

export interface WallAlbumItem {
  id: number;
  title: string;
  /** 已签名可直接展示的封面地址；无封面为 null/undefined */
  coverUrl?: string | null;
  count: number;
}

/**
 * 单张可拖拽照片卡（fx3 批次3 · 184）：framer-motion drag 只动 transform，
 * 拖动全程走 MotionValue，不触发 React 重渲染；松手停在落点并弹性回正倾角。
 * 带确定性随机倾角（同一相册每次角度一致）；轻点（位移小）打开相册，拖完不误触。
 * 全动态：prefers-reduced-motion 只减弱倾角/缩放/弹性幅度，拖拽本身保留。
 */
export function DraggableCard({ item, slot, tilt, boardRef, zIndex, onRaise, onOpen }: {
  item: WallAlbumItem;
  slot: { leftPct: number; topPct: number };
  tilt: number;
  boardRef: RefObject<HTMLDivElement | null>;
  zIndex: number;
  onRaise: (id: number) => void;
  onOpen: (id: number) => void;
}) {
  const reduce = useReducedMotion() === true;
  const draggedRef = useRef(false);

  const open = () => {
    if (draggedRef.current) {
      draggedRef.current = false;
      return;
    }
    onOpen(item.id);
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onOpen(item.id);
    }
  };

  return (
    <motion.div
      className="fx3-wall-card"
      role="button"
      tabIndex={0}
      aria-label={`打开相册 ${item.title}，可拖动`}
      style={{ left: `${slot.leftPct}%`, top: `${slot.topPct}%`, zIndex }}
      drag
      dragConstraints={boardRef}
      dragElastic={reduce ? 0.05 : 0.14}
      dragMomentum={false}
      initial={{ opacity: 0, scale: reduce ? 0.96 : 0.85, rotate: tilt }}
      animate={{ opacity: 1, scale: 1, rotate: tilt }}
      whileDrag={{ scale: reduce ? 1.03 : 1.07, rotate: 0 }}
      whileTap={{ scale: reduce ? 0.99 : 0.97 }}
      transition={reduce
        ? { type: 'spring', stiffness: 170, damping: 26, mass: 0.7 }
        : { type: 'spring', stiffness: 280, damping: 22, mass: 0.7 }}
      onDragStart={() => onRaise(item.id)}
      onDragEnd={(_event, info) => {
        draggedRef.current = !isDragClick(info.offset.x, info.offset.y);
      }}
      onClick={open}
      onKeyDown={onKeyDown}
    >
      <span className="fx3-wall-photo" style={{ display: 'grid' }}>
        {item.coverUrl
          ? <BlurImg src={item.coverUrl} alt="" draggable={false} />
          : <span style={{ fontSize: 30 }}>{(item.title || '?').slice(0, 1)}</span>}
      </span>
      <p className="fx3-wall-caption">{item.title} <span>· {item.count} 张</span></p>
    </motion.div>
  );
}

/**
 * 照片墙趣味区（184 落点）：用相册封面散布成可拖拽照片墙，
 * 拖哪张哪张浮到最上层；「摆整齐」一键复位。数据全部复用相册页已有 rows。
 */
export default function DraggableCardWall({ items, onOpen }: {
  items: WallAlbumItem[];
  onOpen: (id: number) => void;
}) {
  const reduce = useReducedMotion() === true;
  const boardRef = useRef<HTMLDivElement>(null);
  const [topId, setTopId] = useState<number | null>(null);
  const [resetKey, setResetKey] = useState(0);
  const zCounterRef = useRef(10);
  const [zMap, setZMap] = useState<Record<number, number>>({});

  const wallItems = pickWallItems(items);

  const raise = (id: number) => {
    zCounterRef.current += 1;
    const z = zCounterRef.current;
    setTopId(id);
    setZMap(prev => (prev[id] === z ? prev : { ...prev, [id]: z }));
  };

  const reset = () => {
    setResetKey(k => k + 1);
    setTopId(null);
    setZMap({});
    zCounterRef.current = 10;
  };

  if (wallItems.length === 0) return null;

  return (
    <section className="fx3-wall" aria-label="照片墙">
      <div className="fx3-wall-head">
        <h2 className="fx3-wall-title">
          照片墙
          <small>随手拖一拖，把喜欢的相册摆在最上面</small>
        </h2>
        <button type="button" className="fx3-wall-reset" onClick={reset}>摆整齐</button>
      </div>
      <div className="fx3-wall-board" ref={boardRef}>
        {wallItems.map((item, i) => (
          <DraggableCard
            key={`${resetKey}-${item.id}`}
            item={item}
            slot={wallSlot(i, wallItems.length, item.id)}
            tilt={wallTiltDeg(item.id * 3 + i, reduce)}
            boardRef={boardRef}
            zIndex={zMap[item.id] ?? i + 1}
            onRaise={raise}
            onOpen={onOpen}
          />
        ))}
      </div>
      <p className="fx3-wall-hint">
        拖动卡片换位置，<b>轻点</b>打开相册{topId !== null ? ' · 已把一张摆到最上层' : ''}
      </p>
    </section>
  );
}
