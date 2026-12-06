import './fx4-gallery.css';
import { useState } from 'react';
import type { CSSProperties } from 'react';
import { useReducedMotion } from 'framer-motion';
import {
  branchIsActive,
  branchMainAction,
  branchStaggerDelayMs,
  branchSubRisePx,
  buildCategoryBranches,
  type CategoryCount,
} from './fx4GalleryHelpers';
import { useFx4InView } from './useFx4InView';

/**
 * BranchedMenu 分支菜单（fx4 批次3 · 313）：相册页分类筛选的分支呈现。
 * 主项一排分类：点「全部」直接筛选；点某分类主项在其下方展开分支子项
 * （错落弹入），选子项完成筛选。相册没有子分类数据，分支为「全部相册 /
 * 仅看该分类」二级结构，计数来自页面已有 rows，不编造分类。
 * 筛选口径零改动：子项值仍是 '全部' 或分类名本身，与原 chips 完全一致，
 * 只换菜单呈现与展开动画。子项弹入只动 transform/opacity，离屏暂停动画。
 */
export default function BranchedMenu({ categories, totalCount, activeFilter, onSelect }: {
  categories: CategoryCount[];
  totalCount: number;
  activeFilter: string;
  onSelect: (category: string) => void;
}) {
  const reduce = useReducedMotion() === true;
  const { ref, inView } = useFx4InView<HTMLDivElement>();
  const [openMain, setOpenMain] = useState<string | null>(null);
  const branches = buildCategoryBranches(categories, totalCount);
  const openBranch = branches.find(b => b.main === openMain) ?? null;

  const handleMain = (main: string) => {
    const action = branchMainAction(main, openMain);
    if (action === 'filter-all') {
      onSelect('全部');
      setOpenMain(null);
    } else if (action === 'open') {
      setOpenMain(main);
    } else {
      setOpenMain(null);
    }
  };

  const handleSub = (value: string) => {
    onSelect(value);
    setOpenMain(null);
  };

  return (
    <div ref={ref} className="fx4-branch" role="group" aria-label="相册分类">
      <div className="fx4-branch-mains">
        {branches.map(branch => {
          const active = branchIsActive(branch, activeFilter);
          const expanded = openMain === branch.main;
          return (
            <button
              key={branch.main}
              type="button"
              className={`fx4-branch-main${active ? ' on' : ''}`}
              aria-expanded={branch.subs.length > 0 ? expanded : undefined}
              aria-pressed={active}
              onClick={() => handleMain(branch.main)}
            >
              {branch.main}
              <span className="fx4-branch-count">{branch.count}</span>
              {branch.subs.length > 0 && <span className="fx4-branch-caret" aria-hidden="true">▾</span>}
            </button>
          );
        })}
      </div>
      {openBranch && openBranch.subs.length > 0 && (
        <div className="fx4-branch-panel" role="group" aria-label={`${openBranch.main}分类分支`}>
          {openBranch.subs.map((sub, index) => (
            <button
              key={`${sub.value}-${index}`}
              type="button"
              className={`fx4-branch-sub${activeFilter === sub.value ? ' on' : ''}`}
              data-live={inView ? 'true' : 'false'}
              aria-pressed={activeFilter === sub.value}
              style={{
                animationDelay: `${branchStaggerDelayMs(index, reduce)}ms`,
                '--fx4-branch-rise': `${branchSubRisePx(reduce)}px`,
              } as CSSProperties}
              onClick={() => handleSub(sub.value)}
            >
              <span>{sub.label}</span>
              <small>{sub.count} 个相册</small>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
