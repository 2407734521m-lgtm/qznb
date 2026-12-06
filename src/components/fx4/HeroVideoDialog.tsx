import './fx4-hero-video.css';
import { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import MorphingDialog from '../fx3/MorphingDialog';
import { useFx4InView } from './useFx4InView';
import {
  HERO_VIDEO_ASPECT_RATIO,
  heroCoverMotion,
  heroVideoLabels,
  shouldShowVideoEntry,
} from './fx4RevealHelpers';

/**
 * HeroVideoDialog 视频弹窗（第四轮 258）：成员页「自我介绍视频」入口升级为 Hero 弹窗——
 * 点视频封面，封面卡经 fx3 MorphingDialog（130）的 layoutId 变形展开成弹窗，
 * 弹窗内嵌原有 <video controls playsInline> 播放，关闭时原路收回封面。
 * 视频 URL 仍由页面 member_video + useSignedUrl 传入，本组件零数据逻辑；
 * 无视频时页面不渲染本组件（入口行为与改造前一致）。
 * 须位于页面既有 LayoutGroup 内（Member 已有 fx3-member-morph 组，layoutId 互不冲突）。
 * 130 头像变形与 270 翻卡不在本组件内，不受影响。
 */
export default function HeroVideoDialog({
  videoUrl,
  memberName,
}: {
  videoUrl: string;
  memberName: string;
}) {
  const reduce = useReducedMotion() ?? false;
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const wasOpen = useRef(false);
  // 播放徽章呼吸脉冲离屏暂停（中成本一屏一处：只有封面在屏内才跑持续动画）。
  const { ref: inViewRef, inView } = useFx4InView<HTMLDivElement>();

  // 关闭后焦点回封面触发按钮（与 130 头像变形同一口径）。
  useEffect(() => {
    if (open) { wasOpen.current = true; return; }
    if (wasOpen.current) {
      wasOpen.current = false;
      triggerRef.current?.focus({ preventScroll: true });
    }
  }, [open]);

  if (!shouldShowVideoEntry(videoUrl)) return null;

  const labels = heroVideoLabels(memberName);
  const cover = heroCoverMotion(reduce);

  return (
    <>
      <div ref={inViewRef}>
      {open ? (
        <div
          className="fx4-hero-placeholder"
          style={{ aspectRatio: HERO_VIDEO_ASPECT_RATIO }}
          aria-hidden="true"
        />
      ) : (
        <motion.button
          ref={triggerRef}
          type="button"
          layoutId="fx4-hero-video"
          className="fx4-hero-trigger"
          style={{ aspectRatio: HERO_VIDEO_ASPECT_RATIO, borderRadius: 16 }}
          onClick={() => setOpen(true)}
          aria-label={labels.trigger}
          aria-haspopup="dialog"
          whileHover={{ scale: cover.hoverScale }}
          whileTap={{ scale: cover.pressScale }}
          transition={{ duration: cover.durationS, ease: [0.22, 1, 0.36, 1] }}
        >
          <video
            className="fx4-hero-cover-video"
            src={videoUrl}
            muted
            playsInline
            preload="metadata"
            tabIndex={-1}
            aria-hidden="true"
          />
          <span className="fx4-hero-cover-shade" aria-hidden="true">
            <motion.span
              className="fx4-hero-play-badge"
              animate={inView ? { scale: [1, cover.badgePulseScale, 1] } : { scale: 1 }}
              transition={inView
                ? { duration: reduce ? 2.6 : 2, repeat: Infinity, ease: 'easeInOut' }
                : { duration: 0.2 }}
            >
              <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true">
                <path d="M8 5.5v13l11-6.5z" />
              </svg>
            </motion.span>
            <span className="fx4-hero-cover-hint">{labels.coverHint}</span>
          </span>
        </motion.button>
      )}
      </div>
      <MorphingDialog
        open={open}
        onClose={() => setOpen(false)}
        layoutId="fx4-hero-video"
        label={labels.dialog}
      >
        <div className="fx4-hero-body">
          <h2 className="fx4-hero-title">{labels.dialog}</h2>
          {/* 播放逻辑与改造前一致：原生 controls + playsInline；打开即播（用户点按触发），关闭卸载即停。 */}
          <video
            key={videoUrl}
            className="fx4-hero-video"
            src={videoUrl}
            controls
            playsInline
            autoPlay
            style={{ aspectRatio: HERO_VIDEO_ASPECT_RATIO }}
          />
        </div>
      </MorphingDialog>
    </>
  );
}
