import { useEffect, useMemo, useRef, useState } from 'react';
import WaveSurfer from 'wavesurfer.js';
import { isChatAutoplayBlocked } from '../lib/chatPlayback';
import { getNextVoicePlaybackRate } from '../lib/chatVoiceRecording';

type Props = {
  url: string;
  messageId?: number;
  autoPlay?: boolean;
  onEnded?: (messageId: number) => void;
  onAutoplayBlocked?: (messageId: number) => void;
};

const autoPlayedMessageIds = new Set<number>();
const MAX_REMEMBERED_AUTO_PLAYS = 200;

function rememberAutoPlay(id: number) {
  autoPlayedMessageIds.add(id);
  if (autoPlayedMessageIds.size > MAX_REMEMBERED_AUTO_PLAYS) {
    const oldest = autoPlayedMessageIds.values().next().value;
    if (oldest !== undefined) autoPlayedMessageIds.delete(oldest);
  }
}

// 点4：未初始化时的静态波形，同一 url 永远同一组柱高，不拉音频。
const STATIC_WAVE_COUNT = 28;
function createStaticPeaks(url: string): number[] {
  let seed = 2166136261;
  for (let i = 0; i < url.length; i += 1) {
    seed ^= url.charCodeAt(i);
    seed = Math.imul(seed, 16777619);
  }
  return Array.from({ length: STATIC_WAVE_COUNT }, (_, index) => {
    seed = Math.imul(seed ^ (seed >>> 15), 2246822519);
    seed = Math.imul(seed ^ (seed >>> 13), 3266489917);
    const random = (seed >>> 0) / 4294967295;
    const envelope = 0.55 + 0.45 * Math.sin(((index + 1) / STATIC_WAVE_COUNT) * Math.PI);
    return Math.round(7 + random * 23 * envelope);
  });
}

function clock(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const value = Math.floor(seconds);
  return Math.floor(value / 60) + ':' + String(value % 60).padStart(2, '0');
}

