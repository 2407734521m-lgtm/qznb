import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { logAppClick, type AppClickApp } from '../lib/appClicks';
import { SPRING_GENTLE } from '../lib/motion';
import LargeTitleBar from '../components/LargeTitleBar';
import DiscoverSwipeCard, {
  type DiscoverSwipeCardData,
  type DiscoverSwipeDecision,
} from '../components/DiscoverSwipeCard';
import StaggeredMenu, { StaggeredMenuToggle, type StaggeredMenuItem } from '../components/fx4/StaggeredMenu';
import LaserFlow from '../components/fx4/LaserFlow';
import CardStack from '../components/fx/CardStack';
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

type ViewMode = 'all' | 'saved' | 'recent';
type DecisionHistory = { id: string; addedToSaved: boolean };

export const discoverCards: DiscoverSwipeCardData[] = [
  {
    // 2026-12-31 用户定：时光胶囊移到发现页第一张（原第 14 张）。
    // 只动顺序：卡片内容、路由 /capsule、隐私口径（PR #779 已上生产）一行不动。
    id: 'capsule',
    to: '/capsule',
    category: '日常',
    title: '时光胶囊',
    description: '把想留到以后再看的内容，交给未来的自己。',
    photo: fatePhoto,
  },
  {
    id: 'anonymous-questions',
    to: '/questions',
    category: '社区',
    title: '匿名提问',
    description: '向成员匿名提问，也可以在自己的提问箱里回答。',
    photo: questionsPhoto,
  },
  {
    id: 'topics',
    to: '/topics',
    category: '社区',
    title: '话题广场',
    description: '从成员动态里的 #标签，发现大家最近在聊什么。',
    photo: questionsPhoto,
  },
  {
    // 工单 #55 第 9 批 487：问卷调查入口（与话题广场/命运笔记本同一份入口数据）。
    id: 'surveys',
    to: '/surveys',
    category: '社区',
    title: '问卷调查',
    description: '参与班级问卷与投票，每人每份限答一次，截止后公示结果。',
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
    id: 'liquid-glass',
    to: '/liquid-glass',
    category: '互动',
    title: '液态玻璃',
    description: '22 个 WebGL 液态玻璃组件，按钮、开关、菜单都能点着玩。',
    photo: hotPhoto,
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
    id: 'christmas-cards',
    to: 'https://cards.qianzhi.pw/',
    external: true,
    category: '创作',
    title: '圣诞贺卡',
    description: '选一张 3D 圣诞卡，写下祝福、配上音乐，选平安夜送达。',
    // 贺卡站自带的官方预览图（cards.qianzhi.pw 直出），不另存一份二进制图进本站。
    photo: 'https://cards.qianzhi.pw/social-preview.jpg',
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
    id: 'music-download',
    to: 'https://radio.qianzhi.pw/download.html',
    external: true,
    category: '音乐',
    title: '千栀音乐下载',
    description: '五平台搜歌标来源，试听、下载，还有加密音乐扫描转换。',
    photo: musicPhoto,
    app: 'musicdl',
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
    id: 'wishes',
    to: '/wishes',
    category: '日常',
    title: '心愿',
    description: '记录想完成的心愿，随时回来查看。',
    photo: fatePhoto,
  },
  {
    id: 'fate-notebook',
    to: '/fate-notebook',
    category: '日常',
    title: '命运笔记本',
    description: '抽一张幸运签，看看今天的小运气。',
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

type DiscoverCard = {
  to: string;
  external?: boolean;
  className: string;
  photo: string;
  eyebrow: string;
  title: string;
  description: string;
  action: string;
  // 单独软件入口卡才填：点一次记一次 entry_click（软件点击统计）。
  app?: AppClickApp;
};

const sections: {
  title: string;
  description: string;
  cards: DiscoverCard[];
}[] = [
  {
    title: '互动体验',
    description: '可以直接参与的轻量互动与创意体验。',
    cards: [
      {
        to: '/particle-flower',
        className: 'discover-card--bloom',
        photo: bloomPhoto,
        eyebrow: '互动体验',
        title: '指尖生花',
        description: '用手势画出一朵花，看看它如何回应你的动作。',
        action: '试试看',
      },
      {
        to: '/air-ink',
        className: 'discover-card--ink',
        photo: inkPhoto,
        eyebrow: '创作工具',
        title: '空中书写',
        description: '不需要触屏，在空中写下简单的笔画。',
        action: '开始创作',
      },
      {
        to: '/liquid-glass',
        className: 'discover-card--hot',
        photo: hotPhoto,
        eyebrow: '互动体验',
        title: '液态玻璃',
        description: '22 个 WebGL 液态玻璃组件，按钮、开关、菜单都能点着玩。',
        action: '打开看看',
      },
      {
        to: '/hot',
        className: 'discover-card--hot',
        photo: hotPhoto,
        eyebrow: '精选效果',
        title: '热门特效',
        description: '体验社区精选的网页互动效果。',
        action: '打开特效',
      },
    ],
  },
  {
    title: '创作空间',
    description: '制作作品，或进入独立的音乐空间。',
    cards: [
      {
        to: 'https://cards.qianzhi.pw/',
        external: true,
        className: 'discover-card--christmas',
        // 贺卡站自带的官方预览图（cards.qianzhi.pw 直出），不另存一份二进制图进本站。
        photo: 'https://cards.qianzhi.pw/social-preview.jpg',
        eyebrow: '节日创作',
        title: '圣诞贺卡',
        description: '选一张 3D 圣诞卡，写下祝福、配上音乐，选平安夜送达。',
        action: '写贺卡',
      },
      {
        to: 'https://qianzhi.pw/signature/',
        external: true,
        className: 'discover-card--signature',
        photo: signaturePhoto,
        eyebrow: '创作工具',
        title: '动态签名',
        description: '逐笔书写中英文名字，切换字体并导出视频。',
        action: '开始写名',
        app: 'signature',
      },
      {
        to: '/music',
        className: 'discover-card--music',
        photo: musicPhoto,
        eyebrow: '独立音乐空间',
        title: '音乐',
        description: '搜索曲目、发现音乐，创建自己的播放体验。',
        action: '进入音乐空间',
        app: 'music',
      },
      {
        to: 'https://radio.qianzhi.pw/download.html',
        external: true,
        className: 'discover-card--music',
        photo: musicPhoto,
        eyebrow: '五平台聚合',
        title: '千栀音乐下载',
        description: '五平台搜歌标来源，试听、下载，还有加密音乐扫描转换。',
        action: '打开音乐下载',
        app: 'musicdl',
      },
    ],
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
  const [mode, setMode] = useState<ViewMode>('all');
  const [query, setQuery] = useState('');
  const [savedIds, setSavedIds] = useState<string[]>(() => readStoredIds(SAVED_STORAGE_KEY));
  const [recentIds, setRecentIds] = useState<string[]>(() => readStoredIds(RECENT_STORAGE_KEY));
  const [index, setIndex] = useState(0);
  const [history, setHistory] = useState<DecisionHistory[]>([]);
  // fx4 250 StaggeredMenu：入口菜单开关，条目与打开逻辑全部复用下方既有数据与 openCard。
  const [menuOpen, setMenuOpen] = useState(false);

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

    const needle = query.trim().toLocaleLowerCase();
    if (needle) {
      result = result.filter(card =>
        (card.title + ' ' + card.description).toLocaleLowerCase().includes(needle),
      );
    }
    return result;
  }, [mode, query, savedIds, recentIds]);

  useEffect(() => {
    setIndex(0);
    setHistory([]);
  }, [mode, query]);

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

  // fx4 250：菜单条目就是上方 discoverCards（与卡片堆同一份入口数据），
  // 跟随搜索词过滤；点按按 id 回到原卡片走 openCard，导航与统计口径不变。
  const menuItems = useMemo<StaggeredMenuItem[]>(() => {
    const needle = query.trim().toLocaleLowerCase();
    return discoverCards
      .filter(card => !needle || (card.title + ' ' + card.description).toLocaleLowerCase().includes(needle))
      .map(card => ({
        id: card.id,
        title: card.title,
        category: card.category,
        description: card.description,
        to: card.to,
        external: card.external,
      }));
  }, [query]);

  function openMenuItem(item: StaggeredMenuItem) {
    const card = discoverCards.find(entry => entry.id === item.id);
    if (card) openCard(card);
    setMenuOpen(false);
  }

  function resetDeck() {
    setIndex(0);
    setHistory([]);
  }

  // A4：本页是静态卡片、无服务端数据，下拉刷新原来是 450ms 空操作（旧审计 S5）。
  // 去掉 PullToRefresh，不做假手势；内容与交互不动。
  return (
      <motion.main
        className="discover-page fx4-laser-hero kb1 kb1-explore"
        initial={reduceMotion ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: reduceMotion ? 0 : 0.3, ease: [0.22, 1, 0.36, 1] }}
      >
        {/* fx4 批次4 · 208 LaserFlow hero 背景激光流（一屏一处，离屏暂停）；
            324 标题斜切显字经 diaTitle 接入，时序在背景之后；250 菜单与入口逻辑零改动 */}
        <LaserFlow />
        <LargeTitleBar
          title="发现"
          subtitle="左右滑动，选择想体验的功能。"
          eyebrow="EXPLORE"
          eyebrowClassName="discover-eyebrow"
          headerClassName="discover-heading"
          diaTitle
        />

        <div className="discover-controls">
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
              <StaggeredMenuToggle
                open={menuOpen}
                controlsId="discover-staggered-menu"
                onToggle={() => setMenuOpen(value => !value)}
              />
            </div>
          </div>
        </div>

        <StaggeredMenu
          open={menuOpen}
          items={menuItems}
          panelId="discover-staggered-menu"
          onOpen={openMenuItem}
          onClose={() => setMenuOpen(false)}
        />

        <div className="discover-deck-heading">
          <span>{mode === 'saved' ? '我的收藏' : mode === 'recent' ? '最近浏览' : '左右滑动选择'}</span>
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
                ? '试试其他关键词，或清除搜索条件。'
                : '可以重新浏览，也可以继续向下浏览更多功能。'}
            </p>
            <button
              type="button"
              onClick={() => {
                if (visibleCards.length === 0) {
                  setQuery('');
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

        <Link to="/questions" className="discover-featured">
          <img src={questionsPhoto} alt="" aria-hidden="true" />
          <span className="discover-featured-shade" />
          <span className="discover-featured-copy">
            <span className="discover-featured-eyebrow">COMMUNITY · ANONYMOUS</span>
            <strong>匿名提问</strong>
            <span className="discover-featured-description">向成员匿名提问，也可以在自己的提问箱里回答。</span>
            <span className="discover-featured-action">进入提问箱 <span aria-hidden="true">↗</span></span>
          </span>
        </Link>

        {sections.map((section) => (
          <section className="discover-section" key={section.title} aria-label={section.title}>
            <header className="discover-section-heading">
              <div><h2>{section.title}</h2><p>{section.description}</p></div>
              <span className="discover-section-count">{String(section.cards.length).padStart(2, '0')}</span>
            </header>
            <CardStack
              label={section.title}
              items={section.cards.map((card) => {
                const content = (
                  <>
                    <img className="discover-photo" src={card.photo} alt="" loading="lazy" decoding="async" aria-hidden="true" />
                    <span className="discover-card-copy">
                      <span className="discover-card-eyebrow">{card.eyebrow}</span>
                      <strong>{card.title}</strong>
                      <span className="discover-card-description">{card.description}</span>
                      <span className="discover-card-action">{card.action}<span aria-hidden="true">↗</span></span>
                    </span>
                  </>
                );
                return {
                  key: card.to,
                  className: card.className,
                  content: card.external
                    ? <a href={card.to} target="_blank" rel="noopener noreferrer" draggable={false} className="discover-card-link" onClick={() => { if (card.app) logAppClick(card.app, 'entry_click', 'explore'); }}>{content}</a>
                    : <Link to={card.to} draggable={false} className="discover-card-link" onClick={() => { if (card.app) logAppClick(card.app, 'entry_click', 'explore'); }}>{content}</Link>,
                };
              })}
            />
          </section>
        ))}
      </motion.main>
  );
}
