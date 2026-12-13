import { haptic } from '../lib/haptics';
import { isInApp } from '../lib/installedApp';
import { BatteryIslandActivity } from './QianzhiIslandBatteryActivity';
import DgIslandFusion from './dg/DgIslandFusion';
import DgDampedDial from './dg/DgDampedDial';
import { smallMusicCoverUrl } from '../lib/musicCover';
import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Island,
  collapseDragProgress,
  createCollapseDragChannel,
  dragVelocityX,
  dragVelocityY,
  resolveCollapseRelease,
  useIslandActions,
  useIslandActivity,
  useIslandCallBanner,
  useIslandCycleState,
  useIslandPerfTier,
  useIslandPresentation,
  useIslandReducedMotion,
  type DragSample,
} from '../lib/island';
import QianzhiIslandTaskDrawer from './QianzhiIslandTaskDrawer';
import { formatIslandUnreadBadge, shouldShowIslandUnreadBadge } from './islandMention';
import {
  MUSIC_CARD_STAGGER,
  PLAY_ICON_DOWN_SCALE,
  PLAY_ICON_ENTER_MS,
  PLAY_ICON_EXIT_MS,
  TRACK_SLIDE_ENTER_MS,
  TRACK_SLIDE_EXIT_MS,
  TRACK_SLIDE_PILL_ENTER_MS,
  TRACK_SLIDE_PILL_EXIT_MS,
  TRACK_SLIDE_PX,
  musicCardStaggerStyle,
  type MusicCardStaggerGroup,
} from './musicCardMotion';

type MusicCommand = 'toggle' | 'previous' | 'next' | 'seek' | 'volume' | 'mute';

interface MusicTrack {
  title: string;
  artist: string;
  coverUrl: string | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  canPrevious: boolean;
  canNext: boolean;
  canToggle: boolean;
  /** Player volume 0–1, or null when the connected music station does not report it. */
  volume: number | null;
  isMuted: boolean;
  /** The lyric line sounding right now, or null when the station reports none. */
  lyricLine: string | null;
}

interface MusicIslandState {
  track: MusicTrack | null;
  connected: boolean;
  /** The queue ran out and the pill is in its grace window, showing the small "已播完" state. */
  queueEnded: boolean;
  /** Rewinds and replays the finished song from the "已播完" state. */
  replayQueue: () => void;
  sendCommand: (command: MusicCommand, value?: number) => void;
  openMusic: () => void;
  /** Opens the fullscreen player overlay (from the expanded island). */
  openFullscreenPlayer: () => void;
  seekDraft: number | null;
  setSeekDraft: (value: number) => void;
  commitSeekDraft: () => void;
  cancelSeekDraft: () => void;
  collapse: () => void;
  isExpanded: () => boolean;
  activityIds: readonly string[];
}

const MusicIslandContext = createContext<MusicIslandState | null>(null);

const useMusicIslandState = (): MusicIslandState => {
  const state = useContext(MusicIslandContext);
  if (!state) throw new Error('Music island content must be rendered inside MusicIslandView.');
  return state;
};

const formatTime = (value: number): string => {
  const seconds = Math.max(0, Math.floor(Number.isFinite(value) ? value : 0));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

const MusicIcon = ({ name, size = 17 }: { name: 'play' | 'pause' | 'previous' | 'next' | 'close' | 'collapse' | 'volume' | 'mute' | 'open' | 'back10' | 'forward10'; size?: number }) => {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true as const,
  };
  // Ten-second skip, same circular-arrow-plus-10 mark as the fullscreen player.
  if (name === 'back10' || name === 'forward10') {
    return (
      <svg {...common} viewBox="0 0 64 64" strokeWidth={3.4}>
        {name === 'back10'
          ? <path d="M17 19A22 22 0 1 1 10 36M8 9v13h13" />
          : <path d="M47 19a22 22 0 1 0 7 17M56 9v13H43" />}
        <text x="32" y="37" textAnchor="middle" dominantBaseline="middle" fill="currentColor" stroke="none" fontSize="16" fontWeight="750">10</text>
      </svg>
    );
  }
  if (name === 'play') return <svg {...common}><path d="M8 5v14l11-7z" fill="currentColor" stroke="none" /></svg>;
  if (name === 'pause') return <svg {...common}><path d="M8 5v14M16 5v14" /></svg>;
  if (name === 'previous') return <svg {...common}><path d="M6 5v14M19 5l-11 7 11 7z" /></svg>;
  if (name === 'next') return <svg {...common}><path d="M18 5v14M5 5l11 7-11 7z" /></svg>;
  if (name === 'close') return <svg {...common}><path d="m6 6 12 12M18 6 6 18" /></svg>;
  if (name === 'collapse') return <svg {...common}><path d="m6 9 6 6 6-6" /></svg>;
  if (name === 'volume') return <svg {...common}><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4z" fill="currentColor" stroke="none" /><path d="M15.5 9.2c1.4 1.7 1.4 3.9 0 5.6M18 6.8c2.3 2.7 2.3 7.7 0 10.4" /></svg>;
  if (name === 'mute') return <svg {...common}><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4z" fill="currentColor" stroke="none" /><path d="m16 9.5 5 5M21 9.5l-5 5" /></svg>;
  return <svg {...common}><path d="M14 4h6v6M20 4l-9.5 9.5M18.5 13.5V19a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6.5a1 1 0 0 1 1-1H10.5" /></svg>;
};

const AlbumArt = ({ size, expanded = false }: { size: number; expanded?: boolean }) => {
  const { track } = useMusicIslandState();
  if (!track) return null;
  const artClass = [
    'qz-island-art',
    expanded && 'qz-island-art-expanded',
    track.isPlaying && 'is-playing',
  ].filter(Boolean).join(' ');
  if (track.coverUrl) {
    // The island only ever shows the art at 22–52px: ask for a small variant
    // so opening the card never pays to decode the full-size image.
    return <img className={artClass} src={smallMusicCoverUrl(track.coverUrl) ?? track.coverUrl} alt="" width={size} height={size} decoding="async" />;
  }
  return (
    <span className={artClass + ' qz-island-art-fallback'} aria-hidden="true">
      ♫
    </span>
  );
};

/**
 * Enter/exit props for one expanded-card stagger group (batch 3, C版时序）.
 * Enter runs as a CSS cascade alongside the shape spring; exit runs the
 * same groups back out faster through framer's exit propagation, so the
 * leaving layer overlaps the incoming one. Reduced motion and P3 skip
 * the cascade; the layer's own presence still carries the card.
 */
