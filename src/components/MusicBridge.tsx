import { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  MUSIC_RESUME_MAX_ATTEMPTS,
  MUSIC_RESUME_MIN_SEEK_POSITION,
  clearMusicResumeSession,
  readMusicResumeSession,
  saveMusicResumeSession,
  sessionFromTrack,
  shouldResumeSession,
  shouldSaveResumeSession,
  type MusicResumeSession,
} from '../lib/musicResumeSession';
import './MusicBridge.css';
import MusicFullscreenPlayer from './MusicFullscreenPlayer';

const MUSIC_URL = 'https://music.qianzhi.pw';
const MUSIC_ORIGIN = 'https://music.qianzhi.pw';

type MusicTrack = {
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
};

type MusicStateMessage = {
  source: 'qznb-music';
  type: 'STATE';
  version: 1;
  /** The music station is showing its immersive fullscreen look (true fullscreen or CSS fallback). */
  immersive?: boolean;
  track: MusicTrack | null;
};

type MusicCommand = 'toggle' | 'previous' | 'next' | 'seek' | 'volume' | 'mute';

function safeCoverUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * Queue-end grace: how long the last track is held as finished before the
 * session is cleared (user-settled at 8 s in batch 1).
 */
export const MUSIC_QUEUE_END_GRACE_MS = 8000;
/**
 * Pause hide: how long a paused song's session stays before it is cleared.
 * Split from the queue-end grace in batch 3 — the two used to share one
 * constant, so tuning the user-settled grace would have silently retuned
 * pause behaviour too. Both stay at 8 s today; they are separate knobs now.
 */
export const MUSIC_PAUSE_HIDE_DELAY_MS = 8000;

export function isSameMusicTrack(a: MusicTrack | null, b: MusicTrack | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.title === b.title
    && a.artist === b.artist
    && a.coverUrl === b.coverUrl
    && a.isPlaying === b.isPlaying
    && a.currentTime === b.currentTime
    && a.duration === b.duration
    && a.canPrevious === b.canPrevious
    && a.canNext === b.canNext
    && a.canToggle === b.canToggle
    && a.volume === b.volume
    && a.isMuted === b.isMuted
    && a.lyricLine === b.lyricLine;
}

/** Identity of the current song: a new key means a different song, not just a newer second. */
export function musicTrackIdentity(track: Pick<MusicTrack, 'title' | 'artist' | 'coverUrl'> | null): string | null {
  if (!track) return null;
  return track.title + '\n' + track.artist + '\n' + (track.coverUrl ?? '');
}

/**
 * Whether the incoming STATE means the song has played to the end. The music
 * station never clears currentSong when the queue ends: it keeps pushing the
 * finished song as paused at its full length, so the bridge must treat that
 * as the end of the track session, not as a song paused mid-way. Progress is
 * whole seconds, so a track counts as finished one second before its end.
 */
/** Paused at (or within a second of) the end of a track with a known length. */
function isMusicTrackAtEnd(track: MusicTrack): boolean {
  if (track.isPlaying) return false;
  if (!Number.isFinite(track.duration) || track.duration <= 0) return false;
  return track.currentTime >= track.duration - 1;
}

export function isMusicTrackFinished(
  previous: MusicTrack | null,
  next: MusicTrack,
): boolean {
  if (!previous) return false;
  if (musicTrackIdentity(previous) !== musicTrackIdentity(next)) return false;
  return isMusicTrackAtEnd(next);
}

/**
 * Whether a STATE push is the bridge still re-sending a song whose grace
 * window already elapsed. Those pushes must not resurrect the session: the
 * session ended, and only a live change to the song (playing, or paused
 * mid-track) brings it back.
 */
export function isEndedTrackPush(
  next: MusicTrack,
  endedIdentity: string | null,
): boolean {
  if (endedIdentity === null) return false;
  if (musicTrackIdentity(next) !== endedIdentity) return false;
  return isMusicTrackAtEnd(next);
}

/**
 * 迷你播放条是否出现：有正在播（或刚暂停、会话未清）的曲目、在音乐页之外、
 * 且全屏播放器没打开时出现。点它打开全屏播放器（MusicFullscreenPlayer，
 * 灵动岛撤掉后一度没有入口，2026-12-31 接回）。
 */
