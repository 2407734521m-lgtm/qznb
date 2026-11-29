import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = resolve('music/folia');
const read = path => readFile(path, 'utf8');
const write = (path, source) => writeFile(path, source, 'utf8');

const replaceOnce = (source, needle, replacement, label) => {
    if (source.includes(replacement)) return source;
    const first = source.indexOf(needle);
    if (first < 0 || source.indexOf(needle, first + needle.length) >= 0) {
        throw new Error('Screenshot player overlay expected one unambiguous ' + label + ' anchor.');
    }
    return source.slice(0, first) + replacement + source.slice(first + needle.length);
};

const replaceRange = (source, startMarker, endMarker, replacement, label) => {
    if (source.includes(replacement)) return source;
    const start = source.indexOf(startMarker);
    const end = source.indexOf(endMarker, start + startMarker.length);
    if (start < 0 || end < 0 || source.indexOf(startMarker, start + startMarker.length) >= 0) {
        throw new Error('Screenshot player overlay could not find one unambiguous ' + label + ' range.');
    }
    return source.slice(0, start) + replacement + source.slice(end);
};

// Feed current-track metadata through Folia's existing app overlay model. The now-playing
// toast's visibility setting must not make the actual playback control card lose its artwork.
const modelPath = resolve(root, 'src/components/app/overlays/buildAppOverlaysModel.ts');
let model = await read(modelPath);
model = replaceOnce(
    model,
    '                currentSong,\n                playerState,',
    '                currentSong,\n                trackArtist: getSongArtistLabel(currentSong) || null,\n                trackAlbum: getSongAlbumLabel(currentSong) || null,\n                trackCoverUrl: coverUrl || null,\n                playerState,',
    'current playback metadata',
);
await write(modelPath, model);

// Pass the metadata to the compact mobile player without changing the playback store,
// queue owner, transport callbacks or desktop player layout.
const controlsPath = resolve(root, 'src/components/FloatingPlayerControls.tsx');
let controls = await read(controlsPath);
controls = replaceOnce(
    controls,
    'interface FloatingPlayerControlsProps {\n    currentSong: { name: string; } | null;\n    trackArtist?: string | null;\n    trackAlbum?: string | null;\n    trackCoverUrl?: string | null;\n    playerState: PlayerState;',
    'interface FloatingPlayerControlsProps {\n    currentSong: { name: string; } | null;\n    trackArtist?: string | null;\n    trackAlbum?: string | null;\n    trackCoverUrl?: string | null;\n    playerState: PlayerState;',
    'floating controls metadata props',
);
controls = replaceOnce(
    controls,
    'const FloatingPlayerControls: React.FC<FloatingPlayerControlsProps> = ({\n    currentSong,\n    trackArtist,\n    trackAlbum,\n    trackCoverUrl,\n    playerState,\n    currentTime,',
    'const FloatingPlayerControls: React.FC<FloatingPlayerControlsProps> = ({\n    currentSong,\n    trackArtist,\n    trackAlbum,\n    trackCoverUrl,\n    playerState,\n    currentTime,',
    'floating controls metadata destructuring',
);
controls = replaceOnce(
    controls,
    '                                <CompactCapsuleContent\n                                    expanded={renderCompactExpanded}\n                                    info={compactInfo}\n                                    card={card}\n                                    cardSong={cardSong}\n                                    locate={compactLocate}\n                                    hasCompanion={hasCompanion}\n                                    currentSong={currentSong}\n                                    trackArtist={trackArtist}\n                                    trackAlbum={trackAlbum}\n                                    trackCoverUrl={trackCoverUrl}\n                                    playerState={playerState}',
    '                                <CompactCapsuleContent\n                                    expanded={renderCompactExpanded}\n                                    info={compactInfo}\n                                    card={card}\n                                    cardSong={cardSong}\n                                    locate={compactLocate}\n                                    hasCompanion={hasCompanion}\n                                    currentSong={currentSong}\n                                    trackArtist={trackArtist}\n                                    trackAlbum={trackAlbum}\n                                    trackCoverUrl={trackCoverUrl}\n                                    playerState={playerState}',
    'compact capsule metadata props',
);
await write(controlsPath, controls);

