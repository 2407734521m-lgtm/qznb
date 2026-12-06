import './fx3-discover.css';
import { useReducedMotion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, FocusEvent, KeyboardEvent, MouseEvent, PointerEvent } from 'react';
import { Link } from 'react-router-dom';
import Photo from '../Photo';
import { ensureFxScrollPause } from '../fx/scrollPause';
import Popover from './Popover';
import {
  FOCUS_WALL_PAGE_SIZE,
  focusCardVisual,
  focusMotion,
  hasHiddenMembers,
  resolveFocusActivate,
  resolveFocusBlur,
  resolveFocusHover,
  shouldFocusOnFocusEvent,
  visibleMemberCount,
} from './fx3DiscoverHelpers';

/**
 * 成员聚焦墙（FocusCards，动效图鉴 150）：成员网格中聚焦一张卡时该卡放大突出、
 * 其余卡模糊变暗；点空白 / Esc / 离屏恢复整墙清晰。
 * 与资料预览气泡卡（167 Popover）协调方式：点按先聚焦、聚焦态再点才打开预览；
 * 桌面 hover 与键盘 Tab 已先聚焦，点击/回车直接打开。预览内容与「查看主页」导航不变。
 * 模糊只用 filter 且只在聚焦态短暂启用；只动 transform/opacity/filter，无 backdrop-blur。
 * 数据由调用方传入（复用既有 member_directory 响应），本组件不发请求。
 */

export interface FocusCardMember {
  id: string;
  name: string;
  username: string;
  avatarPath: string | null;
  /** 已签名的头像 URL（调用方批量签名后传入，避免逐卡请求） */
  avatarUrl?: string;
  personality: string | null;
  signature: string | null;
}

