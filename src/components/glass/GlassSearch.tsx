import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode, RefObject } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { rankAndLimitSearch } from './helpers';
import './glass.css';

export type GlassSearchItem = {
  value: string;
  label: string;
  description?: string;
  icon?: ReactNode;
  keywords?: string[];
  disabled?: boolean;
};

export type GlassSearchLayer = {
  value: string;
  label: string;
  items?: GlassSearchItem[];
  /** 远程搜索（AbortSignal 取消上一轮），有它时该层走远程 + 本地合并。 */
  search?: (query: string, signal: AbortSignal) => Promise<GlassSearchItem[]>;
};

export type GlassSearchProps = {
  /** 受控 query（原库 defineModel<string>）。 */
  query: string;
  onQueryChange: (value: string) => void;
  label: string;
  placeholder?: string;
  /** 不传 items/layers 时退化为纯过滤输入框（无下拉），供 Friends 私信搜索、
      Chat 会话内搜索这类“输入即过滤、结果另有列表”的落点使用。 */
  items?: GlassSearchItem[];
  layers?: GlassSearchLayer[];
  defaultLayer?: string | null;
  /** 选中后执行，可异步；成功后才发 onSelect 并清空输入（原库 onAction 口径）。 */
  onAction?: (item: GlassSearchItem, layer: string | null) => unknown;
  onSelect?: (value: string) => void;
  onLayerChange?: (value: string | null) => void;
  empty?: string;
  limit?: number;
  autoFocus?: boolean;
  inputRef?: RefObject<HTMLInputElement | null>;
  className?: string;
  style?: React.CSSProperties;
};

function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

function ClearIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
      <path d="M7 7l10 10M17 7 7 17" />
    </svg>
  );
}

/**
 * GlassSearch（原库 GlassSearch.vue 的 React 版，CSS 玻璃皮）。
 * 本地评分走 helpers.rankAndLimitSearch（label 开头 5 / 单词开头 4 / 包含 3 /
 * keyword 2，空查询 1），远程层用 AbortController 取消上一轮。
 * 液滴分离（layersAfter 2s 才分离）、高度弹簧、placeholder 跑马灯不在本批——
 * 层切换用 chips 行，展开用 framer-motion 淡入；有查询输入时先关下拉再打开
 * 的 91ms melt 语义由 activeIndex 复位近似。tint 0.74 / blur 3.5 折成
 * .glass-piece--soft（blur 16px / 55%），与站内 token 冲突时取站内 token。
 */