// Replace only the expanded compact/mobile capsule content. The collapsed progress pill,
// desktop controls, playback state and queue navigation continue to use Folia's own components.
const contentPath = resolve(root, 'src/components/floating-player/compact/CompactCapsuleContent.tsx');
let content = await read(contentPath);
content = replaceOnce(
    content,
    "import { Pause, Play } from 'lucide-react';",
    "import { Pause, Play, RotateCcw, RotateCw, SkipBack, SkipForward } from 'lucide-react';",
    'transport icons import',
);
content = replaceOnce(
    content,
    '    cardSong: NowPlayingToastSong | null;\n    locate: WallLocateAction | null;',
    '    cardSong: NowPlayingToastSong | null;\n    trackArtist?: string | null;\n    trackAlbum?: string | null;\n    trackCoverUrl?: string | null;\n    locate: WallLocateAction | null;',
    'compact metadata interface',
);
content = replaceOnce(
    content,
    '    cardSong,\n    locate,',
    '    cardSong,\n    trackArtist,\n    trackAlbum,\n    trackCoverUrl,\n    locate,',
    'compact metadata destructuring',
);
content = replaceOnce(
    content,
    '    CompactExpandedView,\n',
    '',
    'expanded view import removal',
);
content = replaceOnce(
    content,
    '    type CompactCapsuleMeta,\n',
    '',
    'old compact metadata type removal',
);
content = replaceRange(
    content,
    '    const titleRow = trackNavigation ? (',
    '    const progressRow = isHifiRoute',
    `    const isNextUp = card?.isNextUp === true && cardSong !== null;
    const shownTrack = isNextUp && cardSong
        ? cardSong
        : {
            title: currentSong?.name || noTrackText,
            artist: trackArtist ?? cardSong?.artist ?? null,
            coverUrl: trackCoverUrl ?? cardSong?.coverUrl ?? null,
            album: trackAlbum ?? cardSong?.album ?? null,
        };
    const coverAction = card && card.mode !== 'never' ? card.onActivate : undefined;
    const cover = (
        <CompactCover
            coverUrl={shownTrack.coverUrl}
            isDaylight={isDaylight}
            locate={locate}
            onActivate={coverAction}
            activateLabel={card?.activateLabel}
        />
    );
`,
    'old compact expanded content',
);
content = replaceRange(
    content,
    '    return (\n        <CompactExpandedView',
    '\n};\n\nexport default CompactCapsuleContent;',
    `    const seekBy = (delta: number) => {
        if (controlsDisabled || duration <= 0) return;
        const current = currentTime.get();
        const target = Math.max(0, Math.min(duration, current + delta));
        onSeek(target);
    };
    const isPlaying = playerState === PlayerState.PLAYING;

    return (
        <div className="qznb-screenshot-player" data-compact-capsule="expanded" data-playing={isPlaying ? 'true' : 'false'}>
            {quick && (
                <div className="qznb-player-quick">
                    <CapsuleQuickActions
                        slotPrimary={slotPrimary}
                        slotSecondary={slotSecondary}
                        context={slotContext}
                        isDaylight={isDaylight}
                        touch={quick.touch}
                        limit={quick.limit}
                        inline
                    />
                </div>
            )}

            <div className="qznb-player-header">
                <div className="qznb-player-cover">{cover}</div>
                <div className="qznb-player-track">
                    <div className="qznb-player-title" title={shownTrack.title}>{shownTrack.title}</div>
                    <div className="qznb-player-artist" title={shownTrack.artist || shownTrack.album || ''}>
                        {shownTrack.artist || shownTrack.album || 'Unknown artist'}
                    </div>
                </div>
                <div className="qznb-player-wave" aria-hidden="true">
                    {[15, 24, 34, 20, 29, 17].map((height, index) => (
                        <i key={index} className="qznb-player-wave-bar" style={{ '--wave-height': height + 'px', '--wave-delay': index * 75 + 'ms' } as React.CSSProperties} />
                    ))}
                </div>
            </div>

            <div className="qznb-player-progress">{progressRow}</div>

            <div className="qznb-player-transport" aria-label="Playback controls">
                <button
                    type="button"
                    className="qznb-player-transport-button qznb-player-seek"
                    onClick={event => { event.stopPropagation(); seekBy(-10); }}
                    disabled={controlsDisabled || duration <= 0}
                    aria-label="Back 10 seconds"
                    title="Back 10 seconds"
                >
                    <RotateCcw size={27} strokeWidth={1.8} />
                    <span>10</span>
                </button>

                <button
                    type="button"
                    className="qznb-player-transport-button qznb-player-track-step"
                    onClick={event => { event.stopPropagation(); trackNavigation?.onPrev(); }}
                    disabled={controlsDisabled || !trackNavigation?.canPrev}
                    aria-label={trackNavigation?.prevLabel || 'Previous track'}
                    title={trackNavigation?.prevLabel || 'Previous track'}
                >
                    <SkipBack size={34} fill="currentColor" strokeWidth={1.5} />
                </button>

                <button
                    type="button"
                    className="qznb-player-play"
                    onClick={event => { event.stopPropagation(); onTogglePlay(); }}
                    disabled={!canTogglePlay || controlsDisabled}
                    aria-label={isPlaying ? t('player.pause') : t('player.play')}
                    title={isPlaying ? t('player.pause') : t('player.play')}
                >
                    {isPlaying ? <Pause size={34} fill="currentColor" strokeWidth={1.5} /> : <Play size={34} fill="currentColor" strokeWidth={1.5} />}
                </button>

                <button
                    type="button"
                    className="qznb-player-transport-button qznb-player-track-step"
                    onClick={event => { event.stopPropagation(); trackNavigation?.onNext(); }}
                    disabled={controlsDisabled || !trackNavigation?.canNext}
                    aria-label={trackNavigation?.nextLabel || 'Next track'}
                    title={trackNavigation?.nextLabel || 'Next track'}
                >
                    <SkipForward size={34} fill="currentColor" strokeWidth={1.5} />
                </button>

                <button
                    type="button"
                    className="qznb-player-transport-button qznb-player-seek"
                    onClick={event => { event.stopPropagation(); seekBy(10); }}
                    disabled={controlsDisabled || duration <= 0}
                    aria-label="Forward 10 seconds"
                    title="Forward 10 seconds"
                >
                    <RotateCw size={27} strokeWidth={1.8} />
                    <span>10</span>
                </button>
            </div>

            <div className="qznb-player-aux" aria-label="Additional player actions">
                <div className="qznb-player-aux-slots">
                    {slotPrimary}
                    {slotSecondary}
                </div>
                {hasCompanion && <span aria-hidden="true" className="qznb-player-companion-space" />}
            </div>
        </div>
    );
`,
    'compact expanded card renderer',
);
await write(contentPath, content);

