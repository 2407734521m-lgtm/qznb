import './fx3-map.css';
import { useReducedMotion } from 'framer-motion';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, MouseEvent } from 'react';
import { ensureFxScrollPause } from '../fx/scrollPause';
import AnimatedShinyText from './AnimatedShinyText';
import {
  AVATAR_CLUSTER_MAX,
  avatarClusterOffsets,
  buildMapModel,
  cardPlacement,
  dotEntranceDelayMs,
  dotTone,
  gridToPercent,
  mapCountLabel,
  mapDots,
  mapMotion,
  markerTitle,
  namesPreview,
} from './fx3MapHelpers';
import type { MapMarker, MapMemberInput } from './fx3MapHelpers';

/**
 * 班级地图（158 WorldMap）：自绘点阵中国地图 + 学校主标记 + 成员点簇。
 * 地图为本地 SVG 点阵（不加载任何外部瓦片/CDN 地图库，守 CSP 与离线约束）；
 * 只到城市级位置：学校所在地四川 · 平昌为主标记（脉冲光圈 + 标签）。
 * 成员数据由调用方传入（复用发现页既有 member_directory 响应，不新增请求）；
 * 当前数据无城市字段时走学校点簇模式（见 fx3MapHelpers 实查结论），
 * 有城市数据时自动按城市聚合打点。点按标记/图例打开站内小卡（城市 + 人数 + 名字预览），
 * 不用浏览器原生弹窗。动画只动 transform/opacity，离屏与滚动中暂停脉冲；
 * reduced-motion 只减弱幅度不整卡静止。
 */

function AvatarFace({ member, className }: { member: MapMemberInput; className: string }) {
  if (member.avatarUrl) {
    return <img className={className} src={member.avatarUrl} alt="" loading="lazy" />;
  }
  return <span className={`${className} fx3-map-avatar-fallback`}>{(member.name || '成').slice(0, 1)}</span>;
}

