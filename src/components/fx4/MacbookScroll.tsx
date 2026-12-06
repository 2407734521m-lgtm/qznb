import './fx4-macbook.css';
import { useEffect, useRef } from 'react';
import type { CSSProperties } from 'react';
import { useReducedMotion } from 'framer-motion';
import {
  macbookFrame,
  macbookProgress,
  macbookTrackHeightVh,
  macbookUiReveal,
} from './fx4StageHelpers';

/**
 * MacbookScroll 笔记本滚动展示（fx4 批次5 · 357）：首页底部展示段。
 * 粘性段内随滚动进度把笔记本样机由倾斜展开到正对观者，
 * 屏幕内界面（Class Memory 示意）逐行显影；往回滚可逆收回。
 * 样机与界面全部纯 div/CSS 绘制，不用外部图片、不带品牌标志，
 * 文案只用站内既有说法（动态/相册/表白墙），不编造统计数字。
 * 与 155 粘性介绍、221 滚动展开的区别：155 是文案面板交叉淡化，
 * 221 是单张媒体 clip 展开；本效果是整机 3D 倾角展开 + 界面显影。
 * 进度由 rAF 直写 DOM（transform/opacity），IntersectionObserver
 * 离屏停更新；只加新段落，不动首页既有结构与逻辑。
 * 减弱动效只收小倾角与位移、缩短轨道，仍随滚动展开。
 */

const UI_ROWS = [
  { avatar: '动', tone: 'berry', title: '班级动态', sub: '大家刚分享的日常' },
  { avatar: '相', tone: '', title: '相册', sub: '大家的照片都在这里' },
  { avatar: '心', tone: 'slate', title: '表白墙', sub: '写下想说的心里话' },
] as const;

const SIDE_ITEMS = ['首页', '动态', '相册', '表白墙', '歌声墙'] as const;

