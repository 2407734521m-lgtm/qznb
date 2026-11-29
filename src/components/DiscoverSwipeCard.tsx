import { useEffect, useRef, type HTMLAttributes, type MouseEvent } from 'react';
import { Link } from 'react-router-dom';
import { useDrag } from '@use-gesture/react';
import { animate, motion, useMotionValue, useTransform } from 'framer-motion';
import type { AppClickApp } from '../lib/appClicks';

export type DiscoverSwipeDecision = 'skip' | 'save';

export interface DiscoverSwipeCardData {
  id: string;
  to: string;
  external?: boolean;
  category: string;
  title: string;
  description: string;
  photo: string;
  app?: AppClickApp;
}

interface DiscoverSwipeCardProps {
  card: DiscoverSwipeCardData;
  position: number;
  total: number;
  onDecision: (decision: DiscoverSwipeDecision) => void;
  onOpen: (card: DiscoverSwipeCardData) => void;
}

export default function DiscoverSwipeCard({
  card,
  position,
  total,
  onDecision,
  onOpen,
}: DiscoverSwipeCardProps) {
  const x = useMotionValue(0);
  const rotate = useTransform(x, [-320, 320], [-13, 13]);
  const saveOpacity = useTransform(x, [18, 118], [0, 1]);
  const skipOpacity = useTransform(x, [-118, -18], [1, 0]);
  const suppressClickRef = useRef(false);
  const decisionInFlightRef = useRef(false);
  const suppressTimerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (suppressTimerRef.current !== null) window.clearTimeout(suppressTimerRef.current);
  }, []);

  const bind = useDrag(
    ({ active, movement: [movementX], direction: [directionX], velocity: [velocityX] }) => {
      if (decisionInFlightRef.current) return;
      if (active) {
        x.set(movementX);
        return;
      }

      const distance = Math.abs(movementX);
      const isCommittedSwipe = distance >= 88 || (velocityX >= 0.42 && distance >= 26);
      if (!isCommittedSwipe) {
        void animate(x, 0, { type: 'spring', stiffness: 420, damping: 34 });
        return;
      }

      const direction = movementX === 0 ? directionX : Math.sign(movementX);
      if (direction === 0) {
        void animate(x, 0, { type: 'spring', stiffness: 420, damping: 34 });
        return;
      }

      decisionInFlightRef.current = true;
      suppressClickRef.current = true;
      if (suppressTimerRef.current !== null) window.clearTimeout(suppressTimerRef.current);
      suppressTimerRef.current = window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 650);

      const exitX = direction * (window.innerWidth + 360);
      void animate(x, exitX, {
        type: 'spring',
        stiffness: 250,
        damping: 28,
        mass: 0.85,
      }).then(() => onDecision(direction > 0 ? 'save' : 'skip'));
    },
    {
      axis: 'x',
      threshold: 8,
      filterTaps: true,
      rubberband: false,
    },
  );
  // Only forward gesture pointer handlers to Motion. Spreading the complete
  // use-gesture props conflicts with Motion's onAnimationStart typing.
  const gestureProps = bind() as Pick<
    HTMLAttributes<HTMLElement>,
    'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onPointerLeave' | 'onPointerCancel'
  >;

  function suppressDraggedClick(event: MouseEvent<HTMLDivElement>) {
    if (!suppressClickRef.current) return;
    event.preventDefault();
    event.stopPropagation();
    suppressClickRef.current = false;
  }

  const content = (
    <div className="discover-swipe-card-content">
      <div className="discover-swipe-media">
        <img src={card.photo} alt="" draggable={false} aria-hidden="true" />
        <span className="discover-swipe-category">{card.category}</span>
        <motion.span className="discover-swipe-stamp discover-swipe-stamp--save" style={{ opacity: saveOpacity }}>
          想体验
        </motion.span>
        <motion.span className="discover-swipe-stamp discover-swipe-stamp--skip" style={{ opacity: skipOpacity }}>
          跳过
        </motion.span>
      </div>
      <div className="discover-swipe-copy">
        <div className="discover-swipe-copy-top">
          <span className="discover-swipe-eyebrow">QIANZHI · EXPLORE</span>
          <span className="discover-swipe-count">{String(position).padStart(2, '0')} / {String(total).padStart(2, '0')}</span>
        </div>
        <strong>{card.title}</strong>
        <p>{card.description}</p>
        <span className="discover-swipe-open">
          打开体验 <span aria-hidden="true">↗</span>
        </span>
      </div>
    </div>
  );

  return (
    <motion.article
      onPointerDown={gestureProps.onPointerDown}
      onPointerMove={gestureProps.onPointerMove}
      onPointerUp={gestureProps.onPointerUp}
      onPointerLeave={gestureProps.onPointerLeave}
      onPointerCancel={gestureProps.onPointerCancel}
      className="discover-deck-card discover-deck-card--active"
      style={{ x, rotate }}
      onClickCapture={suppressDraggedClick}
      aria-label={card.title}
    >
      {card.external ? (
        <a
          href={card.to}
          target="_blank"
          rel="noopener noreferrer"
          className="discover-swipe-link"
          onClick={() => onOpen(card)}
          aria-label={'打开' + card.title}
        >
          {content}
        </a>
      ) : (
        <Link
          to={card.to}
          className="discover-swipe-link"
          onClick={() => onOpen(card)}
          aria-label={'打开' + card.title}
        >
          {content}
        </Link>
      )}
    </motion.article>
  );
}