const useMusicCardStagger = () => {
  const { tier } = useIslandPerfTier();
  const reduceMotion = useIslandReducedMotion();
  const enter = (group: MusicCardStaggerGroup, subIndex = 0) => {
    const style = reduceMotion ? undefined : musicCardStaggerStyle(group, tier, subIndex);
    return { className: style ? ' qz-stagger' : '', style };
  };
  const exit = (group: MusicCardStaggerGroup) => {
    if (reduceMotion || tier === 'p3') return { opacity: 0, transition: { duration: 0 } };
    const step = MUSIC_CARD_STAGGER[group];
    return {
      opacity: 0,
      y: -4,
      transition: {
        delay: step.exitDelayMs / 1000,
        duration: (step.exitDurationMs + 90) / 1000,
        ease: [0.22, 1, 0.36, 1] as const,
      },
    };
  };
  return { enter, exit };
};

export const MusicCompactContent = () => {
  const { track, queueEnded } = useMusicIslandState();
  const reduceMotion = useIslandReducedMotion();
  if (!track) return null;
  if (queueEnded) {
    // Grace window after the queue ran out: a smaller, quieter pill that says
    // the music finished instead of looking like a song paused mid-way.
    return (
      <span className="qz-island-compact is-paused is-ended">
        <AlbumArt size={18} />
        <span className="qz-island-compact-title qz-island-track-label">已播完</span>
      </span>
    );
  }
  // Track change micro-slide (C版微时刻）: the old cover/title slip 5px
  // out, the new ones slip in — the pill never flashes empty between songs.
  const identity = `${track.title}|${track.artist}|${track.coverUrl ?? ''}`;
  return (
    <span className={'qz-island-compact' + (track.isPlaying ? '' : ' is-paused')}>
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span
          key={identity}
          className="qz-island-compact-swap"
          initial={reduceMotion ? false : { opacity: 0, x: TRACK_SLIDE_PX }}
          animate={{ opacity: 1, x: 0 }}
          exit={reduceMotion
            ? { opacity: 0, transition: { duration: 0 } }
            : { opacity: 0, x: -TRACK_SLIDE_PX, transition: { duration: TRACK_SLIDE_PILL_EXIT_MS / 1000, ease: [0.22, 1, 0.36, 1] } }}
          transition={reduceMotion
            ? { duration: 0 }
            : { duration: TRACK_SLIDE_PILL_ENTER_MS / 1000, ease: [0.22, 1, 0.36, 1] }}
        >
          <AlbumArt size={22} />
          <span className="qz-island-compact-title">{track.title}</span>
        </motion.span>
      </AnimatePresence>
    </span>
  );
};

/** The live equalizer: five bars, mirroring the four measured bands like the
    fullscreen player (bar 5 reuses lowMid). In the expanded card it renders
    larger (a real visualizer in the middle column); in the compact pill it
    stays small. */
export const MusicSpectrumContent = ({ size = 'compact' }: { size?: 'compact' | 'expanded' }) => {
  const { track } = useMusicIslandState();
  if (!track) return null;
  return (
    <span className={'qz-island-wave' + (size === 'expanded' ? ' qz-island-wave-expanded' : '') + (track.isPlaying ? ' is-playing' : '')} aria-label={track.isPlaying ? '音乐正在播放' : '音乐已暂停'}>
      <i /><i /><i /><i /><i />
    </span>
  );
};

const MusicExpandedMeta = () => {
  const { track, queueEnded } = useMusicIslandState();
  const { enter, exit } = useMusicCardStagger();
  if (!track) return null;
  const titleEnter = enter('title');
  return (
    <motion.span className={'qz-island-expanded-meta' + titleEnter.className} style={titleEnter.style} exit={exit('title')}>
      <strong className="qz-island-track-label" key={track.title}>{track.title}</strong>
      <span className="qz-island-track-label" key={track.artist}>{track.artist || '未知歌手'}</span>
      <small>{queueEnded ? '已播完 · 点播放重播' : track.isPlaying ? '正在播放' : '已暂停'}</small>
    </motion.span>
  );
};

/** Header row: round cover with the title and artist right after it, like the player card. */
const MusicExpandedHead = () => {
  const { track } = useMusicIslandState();
  const { enter, exit } = useMusicCardStagger();
  const reduceMotion = useIslandReducedMotion();
  const identity = track ? `${track.title}|${track.coverUrl ?? ''}` : 'none';
  const coverEnter = enter('cover');
  return (
    <span className="qz-island-expanded-head">
      {/* Cover micro-slide on track change (C版微时刻）: old art slips 5px
          out over 100ms, new art slips in over 190ms; until the new
          metadata lands the old cover stays, so the card never flashes. */}
      <motion.span className={'qz-island-expanded-art-slot' + coverEnter.className} style={coverEnter.style} exit={exit('cover')}>
        <AnimatePresence initial={false} mode="popLayout">
          <motion.span
            key={identity}
            className="qz-island-expanded-art-wrap"
            initial={reduceMotion ? false : { opacity: 0, x: TRACK_SLIDE_PX }}
            animate={{ opacity: 1, x: 0 }}
            exit={reduceMotion
              ? { opacity: 0, transition: { duration: 0 } }
              : { opacity: 0, x: -TRACK_SLIDE_PX, transition: { duration: TRACK_SLIDE_EXIT_MS / 1000, ease: [0.22, 1, 0.36, 1] } }}
            transition={reduceMotion
              ? { duration: 0 }
              : { duration: TRACK_SLIDE_ENTER_MS / 1000, ease: [0.22, 1, 0.36, 1] }}
          >
            <AlbumArt size={52} expanded />
          </motion.span>
        </AnimatePresence>
      </motion.span>
      <MusicExpandedMeta />
    </span>
  );
};

const MusicExpandedClose = () => {
  const { collapse } = useMusicIslandState();
  return (
    <button type="button" className="qz-island-close" aria-label="收起灵动岛" onClick={collapse}>
      <MusicIcon name="close" size={15} />
    </button>
  );
};

/** Header trailing: the fullscreen player is entered from here, never by tapping the pill. */
const MusicExpandedTrailing = () => {
  const { openFullscreenPlayer } = useMusicIslandState();
  return (
    <span className="qz-island-expanded-trailing">
      <button type="button" className="qz-island-close" onClick={openFullscreenPlayer} aria-label="打开音乐空间">
        <MusicIcon name="open" size={15} />
      </button>
      <MusicExpandedClose />
    </span>
  );
};

