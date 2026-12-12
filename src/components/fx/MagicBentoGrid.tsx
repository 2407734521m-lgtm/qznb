import { useEffect, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useReducedMotion } from 'framer-motion';
import { ensureFxScrollPause } from './scrollPause';

/**
 * 魔力便当格（MagicBento）：改编自 React Bits MagicBento（MIT + Commons Clause），自研 CSS 版。
 * 网格级单监听 + rAF 节流直写 CSS 变量（--fx2-bento-x/y 为网格相对坐标，
 * --fx2-bento-tx/ty 为每格局部坐标），零 React 重渲染；每格径向聚光 + 边框辉光
 * （mask 思路复用批次 1 fx2-glow-border）。粒子按中成本降级砍掉。
 * 桌面指针移动跟随聚光；触屏 pointerdown 点亮、松手淡出、不跟随拖动；
 * 滚动中（.fx-scrolling，scrollPause.ts 维护）暂停更新并淡出；
 * prefers-reduced-motion 时指针逻辑 no-op，只留静态边框。
 * 入口/计数/路由/span 规则由调用方 items 决定，本组件不改数据与导航。
 * 样式在 Home.vibe.css 的 explore 小节（fx2-bento 前缀，容器保留 vh-explore-grid）。
 */

export interface MagicBentoItem {
  to: string;
  /** 外部站点（如千栀音乐下载）用 <a> 整页跳转，不走站内路由 */
  external?: boolean;
  /** 既有布局/颜色类，如 vh-explore-album（span 规则与 --vh-tile-* 变量靠它） */
  tileClass: string;
  icon: ReactNode;
  title: string;
  subtitle: string;
}

export function clampBento(value: number, max: number): number {
  if (!Number.isFinite(value)) return 0;
  if (!Number.isFinite(max) || max <= 0) return 0;
  return Math.max(0, Math.min(max, value));
}

/** 网格相对坐标换算为某格的局部坐标（格偏移取 offsetLeft/offsetTop，网格为定位父级）。 */
export function bentoLocalPoint(gridX: number, gridY: number, tileLeft: number, tileTop: number): { x: number; y: number } {
  return { x: gridX - tileLeft, y: gridY - tileTop };
}

export default function MagicBentoGrid({ items }: { items: MagicBentoItem[] }) {
  const reduceMotion = useReducedMotion();
  const gridRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef(0);
  const pendingRef = useRef<{ x: number; y: number } | null>(null);
  const fadeTimerRef = useRef(0);

  useEffect(() => {
    ensureFxScrollPause();
    return () => {
      window.cancelAnimationFrame(rafRef.current);
      window.clearTimeout(fadeTimerRef.current);
    };
  }, []);

  const isScrolling = () => document.documentElement.classList.contains('fx-scrolling');

  const scheduleWrite = (clientX: number, clientY: number) => {
    const grid = gridRef.current;
    if (!grid) return;
    const rect = grid.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    pendingRef.current = {
      x: clampBento(clientX - rect.left, rect.width),
      y: clampBento(clientY - rect.top, rect.height),
    };
    if (rafRef.current) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = 0;
      const pending = pendingRef.current;
      pendingRef.current = null;
      const current = gridRef.current;
      if (!pending || !current) return;
      current.style.setProperty('--fx2-bento-x', `${pending.x}px`);
      current.style.setProperty('--fx2-bento-y', `${pending.y}px`);
      current.querySelectorAll<HTMLElement>('.fx2-bento-tile').forEach(tile => {
        const local = bentoLocalPoint(pending.x, pending.y, tile.offsetLeft, tile.offsetTop);
        tile.style.setProperty('--fx2-bento-tx', `${local.x}px`);
        tile.style.setProperty('--fx2-bento-ty', `${local.y}px`);
      });
    });
  };

  const lightOn = (clientX: number, clientY: number) => {
    window.clearTimeout(fadeTimerRef.current);
    gridRef.current?.classList.add('fx2-bento-on');
    scheduleWrite(clientX, clientY);
  };

  const fadeOut = () => {
    window.clearTimeout(fadeTimerRef.current);
    fadeTimerRef.current = window.setTimeout(() => gridRef.current?.classList.remove('fx2-bento-on'), 300);
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    // 触屏不跟随拖动（避免与滚动打架），只在按下时点亮。
    if (reduceMotion || e.pointerType === 'touch' || isScrolling()) return;
    lightOn(e.clientX, e.clientY);
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (reduceMotion || isScrolling()) return;
    lightOn(e.clientX, e.clientY);
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse') fadeOut();
  };

  const onPointerCancel = () => fadeOut();

  const onPointerLeave = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse') gridRef.current?.classList.remove('fx2-bento-on');
    else fadeOut();
  };

  return (
    <div
      ref={gridRef}
      className="vh-explore-grid fx2-bento"
      onPointerMove={onPointerMove}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onPointerLeave={onPointerLeave}
    >
      {items.map(item => {
        const inner = (<>
          <span className="fx2-bento-spot" aria-hidden="true" />
          <span className="fx2-bento-glow" aria-hidden="true" />
          {item.icon}
          <strong>{item.title}</strong>
          <span>{item.subtitle}</span>
        </>);
        const cls = `vh-explore-item fx2-bento-tile ${item.tileClass}`;
        return item.external
          ? <a key={item.to} className={cls} href={item.to}>{inner}</a>
          : <Link key={item.to} className={cls} to={item.to}>{inner}</Link>;
      })}
    </div>
  );
}
