import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(path, 'utf8');

// The island is gone (2026-12-31): the main site no longer renders a pill or
// an expanded player card. What remains is the transport bridge — MusicBridge
// mounts the music.qianzhi.pw iframe, keeps the HELLO handshake alive and
// restores the playback position — and the Folia overlay that answers it.
// This script guards that contract, not the removed island presentation.
const [
  parent,
  styles,
  bridgeSource,
  bridgeApplied,
  overlays,
  worker,
  audioSignals,
  visualizerBridge,
] = await Promise.all([
  read('src/components/MusicBridge.tsx'),
  read('src/components/MusicBridge.css'),
  read('music/overlays/QianzhiEmbedBridge.tsx'),
  read('music/folia/src/components/qianzhi/QianzhiEmbedBridge.tsx'),
  read('music/folia/src/components/app/overlays/AppOverlays.tsx'),
  read('music/folia/worker/index.ts'),
  read('music/folia/src/stores/motionSignals.ts'),
  read('music/folia/src/components/app/playback/bridges/usePlaybackVisualizerBridge.ts'),
]);

assert.equal(bridgeApplied, bridgeSource, 'The checked-out Folia bridge must match the maintained overlay source.');
assert.ok(parent.includes('event.origin !== MUSIC_ORIGIN'));
assert.ok(parent.includes('event.source !== frameRef.current?.contentWindow'));
assert.ok(parent.includes('const shouldMountFrame = openedOnce || isMusicPage'));
assert.ok(parent.includes('window.setInterval(sendHello, 2500)'));
assert.ok(parent.includes('Date.now() - lastSeen > 6500'));

// No island identifiers may survive on the main site: no pill, no expanded
// card, no island store, no spectrum feed for its equalizer bars.
// NOTE: MusicFullscreenPlayer is deliberately NOT in this list any more:
// the fullscreen player itself is not the island — it only lost its entry
// when the island was removed, and the user decided on 2026-12-31 to give
// it a new entry (the mini player bar above the Dock, PR #1256). The
// island identifiers below must still stay gone.
for (const gone of [
  'useIslandActions',
  'MusicIslandView',
  'createMusicIslandActivity',
  'QianzhiMusicIslandActivity',
  'shouldShowMainIsland',
  'islandApi',
  'SPECTRUM',
  'qz-island',
  'islandWrapRef',
]) {
  assert.ok(!parent.includes(gone), `The island identifier ${gone} must be gone from the music bridge.`);
}
assert.ok(!styles.includes('qz-island'), 'No island styles may survive in the music bridge stylesheet.');

// The track still carries everything the bridge reports: volume, mute state
// and the current lyric line.
assert.ok(parent.includes('volume: number | null'), 'The main-site track must carry the reported volume, or null when unreported.');
assert.ok(parent.includes('isMuted: boolean'), 'The main-site track must carry the mute state.');
assert.ok(parent.includes("'volume' | 'mute'"), 'The main-site command set must include volume and mute.');
assert.ok(parent.includes('lyricLine'), 'The main-site track must carry the reported lyric line.');

// Volume travels both ways across the bridge: the Folia side applies it to
// the real audio settings and reports the live level back in STATE.
assert.ok(bridgeSource.includes("command?: 'toggle' | 'previous' | 'next' | 'seek' | 'volume' | 'mute'"), 'The bridge must accept volume and mute commands.');
assert.ok(bridgeSource.includes('handleSetVolume'), 'The bridge must apply volume commands to the Folia audio settings.');
assert.ok(bridgeSource.includes('handleSetMuted'), 'The bridge must apply mute commands to the Folia audio settings.');
assert.ok(bridgeSource.includes('volume: Number.isFinite(playback.volume)'), 'The bridge must report the live volume in STATE.');
assert.ok(bridgeSource.includes('isMuted: playback.isMuted === true'), 'The bridge must report the mute state in STATE.');
assert.ok(bridgeSource.includes('selectDisplayLyrics'), 'The bridge must read the display lyrics for the lyric line.');
assert.ok(bridgeSource.includes('lyricLine,'), 'The bridge must report the current lyric line in STATE.');
assert.ok(bridgeSource.includes("case 'volume':"), 'The bridge must handle the volume command.');
assert.ok(bridgeSource.includes("case 'mute':"), 'The bridge must handle the mute command.');

