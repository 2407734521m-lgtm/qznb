import './fx4-gallery.css';
import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { useReducedMotion } from 'framer-motion';
import BlurImg from '../fx/BlurImg';
import {
  accordionFlexGrow,
  accordionImgScale,
  accordionInitialIndex,
  accordionLabelOpacity,
  accordionTapAction,
  clampAccordionIndex,
} from './fx4GalleryHelpers';

export interface AccordionAlbumItem {
  id: number;
  title: string;
  category: string;
  coverUrl?: string | null;
  count: number;
}

/**
 * AccordionGallery 手风琴画廊（fx4 批次3 · 252）：相册页横向封面条区。
 * 一排封面条中展开条横向变宽露出标题与张数、其余收窄只留首字；
 * 桌面悬停展开，触屏点按先展开、再点进相册详情（复用页面既有导航）。
 * 与 145 AppleCardsCarousel 的区别：145 是 scroll-snap 吸附横滑大卡（一张居中、滑到下一张），
 * 本效果不滚动——所有条同屏并排，靠 flex 宽度此消彼长展开，适合快速扫全部相册。
 * 数据复用页面已有 rows + signedCovers，零新增请求；只动 flex-grow/transform/opacity，
 * 减弱动效只收小展开幅度与时长，不静止。
 */
export default function AccordionGallery({ items, onOpen }: {
  items: AccordionAlbumItem[];
  onOpen: (id: number) => void;
}) {
  const reduce = useReducedMotion() === true;
  const [expanded, setExpanded] = useState(() => accordionInitialIndex(items.length));

  // 筛选切换导致列表变短时夹紧展开下标，不越界。
  useEffect(() => {
    setExpanded(prev => clampAccordionIndex(prev, items.length));
  }, [items.length]);

  if (items.length === 0) return null;

  const handleTap = (index: number, id: number) => {
    if (accordionTapAction(index === expanded) === 'open') onOpen(id);
    else setExpanded(index);
  };

  return (
    <section className="fx4-acc" aria-label="相册画廊">
      <div className="fx4-acc-head">
        <h3>相册画廊</h3>
        <span>点一条展开，再点进入相册</span>
      </div>
      <div className="fx4-acc-track">
        {items.map((item, index) => {
          const isExpanded = index === expanded;
          const stripStyle = { flexGrow: accordionFlexGrow(isExpanded, reduce) } as CSSProperties;
          const imgStyle = {
            transform: `scale(${accordionImgScale(isExpanded, reduce)})`,
            filter: isExpanded ? 'brightness(1)' : 'brightness(0.82)',
          } as CSSProperties;
          return (
            <button
              key={item.id}
              type="button"
              className="fx4-acc-strip"
              style={stripStyle}
              data-reduced={reduce ? 'true' : 'false'}
              aria-expanded={isExpanded}
              aria-label={isExpanded ? `打开相册${item.title}` : `展开相册${item.title}`}
              onClick={() => handleTap(index, item.id)}
              onMouseEnter={() => { if (!isExpanded) setExpanded(index); }}
              onFocus={() => { if (!isExpanded) setExpanded(index); }}
            >
              {item.coverUrl ? (
                <span className="fx4-acc-img" style={imgStyle}><BlurImg src={item.coverUrl} alt="" /></span>
              ) : (
                <span className="fx4-acc-fallback">{(item.title || '?').slice(0, 1)}</span>
              )}
              <span className="fx4-acc-shade" style={{ opacity: isExpanded ? 1 : 0.55 }} aria-hidden="true" />
              <span
                className="fx4-acc-label"
                style={{ opacity: accordionLabelOpacity(isExpanded), transform: `translateY(${isExpanded ? 0 : 6}px)` }}
                aria-hidden={!isExpanded}
              >
                <strong>{item.title}</strong>
                <small>{item.category} · {item.count} 张</small>
                <span className="fx4-acc-open">打开相册</span>
              </span>
              <span className="fx4-acc-initial" style={{ opacity: isExpanded ? 0 : 1 }} aria-hidden="true">
                {(item.title || '?').slice(0, 1)}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