export function shouldShowMiniPlayer(
  track: MusicTrack | null,
  isMusicPage: boolean,
  fullPlayerOpen: boolean,
): boolean {
  return track !== null && !isMusicPage && !fullPlayerOpen;
}

/**
 * The music station bridge: mounts the music.qianzhi.pw iframe once the user
 * has opened the music page in this visit, keeps the HELLO handshake alive
 * while a session is live, and restores the playback position after a reload
 * or an iframe reset. Outside the music page it shows a mini player bar
 * above the Dock; tapping it opens the fullscreen player.
 */
function MusicBridge() {
  const location = useLocation();
  const navigate = useNavigate();
  const reduceMotion = useReducedMotion();
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const isMusicPage = location.pathname === '/music';
  const [openedOnce, setOpenedOnce] = useState(false);
  const [frameForeground, setFrameForeground] = useState(isMusicPage);
  const [frameLoaded, setFrameLoaded] = useState(false);
  const [connected, setConnected] = useState(false);
  const [musicImmersive, setMusicImmersive] = useState(false);
  const [showFallback, setShowFallback] = useState(false);
  // 全屏播放器是否打开：灵动岛撤掉后唯一的入口是下方 Dock 上方的迷你条。
  const [fullPlayerOpen, setFullPlayerOpen] = useState(false);
  // A playback session saved before a reload or an iframe reset. It is only
  // a bookmark for the next visit to the music page: the stored position is
  // what the resume arm seeks back to once the bridge is live again.
  const [initialResumeSession] = useState<MusicResumeSession | null>(() => readMusicResumeSession());
  // No track until live STATE arrives in this visit: seeding one from the
  // stored session would have auto-resumed playback the moment the site opened.
  const [track, setTrack] = useState<MusicTrack | null>(null);
  const lastStateMessageAtRef = useRef(0);
  const lastTrackRef = useRef<MusicTrack | null>(track);
  // A song ending sends track:null — or, when the queue runs out, the bridge
  // keeps pushing the finished song as paused at its full length (the station
  // never clears currentSong). Either way the next song, if any, arrives on
  // the next STATE: ending the session at once makes the track blink out for
  // a beat at every track change. The grace timer holds the last track as
  // paused instead; only if nothing arrives within the window does the session
  // end.
  const graceTimerRef = useRef<number | null>(null);
  const graceActiveRef = useRef(false);
  const pauseHideTimerRef = useRef<number | null>(null);
  // Once the pause grace period expires, ignore repeated paused STATE pushes until playback resumes.
  const pausedSessionHiddenRef = useRef(false);
  // Identity of the song whose grace window already elapsed. The bridge keeps
  // pushing that finished song every 700ms; without remembering it, the next
  // push after the window would bring the session straight back.
  const endedTrackIdentityRef = useRef<string | null>(null);
  // Resume after the bridge drops and comes back (tab switch, refresh, a
  // discarded background iframe): the station restores the queue but reports
  // the song paused at 0:00. Armed on every (re)connect; fires at most a few
  // times while the track still looks reset, then disarms so it can never
  // fight a pause the user made themselves.
  const resumeArmedRef = useRef(false);
  const resumeAttemptsRef = useRef(0);
  // Last snapshot written to storage, so STATE pushes (every 700ms) don't rewrite it constantly.
  const lastSavedResumeRef = useRef<MusicResumeSession | null>(initialResumeSession);
  // The hidden music frame mounts only once the user has opened the music page
  // in this visit (or is on it). A stored resume session never mounts it:
  // mounting it on boot reconnected the bridge and auto-resumed playback, so a
  // fresh entry showed — and played — music the user never started.
  const shouldMountFrame = openedOnce || isMusicPage;

  // The queue-end grace expiry: the session is over, so the finished song's
  // identity is remembered to swallow the bridge's re-pushes.
  const expireGrace = () => {
    graceTimerRef.current = null;
    graceActiveRef.current = false;
    endedTrackIdentityRef.current = musicTrackIdentity(lastTrackRef.current);
    lastTrackRef.current = null;
    setTrack(null);
    // The queue ran out: nothing is left to resume later.
    clearMusicResumeSession();
    lastSavedResumeRef.current = null;
    pausedSessionHiddenRef.current = true;
  };
  const armGraceTimer = () => {
    if (graceTimerRef.current !== null) window.clearTimeout(graceTimerRef.current);
    graceTimerRef.current = window.setTimeout(expireGrace, MUSIC_QUEUE_END_GRACE_MS);
  };
  const clearGraceTimer = () => {
    if (graceTimerRef.current !== null) window.clearTimeout(graceTimerRef.current);
    graceTimerRef.current = null;
    graceActiveRef.current = false;
  };

  // A paused song remains available briefly, then its session disappears. This also covers
  // a paused resume-session restored before the music iframe has sent its first STATE.
  useEffect(() => {
    if (!track || track.isPlaying || pausedSessionHiddenRef.current || graceActiveRef.current) {
      if (track?.isPlaying && pauseHideTimerRef.current !== null) {
        window.clearTimeout(pauseHideTimerRef.current);
        pauseHideTimerRef.current = null;
      }
      if (track?.isPlaying) pausedSessionHiddenRef.current = false;
      return;
    }
    if (pauseHideTimerRef.current !== null) return;
    pauseHideTimerRef.current = window.setTimeout(() => {
      pauseHideTimerRef.current = null;
      if (lastTrackRef.current?.isPlaying) return;
      pausedSessionHiddenRef.current = true;
      lastTrackRef.current = null;
      setTrack(null);
    }, MUSIC_PAUSE_HIDE_DELAY_MS);
  }, [track?.isPlaying, track?.title, track?.artist, track?.coverUrl]);

  useEffect(() => () => {
    if (pauseHideTimerRef.current !== null) window.clearTimeout(pauseHideTimerRef.current);
    pauseHideTimerRef.current = null;
  }, []);

  useEffect(() => {
    if (isMusicPage) {
      setOpenedOnce(true);
      setFrameForeground(true);
    }
  }, [isMusicPage]);

  useEffect(() => {
    // 审计第 4 批：不听歌时不握手。HELLO/看门狗只在音乐页、或当前有曲目
    // （播放/暂停中、可续播）时维持；离开音乐页且无曲目时停掉
    // 定时器，iframe 里的站点不再收到握手。曲目只会在队尾宽限到期或暂停
    // 隐藏到期后才变 null（那时已无可续播的会话），而任何新播放都必须先
    // 回到音乐页（isMusicPage 变 true 即重新握手），所以不会丢续播。
    if (!shouldMountFrame || !frameLoaded || (!isMusicPage && track === null)) return;
    const sendHello = () => {
      frameRef.current?.contentWindow?.postMessage({
        source: 'qznb-main',
        type: 'HELLO',
        version: 1,
      }, MUSIC_ORIGIN);
    };
    // Keep a low-frequency handshake alive so an iframe reload or a transient bridge
    // interruption can recover without requiring the user to revisit the music page.
    sendHello();
    const helloTimer = window.setInterval(sendHello, 2500);
    const watchdogTimer = window.setInterval(() => {
      const lastSeen = lastStateMessageAtRef.current;
      if (lastSeen > 0 && Date.now() - lastSeen > 6500) setConnected(false);
    }, 1800);
    return () => {
      window.clearInterval(helloTimer);
      window.clearInterval(watchdogTimer);
    };
  }, [shouldMountFrame, frameLoaded, isMusicPage, track === null]);

  useEffect(() => {
    if (!shouldMountFrame) return;
    const onMessage = (event: MessageEvent<unknown>) => {
      if (event.origin !== MUSIC_ORIGIN || event.source !== frameRef.current?.contentWindow) return;
      const message = event.data as Partial<MusicStateMessage> | null;
      if (!message || message.source !== 'qznb-music' || message.version !== 1) return;

      if (message.type !== 'STATE') return;
      lastStateMessageAtRef.current = Date.now();
      // Older music stations do not report immersive: anything but an
      // explicit true keeps the return button visible.
      setMusicImmersive(message.immersive === true);
      setConnected(true);
      setShowFallback(false);
      // Hold a finished track as paused instead of dropping the session the
      // instant a song ends; the next song usually arrives on the next STATE.
      // Only if nothing arrives within the grace window does the session end.
      // Already running: the bridge re-pushes every 700ms, so a second call
      // must not rebuild the timer.
      const startGrace = (held: MusicTrack) => {
        if (graceActiveRef.current) return;
        graceActiveRef.current = true;
        const graceTrack: MusicTrack = { ...held, isPlaying: false, canToggle: false, currentTime: held.duration };
        lastTrackRef.current = graceTrack;
        setTrack(graceTrack);
        armGraceTimer();
      };
      if (!message.track || typeof message.track.title !== 'string') {
        const last = lastTrackRef.current;
        if (last) startGrace(last);
        return;
      }
      const incoming = message.track as MusicTrack;
      const duration = Number(incoming.duration);
      const currentTime = Number(incoming.currentTime);
      const volumeRaw = Number(incoming.volume);
      const nextTrack: MusicTrack = {
        title: incoming.title.slice(0, 180),
        artist: typeof incoming.artist === 'string' ? incoming.artist.slice(0, 180) : '',
        coverUrl: safeCoverUrl(incoming.coverUrl),
        isPlaying: incoming.isPlaying === true,
        // Whole seconds: the bridge pushes every 700ms, but only whole
        // seconds matter, so a STATE that changes nothing visible must not re-render the tree.
        currentTime: Number.isFinite(currentTime) ? Math.max(0, Math.floor(currentTime)) : 0,
        duration: Number.isFinite(duration) ? Math.max(0, duration) : 0,
        canPrevious: incoming.canPrevious === true,
        canNext: incoming.canNext === true,
        canToggle: incoming.canToggle !== false,
        // Older music stations do not report volume: null keeps the volume
        // control disabled instead of showing a made-up level.
        volume: Number.isFinite(volumeRaw) ? Math.max(0, Math.min(1, volumeRaw)) : null,
        isMuted: incoming.isMuted === true,
        // Older music stations do not report lyrics: null simply hides the
        // lyric line instead of showing a made-up one.
        lyricLine: typeof incoming.lyricLine === 'string' && incoming.lyricLine.trim()
          ? incoming.lyricLine.trim().slice(0, 120)
          : null,
      };
      // Ignore bridge heartbeats for a paused song after its grace period.
      if (pausedSessionHiddenRef.current && !nextTrack.isPlaying) return;
      if (nextTrack.isPlaying) {
        if (pauseHideTimerRef.current !== null) window.clearTimeout(pauseHideTimerRef.current);
        pauseHideTimerRef.current = null;
        pausedSessionHiddenRef.current = false;
      }
      // The station never sends track:null when the queue runs out: it keeps
      // pushing the finished song as paused at its full length. Treat that as
      // the end of the session too, and check it BEFORE clearGraceTimer():
      // the bridge re-pushes every 700ms, so clearing first would restart the
      // grace window on every push and it would never elapse.
      if (isMusicTrackFinished(lastTrackRef.current, nextTrack)) {
        startGrace(nextTrack);
        return;
      }
      // The grace already elapsed for this song, but the bridge keeps pushing
      // it finished every 700ms: swallow those pushes so the session stays away.
      if (isEndedTrackPush(nextTrack, endedTrackIdentityRef.current)) {
        return;
      }
      clearGraceTimer();
      endedTrackIdentityRef.current = null;
      // The station restores the queue after a reload but reports the song
      // paused at 0:00, and it never resumes on its own. If this STATE is
      // one of the first after a (re)connect and the song still looks reset,
      // seek back to where it was and play again — but only while armed:
      // once the track is live, the arm drops so a pause the user makes
      // later in this connection is never overridden.
      if (resumeArmedRef.current) {
        const session = readMusicResumeSession();
        const resumable = session !== null && shouldResumeSession(session, nextTrack);
        if (resumable && !nextTrack.isPlaying && nextTrack.currentTime <= MUSIC_RESUME_MIN_SEEK_POSITION && resumeAttemptsRef.current < MUSIC_RESUME_MAX_ATTEMPTS) {
          postMusicCommand('seek', session.position);
          if (session.isPlaying) postMusicCommand('toggle');
          resumeAttemptsRef.current += 1;
          if (resumeAttemptsRef.current >= MUSIC_RESUME_MAX_ATTEMPTS) resumeArmedRef.current = false;
        } else {
          // Live again, a different song, or nothing worth resuming: disarm.
          resumeArmedRef.current = false;
        }
      }
      // The bridge pushes STATE every 700ms; most pushes change nothing visible.
      // Skipping those keeps the whole main-site tree from re-rendering on every push.
      if (!isSameMusicTrack(lastTrackRef.current, nextTrack)) {
        lastTrackRef.current = nextTrack;
        setTrack(nextTrack);
        // Persist the session for the next reload — but never let the reset
        // STATE that follows a reload overwrite the position it is about to
        // restore. While armed, only a live position may be saved.
        if (!resumeArmedRef.current || nextTrack.currentTime > MUSIC_RESUME_MIN_SEEK_POSITION) {
          const previous = lastSavedResumeRef.current;
          if (shouldSaveResumeSession(previous, nextTrack)) {
            const saved = sessionFromTrack(nextTrack);
            saveMusicResumeSession(saved);
            lastSavedResumeRef.current = saved;
          }
        }
      }
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      if (graceTimerRef.current !== null) window.clearTimeout(graceTimerRef.current);
      graceTimerRef.current = null;
      graceActiveRef.current = false;
      if (pauseHideTimerRef.current !== null) window.clearTimeout(pauseHideTimerRef.current);
      pauseHideTimerRef.current = null;
      endedTrackIdentityRef.current = null;
    };
  }, [shouldMountFrame]);

  useEffect(() => {
    if (!shouldMountFrame || connected) {
      setShowFallback(false);
      return;
    }
    const timer = window.setTimeout(() => setShowFallback(true), 12000);
    return () => window.clearTimeout(timer);
  }, [shouldMountFrame, connected, frameLoaded]);

  // Arm the resume on every (re)connect: the first STATEs after the bridge
  // comes back are where a reset song is spotted. The watchdog drops
  // `connected` while the tab is hidden, so a plain tab switch re-arms too —
  // but the arm only fires on the paused-at-0 signature, never on live audio.
  useEffect(() => {
    if (connected) {
      resumeArmedRef.current = true;
      resumeAttemptsRef.current = 0;
    }
  }, [connected]);

  // The bridge stops pushing STATE while the tab is hidden, so the last save
  // can lag the real position by a few seconds. Flush the latest known
  // track when the page goes away — playing tracks only: a paused track was
  // already saved when it was paused, and a reset position must never
  // overwrite the session it is about to restore.
  useEffect(() => {
    if (!shouldMountFrame) return;
    const flush = () => {
      const latest = lastTrackRef.current;
      if (!latest || !latest.isPlaying) return;
      const previous = lastSavedResumeRef.current;
      if (shouldSaveResumeSession(previous, latest)) {
        const saved = sessionFromTrack(latest);
        saveMusicResumeSession(saved);
        lastSavedResumeRef.current = saved;
      }
    };
    const onVisibility = () => {
      if (document.hidden) flush();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', flush);
    };
  }, [shouldMountFrame]);

  // Post to the station without depending on the connected state: the STATE
  // handler that resumes playback runs from an effect closure, and the
  // arrival of STATE is itself proof the bridge is live.
  const postMusicCommand = (command: MusicCommand, value?: number) => {
    frameRef.current?.contentWindow?.postMessage({
      source: 'qznb-main',
      type: 'COMMAND',
      version: 1,
      command,
      value,
    }, MUSIC_ORIGIN);
  };

  // 全屏播放器只接受 toggle/previous/next/seek 四条命令（volume/mute 不进它）。
  const sendPlayerCommand = (
    command: 'toggle' | 'previous' | 'next' | 'seek',
    value?: number,
  ) => postMusicCommand(command, value);

  // 曲目没了（会话结束）或进了音乐页，全屏播放器自动收起，不留空壳。
  useEffect(() => {
    if (fullPlayerOpen && (track === null || isMusicPage)) setFullPlayerOpen(false);
  }, [fullPlayerOpen, track, isMusicPage]);

  return (
    <>
      {shouldMountFrame && (
        <motion.div
          className="qz-music-frame-host"
          data-open={isMusicPage ? 'true' : 'false'}
          initial={false}
          // Opacity only: sliding and scaling the whole page while it fades made the page
          // ride over a moving white sheet on the way out of the music page.
          animate={{ opacity: isMusicPage ? 1 : 0 }}
          transition={reduceMotion
            ? { duration: 0 }
            : { opacity: { duration: isMusicPage ? 0.34 : 0.36, ease: [0.22, 1, 0.36, 1] } }}
          style={{
            position: 'fixed',
            inset: 0,
            left: 0,
            width: '100vw',
            height: '100dvh',
            // Keep the music surface above the destination route until its fade-out finishes.
            // The iframe stays mounted and transparent/non-interactive while hidden.
            zIndex: frameForeground ? 1000 : 1,
            pointerEvents: isMusicPage ? 'auto' : 'none',
            overflow: 'hidden',
          }}
          onAnimationComplete={() => {
            if (!isMusicPage) setFrameForeground(false);
          }}
          aria-hidden={!isMusicPage}
        >
          <iframe
            ref={frameRef}
            title="千栀音乐空间"
            src={MUSIC_URL}
            allow="autoplay; encrypted-media; fullscreen"
            allowFullScreen
            referrerPolicy="strict-origin"
            tabIndex={isMusicPage ? 0 : -1}
            onLoad={() => {
              lastStateMessageAtRef.current = 0;
              setConnected(false);
              setMusicImmersive(false);
              setFrameLoaded(true);
            }}
            style={{ display: 'block', width: '100%', height: '100%', border: 0, background: '#fff' }}
          />
          {isMusicPage && (
            <>
              <button
                type="button"
                className="qz-music-return"
                data-immersive={musicImmersive && connected ? 'true' : 'false'}
                aria-hidden={musicImmersive && connected}
                tabIndex={musicImmersive && connected ? -1 : undefined}
                onClick={() => navigate('/explore', { replace: true })}
                aria-label="返回 Class Memory"
              >
                <span aria-hidden="true">←</span>
                <span>返回 Class Memory</span>
              </button>
              {!connected && (
                <div className="qz-music-connect" role="status">
                  <div className="qz-music-connect-title">{showFallback ? '播放器暂未建立连接' : '正在连接音乐空间'}</div>
                  <div className="qz-music-connect-copy">
                    {showFallback ? '音乐页面可能暂不支持嵌入，仍可在独立页面使用。' : '正在建立站内播放器连接…'}
                  </div>
                  {showFallback && (
                    <a href={MUSIC_URL} target="_blank" rel="noopener noreferrer">在新页面打开音乐空间</a>
                  )}
                </div>
              )}
            </>
          )}
        </motion.div>
      )}
      {shouldShowMiniPlayer(track, isMusicPage, fullPlayerOpen) && track && (
        <div
          className="qz-mini-player"
          role="button"
          tabIndex={0}
          aria-label={`打开全屏播放器：${track.title} - ${track.artist}`}
          onClick={() => setFullPlayerOpen(true)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              setFullPlayerOpen(true);
            }
          }}
        >
          {track.coverUrl ? (
            <img className="qz-mini-player-cover" src={track.coverUrl} alt="" />
          ) : (
            <span className="qz-mini-player-cover qz-mini-player-cover--empty" aria-hidden="true">♪</span>
          )}
          <span className="qz-mini-player-meta">
            <span className="qz-mini-player-title">{track.title}</span>
            <span className="qz-mini-player-artist">{track.artist}</span>
          </span>
          <button
            type="button"
            className="qz-mini-player-btn"
            aria-label={track.isPlaying ? '暂停' : '播放'}
            onClick={(event) => {
              event.stopPropagation();
              postMusicCommand('toggle');
            }}
          >
            {track.isPlaying ? '❚❚' : '▶'}
          </button>
          <span className="qz-mini-player-expand" aria-hidden="true">⌃</span>
        </div>
      )}
      {fullPlayerOpen && track && (
        <MusicFullscreenPlayer
          track={track}
          connected={connected}
          sendCommand={sendPlayerCommand}
          onMinimize={() => setFullPlayerOpen(false)}
          onOpenMusic={() => {
            setFullPlayerOpen(false);
            navigate('/music');
          }}
        />
      )}
    </>
  );
}

export default MusicBridge;
