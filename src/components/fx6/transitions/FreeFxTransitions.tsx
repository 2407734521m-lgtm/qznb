import './fx6-transitions.css';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { CSSProperties, ReactNode } from 'react';
import Disclosure from '../../fx3/Disclosure';
import { disclosureChevronDeg } from '../../fx3/fx3ControlsHelpers';
import { DUR, SPRING_SNAPPY } from '../../../lib/motion';
import { useScrollLock } from '../../../lib/useScrollLock';

/**
 * 免费动效站 App 转场（第 4 批，fx6/transitions）。
 * 6 项全部按空间活样本自研，纯 CSS / framer-motion，只动 transform / opacity；
 * 原站 appanimations.com 已失效，本批不含任何指向原站的链接、按钮或下载指引。
 *
 * 逐项审计结论（2026-12-13，基底 origin/main e875d2b4）：
 * - 已落地：① page-stack 页面层叠滑动（App.tsx 原来只是 mode="wait" 淡入 + y12/scale 0.992，
 *   新旧页不重叠、旧页不退后缩小）；② modal-pop 弹窗弹簧弹出（MorphingDialog 是 layoutId
 *   共享元素变形，必须配触发卡片，不是通用弹簧弹窗；GuestNicknameDialog 等多个弹窗此前
 *   完全没有出现动画）；③ accordion 手风琴展开（Disclosure 只是高度动画容器，
 *   AccordionGallery 是画廊专用横向条，全站没有通用手风琴列表组件，也没有 FAQ）。
 * - 跳过：④ bottom-sheet——OptionSheet（vaul Drawer）已有弹簧升起、拖动关闭、抓手、
 *   背后页面缩 0.92 的完整底部抽屉，等价；⑤ island-expand——灵动岛展开已存在，
 *   展开卡上限 248 与药丸均衡器 5 根是硬约束，不动岛文件；⑥ shake-error——
 *   styles-form-ux.css 的 float-field-shake（420ms）已是输错密码时整格摇头，等价。
 * 新转场复用全站动效 tokens（src/lib/motion.ts），不自造时长与缓动。
 */

// ---------- ① page-stack：新页盖上来，旧页退后缩小 ----------

/** 新页入场：从下方 56px 盖上来，同时从 0.97 放大到 1。 */
export const pageStackCoverInitial = { opacity: 0, y: 56, scale: 0.97 };
/** 新页入场终态。 */
export const pageStackCoverAnimate = { opacity: 1, y: 0, scale: 1 };
/** 旧页退场：原地缩小到 0.94 并淡出（退后），不位移。 */
export const pageStackRecedeExit = { opacity: 0, scale: 0.94 };
/** 全屏页（粒子花等）保持纯淡入淡出，不缩放位移。 */
export const pageStackFadeInitial = { opacity: 0 };
export const pageStackFadeAnimate = { opacity: 1 };
export const pageStackFadeExit = { opacity: 0 };
/** 减弱动效时旧页直接消失，不播退场。 */
export const pageStackReducedExit = { opacity: 1 };

/** 路由转场时长：沿用全站 base（0.28s）+ 0.06s，DESIGN §6 页面 200–320ms 区间内。 */
export const pageStackDuration = DUR.base + 0.06;

// ---------- ② modal-pop：带回弹的弹窗出现方式 ----------

/** 减弱动效时只淡入，不缩放位移。 */
export function springModalInitial(reduce: boolean): { opacity: number; y?: number; scale?: number } {
  return reduce ? { opacity: 0 } : { opacity: 0, y: 14, scale: 0.94 };
}

/** 减弱动效时只淡出，不缩放位移。 */
export function springModalExit(reduce: boolean): { opacity: number; y?: number; scale?: number } {
  return reduce ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.96 };
}

export interface SpringModalProps {
  open: boolean;
  onClose: () => void;
  /** 无障碍标签；给了 labelledBy 就优先用 labelledBy（指向面板内标题 id）。 */
  label?: string;
  labelledBy?: string;
  /** 面板额外类名。 */
  className?: string;
  /** 面板行内样式（调用方保留原有外观时传）。 */
  panelStyle?: CSSProperties;
  /** 蒙层行内样式（调用方保留原有底色/模糊时传）。 */
  overlayStyle?: CSSProperties;
  children: ReactNode;
}