export default function ChatAudioWaveform({ url, messageId, autoPlay = false, onEnded, onAutoplayBlocked }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<WaveSurfer | null>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const onEndedRef = useRef(onEnded);
  const onAutoplayBlockedRef = useRef(onAutoplayBlocked);
  const autoPlayRef = useRef(autoPlay);
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  // 点4：懒初始化——点播或连播才建 WaveSurfer。
  const [initialized, setInitialized] = useState(false);
  const wantPlayRef = useRef(false);
  const staticPeaks = useMemo(() => createStaticPeaks(url), [url]);
  const [playbackRate, setPlaybackRate] = useState(1);
  const playbackRateRef = useRef(1);

  onEndedRef.current = onEnded;
  onAutoplayBlockedRef.current = onAutoplayBlocked;
  autoPlayRef.current = autoPlay;

  // url 变化时回到未初始化（连播 autoPlay 时立即初始化）。
  useEffect(() => {
    wantPlayRef.current = autoPlayRef.current;
    setInitialized(autoPlayRef.current);
  }, [url]);

  useEffect(() => {
    if (!initialized) return;
    const container = containerRef.current;
    if (!container) return;
    let alive = true;
    let loaded = false;
    setReady(false);
    setFailed(false);
    setPlaying(false);
    setDuration(0);
    setCurrentTime(0);

    let player: WaveSurfer;
    try {
      player = WaveSurfer.create({
        container,
        height: 36,
        barWidth: 3,
        barGap: 2,
        barRadius: 3,
        normalize: true,
        waveColor: '#aab7c9',
        progressColor: '#477fc5',
        cursorWidth: 0,
        hideScrollbar: true,
        autoScroll: false,
        interact: true,
        dragToSeek: true,
        url,
      });
    } catch (error) {
      console.warn('[chat-media] waveform initialization failed; using custom fallback controls', error);
      setFailed(true);
      setReady(true);
      return;
    }
    playerRef.current = player;

    const fallbackToCustomControls = () => {
      if (!alive) return;
      setFailed(true);
      setReady(true);
      setPlaying(false);
    };

    const readyTimeout = window.setTimeout(() => {
      if (alive && !loaded) fallbackToCustomControls();
    }, 10000);

    player.on('ready', value => {
      if (!alive) return;
      loaded = true;
      window.clearTimeout(readyTimeout);
      setDuration(value);
      const media = player.getMediaElement();
      media.playbackRate = playbackRateRef.current;
      setReady(true);
    });
    player.on('timeupdate', value => { if (alive) setCurrentTime(value); });
    player.on('play', () => {
      if (!alive) return;
      setPlaying(true);
      if (autoPlayRef.current && messageId !== undefined) rememberAutoPlay(messageId);
      window.dispatchEvent(new CustomEvent('qz-chat-media-play', { detail: { id: messageId ?? null } }));
    });
    player.on('pause', () => { if (alive) setPlaying(false); });
    player.on('finish', () => {
      if (!alive) return;
      setPlaying(false);
      if (messageId !== undefined) onEndedRef.current?.(messageId);
    });
    player.on('error', fallbackToCustomControls);

    return () => {
      alive = false;
      window.clearTimeout(readyTimeout);
      player.destroy();
      if (playerRef.current === player) playerRef.current = null;
    };
  }, [url, messageId, initialized]);

  // 点4：连播触发时初始化；ready 后按 wantPlay 播放。
  useEffect(() => {
    if (autoPlay && !initialized) {
      wantPlayRef.current = true;
      setInitialized(true);
    }
  }, [autoPlay, initialized]);

  useEffect(() => {
    if (!ready || failed || !wantPlayRef.current) return;
    wantPlayRef.current = false;
    const player = playerRef.current;
    if (player) void player.play().catch(error => {
      setPlaying(false);
      if (messageId !== undefined && isChatAutoplayBlocked(error)) {
        onAutoplayBlockedRef.current?.(messageId);
      }
    });
  }, [ready, failed, messageId]);

  useEffect(() => {
    if (!autoPlay || !ready || (messageId !== undefined && autoPlayedMessageIds.has(messageId))) return;
    if (failed) {
      const audio = audioRef.current;
      if (!audio) return;
      void audio.play().then(() => {
        if (messageId !== undefined) rememberAutoPlay(messageId);
      }).catch(error => {
        setPlaying(false);
        if (messageId !== undefined && isChatAutoplayBlocked(error)) {
          onAutoplayBlockedRef.current?.(messageId);
        }
      });
      return;
    }
    const player = playerRef.current;
    if (player) void player.play().catch(error => {
      setPlaying(false);
      if (messageId !== undefined && isChatAutoplayBlocked(error)) {
        onAutoplayBlockedRef.current?.(messageId);
      }
    });
  }, [autoPlay, ready, failed, messageId]);

  useEffect(() => {
    const pauseOther = (event: Event) => {
      const detail = (event as CustomEvent<{ id?: number | null }>).detail;
      if (detail?.id === messageId) return;
      playerRef.current?.pause();
      audioRef.current?.pause();
    };
    window.addEventListener('qz-chat-media-play', pauseOther);
    return () => window.removeEventListener('qz-chat-media-play', pauseOther);
  }, [messageId]);

  const cyclePlaybackRate = () => {
    const nextRate = getNextVoicePlaybackRate(playbackRateRef.current);
    playbackRateRef.current = nextRate;
    setPlaybackRate(nextRate);
    const media = playerRef.current?.getMediaElement();
    if (media) media.playbackRate = nextRate;
    if (audioRef.current) audioRef.current.playbackRate = nextRate;
  };

  const toggle = () => {
    if (!initialized) {
      wantPlayRef.current = true;
      setInitialized(true);
      return;
    }
    if (!ready) return;
    if (failed) {
      const audio = audioRef.current;
      if (!audio) return;
      if (audio.paused) void audio.play().catch(() => setPlaying(false));
      else audio.pause();
      return;
    }
    const player = playerRef.current;
    if (player) void player.playPause().catch(() => setFailed(true));
  };

  const seekFallback = (value: number) => {
    const audio = audioRef.current;
    if (!audio || !Number.isFinite(value)) return;
    audio.currentTime = value;
    setCurrentTime(value);
  };

  const progress = duration > 0 ? Math.min(100, Math.max(0, currentTime / duration * 100)) : 0;

  return (
    <div className={"im-audio-card" + (playing ? " is-playing" : "")} data-message-id={messageId} data-player="custom" data-playback-state={!ready ? "loading" : playing ? "playing" : "paused"} role="group" aria-label="语音消息">
      <button type="button" className="im-audio-symbol" onClick={toggle}
        aria-label={playing ? '暂停语音' : '播放语音'} disabled={initialized && !ready}>
        {initialized && !ready ? '…' : playing ? 'Ⅱ' : '▶'}
      </button>
      <div className="im-audio-main">
        {failed ? (
          <>
            <div className="im-audio-fallback-progress">
              <input
                type="range"
                min={0}
                max={Math.max(duration, 1)}
                step={0.1}
                value={Math.min(currentTime, duration || 0)}
                style={{ background: 'linear-gradient(90deg, #3478d4 ' + progress + '%, #dce4ef ' + progress + '%)' }}
                onChange={event => seekFallback(Number(event.currentTarget.value))}
                aria-label="语音播放进度"
              />
            </div>
            <audio
              ref={audioRef}
              className="im-audio-fallback"
              src={url}
              preload="metadata"
              onPlay={() => {
                setPlaying(true);
                if (autoPlayRef.current && messageId !== undefined) rememberAutoPlay(messageId);
                window.dispatchEvent(new CustomEvent('qz-chat-media-play', { detail: { id: messageId ?? null } }));
              }}
              onPause={() => setPlaying(false)}
              onTimeUpdate={event => setCurrentTime(event.currentTarget.currentTime)}
              onLoadedMetadata={event => {
                if (Number.isFinite(event.currentTarget.duration)) setDuration(event.currentTarget.duration);
                event.currentTarget.playbackRate = playbackRateRef.current;
                setReady(true);
              }}
              onEnded={() => {
                setPlaying(false);
                if (messageId !== undefined) onEndedRef.current?.(messageId);
              }}
            />
          </>
        ) : (
          <div className="im-waveform" ref={containerRef} aria-label="语音波形，可点击或拖动定位">
            {!initialized && (
              <div className="im-waveform-static" aria-hidden="true">
                {staticPeaks.map((height, index) => (
                  <span key={index} style={{ height: height + 'px' }} />
                ))}
              </div>
            )}
          </div>
        )}
        <div className="im-audio-meta">
          <span>{clock(currentTime)}</span>
          <span>{duration ? clock(duration) : '语音消息'}</span>
          <button
            type="button"
            className="im-audio-speed"
            onClick={cyclePlaybackRate}
            aria-label={`切换语音播放速度，当前 ${playbackRate} 倍速`}
            title="切换播放速度"
          >
            {playbackRate}×
          </button>
        </div>
      </div>
    </div>
  );
}