export default function GlassSearch({
  query,
  onQueryChange,
  label,
  placeholder,
  items,
  layers,
  defaultLayer = null,
  onAction,
  onSelect,
  onLayerChange,
  empty = '没有找到匹配项',
  limit = 50,
  autoFocus,
  inputRef,
  className,
  style,
}: GlassSearchProps) {
  const hasDropdown = Boolean(items || (layers && layers.length > 0));
  const [layer, setLayer] = useState<string | null>(defaultLayer);
  const [focused, setFocused] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [remoteItems, setRemoteItems] = useState<GlassSearchItem[]>([]);
  const [loading, setLoading] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);

  const activeLayer = layers?.find(l => l.value === layer) ?? null;
  const localItems = useMemo(
    () => (activeLayer?.items ?? items ?? []),
    [activeLayer, items],
  );
  const rows = useMemo(
    () => rankAndLimitSearch([...localItems, ...remoteItems], query, limit),
    [localItems, remoteItems, query, limit],
  );
  const active = query !== '' || layer !== null;
  const open = hasDropdown && focused && active && (rows.length > 0 || loading || query !== '');

  useEffect(() => { setActiveIndex(0); }, [query, layer]);
  useEffect(() => {
    if (!activeLayer?.search || !active) { setRemoteItems([]); setLoading(false); return; }
    const controller = new AbortController();
    let alive = true;
    setLoading(true);
    void activeLayer.search(query, controller.signal)
      .then(found => { if (alive) setRemoteItems(found); })
      .catch(() => { /* 取消/失败都静默：本地结果继续显示 */ })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; controller.abort(); };
  }, [query, active, activeLayer]);

  function pickLayer(next: string | null) {
    setLayer(next);
    onLayerChange?.(next);
  }

  async function select(item: GlassSearchItem) {
    if (item.disabled) return;
    if (onAction) {
      try {
        await onAction(item, layer);
      } catch {
        return; // 失败时不发 select、不清空（原库口径）
      }
    }
    onSelect?.(item.value);
    onQueryChange('');
  }

  function onKeyDown(e: ReactKeyboardEvent<HTMLInputElement>) {
    if (!open) {
      if (e.key === 'Escape' && query) { e.preventDefault(); onQueryChange(''); }
      return;
    }
    if (e.key === 'ArrowDown') { e.preventDefault(); setActiveIndex(i => Math.min(rows.length - 1, i + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActiveIndex(i => Math.max(0, i - 1)); }
    else if (e.key === 'Enter') {
      const item = rows[activeIndex];
      if (item) { e.preventDefault(); void select(item); }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (query) onQueryChange('');
      else pickLayer(null);
    }
  }

  return (
    <div className={`glass-search${className ? ` ${className}` : ''}`} style={style}>
      {layers && layers.length > 1 && (
        <div role="group" aria-label="搜索范围" style={{ display: 'flex', gap: 6, marginBottom: 8, flexWrap: 'wrap' }}>
          <button
            type="button" aria-pressed={layer === null}
            onClick={() => pickLayer(null)}
            style={{ borderRadius: 999, border: '1px solid #e5e8ea', background: layer === null ? '#fff' : 'transparent', padding: '4px 10px', fontSize: 12.5, cursor: 'pointer' }}
          >全部</button>
          {layers.map(l => (
            <button
              key={l.value} type="button" aria-pressed={layer === l.value}
              onClick={() => pickLayer(layer === l.value ? null : l.value)}
              style={{ borderRadius: 999, border: '1px solid #e5e8ea', background: layer === l.value ? '#fff' : 'transparent', padding: '4px 10px', fontSize: 12.5, cursor: 'pointer' }}
            >{l.label}</button>
          ))}
        </div>
      )}
      <div className="glass-piece glass-piece--soft glass-search__box">
        <span className="glass-search__icon" aria-hidden="true"><SearchIcon /></span>
        <input
          ref={inputRef}
          value={query}
          onChange={e => onQueryChange(e.target.value)}
          onKeyDown={onKeyDown}
          onFocus={() => setFocused(true)}
          onBlur={() => window.setTimeout(() => setFocused(false), 120)}
          placeholder={placeholder}
          aria-label={label}
          aria-expanded={open}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
          autoFocus={autoFocus}
        />
        {query && (
          <button type="button" className="glass-search__clear" onClick={() => onQueryChange('')} aria-label="清空搜索">
            <ClearIcon />
          </button>
        )}
      </div>
      <AnimatePresence>
        {open && (
          <motion.div
            ref={listRef}
            className="glass-search__list"
            role="listbox"
            aria-label={`${label}结果`}
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          >
            {loading && <div className="glass-search__loading">正在搜索…</div>}
            {!loading && rows.length === 0 && <div className="glass-search__empty">{empty}</div>}
            {rows.map((item, i) => (
              <button
                key={`${item.value}-${i}`}
                type="button"
                role="option"
                aria-selected={i === activeIndex}
                disabled={item.disabled}
                className={`glass-search__item${i === activeIndex ? ' is-active' : ''}`}
                onMouseDown={e => e.preventDefault()}
                onClick={() => void select(item)}
                onMouseEnter={() => setActiveIndex(i)}
              >
                <span className="glass-search__item-label">{item.icon}{item.label}</span>
                {item.description ? <span className="glass-search__item-desc">{item.description}</span> : null}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