export default function FocusCards({ members }: { members: FocusCardMember[] }) {
  const reduceMotion = Boolean(useReducedMotion());
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [inView, setInView] = useState(false);
  const wallRef = useRef<HTMLDivElement>(null);
  // 记录当前指针按下的卡：点按引起的焦点不算「已聚焦」，否则第一下点击会误开预览。
  const pointerDownIdRef = useRef<string | null>(null);

  // 离屏暂停：墙离开视口时停掉光晕动画并清除聚焦，不留常驻模糊。
  useEffect(() => {
    ensureFxScrollPause();
    const element = wallRef.current;
    if (!element) return undefined;
    if (typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return undefined;
    }
    const observer = new IntersectionObserver(([entry]) => {
      const visible = Boolean(entry?.isIntersecting);
      setInView(visible);
      if (!visible) setFocusedId(null);
    }, { rootMargin: '80px 0px', threshold: 0 });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // 聚焦期间点墙外空白或按 Esc 恢复整墙；点预览浮层内部不算空白。
  useEffect(() => {
    if (!focusedId) return undefined;
    function onPointerDown(event: globalThis.PointerEvent) {
      const target = event.target as Element | null;
      if (!target) return;
      if (wallRef.current?.contains(target)) return;
      if (target.closest('.fx3-popover')) return;
      setFocusedId(null);
    }
    function onKey(event: globalThis.KeyboardEvent) {
      if (event.key === 'Escape') setFocusedId(null);
    }
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [focusedId]);

  if (members.length === 0) return null;

  const motion = focusMotion(reduceMotion);
  const visibleCount = visibleMemberCount(members.length, expanded);
  const visibleMembers = members.slice(0, visibleCount);
  const showMore = hasHiddenMembers(members.length, expanded) || expanded;

  // 捕获阶段拦截：未聚焦卡的第一下点击只聚焦，不让 Popover 打开；
  // 已聚焦卡放行（Popover 自行开关）。键盘激活（detail 0）已由 Tab 聚焦，直接放行。
  function handleActivateCapture(event: MouseEvent<HTMLDivElement>, id: string) {
    if (event.detail === 0) {
      setFocusedId(id);
      return;
    }
    const result = resolveFocusActivate(focusedId, id);
    setFocusedId(result.focusedId);
    if (!result.openPreview) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  function handlePointerEnter(event: PointerEvent<HTMLDivElement>, id: string) {
    setFocusedId(prev => resolveFocusHover(prev, id, event.pointerType));
  }

  function handleGridPointerLeave(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === 'mouse' || event.pointerType === 'pen') setFocusedId(null);
  }

  function handlePointerDownCapture(id: string) {
    pointerDownIdRef.current = id;
  }

  function handlePointerUpCapture() {
    pointerDownIdRef.current = null;
  }

  function handleFocusCapture(id: string) {
    if (shouldFocusOnFocusEvent(pointerDownIdRef.current, id)) setFocusedId(id);
  }

  function handleBlurCapture(event: FocusEvent<HTMLDivElement>, id: string) {
    const next = event.relatedTarget as Node | null;
    const staysInWall = Boolean(next && wallRef.current?.contains(next));
    setFocusedId(prev => resolveFocusBlur(prev, id, staysInWall));
  }

  // 点网格空白处（卡与卡之间的间隙）恢复整墙。
  function handleGridClick(event: MouseEvent<HTMLDivElement>) {
    const target = event.target as Element | null;
    if (target && !target.closest('[data-fc-card]')) setFocusedId(null);
  }

  function handleGridKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') setFocusedId(null);
  }

  function toggleExpanded() {
    if (expanded) {
      const focusedIndex = focusedId ? members.findIndex(member => member.id === focusedId) : -1;
      if (focusedIndex >= FOCUS_WALL_PAGE_SIZE) setFocusedId(null);
    }
    setExpanded(value => !value);
  }

  return (
    <div
      ref={wallRef}
      className={['fx3-fc-wall', !inView && 'is-offscreen'].filter(Boolean).join(' ')}
      role="group"
      aria-label="班级成员墙，点按一张卡聚焦，再点查看资料预览"
      style={{
        '--fc-scale': String(motion.scale),
        '--fc-blur': `${motion.blurPx}px`,
        '--fc-dim-opacity': String(motion.dimOpacity),
        '--fc-dim-scale': String(motion.dimScale),
        '--fc-duration': `${motion.durationMs}ms`,
      } as CSSProperties}
    >
      <div
        className="fx3-fc-grid"
        onClick={handleGridClick}
        onPointerLeave={handleGridPointerLeave}
        onKeyDown={handleGridKeyDown}
      >
        {visibleMembers.map(member => (
          <div
            key={member.id}
            data-fc-card=""
            data-state={focusCardVisual(focusedId, member.id)}
            className="fx3-fc-card"
            onClickCapture={event => handleActivateCapture(event, member.id)}
            onPointerDownCapture={() => handlePointerDownCapture(member.id)}
            onPointerUpCapture={handlePointerUpCapture}
            onPointerCancelCapture={handlePointerUpCapture}
            onPointerEnter={event => handlePointerEnter(event, member.id)}
            onFocusCapture={() => handleFocusCapture(member.id)}
            onBlurCapture={event => handleBlurCapture(event, member.id)}
          >
            <Popover
              triggerClassName="fx3-fc-trigger"
              triggerLabel={`查看${member.name}的资料预览`}
              label={`${member.name}的资料预览`}
              trigger={(
                <>
                  <Photo
                    id={member.id}
                    path={member.avatarPath}
                    name={member.name}
                    className="fx3-fc-photo"
                    {...(member.avatarPath ? { signedUrl: member.avatarUrl ?? '' } : {})}
                  />
                  <span className="fx3-fc-name">{member.name}</span>
                  <span className="fx3-fc-username">@{member.username}</span>
                </>
              )}
            >
              <div className="fx3-member-preview-head">
                {member.avatarUrl
                  ? <img className="fx3-member-preview-avatar" src={member.avatarUrl} alt="" loading="lazy" />
                  : <span className="fx3-member-preview-avatar fx3-member-preview-avatar-fallback">{(member.name || '成').slice(0, 1)}</span>}
                <div className="fx3-member-preview-names">
                  <span className="fx3-member-preview-name">{member.name}</span>
                  <span className="fx3-member-preview-username">@{member.username}</span>
                </div>
              </div>
              {member.personality && <span className="fx3-member-preview-personality">{member.personality}</span>}
              {member.signature && <p className="fx3-member-preview-signature">{member.signature}</p>}
              <Link className="fx3-member-preview-link" to={`/members/${member.id}`} aria-label={`查看${member.name}的主页`}>查看主页</Link>
            </Popover>
          </div>
        ))}
      </div>
      {showMore && (
        <button type="button" className="fx3-fc-more" onClick={toggleExpanded} aria-expanded={expanded}>
          {expanded ? '收起成员墙' : `展开全部 ${members.length} 位成员`}
        </button>
      )}
    </div>
  );
}
