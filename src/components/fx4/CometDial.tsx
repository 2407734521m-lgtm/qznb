import './fx4-dial.css';
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, PointerEvent } from 'react';
import { useReducedMotion } from 'framer-motion';
import { useFx4InView } from './useFx4InView';
import {
  angleDeltaDeg,
  cometMotion,
  cometTailOpacity,
  dialAriaText,
  dialDashOffset,
  dialFraction,
  dialSectorAngleDeg,
  dialSnapIndex,
  nextDialIndex,
  pointerAngleDeg,
} from './fx4DialHelpers';
import type { DialMetric } from './fx4DialHelpers';

/**
 * CometDial 彗星拨盘（第四轮 269）：环形进度升级为可拨动的彗星拨盘——
 * 彗星光点沿环巡游拖尾，拖动拨盘面旋转、松手吸附切换指标，
 * 点按拨盘或下方指标签、键盘方向键也可切换。指标数据全部来自调用方
 * 已有汇总（get_my_growth_summary），零新增请求。
 *
 * - 拖动只动 transform（拨盘面旋转），指标切换时进度弧以 opacity 交叉淡化，
 *   扫掠指针以 transform 转到新弧端；彗星巡游离屏/滚动时暂停。
 * - role=slider + 方向键/Home/End，aria-valuetext 报指标名与读数。
 * - 减动效只放慢巡游、缩短拖尾与回弹，彗星照常绕环、拨盘照常可拨。
 */
const VIEW = 120;
const CENTER = VIEW / 2;
const RADIUS = 46;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const TICK_COUNT = 12;

function polar(angleDeg: number, radius: number): { x: number; y: number } {
  const rad = angleDeg * Math.PI / 180;
  return { x: CENTER + radius * Math.cos(rad), y: CENTER + radius * Math.sin(rad) };
}