const MusicExpandedControls = () => {
  const { track, connected, queueEnded, replayQueue, openMusic, sendCommand, seekDraft, setSeekDraft, commitSeekDraft, cancelSeekDraft } = useMusicIslandState();
  const { params: perfParams } = useIslandPerfTier();
  const { enter, exit } = useMusicCardStagger();
  const reduceMotion = useIslandReducedMotion();
  const [smoothTime, setSmoothTime] = useState(track ? track.currentTime : 0);
  const [volumeDraft, setVolumeDraft] = useState<number | null>(null);
  // Volume rests collapsed (batch 3, GPT版）: only the icon and the level
  // show until the icon is tapped; the slider then unfolds in place.
  const [volumeExpanded, setVolumeExpanded] = useState(false);
  // 2D canvas 不可用时回退到原来的 range 滑杆（DgDampedDial 调 onUnsupported）。
  const [dialUnsupported, setDialUnsupported] = useState(false);
  const anchorRef = useRef({ time: track ? track.currentTime : 0, at: Date.now() });
  // 桥每 700ms 才推一次整秒进度；本地适度补帧，让进度条保持连贯，
  // 同时避免过密的 React 更新给移动端灵动岛增加额外负担。拖动时以手指为准，不补。
  useEffect(() => {
    anchorRef.current = { time: track ? track.currentTime : 0, at: Date.now() };
    setSmoothTime(track ? track.currentTime : 0);
  }, [track ? track.currentTime : 0, track ? track.title : '']);
  useEffect(() => {
    if (!track || !track.isPlaying || seekDraft !== null || track.duration <= 0) return;
    const timer = window.setInterval(() => {
      const elapsed = (Date.now() - anchorRef.current.at) / 1000;
      setSmoothTime(Math.min(track.duration, anchorRef.current.time + elapsed));
    }, perfParams.progressIntervalMs);
    return () => window.clearInterval(timer);
  }, [track ? track.isPlaying : false, seekDraft, track ? track.duration : 0, perfParams.progressIntervalMs]);
  // 音量回声最多 700ms 才到：拖动时先按手指的位置显示并实时发给播放器，
  // 回声追上手指的位置后再回到桥推回来的值，避免滑块在两次回声之间来回跳。
  useEffect(() => {
    if (volumeDraft === null || !track || track.volume === null) return;
    if (Math.abs(track.volume - volumeDraft) < 0.005) setVolumeDraft(null);
  }, [track ? track.volume : null, track ? track.title : '', volumeDraft]);
  // No track: the expanded card shows the empty state instead of the player
  // controls. Only the button inside it opens the music space.
  if (shouldShowMusicEmptyState(track)) {
    return (
      <div className="qz-island-expanded-empty">
        <p>还没放歌</p>
        <button
          type="button"
          onClick={openMusic}
        >
          去音乐空间选歌
        </button>
      </div>
    );
  }
  const duration = Math.max(1, track.duration);
  const shownTime = seekDraft ?? smoothTime;
  const progress = Math.min(track.duration || 0, shownTime);
  const progressPercent = track.duration > 0 ? Math.min(100, Math.max(0, (progress / track.duration) * 100)) : 0;
  const shownVolume = volumeDraft ?? track.volume;
  const volumePercent = shownVolume === null ? 0 : Math.round(shownVolume * 100);
  // Ten-second skip, same as the fullscreen player: clamp, move the local
  // clock at once, and send the seek across the bridge.
  const seekBy = (seconds: number) => {
    if (!connected || track.duration <= 0) return;
    const next = Math.min(track.duration, Math.max(0, shownTime + seconds));
    anchorRef.current = { time: next, at: Date.now() };
    setSmoothTime(next);
    sendCommand('seek', next);
  };
  const onVolumeChange = (value: number) => {
    const next = Math.max(0, Math.min(100, value)) / 100;
    setVolumeDraft(next);
    sendCommand('volume', next);
  };
  const commitVolumeDraft = () => setVolumeDraft(null);
  const cancelVolumeDraft = () => setVolumeDraft(null);
  const progressEnter = enter('progress');
  const lyricEnter = enter('lyric');
  const volumeEnter = enter('controls', 5);
  return (
    <div className="qz-island-expanded-bottom">
      {/* One lyric line, the last stagger group: it follows the song and
          stays out of the way entirely when the station reports none. */}
      {track.lyricLine ? (
        <motion.p className={'qz-island-lyric' + lyricEnter.className} style={lyricEnter.style} exit={exit('lyric')}>
          <AnimatePresence initial={false} mode="wait">
            <motion.span
              key={track.lyricLine}
              className="qz-island-lyric-line"
              initial={reduceMotion ? false : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduceMotion ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, y: -4, transition: { duration: 0.09, ease: [0.22, 1, 0.36, 1] } }}
              transition={reduceMotion ? { duration: 0 } : { duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            >
              {track.lyricLine}
            </motion.span>
          </AnimatePresence>
        </motion.p>
      ) : null}
      <motion.div
        className={'qz-island-progress' + (seekDraft !== null ? ' is-seeking' : '') + progressEnter.className}
        style={progressEnter.style}
        exit={exit('progress')}
      >
        <span>{formatTime(shownTime)}</span>
        <input
          type="range"
          min={0}
          max={duration}
          step={1}
          value={progress}
          style={{ '--qz-music-progress': progressPercent + '%' } as CSSProperties}
          onChange={event => setSeekDraft(Number(event.target.value))}
          onPointerUp={commitSeekDraft}
          onPointerCancel={cancelSeekDraft}
          onKeyUp={commitSeekDraft}
          onBlur={commitSeekDraft}
          aria-label="歌曲播放进度"
          disabled={!connected || track.duration <= 0}
        />
        <span>{formatTime(track.duration)}</span>
      </motion.div>
      {/* Five keys, ranked (batch 3): previous/play/next carry the card;
          the ten-second skips step back to small secondary keys. */}
      <motion.div className="qz-island-controls" exit={exit('controls')}>
        <button type="button" className={'qz-ctl-secondary' + enter('controls', 0).className} style={enter('controls', 0).style} onClick={() => seekBy(-10)} disabled={!connected || track.duration <= 0} aria-label="后退 10 秒">
          <MusicIcon name="back10" size={24} />
        </button>
        <button type="button" className={'qz-ctl-primary' + enter('controls', 1).className} style={enter('controls', 1).style} onClick={() => sendCommand('previous')} disabled={!connected || !track.canPrevious} aria-label="上一首">
          <MusicIcon name="previous" size={24} />
        </button>
        {queueEnded ? (
          <button type="button" className={'qz-island-play' + enter('controls', 2).className} style={enter('controls', 2).style} onClick={replayQueue} disabled={!connected} aria-label="重播这首歌">
            <MusicIcon name="play" size={28} />
          </button>
        ) : (
          <button type="button" className={'qz-island-play' + enter('controls', 2).className} style={enter('controls', 2).style} onClick={() => sendCommand('toggle')} disabled={!connected || !track.canToggle} aria-label={track.isPlaying ? '暂停音乐' : '继续播放音乐'}>
            {/* Play/pause morph (C版微时刻）: the old glyph shrinks out,
                the new one grows in — about 150ms end to end. */}
            <AnimatePresence initial={false} mode="popLayout">
              <motion.span
                key={track.isPlaying ? 'pause' : 'play'}
                className="qz-island-play-icon"
                initial={reduceMotion ? false : { opacity: 0, scale: PLAY_ICON_DOWN_SCALE }}
                animate={{ opacity: 1, scale: 1 }}
                exit={reduceMotion ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, scale: PLAY_ICON_DOWN_SCALE, transition: { duration: PLAY_ICON_EXIT_MS / 1000, ease: [0.22, 1, 0.36, 1] } }}
                transition={reduceMotion ? { duration: 0 } : { duration: PLAY_ICON_ENTER_MS / 1000, ease: [0.22, 1, 0.36, 1] }}
              >
                <MusicIcon name={track.isPlaying ? 'pause' : 'play'} size={28} />
              </motion.span>
            </AnimatePresence>
          </button>
        )}
        <button type="button" className={'qz-ctl-primary' + enter('controls', 3).className} style={enter('controls', 3).style} onClick={() => sendCommand('next')} disabled={!connected || !track.canNext} aria-label="下一首">
          <MusicIcon name="next" size={24} />
        </button>
        <button type="button" className={'qz-ctl-secondary' + enter('controls', 4).className} style={enter('controls', 4).style} onClick={() => seekBy(10)} disabled={!connected || track.duration <= 0} aria-label="前进 10 秒">
          <MusicIcon name="forward10" size={24} />
        </button>
      </motion.div>
      {/* Volume rests collapsed (GPT版）: icon + level only. Tapping the
          icon unfolds the slider; while unfolded the icon mutes, and the
          chevron folds it away again. */}
      <motion.div className={'qz-island-volume' + (volumeExpanded ? ' is-expanded' : '') + volumeEnter.className} style={volumeEnter.style} exit={exit('controls')}>
        <button
          type="button"
          onClick={volumeIconAction(volumeExpanded) === 'mute' ? () => sendCommand('mute', track.isMuted ? 0 : 1) : () => setVolumeExpanded(true)}
          disabled={!connected || track.volume === null}
          aria-label={volumeExpanded ? (track.isMuted ? '取消静音' : '静音') : '展开音量调节'}
          aria-expanded={volumeExpanded}
        >
          <MusicIcon name={track.isMuted || track.volume === 0 ? 'mute' : 'volume'} size={17} />
        </button>
        <span className="qz-island-volume-slider">
          {dialUnsupported ? (
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={volumePercent}
              style={{ '--qz-music-volume': volumePercent + '%' } as CSSProperties}
              onChange={event => onVolumeChange(Number(event.target.value))}
              onPointerUp={commitVolumeDraft}
              onPointerCancel={cancelVolumeDraft}
              onKeyUp={commitVolumeDraft}
              onBlur={commitVolumeDraft}
              aria-label="音量"
              disabled={!connected || track.volume === null}
              tabIndex={volumeExpanded ? 0 : -1}
            />
          ) : (
            <DgDampedDial
              value={shownVolume}
              disabled={!connected || track.volume === null}
              onChange={value => onVolumeChange(value * 100)}
              onCommit={commitVolumeDraft}
              reduceMotion={reduceMotion}
              ariaLabel="音量"
              tabIndex={volumeExpanded ? 0 : -1}
              onUnsupported={() => setDialUnsupported(true)}
            />
          )}
        </span>
        <span className="qz-island-volume-level">{track.volume === null ? '音量 --' : volumePercent + '%'}</span>
        {volumeExpanded ? (
          <button
            type="button"
            className="qz-island-volume-collapse"
            onClick={() => setVolumeExpanded(false)}
            aria-label="收起音量调节"
          >
            <MusicIcon name="collapse" size={14} />
          </button>
        ) : null}
      </motion.div>
    </div>
  );
};

