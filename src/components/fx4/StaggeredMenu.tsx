import './fx4-staggered.css';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Link } from 'react-router-dom';
import { BurgerXIcon } from '../fx6/micro/FreeFxMicro';
import {
  groupMenuByCategory,
  menuGroupSequenceIndex,
  menuSequenceIndex,
  staggerDelayMs,
  staggerItemMotion,
} from './fx4MenuHelpers';

/**
 * StaggeredMenu 错落菜单（第四轮 250，探索页入口菜单）：
 * 点「全部入口」展开面板，分类组头与入口逐个错落弹入（位移 + 缩放 + 淡入），
 * 再点收起。条目全部来自页面已有入口数据（父组件传入），导航仍走原 Link / 外链，
 * 点按回调复用页面既有打开逻辑（最近浏览、点击统计），本组件不改导航行为。
 * 只动 transform / opacity；入场一轮播完即停，无持续动画；
 * prefers-reduced-motion 只减小位移、缩放与错落步长，不整卡静止。
 */

export interface StaggeredMenuItem {
  id: string;
  title: string;
  category: string;
  description: string;
  to: string;
  external?: boolean;
}

export function StaggeredMenuToggle({ open, onToggle, controlsId }: {
  open: boolean;
  onToggle: () => void;
  controlsId: string;
}) {
  return (
    <button
      type="button"
      className={`fx4-staggered-toggle${open ? ' is-open' : ''}`}
      aria-expanded={open}
      aria-controls={controlsId}
      onClick={onToggle}
    >
      全部入口
      <BurgerXIcon open={open} />
    </button>
  );
}

export default function StaggeredMenu({ open, items, onOpen, onClose, panelId }: {
  open: boolean;
  items: readonly StaggeredMenuItem[];
  /** 点按入口时回调（父组件复用既有打开逻辑：最近浏览、点击统计）。 */
  onOpen: (item: StaggeredMenuItem) => void;
  onClose: () => void;
  panelId: string;
}) {
  const reduce = useReducedMotion() ?? false;
  const groups = groupMenuByCategory(items);
  const groupSizes = groups.map(group => group.items.length);
  const itemMotion = staggerItemMotion(reduce);
  const ease = [0.22, 1, 0.36, 1] as const;

  const entrance = (sequence: number) => ({
    initial: { opacity: 0, y: itemMotion.y, scale: itemMotion.scale },
    animate: { opacity: 1, y: 0, scale: 1 },
    exit: { opacity: 0, y: reduce ? 2 : 5, scale: 0.99, transition: { duration: 0.14, ease } },
    transition: {
      duration: itemMotion.durationMs / 1000,
      delay: staggerDelayMs(sequence, reduce) / 1000,
      ease,
    },
  });

  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.nav
          id={panelId}
          className="fx4-staggered-panel"
          aria-label="全部功能入口"
          initial={{ opacity: 0, y: reduce ? -3 : -8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: reduce ? -2 : -6, transition: { duration: 0.16, ease } }}
          transition={{ duration: reduce ? 0.18 : 0.26, ease }}
          onKeyDown={event => {
            if (event.key === 'Escape') onClose();
          }}
        >
          {groups.length === 0 ? (
            <p className="fx4-staggered-empty">没有找到对应功能，试试其他关键词。</p>
          ) : groups.map((group, groupIndex) => (
            <div className="fx4-staggered-group" key={group.category}>
              <motion.h3
                className="fx4-staggered-group-head"
                {...entrance(menuGroupSequenceIndex(groupIndex, groupSizes))}
              >
                {group.category}
              </motion.h3>
              <ul className="fx4-staggered-list">
                {group.items.map((item, itemIndex) => {
                  const content = (
                    <>
                      <span className="fx4-staggered-dot" aria-hidden="true" />
                      <span className="fx4-staggered-copy">
                        <span className="fx4-staggered-title">{item.title}</span>
                        <span className="fx4-staggered-desc">{item.description}</span>
                      </span>
                      <span className="fx4-staggered-arrow" aria-hidden="true">↗</span>
                    </>
                  );
                  return (
                    <motion.li
                      key={item.id}
                      className="fx4-staggered-item"
                      {...entrance(menuSequenceIndex(groupIndex, itemIndex, groupSizes))}
                    >
                      {item.external ? (
                        <a
                          href={item.to}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="fx4-staggered-link"
                          onClick={() => onOpen(item)}
                        >
                          {content}
                        </a>
                      ) : (
                        <Link
                          to={item.to}
                          className="fx4-staggered-link"
                          onClick={() => onOpen(item)}
                        >
                          {content}
                        </Link>
                      )}
                    </motion.li>
                  );
                })}
              </ul>
            </div>
          ))}
        </motion.nav>
      )}
    </AnimatePresence>
  );
}
