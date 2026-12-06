import './fx4-vanish.css';
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, FormEvent } from 'react';
import { useReducedMotion } from 'framer-motion';
import { useFx4InView } from './useFx4InView';
import {
  VANISH_PLACEHOLDERS,
  nextPlaceholderIndex,
  placeholderFadeMs,
  placeholderHoldMs,
  splitVanishChars,
  vanishCharDelayMs,
  vanishMotion,
  vanishTotalMs,
} from './fx4DialHelpers';

/**
 * VanishSearchInput 消散搜索输入（第四轮 358 PlaceholdersAndVanishInput）：
 * 提示语多条轮换淡入淡出；开始输入时旧提示语逐字消散；提交后输入文字
 * 逐字上飘消散，消散结束才把关键词交给调用方（搜索逻辑与防抖零改动，
 * 本组件只负责呈现层，提交时机与原「回车搜索」一致）。
 *
 * - 动画只动 transform/opacity/filter；离屏暂停提示语轮换。
 * - 减动效只收小上飘/模糊、压缩错峰，轮换与消散照常。
 * - 已提交关键词以小签形式留在输入框下方，可一键清除（站内组件，无原生弹窗）。
 */
export default function VanishSearchInput({ query, onSearch, placeholders = VANISH_PLACEHOLDERS, label = '搜索动态' }: {
  /** 已提交的搜索词（外部来源如全局搜索跳转时同步进输入框） */
  query: string;
  /** 提交/清除搜索：消散动画结束后调用 */
  onSearch: (nextQuery: string) => void;
  placeholders?: readonly string[];
  label?: string;
}) {
  const reduce = Boolean(useReducedMotion());
  const motion = vanishMotion(reduce);
  const fadeMs = placeholderFadeMs(reduce);
  const { ref: wrapRef, inView } = useFx4InView<HTMLDivElement>({ rootMargin: '40px' });

  const [draft, setDraft] = useState(query);
  const [focused, setFocused] = useState(false);
  const [phIndex, setPhIndex] = useState(0);
  const [phLeaving, setPhLeaving] = useState(false);
  const [dissolvingText, setDissolvingText] = useState<string | null>(null);
  const [vanishingText, setVanishingText] = useState<string | null>(null);
  const vanishTimerRef = useRef(0);
  const dissolveTimerRef = useRef(0);
  // 本组件自己提交的关键词：prop 回流时不要再同步回输入框（提交后输入框已清空）。
  const selfCommitRef = useRef<string | null>(null);
  const prevQueryRef = useRef(query);

  // 外部搜索词变化（全局搜索跳转、列表横幅清除）同步进输入框。
  useEffect(() => {
    if (query === prevQueryRef.current) return;
    prevQueryRef.current = query;
    if (selfCommitRef.current === query) {
      selfCommitRef.current = null;
      return;
    }
    selfCommitRef.current = null;
    setDraft(query);
  }, [query]);

  const draftEmpty = draft.length === 0;
  const vanishing = vanishingText !== null;
  const rotating = draftEmpty && inView && !vanishing && placeholders.length > 1;

  // 提示语轮换：停留 → 淡出 → 换下一条。离屏/有输入时暂停。
  useEffect(() => {
    if (!rotating) return undefined;
    let fadeTimer = 0;
    const holdTimer = window.setTimeout(() => {
      setPhLeaving(true);
      fadeTimer = window.setTimeout(() => {
        setPhIndex(index => nextPlaceholderIndex(index, placeholders.length));
        setPhLeaving(false);
      }, fadeMs);
    }, placeholderHoldMs(reduce));
    return () => {
      window.clearTimeout(holdTimer);
      window.clearTimeout(fadeTimer);
    };
  }, [rotating, phIndex, placeholders.length, fadeMs, reduce]);

  // 开始输入：当前提示语逐字消散后卸载。
  const wasEmptyRef = useRef(true);
  useEffect(() => {
    const wasEmpty = wasEmptyRef.current;
    wasEmptyRef.current = draftEmpty;
    if (wasEmpty && !draftEmpty && !vanishing) {
      const text = placeholders[phIndex] ?? '';
      setDissolvingText(text);
      window.clearTimeout(dissolveTimerRef.current);
      dissolveTimerRef.current = window.setTimeout(() => setDissolvingText(null), vanishTotalMs(text, reduce));
    }
    if (draftEmpty) setDissolvingText(null);
  }, [draftEmpty, phIndex, placeholders, reduce, vanishing]);

  useEffect(() => () => {
    window.clearTimeout(vanishTimerRef.current);
    window.clearTimeout(dissolveTimerRef.current);
  }, []);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (vanishing) return;
    const nextQuery = draft.trim();
    if (!nextQuery) return;
    const text = draft;
    setVanishingText(text);
    window.clearTimeout(vanishTimerRef.current);
    vanishTimerRef.current = window.setTimeout(() => {
      setVanishingText(null);
      setDraft('');
      selfCommitRef.current = nextQuery;
      onSearch(nextQuery);
    }, vanishTotalMs(text, reduce));
  }

  function handleClear() {
    selfCommitRef.current = '';
    setDraft('');
    onSearch('');
  }

  const vars = {
    '--fx4-vn-char-ms': `${motion.charMs}ms`,
    '--fx4-vn-rise': `${motion.risePx}px`,
    '--fx4-vn-blur': `${motion.blurPx}px`,
    '--fx4-vn-fade-ms': `${fadeMs}ms`,
  } as CSSProperties;

  const placeholderText = dissolvingText ?? placeholders[phIndex] ?? '';
  const showPlaceholder = draftEmpty || dissolvingText !== null;

  return (
    <div ref={wrapRef} className="fx4-vn" style={vars}>
      <form
        className={`fx4-vn-box${focused ? ' is-focused' : ''}${vanishing ? ' is-vanishing' : ''}`}
        onSubmit={handleSubmit}
        role="search"
      >
        <span className="fx4-vn-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
            <circle cx="11" cy="11" r="6.5" />
            <path d="m16 16 4.5 4.5" />
          </svg>
        </span>
        <span className="fx4-vn-field">
          {showPlaceholder && (
            <span
              key={dissolvingText !== null ? 'dissolving' : `ph-${phIndex}`}
              className={`fx4-vn-ph${phLeaving ? ' is-leaving' : ''}${dissolvingText !== null ? ' is-dissolving' : ''}`}
              aria-hidden="true"
            >
              {splitVanishChars(placeholderText).map((char, index) => (
                <span
                  key={index}
                  className="fx4-vn-ph-char"
                  style={{ animationDelay: `${dissolvingText !== null ? vanishCharDelayMs(index, placeholderText.length, reduce) : index * 16}ms` }}
                >
                  {char === ' ' ? ' ' : char}
                </span>
              ))}
            </span>
          )}
          {vanishing && (
            <span className="fx4-vn-vanish" aria-hidden="true">
              {splitVanishChars(vanishingText).map((char, index) => (
                <span
                  key={index}
                  className="fx4-vn-vanish-char"
                  style={{ animationDelay: `${vanishCharDelayMs(index, vanishingText.length, reduce)}ms` }}
                >
                  {char === ' ' ? ' ' : char}
                </span>
              ))}
            </span>
          )}
          <input
            className="fx4-vn-input"
            type="text"
            inputMode="search"
            enterKeyHint="search"
            autoComplete="off"
            aria-label={label}
            value={draft}
            readOnly={vanishing}
            onChange={event => setDraft(event.target.value)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
          />
        </span>
        <button type="submit" className="fx4-vn-submit" disabled={vanishing || !draft.trim()}>
          搜索
        </button>
      </form>
      {query.trim() && (
        <div className="fx4-vn-chip" aria-live="polite">
          <span className="fx4-vn-chip-text">正在搜索：{query}</span>
          <button type="button" className="fx4-vn-chip-clear" onClick={handleClear} aria-label="清除搜索">
            ×
          </button>
        </div>
      )}
    </div>
  );
}
