import './fx2.css';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import { motion, useReducedMotion } from 'framer-motion';

/**
 * 文件夹展开（Folder）：改编自 React Bits Folder（MIT + Commons Clause，
 * 可用在产品里、不可转售组件本身），自研 CSS 重写，零新依赖。
 * 相册卡：卡顶文件夹页签 + 封面照片叠层，桌面 hover / 触屏按压时照片探出
 * （只动 transform/opacity），点按仍进相册详情。资料分节：页签头部 +
 * grid-template-rows 0fr→1fr 展开（见 MyProfile 的 fx2-folder-panel）。
 * prefers-reduced-motion 无探出动画、直接展开。许可口径见 THIRD_PARTY_NOTICES.md。
 */

/** 文件夹页签：卡顶/分节头部的标签形页签（分类名或分节标题）。 */
export function FolderTab({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={['fx2-folder-tab', className].filter(Boolean).join(' ')}>{children}</span>;
}

export interface AlbumFolderCardProps {
  title: string;
  /** 页签文案（相册分类）。 */
  category: string;
  /** 卡底元信息（如「班级日常 · 12 张」）。 */
  meta: string;
  /** 封面节点（调用方传入已签名的封面图或首字兜底，沿用原 Cover 逻辑）。 */
  cover: ReactNode;
  /** 入场错峰序号（沿用原列表 delay 规则）。 */
  index?: number;
  onOpen: () => void;
}

/**
 * 相册文件夹卡：保留瀑布流卡的 break-inside 与入场动画（af-acard 布局类由调用方环境提供），
 * 只升级视觉为文件夹：页签 + 照片叠层探出。点击/回车/空格进相册详情。
 */
export function AlbumFolderCard({ title, category, meta, cover, index = 0, onOpen }: AlbumFolderCardProps) {
  const reduce = useReducedMotion();

  function onKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onOpen();
    }
  }

  return (
    <motion.div
      className="af-acard fx2-folder"
      role="button"
      tabIndex={0}
      aria-label={`打开相册 ${title}`}
      initial={reduce ? {} : { opacity: 0, y: 22 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, delay: Math.min(index * 0.05, 0.4) }}
      onClick={onOpen}
      onKeyDown={onKeyDown}
    >
      <div className="fx2-folder-top">
        <FolderTab>{category}</FolderTab>
      </div>
      <div className="fx2-folder-photos">
        <span className="fx2-folder-sheet fx2-folder-sheet-b" aria-hidden="true" />
        <span className="fx2-folder-sheet fx2-folder-sheet-a" aria-hidden="true" />
        <div className="fx2-folder-photo af-cov">{cover}</div>
      </div>
      <div className="af-t fx2-folder-body">
        <h4>{title}</h4>
        <p>{meta}</p>
      </div>
    </motion.div>
  );
}

export default AlbumFolderCard;