/**
 * What the volume icon does (batch 3, GPT版）: while the slider rests
 * collapsed the icon unfolds it; once unfolded the same icon mutes.
 */
export const volumeIconAction = (expanded: boolean): 'expand' | 'mute' => (expanded ? 'mute' : 'expand');

/** True when a new live activity has appeared since the island was docked. */
export const hasNewIslandActivity = (
  previous: readonly string[],
  current: readonly string[],
): boolean => current.some(id => !previous.includes(id));

type IslandDockSource = 'island' | 'peek';

type IslandDockGesture = {
  pointerId: number;
  source: IslandDockSource;
  startX: number;
  startY: number;
  /** Recent pointer samples for flick velocity (px/s) at release. */
  samples: DragSample[];
  /** The touch began on a slider or another no-swipe control: it owns the drag. */
  startedOnControl: boolean;
  /** The touch began inside scrollable content that is scrolled down: it owns vertical drags. */
  startedOnScrollable: boolean;
  /** The up-swipe collapse drag is following the finger. */
  dragActive: boolean;
};

/** Prefer the peek handle; otherwise accept any real interactive target inside the island host. */
export const resolveIslandGestureSource = (
  isPeek: boolean,
  isInsideIslandHost: boolean,
): IslandDockSource | null => isPeek ? 'peek' : isInsideIslandHost ? 'island' : null;

/** True when the island host should be mounted at all: only while something is live. With nothing live, mount nothing — not the engine's empty capsule, and no music recall edge. */
export const shouldShowIslandHost = (
  activityIds: readonly string[],
): boolean => activityIds.length > 0;

/** The expanded card shows the empty state exactly when no track is live. */
export function shouldShowMusicEmptyState(track: MusicTrack | null): track is null {
  return track === null;
}

/**
 * True when a trackless music activity should be ended. Such an activity only
 * exists to show the empty expanded card: once the island leaves the expanded
 * view, end it so nothing shows instead of an empty capsule.
 */
export function shouldEndTracklessMusicActivity(
  hasTrack: boolean,
  isExpanded: boolean,
  activityIds: readonly string[],
): boolean {
  return !hasTrack && !isExpanded && activityIds.includes('music-playback');
}

/** A fresh touch on the visible island cancels a delayed dock from the previous swipe. */
export const shouldCancelPendingIslandDock = (source: IslandDockSource): boolean => source === 'island';

