import { useEffect, useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { logAppClick } from '../lib/appClicks';
import LargeTitleBar from '../components/LargeTitleBar';
import PullToRefresh from '../components/PullToRefresh';
import DiscoverSwipeCard, {
  type DiscoverSwipeCardData,
  type DiscoverSwipeDecision,
} from '../components/DiscoverSwipeCard';
import './Explore.css';
import bloomPhoto from '../assets/discover/card-bloom.jpg';
import fatePhoto from '../assets/discover/card-fate.jpg';
import hotPhoto from '../assets/discover/card-hot.jpg';
import inkPhoto from '../assets/discover/card-ink.jpg';
import lovePhoto from '../assets/discover/card-love.jpg';
import musicPhoto from '../assets/discover/card-music.jpg';
import questionsPhoto from '../assets/discover/card-questions.jpg';
import signaturePhoto from '../assets/discover/card-signature.jpg';

const SAVED_STORAGE_KEY = 'qz-discover-saved-v1';
const RECENT_STORAGE_KEY = 'qz-discover-recent-v1';

type CategoryFilter = '全部' | '互动' | '社区' | '创作' | '音乐' | '日常';
type ViewMode = 'all' | 'saved' | 'recent';
type DecisionHistory = { id: string; addedToSaved: boolean };

const categories: CategoryFilter[] = ['全部', '互动', '社区', '创作', '音乐', '日常'];

const discoverCards: DiscoverSwipeCardData[] = [
  {
    id: 'anonymous-questions',
    to: '/questions',
    category: '社区',
    title: '匿名提问',
    description: '向成员匿名提问，也可以在自己的提问箱里回答。',
    photo: questionsPhoto,
  },
  {
    id: 'particle-flower',
    to: '/particle-flower',
    category: '互动',
    title: '指尖生花',
    description: '用手势画出一朵花，看看它如何回应你的动作。',
    photo: bloomPhoto,
  },
  {
    id: 'air-ink',
    to: '/air-ink',
    category: '创作',
    title: '空中书写',
    description: '不需要触屏，在空中写下简单的笔画。',
    photo: inkPhoto,
  },
  {
    id: 'web-effects',
    to: '/hot',
    category: '互动',
    title: '网页特效',
    description: '打开站内互动效果，体验不同的视觉与动态表现。',
    photo: hotPhoto,
  },
  {
    id: 'signature',
    to: 'https://qianzhi.pw/signature/',
    external: true,
    category: '创作',
    title: '动态签名',
    description: '逐笔书写中英文名字，切换字体并导出视频。',
    photo: signaturePhoto,
    app: 'signature',
  },
  {
    id: 'music',
    to: '/music',
    category: '音乐',
    title: '音乐空间',
    description: '搜索曲目、发现音乐，创建自己的播放体验。',
    photo: musicPhoto,
    app: 'music',
  },
  {
    id: 'love-wall',
    to: '/love-wall',
    category: '社区',
    title: '表白墙',
    description: '浏览和发布留言，查看大家分享的内容。',
    photo: lovePhoto,
  },
  {
    id: 'song-wall',
    to: '/songs',
    category: '音乐',
    title: '歌声墙',
    description: '分享歌曲与声音，让喜欢的音乐被更多人听见。',
    photo: musicPhoto,
  },
  {
    id: 'capsule',
    to: '/capsule',
    category: '日常',
    title: '时光胶囊',
    description: '把想留到以后再看的内容，交给未来的自己。',
    photo: fatePhoto,
  },
  {
    id: 'wishes',
    to: '/wishes',
    category: '日常',
    title: '心愿',
    description: '记录想完成的心愿，随时回来查看。',
    photo: fatePhoto,
  },
  {
    id: 'events',
    to: '/events',
    category: '社区',
    title: '活动',
    description: '查看站内活动与相关安排。',
    photo: questionsPhoto,
  },
  {
    id: 'daily',
    to: '/daily',
    category: '日常',
    title: '日常',
    description: '记录日常动态，看看最近发生的事情。',
    photo: lovePhoto,
  },
  {
    id: 'calendar',
    to: '/calendar',
    category: '日常',
    title: '日历',
    description: '按日期浏览和整理重要记录。',
    photo: fatePhoto,
  },
  {
    id: 'greetings',
    to: '/greetings',
    category: '社区',
    title: '问候',
    description: '给成员送上一句问候，保持轻松的互动。',
    photo: bloomPhoto,
  },
];

function readStoredIds(key: string): string[] {
  try {
    const value = window.localStorage.getItem(key);
    const parsed: unknown = value ? JSON.parse(value) : [];
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string')
      : [];
  } catch {
    return [];
  }
}

function writeStoredIds(key: string, ids: string[]) {
  try {
    window.localStorage.setItem(key, JSON.stringify(ids));
  } catch {
    // 浏览器禁用本地存储时，当前页面内的状态仍然可用。
  }
}

export default function Explore() {
  const reduceMotion = useReducedMotion();
  const [category, setCategory] = useState<CategoryFilter>('全部');
  const [mode, setMode] = useState<ViewMode>('all');
  const [query, setQuery] = useState('');
  const [savedIds, setSavedIds] = useState<string[]>(() => readStoredIds(SAVED_STORAGE_KEY));
  const [recentIds, setRecentIds] = useState<string[]>(() => readStoredIds(RECENT_STORAGE_KEY));
  const [index, setIndex] = useState(0);
  const [history, setHistory] = useState<DecisionHistory[]>([]);

  const visibleCards = useMemo(() => {
    const cardsById = new Map(discoverCards.map(card => [card.id, card]));
    let result: DiscoverSwipeCardData[];
    if (mode === 'saved') {
      const saved = new Set(savedIds);
      result = discoverCards.filter(card => saved.has(card.id));
    } else if (mode === 'recent') {
      result = recentIds
        .map(id => cardsById.get(id))
        .filter((card): card is DiscoverSwipeCardData => card !== undefined);
    } else {
      result = discoverCards;
    }

    if (category !== '全部') result = result.filter(card => card.category === category);
    const needle = query.trim().toLocaleLowerCase();
    if (needle) {
      result = result.filter(card =>
        (card.title + ' ' + card.description + ' ' + card.category).toLocaleLowerCase().includes(needle),
      );
    }
    return result;
  }, [category, mode, query, savedIds, recentIds]);

  useEffect(() => {
    setIndex(0);
    setHistory([]);
  }, [category, mode, query]);

  const activeCard = visibleCards[index] ?? null;
  const nextCards = activeCard ? visibleCards.slice(index + 1, index + 3) : [];

  function decide(decision: DiscoverSwipeDecision) {
    if (!activeCard) return;
    const alreadySaved = savedIds.includes(activeCard.id);
    const addedToSaved = decision === 'save' && !alreadySaved;

    if (addedToSaved) {
      const nextSaved = [...savedIds, activeCard.id];
      setSavedIds(nextSaved);
      writeStoredIds(SAVED_STORAGE_KEY, nextSaved);
    }

    setHistory(previous => [...previous, { id: activeCard.id, addedToSaved }]);
    setIndex(previous => previous + 1);
  }

  function undoDecision() {
    const previous = history[history.length - 1];
    if (!previous) return;
    if (previous.addedToSaved) {
      const nextSaved = savedIds.filter(id => id !== previous.id);
      setSavedIds(nextSaved);
      writeStoredIds(SAVED_STORAGE_KEY, nextSaved);
    }
    setHistory(items => items.slice(0, -1));
    setIndex(value => Math.max(0, value - 1));
  }

  function openCard(card: DiscoverSwipeCardData) {
    // 最近浏览视图中的条目已经在记录里，重复打开不重排当前卡片堆。
    if (mode !== 'recent' || !recentIds.includes(card.id)) {
      const nextRecent = [card.id, ...recentIds.filter(id => id !== card.id)].slice(0, 20);
      setRecentIds(nextRecent);
      writeStoredIds(RECENT_STORAGE_KEY, nextRecent);
    }
    if (card.app) logAppClick(card.app, 'entry_click', 'explore');
  }

  function resetDeck() {
    setIndex(0);
    setHistory([]);
  }

  const handleRefresh = async () => {
    await new Promise(resolve => setTimeout(resolve, 450));
  };

  return (
    <PullToRefresh onRefresh={handleRefresh}>
      <motion.main
        className="discover-page"
        initial={reduceMotion ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: reduceMotion ? 0 : 0.3, ease: [0.22, 1, 0.36, 1] }}
      >
        <LargeTitleBar
          title="发现"
          subtitle="左右滑动，选择想体验的功能。"
          eyebrow="EXPLORE"
          eyebrowClassName="discover-eyebrow"
          headerClassName="discover-heading"
        />

        <div className="discover-controls">
          <div className="discover-categories" aria-label="功能分类">
            {categories.map(item => (
              <button
                key={item}
                type="button"
                className={'discover-filter-chip' + (category === item ? ' is-active' : '')}
                aria-pressed={category === item}
                onClick={() => setCategory(item)}
              >
                {item}
              </button>
            ))}
          </div>

          <div className="discover-tools-row">
            <label className="discover-search">
              <span aria-hidden="true">⌕</span>
              <input
                type="search"
                value={query}
                onChange={event => setQuery(event.target.value)}
                placeholder="搜索功能"
                aria-label="搜索发现页功能"
              />
            </label>
            <div className="discover-view-switch" aria-label="卡片范围">
              <button
                type="button"
                className={mode === 'saved' ? 'is-active' : ''}
                aria-pressed={mode === 'saved'}
                onClick={() => setMode(mode === 'saved' ? 'all' : 'saved')}
              >
                收藏 {savedIds.length > 0 ? savedIds.length : ''}
              </button>
              <button
                type="button"
                className={mode === 'recent' ? 'is-active' : ''}
                aria-pressed={mode === 'recent'}
                onClick={() => setMode(mode === 'recent' ? 'all' : 'recent')}
              >
                最近浏览
              </button>
            </div>
          </div>
        </div>

        <div className="discover-deck-heading">
          <span>{mode === 'saved' ? '我的收藏' : mode === 'recent' ? '最近浏览' : category === '全部' ? '全部功能' : category + '功能'}</span>
          <span>{visibleCards.length === 0 ? '0 / 0' : Math.min(index + 1, visibleCards.length) + ' / ' + visibleCards.length}</span>
        </div>

        {activeCard ? (
          <>
            <div className="discover-deck-stage" aria-label="左右滑动切换功能卡片">
              {nextCards.slice().reverse().map((card, reverseIndex) => {
                const depth = nextCards.length - reverseIndex;
                return (
                  <div
                    key={card.id}
                    className="discover-deck-card discover-deck-card--behind"
                    style={{
                      zIndex: 10 - depth,
                      transform: 'translateY(' + (depth * 11) + 'px) scale(' + (1 - depth * 0.035) + ')',
                    }}
                    aria-hidden="true"
                  >
                    <div className="discover-swipe-media">
                      <img src={card.photo} alt="" />
                      <span className="discover-swipe-category">{card.category}</span>
                    </div>
                    <div className="discover-swipe-copy">
                      <span className="discover-swipe-eyebrow">QIANZHI · EXPLORE</span>
                      <strong>{card.title}</strong>
                      <p>{card.description}</p>
                    </div>
                  </div>
                );
              })}

              <DiscoverSwipeCard
                key={activeCard.id}
                card={activeCard}
                position={index + 1}
                total={visibleCards.length}
                onDecision={decide}
                onOpen={openCard}
              />
            </div>

            <div className="discover-swipe-hint">
              <span>← 向左滑动跳过</span>
              <span>向右滑动收藏 →</span>
            </div>
          </>
        ) : (
          <div className="discover-deck-empty">
            <span className="discover-empty-mark">✓</span>
            <strong>{visibleCards.length === 0 ? '没有找到对应功能' : '这一组已经浏览完了'}</strong>
            <p>
              {visibleCards.length === 0
                ? '试试其他关键词或切换分类。'
                : '可以重新浏览，也可以切换分类继续探索。'}
            </p>
            <button
              type="button"
              onClick={() => {
                if (visibleCards.length === 0) {
                  setQuery('');
                  setCategory('全部');
                  setMode('all');
                  setIndex(0);
                  setHistory([]);
                } else {
                  resetDeck();
                }
              }}
            >
              {visibleCards.length === 0 ? '清除筛选' : '重新浏览'}
            </button>
          </div>
        )}

        <div className="discover-deck-actions">
          <button
            type="button"
            className="discover-action discover-action--undo"
            onClick={undoDecision}
            disabled={history.length === 0}
            aria-label="撤销上一次滑动"
          >
            <span aria-hidden="true">↶</span>
            <small>撤销</small>
          </button>
          <button
            type="button"
            className="discover-action discover-action--skip"
            onClick={() => decide('skip')}
            disabled={!activeCard}
            aria-label="跳过当前功能"
          >
            <span aria-hidden="true">×</span>
            <small>跳过</small>
          </button>
          <button
            type="button"
            className="discover-action discover-action--save"
            onClick={() => decide('save')}
            disabled={!activeCard}
            aria-label="收藏当前功能"
          >
            <span aria-hidden="true">♡</span>
            <small>收藏</small>
          </button>
        </div>
      </motion.main>
    </PullToRefresh>
  );
}
