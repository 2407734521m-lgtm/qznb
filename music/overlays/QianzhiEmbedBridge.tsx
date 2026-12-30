import { useEffect, useRef } from 'react';
import type { AppOverlaysModel } from '../app/overlays/buildAppOverlaysModel';
import { getSongArtistLabel } from '../../services/onlineMusic/songMetadata';
import { PlayerState } from '../../types';
import { handleSetVolume, useAudioSettingsStore } from '../../stores/useAudioSettingsStore';
import {
    selectDisplayCoverUrl,
    selectDisplayLyrics,
    selectDisplayPlayerState,
    usePlaybackStore,
} from '../../stores/usePlaybackStore';
import { QIANZHI_FULLSCREEN_CLASS } from './qianzhiFullscreen';

const MAIN_SITE_ORIGINS = new Set([
    'https://qianzhi.pw',
    'https://www.qianzhi.pw',
]);

type BridgeCommand = {
    source: 'qznb-main';
    type: 'HELLO' | 'COMMAND';
    version: 1;
    command?: 'toggle' | 'previous' | 'next' | 'seek' | 'volume' | 'mute';
    value?: number;
};

type Props = { model: AppOverlaysModel };

const QianzhiEmbedBridge = ({ model }: Props) => {
    const currentSong = usePlaybackStore(state => state.currentSong);
    const displayCoverUrl = usePlaybackStore(selectDisplayCoverUrl);
    const displayPlayerState = usePlaybackStore(selectDisplayPlayerState);
    const displayLyrics = usePlaybackStore(selectDisplayLyrics);
    const playbackRoute = usePlaybackStore(state => state.playbackRoute);
    const volume = useAudioSettingsStore(state => state.volume);
    const isMuted = useAudioSettingsStore(state => state.isMuted);

    const modelRef = useRef(model);
    modelRef.current = model;
    const playbackRef = useRef({ currentSong, displayCoverUrl, displayPlayerState, displayLyrics, playbackRoute, volume, isMuted });
    playbackRef.current = { currentSong, displayCoverUrl, displayPlayerState, displayLyrics, playbackRoute, volume, isMuted };

    useEffect(() => {
        if (window.parent === window) return;

        let parentOrigin: string | null = null;
        // The lyric line sounding right now: the last line that has
        // started. Before the first line (or with no lyrics at all) it
        // stays null.
        const computeLyricLine = (): string | null => {
            const controls = modelRef.current.floatingControls;
            const currentTime = Number(controls?.currentTime.get() ?? 0);
            const lyricLines = playbackRef.current.displayLyrics?.lines;
            if (!Array.isArray(lyricLines) || !Number.isFinite(currentTime)) return null;
            let lyricLine: string | null = null;
            for (const line of lyricLines) {
                if (!line || !Number.isFinite(line.startTime)) continue;
                if (line.startTime > currentTime) break;
                if (typeof line.fullText === 'string' && line.fullText.trim()) {
                    lyricLine = line.fullText.trim().slice(0, 120);
                }
            }
            return lyricLine;
        };
        let lastPublishedLyricLine: string | null = null;
        const publish = () => {
            if (!parentOrigin) return;
            const controls = modelRef.current.floatingControls;
            const playback = playbackRef.current;
            const song = playback.currentSong;
            // The immersive class is the single source of truth for the
            // fullscreen look (true fullscreen and the CSS fallback both set
            // it). The parent page hides its own return pill while this is
            // on: true fullscreen would cover the pill anyway, but the
            // fallback mode inside the iframe cannot.
            const immersive = document.documentElement.classList.contains(QIANZHI_FULLSCREEN_CLASS);
            if (!song) {
                window.parent.postMessage({
                    source: 'qznb-music',
                    type: 'STATE',
                    version: 1,
                    immersive,
                    track: null,
                }, parentOrigin);
                return;
            }

            const currentTime = Number(controls?.currentTime.get() ?? 0);
            const duration = Number(controls?.duration ?? 0);
            const lyricLine = computeLyricLine();
            lastPublishedLyricLine = lyricLine;
            const artist = getSongArtistLabel(song) || song.artists?.map(item => item.name).filter(Boolean).join(' / ') || '';
            window.parent.postMessage({
                source: 'qznb-music',
                type: 'STATE',
                version: 1,
                immersive,
                track: {
                    title: song.name || '未知歌曲',
                    artist,
                    coverUrl: playback.displayCoverUrl || song.album?.coverUrl || null,
                    isPlaying: playback.displayPlayerState === PlayerState.PLAYING,
                    currentTime: Number.isFinite(currentTime) ? Math.max(0, currentTime) : 0,
                    duration: Number.isFinite(duration) ? Math.max(0, duration) : 0,
                    canPrevious: controls?.trackNavigation?.canPrev === true,
                    canNext: controls?.trackNavigation?.canNext === true,
                    canToggle: controls?.canTogglePlay === true && !!controls,
                    volume: Number.isFinite(playback.volume) ? Math.max(0, Math.min(1, playback.volume)) : null,
                    isMuted: playback.isMuted === true,
                    lyricLine,
                },
            }, parentOrigin);
        };

        const onMessage = (event: MessageEvent<unknown>) => {
            if (event.source !== window.parent || !MAIN_SITE_ORIGINS.has(event.origin)) return;
            const message = event.data as Partial<BridgeCommand> | null;
            if (!message || message.source !== 'qznb-main' || message.version !== 1) return;

            if (message.type === 'HELLO') {
                parentOrigin = event.origin;
                publish();
                return;
            }

            if (message.type !== 'COMMAND' || !parentOrigin || event.origin !== parentOrigin) return;
            const controls = modelRef.current.floatingControls;
            if (!controls || controls.controlsDisabled) return;

            switch (message.command) {
                case 'toggle':
                    if (controls.canTogglePlay === true) controls.onTogglePlay();
                    break;
                case 'previous':
                    if (controls.trackNavigation?.canPrev) controls.trackNavigation.onPrev();
                    break;
                case 'next':
                    if (controls.trackNavigation?.canNext) controls.trackNavigation.onNext();
                    break;
                case 'seek': {
                    const value = Number(message.value);
                    if (Number.isFinite(value) && controls.duration > 0) {
                        controls.onSeek(Math.max(0, Math.min(controls.duration, value)));
                    }
                    break;
                }
                case 'volume': {
                    const value = Number(message.value);
                    if (Number.isFinite(value)) {
                        handleSetVolume(Math.max(0, Math.min(1, value)));
                    }
                    break;
                }
                case 'mute': {
                    useAudioSettingsStore.getState().handleSetMuted(message.value === 1);
                    break;
                }
            }
        };

        window.addEventListener('message', onMessage);
        // The 700ms STATE cadence would hide the parent pill up to a beat
        // late; republish the moment the immersive class flips so the pill
        // and the fullscreen look change together.
        const immersiveObserver = new MutationObserver(() => publish());
        immersiveObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
        // STATE still pushes every 700ms — the main site skips pushes that change nothing —
        // but nothing is pushed while the tab is in the background: nobody is listening, and
        // the HELLO handshake re-publishes within 2.5s of coming back.
        const timer = window.setInterval(() => {
            if (!document.hidden) publish();
        }, 700);
        // Lyrics change on their own clock: a line can start up to 700ms
        // before the next STATE would carry it. Watch at 250ms and
        // republish the moment the sounding line changes, so the reported
        // lyric line keeps time with the song.
        const lyricTimer = window.setInterval(() => {
            if (document.hidden || !parentOrigin) return;
            if (computeLyricLine() !== lastPublishedLyricLine) publish();
        }, 250);
        return () => {
            window.removeEventListener('message', onMessage);
            immersiveObserver.disconnect();
            window.clearInterval(timer);
            window.clearInterval(lyricTimer);
        };
    }, []);

    return null;
};

export default QianzhiEmbedBridge;