export default function CometDial({ metrics, size = 104 }: {
  metrics: DialMetric[];
  size?: number;
}) {
  const reduce = Boolean(useReducedMotion());
  const comet = cometMotion(reduce);
  const { ref: wrapRef, inView } = useFx4InView<HTMLDivElement>({ rootMargin: '40px' });
  const dialRef = useRef<HTMLDivElement | null>(null);
  const [index, setIndex] = useState(0);
  const [dragRot, setDragRot] = useState(0);
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{ startAngle: number; moved: boolean } | null>(null);

  const count = metrics.length;
  const safeIndex = count > 0 ? Math.min(index, count - 1) : 0;
  const metric = metrics[safeIndex];
  const fraction = dialFraction(metric ?? { value: 0, max: 1 });
  // 拨盘面目标角取与当前视觉角最近的等价角：拖动吸附后走短程回弹，不绕远路整圈。
  const prevFaceRef = useRef(0);
  let faceBase = -90 - dialSectorAngleDeg(safeIndex, count);
  while (faceBase - prevFaceRef.current > 180) faceBase -= 360;
  while (faceBase - prevFaceRef.current < -180) faceBase += 360;
  const faceRot = faceBase + dragRot;
  useEffect(() => {
    prevFaceRef.current = faceRot;
  }, [faceRot]);
  const handAngle = -90 + fraction * 360;

  function dialCenter() {
    const rect = dialRef.current?.getBoundingClientRect();
    if (!rect) return null;
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    const center = dialCenter();
    if (!center) return;
    dialRef.current?.setPointerCapture(event.pointerId);
    dragRef.current = { startAngle: pointerAngleDeg(event.clientX - center.x, event.clientY - center.y), moved: false };
    setDragging(true);
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    const center = dialCenter();
    if (!drag || !center) return;
    const angle = pointerAngleDeg(event.clientX - center.x, event.clientY - center.y);
    const delta = angleDeltaDeg(drag.startAngle, angle);
    if (Math.abs(delta) > 5) drag.moved = true;
    setDragRot(delta);
  }

  function handlePointerUp() {
    const drag = dragRef.current;
    dragRef.current = null;
    setDragging(false);
    if (!drag) return;
    if (!drag.moved) {
      // 点按：切到下一个指标（拖动吸附的轻量等价操作）
      setIndex(current => nextDialIndex(current, 1, count));
    } else {
      setIndex(current => dialSnapIndex(current, dragRot, count));
    }
    setDragRot(0);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      event.preventDefault();
      setIndex(current => nextDialIndex(current, 1, count));
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      event.preventDefault();
      setIndex(current => nextDialIndex(current, -1, count));
    } else if (event.key === 'Home') {
      event.preventDefault();
      setIndex(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      setIndex(Math.max(0, count - 1));
    }
  }

  if (!metric) return null;

  const vars = {
    '--fx4-dial-orbit-ms': `${comet.orbitMs}ms`,
    '--fx4-dial-snap-ms': `${comet.snapMs}ms`,
    '--fx4-dial-color': metric.color,
  } as CSSProperties;

  const head = polar(-90, RADIUS);

  return (
    <div ref={wrapRef} className={`fx4-dial${inView ? '' : ' is-paused'}`} style={vars}>
      <div
        ref={dialRef}
        className={`fx4-dial-face-wrap${dragging ? ' is-dragging' : ''}`}
        style={{ width: size, height: size }}
        role="slider"
        tabIndex={0}
        aria-label="成长进度拨盘"
        aria-valuemin={0}
        aria-valuemax={Math.max(0, count - 1)}
        aria-valuenow={safeIndex}
        aria-valuetext={dialAriaText(metric, safeIndex, count)}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onKeyDown={handleKeyDown}
      >
        <svg viewBox={`0 0 ${VIEW} ${VIEW}`} width={size} height={size} aria-hidden="true">
          <circle className="fx4-dial-track" cx={CENTER} cy={CENTER} r={RADIUS} />
          {/* 各指标进度弧叠放，切换时以 opacity 交叉淡化（不动描边几何动画） */}
          {metrics.map((item, itemIndex) => (
            <circle
              key={item.id}
              className={`fx4-dial-arc${itemIndex === safeIndex ? ' is-active' : ''}`}
              cx={CENTER}
              cy={CENTER}
              r={RADIUS}
              stroke={item.color}
              strokeDasharray={CIRCUMFERENCE}
              strokeDashoffset={dialDashOffset(dialFraction(item), CIRCUMFERENCE)}
              transform={`rotate(-90 ${CENTER} ${CENTER})`}
            />
          ))}
          {/* 拨盘面：刻度 + 指标扇区点，拖动/切换时整体旋转（只动 transform） */}
          <g
            className="fx4-dial-face"
            style={{ transform: `rotate(${faceRot}deg)` }}
          >
            {Array.from({ length: TICK_COUNT }, (_, tick) => {
              const angle = tick * (360 / TICK_COUNT);
              const inner = polar(angle, RADIUS + 6);
              const outer = polar(angle, RADIUS + 9.5);
              return <line key={tick} className="fx4-dial-tick" x1={inner.x} y1={inner.y} x2={outer.x} y2={outer.y} />;
            })}
            {metrics.map((item, itemIndex) => {
              const dot = polar(dialSectorAngleDeg(itemIndex, count), RADIUS);
              return (
                <circle
                  key={item.id}
                  className={`fx4-dial-sector${itemIndex === safeIndex ? ' is-active' : ''}`}
                  cx={dot.x}
                  cy={dot.y}
                  r={itemIndex === safeIndex ? 4.4 : 3.2}
                  fill={itemIndex === safeIndex ? item.color : 'none'}
                  stroke={item.color}
                />
              );
            })}
          </g>
          {/* 扫掠指针：转到当前进度弧端 */}
          <g className="fx4-dial-hand" style={{ transform: `rotate(${handAngle + 90}deg)` }}>
            <line className="fx4-dial-hand-line" x1={CENTER} y1={CENTER} x2={CENTER} y2={CENTER - RADIUS} />
            <circle className="fx4-dial-hand-dot" cx={CENTER} cy={CENTER - RADIUS} r={2.6} fill={metric.color} />
          </g>
          {/* 彗星：光点头 + 拖尾点，整组绕环巡游（CSS transform 动画） */}
          <g className="fx4-dial-comet">
            {Array.from({ length: comet.tailDots }, (_, dotIndex) => {
              const tail = polar(-90 - (dotIndex + 1) * comet.tailStepDeg, RADIUS);
              return (
                <circle
                  key={dotIndex}
                  cx={tail.x}
                  cy={tail.y}
                  r={3.4 - dotIndex * 0.32}
                  fill={metric.color}
                  opacity={cometTailOpacity(dotIndex, comet.tailDots)}
                />
              );
            })}
            <circle className="fx4-dial-comet-head" cx={head.x} cy={head.y} r={4.6} fill={metric.color} />
            <circle cx={head.x} cy={head.y} r={1.9} fill="#FFFFFF" opacity={0.9} />
          </g>
        </svg>
        <div className="fx4-dial-center" aria-hidden="true">
          <span key={metric.id} className="fx4-dial-center-value">{metric.centerText}</span>
          <span className="fx4-dial-center-label">{metric.label}</span>
        </div>
      </div>
      <div className="fx4-dial-chips" role="group" aria-label="切换进度指标">
        {metrics.map((item, itemIndex) => (
          <button
            key={item.id}
            type="button"
            className={`fx4-dial-chip${itemIndex === safeIndex ? ' is-active' : ''}`}
            aria-pressed={itemIndex === safeIndex}
            onClick={() => setIndex(itemIndex)}
          >
            {item.label} {item.centerText}
          </button>
        ))}
      </div>
      <p className="fx4-dial-note">{metric.note} · 拖动或点按拨盘切换指标</p>
    </div>
  );
}
