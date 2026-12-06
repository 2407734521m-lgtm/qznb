import './fx4.css';
import type { CSSProperties, MouseEventHandler, ReactNode } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  folderEntranceDelayMs,
  folderFloatAmplitudePx,
  folderFloatDelayMs,
  folderFloatDurationMs,
  folderPressScale,
} from './fx4CardHelpers';
import { useFx4InView } from './useFx4InView';

/**
 * FolderFloat 浮动文件夹（第四轮 314）：相册卡升级为文件夹造型微动效——
 * 顶部标签页 + 背后错层纸面，入场浮动上浮、静置时内层缓慢浮动（离屏暂停）、点按微弹。
 * 只换卡片造型与动效：onClick 导航与封面/标题 children 由相册页原样传入，逻辑零改动。
 * 与发现页 60 文件夹展开效果的区别：60 是点开文件夹展开内容的交互，本效果是相册卡本身的
 * 文件夹造型 + 浮动，点按仍直接进相册详情，不做展开层。
 * 浮动只动 transform；减弱动效只收小幅度、放慢周期，不静止。
 */
export default function FolderFloat({
  index,
  onClick,
  children,
}: {
  index: number;
  onClick: MouseEventHandler<HTMLDivElement>;
  children: ReactNode;
}) {
  const reduce = useReducedMotion();
  const { ref, inView } = useFx4InView<HTMLDivElement>();
  const vars = {
    '--fx4-folder-amp': `${folderFloatAmplitudePx(Boolean(reduce))}px`,
    '--fx4-folder-duration': `${folderFloatDurationMs(index, Boolean(reduce))}ms`,
    '--fx4-folder-delay': `${folderFloatDelayMs(index)}ms`,
  } as CSSProperties;

  return (
    <motion.div
      ref={ref}
      className="af-acard fx4-folder"
      style={{ position: 'relative' }}
      initial={{ opacity: 0, y: reduce ? 6 : 22 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduce ? 0.28 : 0.45, delay: folderEntranceDelayMs(index) / 1000 }}
      whileTap={{ scale: folderPressScale(true, Boolean(reduce)) }}
      onClick={onClick}
    >
      <span className="fx4-folder-back" aria-hidden="true" />
      <span className="fx4-folder-tab" aria-hidden="true" />
      <div className="fx4-folder-body" style={vars} data-live={inView ? 'true' : 'false'}>
        {children}
      </div>
    </motion.div>
  );
}
