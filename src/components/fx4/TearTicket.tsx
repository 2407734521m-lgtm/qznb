import './fx4.css';
import { useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { useReducedMotion } from 'framer-motion';
import {
  shouldCompleteTear,
  tearDetailOpacity,
  tearProgressFromDrag,
  tearStubMotion,
  ticketFieldLabel,
} from './fx4CardHelpers';

function ScissorsIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="6" cy="6" r="3" />
      <circle cx="6" cy="18" r="3" />
      <path d="M8.5 8.2 20 19" />
      <path d="M8.5 15.8 20 5" />
    </svg>
  );
}

/** 票根拖动轨道宽度（px）：拖满此距离视为撕到底，判定见 shouldCompleteTear。 */
const TEAR_TRACK_PX = 110;

/**
 * TearTicket 撕票（第四轮 312）：已报名后展示报名票券，右侧票根带虚线撕口，
 * 点按或向右拖动撕开票根，露出活动详情（时间 / 地点 / 报名人 / 状态）；可复原票根。
 * 票面只用页面已有活动数据，不新增请求；未报名时页面不渲染本组件。
 * 撕开动画只动 transform/opacity；减弱动效只收小票根转角。
 */
export default function TearTicket({
  title,
  timeLabel,
  locationLabel,
  holderLabel,
  statusLabel,
}: {
  title: string;
  timeLabel: string;
  locationLabel?: string | null;
  holderLabel: string;
  statusLabel: string;
}) {
  const reduce = useReducedMotion();
  const [progress, setProgress] = useState(0);
  const [torn, setTorn] = useState(false);
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{ startX: number; startProgress: number; lastX: number; lastT: number; velocity: number; moved: boolean } | null>(null);
  // 拖动结束后的合成 click 要吞掉，否则回弹的票根会被 click 立刻撕开。
  const suppressClickRef = useRef(false);

  const detailOpacity = tearDetailOpacity(progress);
  const stub = tearStubMotion(progress, Boolean(reduce));

  function completeTear() {
    setProgress(1);
    setTorn(true);
  }

  function restoreTicket() {
    setProgress(0);
    setTorn(false);
  }

  function onPointerDown(event: ReactPointerEvent<HTMLButtonElement>) {
    if (torn) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      startX: event.clientX,
      startProgress: progress,
      lastX: event.clientX,
      lastT: event.timeStamp,
      velocity: 0,
      moved: false,
    };
    setDragging(true);
  }

  function onPointerMove(event: ReactPointerEvent<HTMLButtonElement>) {
    const drag = dragRef.current;
    if (!drag || torn) return;
    const dx = event.clientX - drag.startX;
    if (Math.abs(dx) > 4) drag.moved = true;
    const dt = event.timeStamp - drag.lastT;
    if (dt > 0) drag.velocity = (event.clientX - drag.lastX) / dt;
    drag.lastX = event.clientX;
    drag.lastT = event.timeStamp;
    setProgress(tearProgressFromDrag(drag.startProgress * TEAR_TRACK_PX + dx, TEAR_TRACK_PX));
  }

  function endDrag() {
    const drag = dragRef.current;
    dragRef.current = null;
    setDragging(false);
    if (!drag || torn) return;
    if (!drag.moved) return; // 纯点按交给 onClick 完成撕开
    suppressClickRef.current = true;
    if (shouldCompleteTear(progress, drag.velocity)) completeTear();
    else setProgress(0);
  }

  return (
    <div className={`fx4-ticket${torn ? ' is-torn' : ''}`}>
      <div className="fx4-ticket-front" style={{ opacity: 1 - detailOpacity }} aria-hidden={torn}>
        <div className="fx4-ticket-eyebrow">CLASS MEMORY · 活动票</div>
        <div className="fx4-ticket-title">{ticketFieldLabel(title, '班级活动')}</div>
        <div className="fx4-ticket-holder">报名人：{holderLabel}</div>
        <div className="fx4-ticket-hint">点按或拖动右侧票根，撕开看时间地点</div>
      </div>
      <div className="fx4-ticket-detail" style={{ opacity: detailOpacity }} aria-hidden={!torn}>
        <div className="fx4-ticket-row"><span className="fx4-ticket-k">活动</span><span className="fx4-ticket-v">{ticketFieldLabel(title, '班级活动')}</span></div>
        <div className="fx4-ticket-row"><span className="fx4-ticket-k">时间</span><span className="fx4-ticket-v">{ticketFieldLabel(timeLabel, '时间待定')}</span></div>
        <div className="fx4-ticket-row"><span className="fx4-ticket-k">地点</span><span className="fx4-ticket-v">{ticketFieldLabel(locationLabel, '地点待定')}</span></div>
        <div className="fx4-ticket-row"><span className="fx4-ticket-k">状态</span><span className="fx4-ticket-v"><span className="fx4-ticket-status">{statusLabel}</span> · 报名人 {holderLabel}</span></div>
        {torn && (
          <button type="button" className="fx4-ticket-restore" onClick={restoreTicket}>复原票根</button>
        )}
      </div>
      <button
        type="button"
        className={`fx4-ticket-stub${dragging ? ' is-dragging' : ''}`}
        style={{
          transform: `translateX(${stub.translateXPct}%) rotate(${stub.rotateDeg}deg)`,
          opacity: stub.opacity,
          pointerEvents: torn ? 'none' : undefined,
        }}
        aria-label="撕开票根查看活动详情"
        aria-expanded={torn}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onClick={() => {
          if (suppressClickRef.current) { suppressClickRef.current = false; return; }
          if (!torn) completeTear();
        }}
      >
        <ScissorsIcon />
        <span className="fx4-ticket-stub-status">{statusLabel}</span>
        <span className="fx4-ticket-stub-hint">撕开</span>
      </button>
    </div>
  );
}