export const resolveIslandDockGesture = (
  source: IslandDockSource,
  deltaX: number,
  deltaY: number,
  alertActive = false,
): 'dock' | 'restore' | 'dismiss' | null => {
  // A tap on the exposed glass edge is a restore action too. Relying only on
  // click can fail in embedded Android WebViews after pointer gestures.
  if (source === 'peek' && Math.abs(deltaX) <= 12 && Math.abs(deltaY) <= 12) return 'restore';
  const mostlyVertical = Math.abs(deltaX) <= Math.max(16, Math.abs(deltaY) * 0.8);
  if (!mostlyVertical) return null;
  // While a heads-up is showing, the same swipe closes just that alert instead of hiding the island.
  if (source === 'island' && deltaY <= -38) return alertActive ? 'dismiss' : 'dock';
  if (source === 'peek' && deltaY >= 24) return 'restore';
  return null;
};

/** Which way a horizontal swipe on the pill moves through the running activities. */
export type IslandSwipeDirection = 'next' | 'previous';

/**
 * A deliberate horizontal swipe on the pill (C版： 42px, or a flick at
 * 500px/s once it has travelled 18px), clearly sideways so a tap, a vertical
 * dock swipe and a diagonal drag never count. Left goes to the next activity,
 * right goes back to the previous one; with two activities either way just swaps them.
 */
export const resolveIslandSwipeGesture = (
  deltaX: number,
  deltaY: number,
  velocityX = 0,
): IslandSwipeDirection | null => {
  if (Math.abs(deltaX) <= Math.abs(deltaY) * 1.5) return null;
  if (Math.abs(deltaX) >= 42) return deltaX < 0 ? 'next' : 'previous';
  if (Math.abs(deltaX) >= 18 && Math.abs(velocityX) >= 500) return velocityX < 0 ? 'next' : 'previous';
  return null;
};

function NavigationActivityIndicator({ docked, fullscreenSuppressed }: { docked: boolean; fullscreenSuppressed: boolean }) {
  const activity = useIslandActivity('qz-route-navigation');
  const reduceMotion = useIslandReducedMotion();
  const success = activity?.label.startsWith('已打开') ?? false;

  return (
    <AnimatePresence initial={false}>
      {activity && !docked && !fullscreenSuppressed && (
        <motion.span
          key="qz-route-navigation-indicator"
          className="qz-island-navigation-indicator"
          data-state={success ? 'success' : 'loading'}
          role="status"
          aria-label={success ? '页面已打开' : '页面正在打开'}
          initial={reduceMotion ? false : { opacity: 0, scale: .68, x: -5 }}
          animate={{ opacity: 1, scale: 1, x: 0 }}
          exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: .78, x: 4 }}
          transition={reduceMotion
            ? { duration: 0 }
            : { type: 'spring', stiffness: 520, damping: 30, mass: .48 }}
        >
          <i className="qz-island-navigation-dot" aria-hidden="true" />
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="m5 12.5 4.4 4.4L19 7.3" />
          </svg>
        </motion.span>
      )}
    </AnimatePresence>
  );
}

/**
 * A reminder that came due during a call rides over the island as this thin
 * banner for a few seconds instead of expanding over the call. Tapping it
 * opens the reminder; the call underneath is never interrupted.
 */
function CallReminderBanner({ docked, fullscreenSuppressed }: { docked: boolean; fullscreenSuppressed: boolean }) {
  const banner = useIslandCallBanner();
  const islandActions = useIslandActions();
  const reduceMotion = useIslandReducedMotion();
  return (
    <AnimatePresence initial={false}>
      {banner && !docked && !fullscreenSuppressed && (
        <motion.button
          key={banner.activityId + ':' + banner.shownAt}
          type="button"
          className="qz-island-call-banner"
          role="status"
          aria-label={banner.label + '，点按查看'}
          initial={reduceMotion ? false : { opacity: 0, y: -10, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -8, scale: 0.98 }}
          transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 420, damping: 32, mass: 0.7 }}
          onClick={() => islandActions.pressCallBanner()}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 16.5v-5a6 6 0 1 1 12 0v5l1.6 2.5H4.4L6 16.5Z" />
            <path d="M10 20a2.2 2.2 0 0 0 4 0" />
          </svg>
          <span>{banner.label}</span>
          <span className="qz-island-call-banner-open" aria-hidden="true">查看 ›</span>
        </motion.button>
      )}
    </AnimatePresence>
  );
}

/**
 * Rotation dots under the pill (batch 2): one per shown activity, the
 * current one widened and bright. Purely indicative — swiping moves them.
 */
function IslandActivityDots({ cycle, docked, fullscreenSuppressed, expanded }: { cycle: ReturnType<typeof useIslandCycleState>; docked: boolean; fullscreenSuppressed: boolean; expanded: boolean }) {
  if (!cycle || docked || fullscreenSuppressed || expanded) return null;
  return (
    <div className="qz-island-dots" aria-hidden="true">
      {cycle.ids.map(id => (
        <span key={id} className={'qz-island-dot' + (id === cycle.currentId ? ' is-current' : '')} />
      ))}
    </div>
  );
}

/**
 * Unread badge on the pill (batch 4): App broadcasts the combined unread
 * count (messages + notifications); the badge rides the pill's top-right
 * corner, tracking the pill width through its morphs. Visual only — taps
 * still belong to the pill underneath.
 */
function IslandUnreadBadge({ count, visible, hostRef }: { count: number; visible: boolean; hostRef: RefObject<HTMLDivElement | null> }) {
  const [offsetX, setOffsetX] = useState<number | null>(null);
  const text = formatIslandUnreadBadge(count);

  useEffect(() => {
    if (!visible) return;
    const host = hostRef.current;
    if (!host) return;
    let frame = 0;
    let lastOffset: number | null = null;
    // The pill's hit button tracks the idle geometry, not the morphed
    // shape, so measure the SVG pill path itself: its box is the visual
    // pill through every spring frame.
    const measure = () => {
      frame = requestAnimationFrame(measure);
      if (document.visibilityState !== 'visible') return;
      const pillPath = host.querySelector<SVGPathElement>('svg > path');
      if (!pillPath) return;
      const rect = pillPath.getBoundingClientRect();
      if (rect.width <= 0) return;
      // In the two-activity minimal presentation the detached bubble sits
      // right of the sensor; anchor to whichever visual edge is rightmost
      // so the badge never hides behind the sensor housing.
      let rightEdge = rect.left + rect.width;
      host.querySelectorAll<SVGPathElement>('svg > path').forEach(path => {
        const box = path.getBoundingClientRect();
        if (box.width > 0) rightEdge = Math.max(rightEdge, box.left + box.width);
      });
      // Badge centre sits 9px inside the pill's right edge, relative to the
      // viewport centre the pill is anchored to.
      const next = rightEdge - window.innerWidth / 2 - 9;
      if (lastOffset === null || Math.abs(next - lastOffset) > 0.5) {
        lastOffset = next;
        setOffsetX(next);
      }
    };
    frame = requestAnimationFrame(measure);
    return () => cancelAnimationFrame(frame);
  }, [visible, hostRef]);

  if (!visible || text === null || offsetX === null) return null;
  return (
    <span
      className="qz-island-unread-badge"
      role="status"
      aria-label={`${count} 条未读`}
      style={{ transform: `translateX(calc(-50% + ${offsetX}px))` }}
    >
      {text}
    </span>
  );
}