export default function MacbookScroll() {
  const reduce = useReducedMotion() === true;
  const trackRef = useRef<HTMLElement | null>(null);
  const headRef = useRef<HTMLDivElement | null>(null);
  const lidRef = useRef<HTMLDivElement | null>(null);
  const screenRef = useRef<HTMLDivElement | null>(null);
  const baseRef = useRef<HTMLDivElement | null>(null);
  const glowRef = useRef<HTMLSpanElement | null>(null);
  const shadowRef = useRef<HTMLDivElement | null>(null);
  const fillRef = useRef<HTMLSpanElement | null>(null);
  const hintRef = useRef<HTMLParagraphElement | null>(null);
  const revealRefs = useRef<Array<HTMLElement | null>>([]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return undefined;
    let active = typeof IntersectionObserver === 'undefined';
    let raf = 0;
    const update = () => {
      raf = 0;
      if (!active) return;
      const rect = track.getBoundingClientRect();
      const progress = macbookProgress(rect.top, rect.height, window.innerHeight || 0);
      const frame = macbookFrame(progress, reduce);
      if (lidRef.current) {
        lidRef.current.style.transform =
          `translate3d(0, ${frame.screenYpx}px, 0) rotateX(${frame.lidRotateXDeg}deg) scale(${frame.screenScale})`;
      }
      if (screenRef.current) screenRef.current.style.opacity = String(frame.screenOpacity);
      if (baseRef.current) {
        baseRef.current.style.opacity = String(frame.baseOpacity);
        baseRef.current.style.transform =
          `translateX(-50%) rotateX(58deg) scale(${0.96 + frame.progressScaleX * 0.04})`;
      }
      if (glowRef.current) {
        glowRef.current.style.opacity = String(frame.glowOpacity);
        glowRef.current.style.transform = `translate(-50%, -50%) scale(${0.85 + frame.progressScaleX * 0.15})`;
      }
      if (headRef.current) {
        headRef.current.style.opacity = String(frame.titleOpacity);
        headRef.current.style.transform = `translate3d(0, ${frame.titleYpx}px, 0)`;
      }
      if (shadowRef.current) {
        shadowRef.current.style.opacity = String(frame.shadowOpacity);
        shadowRef.current.style.transform = `scaleX(${frame.shadowScale})`;
      }
      if (fillRef.current) fillRef.current.style.transform = `scaleX(${frame.progressScaleX})`;
      if (hintRef.current) hintRef.current.style.opacity = String(frame.hintOpacity);
      revealRefs.current.forEach((el, index) => {
        if (!el) return;
        const reveal = macbookUiReveal(progress, index, reduce);
        el.style.opacity = String(reveal.opacity);
        el.style.transform = `translate3d(0, ${reveal.yPx}px, 0)`;
      });
    };
    const schedule = () => {
      if (!raf) raf = window.requestAnimationFrame(update);
    };
    let observer: IntersectionObserver | undefined;
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(([entry]) => {
        active = Boolean(entry?.isIntersecting);
        if (active) schedule();
      }, { rootMargin: '5% 0px 5% 0px' });
      observer.observe(track);
    }
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    schedule();
    return () => {
      observer?.disconnect();
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [reduce]);

  const initial = macbookFrame(0, reduce);
  const revealStyle = (index: number): CSSProperties => {
    const reveal = macbookUiReveal(0, index, reduce);
    return { opacity: reveal.opacity, transform: `translate3d(0, ${reveal.yPx}px, 0)` };
  };

  return (
    <section
      ref={trackRef}
      className="fx4-mac"
      aria-label="在电脑上也很好看"
      style={{ height: `${macbookTrackHeightVh(reduce)}svh` }}
    >
      <div className="fx4-mac-sticky">
        <div
          ref={headRef}
          className="fx4-mac-head"
          style={{ opacity: initial.titleOpacity, transform: `translate3d(0, ${initial.titleYpx}px, 0)` }}
        >
          <h2>在电脑上，也很好看</h2>
          <p>手机上记下的日常，在大屏幕上一样清楚。</p>
        </div>
        <div className="fx4-mac-scene" aria-hidden="true">
          <span
            ref={glowRef}
            className="fx4-mac-glow"
            style={{ opacity: initial.glowOpacity, transform: 'translate(-50%, -50%) scale(0.85)' }}
          />
          <div className="fx4-mac-laptop">
            <div
              ref={lidRef}
              className="fx4-mac-lid"
              style={{
                transform: `translate3d(0, ${initial.screenYpx}px, 0) rotateX(${initial.lidRotateXDeg}deg) scale(${initial.screenScale})`,
              }}
            >
              <div className="fx4-mac-bezel">
                <div ref={screenRef} className="fx4-mac-screen" style={{ opacity: initial.screenOpacity }}>
                  <div className="fx4-mac-ui">
                    <div className="fx4-mac-topbar">
                      <span className="fx4-mac-dots"><span /><span /><span /></span>
                      <span className="fx4-mac-brand">Class Memory</span>
                      <span className="fx4-mac-search">搜索</span>
                    </div>
                    <div className="fx4-mac-body">
                      <div className="fx4-mac-side">
                        {SIDE_ITEMS.map((label, i) => (
                          <span key={label} className={`fx4-mac-side-item${i === 0 ? ' on' : ''}`}>
                            <i />{label}
                          </span>
                        ))}
                      </div>
                      <div className="fx4-mac-main">
                        <div
                          ref={el => { revealRefs.current[0] = el; }}
                          className="fx4-mac-hello"
                          style={revealStyle(0)}
                        >
                          班级的每一天
                          <small>记录日常 · 写下心意 · 听见歌声</small>
                        </div>
                        {UI_ROWS.map((row, i) => (
                          <div
                            key={row.title}
                            ref={el => { revealRefs.current[i + 1] = el; }}
                            className="fx4-mac-row"
                            style={revealStyle(i + 1)}
                          >
                            <span className={`fx4-mac-avatar${row.tone ? ` ${row.tone}` : ''}`}>{row.avatar}</span>
                            <span className="fx4-mac-row-text">
                              <strong>{row.title}</strong>
                              <span>{row.sub}</span>
                            </span>
                          </div>
                        ))}
                        <span
                          ref={el => { revealRefs.current[4] = el; }}
                          className="fx4-mac-compose"
                          style={revealStyle(4)}
                        >
                          发动态
                        </span>
                      </div>
                    </div>
                  </div>
                  <span className="fx4-mac-screen-sheen" />
                </div>
              </div>
            </div>
            <div className="fx4-mac-base-wrap">
              <div
                ref={baseRef}
                className="fx4-mac-base"
                style={{ opacity: initial.baseOpacity, transform: 'translateX(-50%) rotateX(58deg) scale(0.96)' }}
              >
                <span className="fx4-mac-keys" />
                <span className="fx4-mac-pad" />
              </div>
            </div>
          </div>
          <div
            ref={shadowRef}
            className="fx4-mac-shadow"
            style={{ opacity: initial.shadowOpacity, transform: `scaleX(${initial.shadowScale})` }}
          />
        </div>
        <div className="fx4-mac-chips" aria-hidden="true">
          {['相册大图看', '动态慢慢翻', '表白写长信'].map((label, i) => (
            <span
              key={label}
              ref={el => { revealRefs.current[i + 5] = el; }}
              className="fx4-mac-chip"
              style={revealStyle(i + 5)}
            >
              <strong>Class Memory</strong> · {label}
            </span>
          ))}
        </div>
        <div className="fx4-mac-progress" aria-hidden="true">
          <span ref={fillRef} className="fx4-mac-progress-fill" style={{ transform: `scaleX(${initial.progressScaleX})` }} />
        </div>
        <p ref={hintRef} className="fx4-mac-hint" style={{ opacity: initial.hintOpacity }}>
          继续下滑，屏幕会展开
        </p>
      </div>
    </section>
  );
}