/**
 * 通用弹簧弹窗：蒙层淡入 + 面板从 0.94 / 下 14px 带回弹弹出（SPRING_SNAPPY，
 * 全站 tokens，轻微过冲后快速落稳）；Esc / 点蒙层关闭；打开锁滚动（引用计数，
 * 与 OptionSheet 共用 useScrollLock）；role=dialog + aria-modal。
 * 与 MorphingDialog 的区别：不需要触发卡片与共享 layoutId，任何内容都能直接弹。
 */
export function SpringModal({
  open,
  onClose,
  label,
  labelledBy,
  className,
  panelStyle,
  overlayStyle,
  children,
}: SpringModalProps) {
  const reduce = useReducedMotion() === true;
  useScrollLock(open);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') onClose(); }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (typeof document === 'undefined') return null;
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="fx6-spring-overlay"
          style={overlayStyle}
          data-reduced={reduce ? 'true' : 'false'}
          onClick={onClose}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduce ? 0.08 : 0.18 }}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={labelledBy ? undefined : label}
            aria-labelledby={labelledBy}
            className={['fx6-spring-panel', className].filter(Boolean).join(' ')}
            style={panelStyle}
            onClick={e => e.stopPropagation()}
            initial={springModalInitial(reduce)}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={springModalExit(reduce)}
            transition={reduce ? { duration: 0.12 } : SPRING_SNAPPY}
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

// ---------- ③ accordion：通用手风琴展开（FAQ 常用） ----------

export interface FreeFxAccordionItem {
  id: string;
  /** 行标题。 */
  title: string;
  /** 展开后内容。 */
  body: ReactNode;
}

export interface FreeFxAccordionProps {
  items: FreeFxAccordionItem[];
  /** 区域无障碍标签。 */
  label: string;
  /** 默认展开的行 id（不传则全收起）。 */
  defaultOpenId?: string | null;
  /** true 为多行可同时展开；默认单开（FAQ 常用形态），开新行自动收起旧行。 */
  allowMultiple?: boolean;
  className?: string;
}

/** 纯函数：手风琴开关切换后的展开 id 列表（单开替换、多开增删），供单测与组件共用。 */
export function toggleAccordionIds(
  openIds: readonly string[],
  id: string,
  allowMultiple: boolean,
): string[] {
  const isOpen = openIds.includes(id);
  if (allowMultiple) return isOpen ? openIds.filter(x => x !== id) : [...openIds, id];
  return isOpen ? [] : [id];
}

/**
 * 通用手风琴列表：行标题按钮 + 高度动画展开收起。
 * 高度动画复用 fx3/Disclosure（132，height: 0 ↔ auto），不另写一份；
 * 箭头旋转复用 disclosureChevronDeg；每行带 aria-expanded 与 aria-controls，
 * 面板带 role=region 与 aria-labelledby；减弱动效时 Disclosure 时长归零、
 * 箭头不转场（见 fx6-transitions.css）。
 */
export function FreeFxAccordion({
  items,
  label,
  defaultOpenId = null,
  allowMultiple = false,
  className,
}: FreeFxAccordionProps) {
  const reduce = useReducedMotion() === true;
  const [openIds, setOpenIds] = useState<string[]>(() => (defaultOpenId ? [defaultOpenId] : []));

  if (items.length === 0) return null;

  return (
    <div
      className={['fx6-accordion', className].filter(Boolean).join(' ')}
      role="region"
      aria-label={label}
      data-reduced={reduce ? 'true' : 'false'}
    >
      {items.map(item => {
        const isOpen = openIds.includes(item.id);
        const btnId = `fx6-acc-btn-${item.id}`;
        const panelId = `fx6-acc-panel-${item.id}`;
        return (
          <div key={item.id} className="fx6-acc-row">
            <button
              type="button"
              id={btnId}
              className="fx6-acc-head"
              aria-expanded={isOpen}
              aria-controls={panelId}
              onClick={() => setOpenIds(prev => toggleAccordionIds(prev, item.id, allowMultiple))}
            >
              <span className="fx6-acc-title">{item.title}</span>
              <svg
                className="fx6-acc-chevron"
                style={{ transform: `rotate(${disclosureChevronDeg(isOpen)}deg)` }}
                width="16"
                height="16"
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
              >
                <path d="M6 3.5 10.5 8 6 12.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            <Disclosure open={isOpen}>
              <div id={panelId} role="region" aria-labelledby={btnId} className="fx6-acc-body">
                {item.body}
              </div>
            </Disclosure>
          </div>
        );
      })}
    </div>
  );
}