export default function ClassMap({ members, capped = false }: {
  members: MapMemberInput[];
  /** 成员目录已达拉取上限：人数文案显示「N+」，不把已加载数冒充总数 */
  capped?: boolean;
}) {
  const reduceMotion = Boolean(useReducedMotion());
  const sectionRef = useRef<HTMLElement>(null);
  const [entered, setEntered] = useState(false);
  const [inView, setInView] = useState(false);
  const [activeCity, setActiveCity] = useState<string | null>(null);
  const [cardOpen, setCardOpen] = useState(false);

  const model = useMemo(() => buildMapModel(members), [members]);
  const dots = useMemo(() => mapDots(), []);
  // 点阵入场按波纹延迟分桶成组动画（12 组 opacity 渐显），
  // 避免 700+ 个 circle 各自跑 transform 动画拖帧。
  const dotWaves = useMemo(() => {
    const buckets = new Map<number, typeof dots>();
    for (const dot of dots) {
      const delay = dotEntranceDelayMs(dot.col, dot.row, reduceMotion);
      const bucket = Math.round(delay / 60);
      const list = buckets.get(bucket) ?? [];
      list.push(dot);
      buckets.set(bucket, list);
    }
    return [...buckets.entries()].sort((a, b) => a[0] - b[0]).map(([bucket, list]) => ({ bucket, delay: bucket * 60, list }));
  }, [dots, reduceMotion]);
  const motion = mapMotion(reduceMotion);

  // 入场一次 + 离屏暂停脉冲：进视口播放点阵波纹入场，离开视口停脉冲。
  useEffect(() => {
    ensureFxScrollPause();
    const element = sectionRef.current;
    if (!element) return undefined;
    if (typeof IntersectionObserver === 'undefined') {
      setEntered(true);
      setInView(true);
      return undefined;
    }
    if (element.getBoundingClientRect().bottom < 0) {
      setEntered(true);
    }
    const observer = new IntersectionObserver(([entry]) => {
      const visible = Boolean(entry?.isIntersecting);
      setInView(visible);
      if (visible) setEntered(true);
    }, { rootMargin: '60px 0px', threshold: 0.08 });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // 点卡外空白或按 Esc 关闭信息小卡（点簇保留在当前标记旁）。
  useEffect(() => {
    if (!cardOpen) return undefined;
    function onPointerDown(event: globalThis.PointerEvent) {
      const target = event.target as Element | null;
      if (!target) return;
      if (sectionRef.current?.contains(target)) return;
      setCardOpen(false);
    }
    function onKey(event: globalThis.KeyboardEvent) {
      if (event.key === 'Escape') setCardOpen(false);
    }
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [cardOpen]);

  if (model.markers.length === 0) return null;

  const defaultFeatured = model.markers.find(marker => marker.isSchool && marker.members.length > 0)
    ?? [...model.markers].sort((a, b) => b.members.length - a.members.length)[0]
    ?? model.markers[0];
  const activeMarker: MapMarker = model.markers.find(marker => marker.city === activeCity) ?? defaultFeatured;
  const activePercent = gridToPercent(activeMarker);
  const placement = cardPlacement(activeMarker.col, activeMarker.row);
  const clusterMembers = activeMarker.members.slice(0, AVATAR_CLUSTER_MAX);
  const clusterOffsets = avatarClusterOffsets(clusterMembers.length, reduceMotion);
  const clusterOverflow = activeMarker.members.length - clusterMembers.length;
  const preview = namesPreview(activeMarker.members);
  const sectionClass = [
    'fx3-map',
    entered && 'is-in',
    !inView && 'is-offscreen',
  ].filter(Boolean).join(' ');

  function toggleMarker(marker: MapMarker) {
    if (activeCity === marker.city && cardOpen) {
      setCardOpen(false);
      return;
    }
    setActiveCity(marker.city);
    setCardOpen(true);
  }

  function handleStageClick(event: MouseEvent<HTMLDivElement>) {
    const target = event.target as Element | null;
    if (target && !target.closest('[data-map-marker]') && !target.closest('.fx3-map-info')) {
      setCardOpen(false);
    }
  }

  return (
    <section
      ref={sectionRef}
      className={sectionClass}
      aria-label="班级地图"
      style={{
        '--map-pulse-scale': String(motion.pulseScale),
        '--map-pulse-duration': `${motion.pulseDurationMs}ms`,
        '--map-dot-duration': `${motion.dotDurationMs}ms`,
        '--map-marker-duration': `${motion.markerDurationMs}ms`,
        '--map-card-duration': `${motion.cardDurationMs}ms`,
      } as CSSProperties}
    >
      <div className="fx3-map-head">
        <AnimatedShinyText text="班级地图" className="fx3-map-label" base="#7a8894" shine="#e8eef4" />
        <p className="fx3-map-sub">
          {model.mode === 'school'
            ? '成员们都在平昌——我们的学校在四川平昌'
            : '大家填写的城市都在这里，学校在四川 · 平昌'}
        </p>
      </div>

      <div className="fx3-map-stage">
        <div className="fx3-map-plot" onClick={handleStageClick}>
          <svg className="fx3-map-svg" viewBox="0 0 480 300" aria-hidden="true" focusable="false">
            {dotWaves.map(wave => (
              <g
                key={wave.bucket}
                className="fx3-map-wave"
                style={{ '--fx3-map-delay': `${wave.delay}ms` } as CSSProperties}
              >
                {wave.list.map(dot => (
                  <circle
                    key={`${dot.col}-${dot.row}`}
                    className={`fx3-map-dot tone-${dotTone(dot.col, dot.row)}`}
                    cx={(dot.col + 0.5) * 10}
                    cy={(dot.row + 0.5) * 10}
                    r={dotTone(dot.col, dot.row) === 'land' ? 2.6 : 3.0}
                  />
                ))}
              </g>
            ))}
          </svg>

          {/* 头像点簇：落在当前标记旁，逐个弹入 */}
          {clusterMembers.length > 0 && (
            <div
              key={`${activeMarker.city}-${activeMarker.members.length}`}
              className="fx3-map-cluster"
              style={{ left: `${activePercent.x}%`, top: `${activePercent.y}%` }}
              aria-hidden="true"
            >
              {clusterMembers.map((member, index) => {
                const offset = clusterOffsets[index];
                if (!offset) return null;
                return (
                  <span
                    key={member.id}
                    className="fx3-map-avatar"
                    style={{
                      '--ax': `${offset.x}px`,
                      '--ay': `${offset.y}px`,
                      '--fx3-map-delay': `${offset.delayMs}ms`,
                    } as CSSProperties}
                  >
                    <AvatarFace member={member} className="fx3-map-avatar-face" />
                  </span>
                );
              })}
              {clusterOverflow > 0 && (
                <span
                  className="fx3-map-avatar fx3-map-avatar-more"
                  style={{
                    '--ax': `${(clusterOffsets[clusterOffsets.length - 1]?.x ?? 0) + 17}px`,
                    '--ay': `${(clusterOffsets[clusterOffsets.length - 1]?.y ?? 0) + 3}px`,
                    '--fx3-map-delay': `${clusterOffsets.length * (reduceMotion ? 30 : 60)}ms`,
                  } as CSSProperties}
                >
                  <span className="fx3-map-avatar-face">+{clusterOverflow}</span>
                </span>
              )}
            </div>
          )}

          {/* 城市标记：学校主标记带脉冲光圈与「四川 · 平昌」标签 */}
          {model.markers.map(marker => {
            const percent = gridToPercent(marker);
            const isActive = marker.city === activeMarker.city;
            const countText = marker.members.length > 0
              ? mapCountLabel(marker.members.length, capped && marker.isSchool && model.mode === 'school')
              : '学校所在地';
            return (
              <button
                key={marker.city}
                type="button"
                data-map-marker=""
                className={[
                  'fx3-map-marker',
                  marker.isSchool && 'is-school',
                  isActive && 'is-active',
                ].filter(Boolean).join(' ')}
                style={{
                  left: `${percent.x}%`,
                  top: `${percent.y}%`,
                  '--fx3-map-delay': `${dotEntranceDelayMs(marker.col, marker.row, reduceMotion) + 160}ms`,
                } as CSSProperties}
                aria-label={`${markerTitle(marker)}，${countText}`}
                aria-expanded={isActive && cardOpen}
                onClick={() => toggleMarker(marker)}
              >
                <span className="fx3-map-pin">
                  {marker.isSchool && (
                    <>
                      <span className="fx3-map-pulse" />
                      <span className="fx3-map-pulse fx3-map-pulse-late" />
                    </>
                  )}
                  <span className="fx3-map-pin-dot" />
                  {marker.members.length > 0 && (
                    <span className="fx3-map-pin-count">
                      {capped && marker.isSchool && model.mode === 'school' ? `${marker.members.length}+` : marker.members.length}
                    </span>
                  )}
                  {marker.isSchool && <span className="fx3-map-pin-label">四川 · 平昌</span>}
                </span>
              </button>
            );
          })}

          {/* 站内信息小卡：城市 + 人数 + 名字预览 */}
          {cardOpen && (
            <div
              className={`fx3-map-info place-h-${placement.horizontal} place-v-${placement.vertical}`}
              style={{ '--mx': `${activePercent.x}%`, '--my': `${activePercent.y}%` } as CSSProperties}
              role="dialog"
              aria-label={`${markerTitle(activeMarker)}的成员信息`}
            >
              <button
                type="button"
                className="fx3-map-info-close"
                aria-label="关闭城市信息"
                onClick={() => setCardOpen(false)}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
              <p className="fx3-map-info-title">{markerTitle(activeMarker)}</p>
              <p className="fx3-map-info-count">
                {activeMarker.members.length > 0
                  ? mapCountLabel(activeMarker.members.length, capped && activeMarker.isSchool && model.mode === 'school')
                  : '我们的学校在这里'}
              </p>
              {activeMarker.isSchool && model.mode === 'school' && (
                <p className="fx3-map-info-note">大家都在平昌上学，点簇里是班级成员。</p>
              )}
              {activeMarker.isSchool && model.mode === 'cities' && activeMarker.members.length === 0 && (
                <p className="fx3-map-info-note">还没有成员填写这个地区。</p>
              )}
              {preview.names.length > 0 && (
                <div className="fx3-map-info-names">
                  {activeMarker.members.slice(0, preview.names.length).map(member => (
                    <span key={member.id} className="fx3-map-info-name">
                      <AvatarFace member={member} className="fx3-map-info-avatar" />
                      {member.name}
                    </span>
                  ))}
                  {preview.rest > 0 && <span className="fx3-map-info-rest">等 {preview.rest} 位</span>}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="fx3-map-legend">
        {model.markers.map(marker => (
          <button
            key={marker.city}
            type="button"
            className={['fx3-map-chip', marker.city === activeMarker.city && 'is-active'].filter(Boolean).join(' ')}
            aria-pressed={marker.city === activeMarker.city}
            onClick={() => toggleMarker(marker)}
          >
            {marker.city}
            <span className="fx3-map-chip-count">
              {marker.members.length > 0
                ? mapCountLabel(marker.members.length, capped && marker.isSchool && model.mode === 'school')
                : '学校'}
            </span>
          </button>
        ))}
        {model.unlocated.length > 0 && (
          <span className="fx3-map-unlocated">另有 {model.unlocated.length} 位未填写地区</span>
        )}
      </div>
      <p className="fx3-map-foot">地图只标到城市，不标任何人的具体位置。</p>
    </section>
  );
}
