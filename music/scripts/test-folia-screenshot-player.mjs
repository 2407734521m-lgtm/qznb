import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

const root = resolve('music/folia');
const read = path => readFile(path, 'utf8');

const [model, controls, capsule, css] = await Promise.all([
    read(resolve(root, 'src/components/app/overlays/buildAppOverlaysModel.ts')),
    read(resolve(root, 'src/components/FloatingPlayerControls.tsx')),
    read(resolve(root, 'src/components/floating-player/compact/CompactCapsuleContent.tsx')),
    read(resolve(root, 'src/components/floating-player/bottomDock.css')),
]);

assert.match(model, /trackArtist:\s*getSongArtistLabel\(currentSong\)/);
assert.match(model, /trackAlbum:\s*getSongAlbumLabel\(currentSong\)/);
assert.match(model, /trackCoverUrl:\s*coverUrl/);
assert.match(controls, /trackArtist=\{trackArtist\}/);
assert.match(controls, /trackAlbum=\{trackAlbum\}/);
assert.match(controls, /trackCoverUrl=\{trackCoverUrl\}/);

for (const marker of [
    'qznb-screenshot-player',
    'qznb-player-cover',
    'qznb-player-wave',
    'qznb-player-progress',
    'qznb-player-transport',
    'seekBy(-10)',
    'seekBy(10)',
    'trackNavigation?.onPrev()',
    'trackNavigation?.onNext()',
    'onTogglePlay()',
]) {
    assert.ok(capsule.includes(marker), 'Missing mobile player behavior: ' + marker);
}

assert.equal((capsule.match(/className="qznb-player-transport-button/g) || []).length, 4);
assert.match(css, /Qianzhi screenshot-style mobile player card/);
assert.match(css, /prefers-reduced-motion:\s*reduce/);
assert.match(css, /\.qznb-player-wave-bar/);

console.log('Qianzhi screenshot-style mobile player checks passed.');