// The spectrum feed died with the island equalizer: nothing on the main site
// consumes it anymore, so the overlay must not publish it.
for (const gone of ['SPECTRUM', 'publishSpectrum', 'audioBands', 'audioLevel', 'getUserMedia']) {
  assert.ok(!bridgeSource.includes(gone), `The island spectrum feed ${gone} must be gone from the embed bridge.`);
}

// Fullscreen pill linkage: the bridge reports the immersive look in STATE and
// republishes the moment it flips, and the parent hides its return pill while
// immersive (true fullscreen would cover it; the CSS fallback cannot). The
// pill only stays hidden while the bridge is connected, so a dead bridge can
// never trap the user on the music page.
assert.ok(bridgeSource.includes('classList.contains(QIANZHI_FULLSCREEN_CLASS)'), 'The bridge must derive immersive from the fullscreen class.');
assert.ok(bridgeSource.includes('immersive,'), 'The bridge must report immersive in STATE.');
assert.ok(bridgeSource.includes('MutationObserver'), 'The bridge must republish STATE when the immersive class flips.');
assert.ok(parent.includes('immersive?: boolean'), 'The main-site STATE type must carry the immersive flag.');
assert.ok(parent.includes('message.immersive === true'), 'The main site must only hide the pill on an explicit immersive true.');
assert.ok(parent.includes('musicImmersive && connected'), 'The return pill must reappear if the bridge disconnects.');
assert.ok(styles.includes('.qz-music-return[data-immersive="true"]'), 'The return pill must hide while the music station is immersive.');

// The music surface fades on opacity only; sliding and scaling the whole page
// fought the entrance animation.
assert.ok(parent.includes('opacity: { duration: isMusicPage ? 0.34 : 0.36'));
assert.ok(!parent.includes('scale: isMusicPage ? 1 : 0.985'), 'The music surface fades on opacity only.');
assert.ok(!parent.includes('y: isMusicPage ? 0 : 8'), 'The music surface fades on opacity only.');
assert.ok(parent.includes('frameForeground ? 1000 : 1'), 'The music surface must stay above the destination route only during the exit animation.');
assert.ok(parent.includes('onAnimationComplete={() => {') && parent.includes('setFrameForeground(false)'), 'The music surface must release its stacking layer after the exit animation.');
assert.ok(parent.includes('setFrameForeground(true)'), 'The music surface must regain its stacking layer when reopened.');
assert.ok(parent.includes("pointerEvents: isMusicPage ? 'auto' : 'none'"));

// STATE still pushes every 700ms — the main site skips pushes that change
// nothing — but nothing is pushed while the tab is in the background: nobody
// is listening, and the HELLO handshake re-publishes within 2.5s of coming back.
assert.ok(bridgeSource.includes('if (!document.hidden) publish();'), 'STATE updates stop while the tab is in the background.');
assert.ok(bridgeSource.includes('MAIN_SITE_ORIGINS.has(event.origin)'));
assert.ok(!bridgeSource.includes("postMessage(data, '*')"));
assert.ok(overlays.includes('<QianzhiEmbedBridge model={model} />'));
assert.ok(worker.includes("frame-ancestors 'self' https://qianzhi.pw https://www.qianzhi.pw"));
assert.ok(worker.includes("headers.delete('X-Frame-Options')"));
assert.ok(!worker.includes('return env.ASSETS.fetch(request);'));

// Folia's own analyser pipeline is untouched: it still exposes a dedicated
// actual-audio RMS signal sampled from the playback analyser waveform.
assert.ok(audioSignals.includes('export const audioLevel = motionValue(0);'), 'Folia must expose a dedicated actual-audio RMS signal.');
assert.ok(visualizerBridge.includes('getByteTimeDomainData(waveformData)'), 'RMS must be sampled from the existing playback analyser waveform.');
assert.ok(visualizerBridge.includes('audioLevel.set(previousLevel + (normalizedRms - previousLevel) * levelSmoothing)') && visualizerBridge.includes('audioLevel.set(0)'), 'Smooth the live RMS envelope and reset when analyser data is unavailable.');

console.log('Qianzhi persistent music bridge checks passed.');