export const MusicIslandView = ({
  value,
  hostRef,
}: {
  value: MusicIslandState;
  hostRef: RefObject<HTMLDivElement | null>;
}) => {
  const [docked, setDocked] = useState(false);
  const [fullscreenSuppressed, setFullscreenSuppressed] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);

  // App owns the unread counts (messages + notifications) and broadcasts
  // the total; the badge is the island's only use for it.
  useEffect(() => {
    const onUnreadCount = (event: Event) => {
      const count = Number((event as CustomEvent<{ count?: number }>).detail?.count);
      setUnreadCount(Number.isFinite(count) && count > 0 ? Math.floor(count) : 0);
    };
    window.addEventListener('qz-island-unread-count', onUnreadCount);
    return () => window.removeEventListener('qz-island-unread-count', onUnreadCount);
  }, []);
  const islandActions = useIslandActions();
  const { tier: perfTier } = useIslandPerfTier();
  const reduceMotion = useIslandReducedMotion();
  const cycleState = useIslandCycleState();
  // The up-swipe collapse drag channel: this view writes progress and the
  // release decision, the surface morphs the shape and seeds the spring.
  const collapseDragRef = useRef(createCollapseDragChannel());
  const gestureRef = useRef<IslandDockGesture | null>(null);
  const dockTimerRef = useRef<number | null>(null);
  const callArrivalTimerRef = useRef<number | null>(null);
  const collapseRef = useRef(value.collapse);
  const isExpandedRef = useRef(value.isExpanded);
  const dockedRef = useRef(docked);
  const islandActionsRef = useRef(islandActions);
  const suppressIslandClickUntilRef = useRef(0);
  const previousActivityIdsRef = useRef(value.activityIds);
  const activityIdsRef = useRef(value.activityIds);
  collapseRef.current = value.collapse;
  isExpandedRef.current = value.isExpanded;
  dockedRef.current = docked;
  islandActionsRef.current = islandActions;
  activityIdsRef.current = value.activityIds;

  useEffect(() => {
    const syncFullscreen = () => {
      const fullscreenElement = document.fullscreenElement;
      // The browser only paints descendants of the active fullscreen element. Hide the
      // viewport island when it would otherwise be silently clipped outside that surface.
      setFullscreenSuppressed(Boolean(fullscreenElement && !fullscreenElement.contains(hostRef.current)));
    };
    syncFullscreen();
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () => document.removeEventListener('fullscreenchange', syncFullscreen);
  }, [hostRef]);

  useEffect(() => {
    const onCallIslandArrived = () => {
      const host = hostRef.current;
      if (!host) return;
      host.classList.remove('is-call-arriving');
      // Reflow restarts the one-shot spring-pop when calls are minimized repeatedly.
      void host.offsetWidth;
      host.classList.add('is-call-arriving');
      if (callArrivalTimerRef.current !== null) window.clearTimeout(callArrivalTimerRef.current);
      callArrivalTimerRef.current = window.setTimeout(() => {
        host.classList.remove('is-call-arriving');
        callArrivalTimerRef.current = null;
      }, 560);
    };
    window.addEventListener('qz-call-island-arrived', onCallIslandArrived);
    return () => {
      window.removeEventListener('qz-call-island-arrived', onCallIslandArrived);
      if (callArrivalTimerRef.current !== null) window.clearTimeout(callArrivalTimerRef.current);
      callArrivalTimerRef.current = null;
      hostRef.current?.classList.remove('is-call-arriving');
    };
  }, [hostRef]);

  useEffect(() => {
    // Start in the native capture phase so Android touch pointers are recorded before any
    // React press handler or browser gesture handling can change the event target.
    const beginGesture = (event: PointerEvent) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      const target = event.target;
      if (!(target instanceof Element)) return;

      const source = resolveIslandGestureSource(
        target.closest('.qz-island-peek') !== null,
        target.closest('.qz-island-host') !== null,
      );
      if (!source) return;

      // If the user taps or starts another gesture while the expanded collapse is
      // waiting to dock, the newer interaction wins. Do not hide the island afterward.
      if (shouldCancelPendingIslandDock(source) && dockTimerRef.current !== null) {
        window.clearTimeout(dockTimerRef.current);
        dockTimerRef.current = null;
      }

      // A drag that starts on a slider (progress, volume) or inside scrolled
      // content belongs to that control: no collapse drag, no activity swipe.
      const startedOnControl = target.closest('input[type="range"], [data-qz-island-no-swipe]') !== null;
      let startedOnScrollable = false;
      for (let node: Element | null = target; node && !node.classList.contains('qz-island-host'); node = node.parentElement) {
        if (node instanceof HTMLElement && node.scrollHeight > node.clientHeight + 4 && node.scrollTop > 0) {
          const overflowY = window.getComputedStyle(node).overflowY;
          if (overflowY === 'auto' || overflowY === 'scroll') {
            startedOnScrollable = true;
            break;
          }
        }
      }

      gestureRef.current = {
        pointerId: event.pointerId,
        source,
        startX: event.clientX,
        startY: event.clientY,
        samples: [{ x: event.clientX, y: event.clientY, t: performance.now() }],
        startedOnControl,
        startedOnScrollable,
        dragActive: false,
      };
    };

    const cancelDrag = (gesture: IslandDockGesture) => {
      if (!gesture.dragActive) return;
      gesture.dragActive = false;
      const channel = collapseDragRef.current;
      channel.phase = 'released';
      channel.commit = false;
      channel.progressVelocity = 0;
      channel.wake?.();
    };

    const finishGesture = (event: PointerEvent) => {
      const gesture = gestureRef.current;
      if (!gesture || gesture.pointerId !== event.pointerId) return;
      gestureRef.current = null;

      const deltaX = event.clientX - gesture.startX;
      const deltaY = event.clientY - gesture.startY;
      const alertActive = activityIdsRef.current.some(id => id.startsWith('qz-alert-'));
      const expanded = isExpandedRef.current();

      // The collapse drag followed the finger: hand the release to the
      // surface (it seeds the collapse spring with the finger's velocity, or
      // springs back), then collapse the store when the swipe committed.
      if (gesture.dragActive) {
        gesture.dragActive = false;
        const velocityY = dragVelocityY(gesture.samples);
        const channel = collapseDragRef.current;
        channel.progress = collapseDragProgress(deltaY);
        channel.progressVelocity = -velocityY / 120;
        channel.phase = 'released';
        channel.commit = resolveCollapseRelease(deltaY, velocityY) === 'collapse';
        channel.wake?.();
        if (event.cancelable) event.preventDefault();
        suppressIslandClickUntilRef.current = Date.now() + 550;
        if (channel.commit) {
          haptic('tick');
          collapseRef.current();
        }
        return;
      }

      // A horizontal swipe switches between running activities (left: next,
      // right: previous) — on the pill and, since batch 2, on the expanded
      // card too (it collapses into the target). It never docks and never
      // taps; sliders keep their drags, and an alert card keeps its own.
      const swipe = resolveIslandSwipeGesture(deltaX, deltaY, dragVelocityX(gesture.samples));
      if (swipe && gesture.source === 'island' && !dockedRef.current && !gesture.startedOnControl && !(expanded && alertActive)) {
        if (event.cancelable) event.preventDefault();
        suppressIslandClickUntilRef.current = Date.now() + 550;
        haptic('tick');
        islandActionsRef.current.cycle(swipe);
        return;
      }
      const action = resolveIslandDockGesture(gesture.source, deltaX, deltaY, alertActive);
      if (action === 'dock' && expanded) {
        // 定案 B: an up-swipe on the expanded card only collapses it; docking
        // (hiding the whole island) stays a compact-pill gesture.
        haptic('tick');
        if (event.cancelable) event.preventDefault();
        suppressIslandClickUntilRef.current = Date.now() + 550;
        collapseRef.current();
      } else if (action === 'dock') {
        haptic('tick');
        // Prevent the same swipe from becoming a button click (e.g. Hang up or Mute).
        if (event.cancelable) event.preventDefault();
        suppressIslandClickUntilRef.current = Date.now() + 550;
        if (dockTimerRef.current !== null) window.clearTimeout(dockTimerRef.current);
        collapseRef.current();
        setDocked(true);
      } else if (action === 'dismiss') {
        // A swipe up on a heads-up closes just that alert; music and other activities stay put.
        if (event.cancelable) event.preventDefault();
        suppressIslandClickUntilRef.current = Date.now() + 550;
        haptic('tick');
        window.dispatchEvent(new Event('qznb-island-alert-dismiss'));
      } else if (action === 'restore') {
        haptic('tick');
        if (event.cancelable) event.preventDefault();
        if (dockTimerRef.current !== null) window.clearTimeout(dockTimerRef.current);
        dockTimerRef.current = null;
        setDocked(false);
      }
    };

    const onPointerMove = (event: PointerEvent) => {
      const gesture = gestureRef.current;
      if (!gesture || gesture.pointerId !== event.pointerId) return;
      const deltaX = event.clientX - gesture.startX;
      const deltaY = event.clientY - gesture.startY;
      gesture.samples.push({ x: event.clientX, y: event.clientY, t: performance.now() });
      if (gesture.samples.length > 10) gesture.samples.splice(0, gesture.samples.length - 10);

      // Up-swipe collapse drag (batch 2): on the expanded card, once the
      // finger has moved up 6px and is travelling mostly vertically, the
      // card morphs with it. Sliders and scrolled content keep their drags;
      // an alert card keeps its dismiss swipe instead.
      const alertActive = activityIdsRef.current.some(id => id.startsWith('qz-alert-'));
      if (
        !gesture.dragActive &&
        gesture.source === 'island' &&
        isExpandedRef.current() &&
        !dockedRef.current &&
        !alertActive &&
        !gesture.startedOnControl &&
        !gesture.startedOnScrollable &&
        deltaY < -6 &&
        Math.abs(deltaY) > Math.abs(deltaX)
      ) {
        gesture.dragActive = true;
        collapseDragRef.current.phase = 'dragging';
      }
      if (gesture.dragActive) {
        const channel = collapseDragRef.current;
        channel.progress = collapseDragProgress(deltaY);
        channel.wake?.();
        if (event.cancelable) event.preventDefault();
        return;
      }

      if (Math.abs(deltaY) > 9 && Math.abs(deltaY) > Math.abs(deltaX) * 1.1 && event.cancelable) {
        event.preventDefault();
      }
      // A sideways drag is an activity switch, not a page scroll — on the
      // pill and on the expanded card alike, except drags that began on a
      // slider, which own their horizontal movement.
      if (gesture.source === 'island' && !gesture.startedOnControl && Math.abs(deltaX) > 9 && Math.abs(deltaX) > Math.abs(deltaY) * 1.5 && event.cancelable) {
        event.preventDefault();
      }
    };

    const onPointerCancel = (event: PointerEvent) => {
      const gesture = gestureRef.current;
      if (gesture?.pointerId === event.pointerId) {
        cancelDrag(gesture);
        gestureRef.current = null;
      }
    };

    const onWindowBlur = () => {
      if (gestureRef.current) cancelDrag(gestureRef.current);
      gestureRef.current = null;
    };
    const onRestoreRequest = () => {
      if (dockTimerRef.current !== null) window.clearTimeout(dockTimerRef.current);
      dockTimerRef.current = null;
      setDocked(false);
    };
    const onVisibilityChange = () => {
      if (document.visibilityState !== 'visible') {
        if (gestureRef.current) cancelDrag(gestureRef.current);
        gestureRef.current = null;
      }
      // Background: pause the island's CSS animations (equalizer bars) via a
      // root attribute; rAF-driven shape motion stops with the page anyway.
      if (document.visibilityState === 'hidden') document.documentElement.dataset.qzIslandHidden = 'true';
      else delete document.documentElement.dataset.qzIslandHidden;
    };
    const suppressSwipedButtonClick = (event: MouseEvent) => {
      if (Date.now() > suppressIslandClickUntilRef.current) return;
      const target = event.target;
      if (!(target instanceof Element) || !target.closest('.qz-island-host')) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      suppressIslandClickUntilRef.current = 0;
    };

    // Capture phase survives nested controls and the pointer leaving the original capsule hit area.
    window.addEventListener('pointerdown', beginGesture, true);
    window.addEventListener('pointermove', onPointerMove, { capture: true, passive: false });
    window.addEventListener('pointerup', finishGesture, true);
    window.addEventListener('pointercancel', onPointerCancel, true);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('qznb-island-restore', onRestoreRequest);
    window.addEventListener('click', suppressSwipedButtonClick, true);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pointerdown', beginGesture, true);
      window.removeEventListener('pointermove', onPointerMove, true);
      window.removeEventListener('pointerup', finishGesture, true);
      window.removeEventListener('pointercancel', onPointerCancel, true);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('qznb-island-restore', onRestoreRequest);
      window.removeEventListener('click', suppressSwipedButtonClick, true);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (dockTimerRef.current !== null) window.clearTimeout(dockTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const previous = previousActivityIdsRef.current;
    previousActivityIdsRef.current = value.activityIds;
    if (!hasNewIslandActivity(previous, value.activityIds)) return;

    // A new call, upload or notification also cancels an in-flight dock animation, not
    // just an already hidden island, so a fresh alert cannot be covered 460ms later.
    if (dockTimerRef.current !== null) window.clearTimeout(dockTimerRef.current);
    dockTimerRef.current = null;
    setDocked(false);
  }, [value.activityIds]);

  // A trackless music activity only exists to show the empty expanded card.
  // Once the island leaves the expanded view — closed, docked, or an alert
  // that took over has ended — end it, so nothing shows instead of an empty capsule.
  // The presentation comes from its own selector, so content ticks (progress,
  // timers) do not re-render this view; only a kind change does.
  const presentation = useIslandPresentation();
  useEffect(() => {
    if (shouldEndTracklessMusicActivity(value.track !== null, presentation === 'expanded', value.activityIds)) {
      islandActions.end('music-playback');
    }
  }, [value.track, value.activityIds, presentation, islandActions]);

  // The performance tier rides on the root element so CSS can trim blur and
  // pause animations per tier (the peek handle lives outside the host).
  useEffect(() => {
    document.documentElement.dataset.qzIslandPerf = perfTier;
    return () => {
      delete document.documentElement.dataset.qzIslandPerf;
    };
  }, [perfTier]);

  // Back key collapses first (batch 2): while the card is expanded a
  // same-URL history entry sits on top of the stack, so the first back
  // press pops it and collapses the card instead of leaving the page. When
  // the card closes any other way the entry is popped programmatically —
  // same URL, so no hashchange and no navigation side effects.
  const backSentinelRef = useRef(false);
  useEffect(() => {
    if (presentation !== 'expanded') return;
    if (!backSentinelRef.current) {
      window.history.pushState({ qzIslandSentinel: true }, '');
      backSentinelRef.current = true;
    }
    const onPopState = () => {
      if (!backSentinelRef.current) return;
      backSentinelRef.current = false;
      if (isExpandedRef.current()) collapseRef.current();
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
      // Pop our entry only while it is still on top; if the app navigated
      // above it, leave it buried rather than yank the user back a page.
      if (backSentinelRef.current && window.history.state?.qzIslandSentinel === true) {
        backSentinelRef.current = false;
        window.history.back();
      } else {
        backSentinelRef.current = false;
      }
    };
  }, [presentation]);

  const restoreIsland = () => {
    if (dockTimerRef.current !== null) window.clearTimeout(dockTimerRef.current);
    dockTimerRef.current = null;
    setDocked(false);
  };

  // No live activity: mount nothing at the top. The engine on its own would
  // still draw an empty black capsule, and the old thin glass recall edge
  // with ♫ was a music shortcut the user asked to remove — so with nothing
  // live there is simply no island until an activity (music, a call, an
  // upload, a reminder) starts, and then its pill appears as before.
  const showIslandHost = shouldShowIslandHost(value.activityIds);

  return (
    <MusicIslandContext.Provider value={value}>
      <>
        {/* App-only battery island (real getBattery reading; absent on web). */}
        <BatteryIslandActivity />
        <NavigationActivityIndicator docked={docked} fullscreenSuppressed={fullscreenSuppressed} />
        <CallReminderBanner docked={docked} fullscreenSuppressed={fullscreenSuppressed} />
        <QianzhiIslandTaskDrawer docked={docked || fullscreenSuppressed} />
        {showIslandHost && (
          /* data-qz-island-presets="app" switches the expanded cards to the
             islandcn preset layout; the website keeps the previous layout
             (user rule 2026-12-12: new island work is app-only). */
          <div
            ref={hostRef}
            className={'qz-island-host' + (docked ? ' is-docked' : '') + (fullscreenSuppressed ? ' is-fullscreen-suppressed' : '')}
            data-docked={docked ? 'true' : 'false'}
            data-qz-island-perf={perfTier}
            data-qz-island-presets={isInApp() ? 'app' : undefined}
            data-qz-island-presentation={presentation}
            data-qz-island-reduced={reduceMotion ? 'true' : undefined}
            aria-hidden={docked || fullscreenSuppressed || undefined}
          >
            <Island
              className="qz-island-call-anchor"
              placement="viewport"
              label="Class Memory 实时活动"
              keyline="off"
              collapseDrag={collapseDragRef.current}
              style={{ top: 'var(--qz-island-anchor-top, max(env(safe-area-inset-top, 0px), 18px))', zIndex: 4001 }}
            />
            {/* D1 Dinggao 灵动岛液态融合：展开/收起转场期间在岛面之下叠一层
                gooey 双液滴（药丸剪影 + 拉出液滴），转场结束卸载；平时不渲染。
                不改展开卡几何（248 上限）、不碰 EQ（5 根）、不改数据与权限。 */}
            <DgIslandFusion presentation={presentation} reducedMotion={reduceMotion} perfTier={perfTier} />
            <IslandActivityDots cycle={cycleState} docked={docked} fullscreenSuppressed={fullscreenSuppressed} expanded={presentation === 'expanded'} />
            <IslandUnreadBadge
              count={unreadCount}
              hostRef={hostRef}
              visible={shouldShowIslandUnreadBadge({
                count: unreadCount,
                presentation,
                alertActive: value.activityIds.some(id => id.startsWith('qz-alert-')),
                docked,
                fullscreenSuppressed,
              })}
            />
          </div>
        )}
        {docked && showIslandHost && (
          <button
            type="button"
            className="qz-island-peek"
            aria-label="恢复灵动岛"
            aria-expanded="false"
            onClick={restoreIsland}
          />
        )}
      </>
    </MusicIslandContext.Provider>
  );
};

export const createMusicIslandActivity = (onPress: () => void) => ({
  id: 'music-playback',
  label: '音乐正在播放',
  priority: 0,
  onPress,
  compact: {
    leading: <MusicCompactContent />,
    trailing: <MusicSpectrumContent />,
  },
  minimal: <MusicCompactContent />,
  expanded: {
    leading: <MusicExpandedHead />,
    center: <MusicSpectrumContent size="expanded" />,
    trailing: <MusicExpandedTrailing />,
    bottom: <MusicExpandedControls />,
  },
});