// Scoped dark glass surface and playback-state spectrum. The rest of Folia's visualizer,
// collapsed capsule, desktop bar and global theme variables remain untouched.
const cssPath = resolve(root, 'src/components/floating-player/bottomDock.css');
let css = await read(cssPath);
const cssMarker = '/* Qianzhi screenshot-style mobile player card */';
if (!css.includes(cssMarker)) {
    css += `

${cssMarker}
.compact-capsule:has(.qznb-screenshot-player) {
    background: transparent !important;
    border-color: transparent !important;
    box-shadow: none !important;
    -webkit-backdrop-filter: none !important;
    backdrop-filter: none !important;
}

.qznb-screenshot-player {
    box-sizing: border-box;
    display: flex;
    width: 100%;
    flex-direction: column;
    gap: 14px;
    padding: 18px 17px 13px;
    color: #fff;
    border: 1px solid rgba(255,255,255,.10);
    border-radius: 34px;
    background:
        radial-gradient(140% 125% at 0% 100%, rgba(58,83,35,.30), transparent 52%),
        linear-gradient(135deg, rgba(10,13,11,.94), rgba(26,30,27,.88));
    box-shadow: 0 18px 52px rgba(0,0,0,.34), inset 0 1px 0 rgba(255,255,255,.055);
    -webkit-backdrop-filter: blur(28px) saturate(150%);
    backdrop-filter: blur(28px) saturate(150%);
    -webkit-tap-highlight-color: transparent;
}

.qznb-player-quick {
    padding: 0 2px 12px;
    border-bottom: 1px solid rgba(255,255,255,.10);
}

.qznb-player-header {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 14px;
}

.qznb-player-cover {
    flex: 0 0 auto;
    width: 60px;
    height: 60px;
}

.qznb-player-cover > button,
.qznb-player-cover > span {
    display: block;
    width: 60px;
    height: 60px;
    overflow: hidden;
    border-radius: 17px;
}

.qznb-player-cover > button > span,
.qznb-player-cover > span > span {
    width: 60px !important;
    height: 60px !important;
    border-radius: 17px !important;
}

.qznb-player-track {
    display: flex;
    min-width: 0;
    flex: 1 1 auto;
    flex-direction: column;
    justify-content: center;
    gap: 6px;
}

.qznb-player-title {
    overflow: hidden;
    color: rgba(255,255,255,.96);
    font-size: 16px;
    font-weight: 650;
    line-height: 1.25;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.qznb-player-artist {
    overflow: hidden;
    color: rgba(255,255,255,.56);
    font-size: 12px;
    font-weight: 450;
    line-height: 1.35;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.qznb-player-wave {
    display: flex;
    height: 38px;
    flex: 0 0 38px;
    align-items: center;
    justify-content: flex-end;
    gap: 3px;
    padding-left: 2px;
}

.qznb-player-wave-bar {
    display: block;
    width: 5px;
    height: var(--wave-height, 18px);
    border-radius: 999px;
    background: #22c55e;
    opacity: .92;
    transform: scaleY(.42);
    transform-origin: center;
    animation: qznb-player-wave 780ms ease-in-out infinite alternate;
    animation-delay: var(--wave-delay, 0ms);
    animation-play-state: paused;
}

.qznb-screenshot-player[data-playing="true"] .qznb-player-wave-bar {
    animation-play-state: running;
}

.qznb-player-progress {
    min-width: 0;
    padding: 0 1px;
}

.qznb-player-progress [data-folium-part="progress.time"],
.qznb-player-progress [data-folium-part="progress.duration"] {
    width: auto;
    color: rgba(255,255,255,.72) !important;
    opacity: .8;
}

.qznb-player-progress [data-folium-part="progress.track"] {
    height: 5px;
    border-radius: 999px;
    background: rgba(255,255,255,.18);
}

.qznb-player-progress [data-folium-part="progress.fill"] {
    border-radius: 999px;
    background: rgba(255,255,255,.96);
}

.qznb-player-transport {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 5px;
    padding: 0 1px;
}

.qznb-player-transport-button,
.qznb-player-play {
    position: relative;
    display: inline-flex;
    flex: 0 0 auto;
    align-items: center;
    justify-content: center;
    border: 0;
    cursor: pointer;
    transition: opacity 150ms ease, transform 150ms ease, background 150ms ease;
}

.qznb-player-transport-button {
    width: 43px;
    height: 43px;
    color: rgba(255,255,255,.95);
    background: transparent;
}

.qznb-player-transport-button:active,
.qznb-player-play:active {
    transform: scale(.92);
}

.qznb-player-transport-button:disabled,
.qznb-player-play:disabled {
    cursor: not-allowed;
    opacity: .32;
}

.qznb-player-seek svg {
    width: 35px;
    height: 35px;
}

.qznb-player-seek span {
    position: absolute;
    top: 50%;
    left: 50%;
    color: currentColor;
    font-size: 10px;
    font-weight: 700;
    line-height: 1;
    transform: translate(-50%, -50%);
}

.qznb-player-track-step svg {
    width: 34px;
    height: 34px;
}

.qznb-player-play {
    width: 52px;
    height: 52px;
    border-radius: 17px;
    color: #111612;
    background: rgba(255,255,255,.97);
    box-shadow: 0 5px 18px rgba(0,0,0,.2);
}

.qznb-player-play svg {
    flex: 0 0 auto;
}

.qznb-player-aux {
    display: flex;
    min-height: 22px;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    margin-top: -7px;
    padding-top: 4px;
    border-top: 1px solid rgba(255,255,255,.075);
    opacity: .78;
}

.qznb-player-aux-slots {
    display: flex;
    align-items: center;
    gap: 7px;
}

.qznb-player-aux-slots > * {
    transform: scale(.82);
    transform-origin: center;
}

.qznb-player-companion-space {
    width: 34px;
    height: 30px;
    flex: 0 0 34px;
}

@keyframes qznb-player-wave {
    from { transform: scaleY(.28); opacity: .68; }
    to { transform: scaleY(1); opacity: 1; }
}

@media (max-width: 390px) {
    .qznb-screenshot-player {
        gap: 12px;
        padding: 16px 14px 11px;
        border-radius: 30px;
    }

    .qznb-player-header {
        gap: 11px;
    }

    .qznb-player-cover,
    .qznb-player-cover > button,
    .qznb-player-cover > span,
    .qznb-player-cover > button > span,
    .qznb-player-cover > span > span {
        width: 58px;
        height: 58px;
    }

    .qznb-player-title { font-size: 15px; }
    .qznb-player-wave { flex-basis: 32px; gap: 2px; }
    .qznb-player-wave-bar { width: 4px; }
    .qznb-player-transport { gap: 0; }
    .qznb-player-transport-button { width: 37px; height: 42px; }
    .qznb-player-play { width: 50px; height: 50px; border-radius: 16px; }
}

@media (prefers-reduced-motion: reduce) {
    .qznb-player-wave-bar { animation: none; transform: scaleY(.55); }
    .qznb-player-transport-button,
    .qznb-player-play { transition: none; }
}
`;
    await write(cssPath, css);
}

console.log('Applied Qianzhi screenshot-style mobile player card: artwork, track metadata, animated idle/playing spectrum, seek bar, ±10s, previous/next and play/pause.');
