import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const musicDir = path.resolve(scriptDir, '..');
const foliaDir = path.join(musicDir, 'folia');

async function writeCopiedSource(sourcePath, targetPath) {
    const source = await fs.readFile(sourcePath, 'utf8');
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    let current = null;
    try { current = await fs.readFile(targetPath, 'utf8'); }
    catch (error) { if (error?.code !== 'ENOENT') throw error; }
    if (current === source) return;
    if (current !== null) {
        throw new Error('Refusing to overwrite different Qianzhi fullscreen source: ' + targetPath);
    }
    await fs.writeFile(targetPath, source, 'utf8');
}

function replaceOnce(source, needle, replacement, label) {
    if (source.includes(replacement)) return source;
    const first = source.indexOf(needle);
    if (first < 0 || source.indexOf(needle, first + needle.length) >= 0) {
        throw new Error('Qianzhi fullscreen overlay expected one unambiguous ' + label + ' anchor.');
    }
    return source.slice(0, first) + replacement + source.slice(first + needle.length);
}

// Haloflux-style fullscreen for the web player: the Fullscreen API hides the
// browser chrome, and the immersive class hides the home/lattice walls, wall
// tools and scratchpad, so only the visualizer, the player capsule and the
// open player panel fill the viewport. Nothing is unmounted, so exiting
// restores the exact previous layout and playback keeps running.
const qianzhiDir = path.join(foliaDir, 'src/components/qianzhi');
await writeCopiedSource(
    path.join(musicDir, 'overlays/QianzhiFullscreen.tsx'),
    path.join(qianzhiDir, 'QianzhiFullscreen.tsx'),
);
await writeCopiedSource(
    path.join(musicDir, 'overlays/qianzhiFullscreen.ts'),
    path.join(qianzhiDir, 'qianzhiFullscreen.ts'),
);

const appPath = path.join(foliaDir, 'src/App.tsx');
let app = await fs.readFile(appPath, 'utf8');
const importAnchor = "import PlayerPanel from './components/app/PlayerPanel';";
const importLine = "import QianzhiFullscreen from './components/qianzhi/QianzhiFullscreen';";
if (!app.includes(importLine)) {
    app = replaceOnce(app, importAnchor, importAnchor + '\n' + importLine, 'App fullscreen import');
}
const mountAnchor = [
    "            {currentView === 'player' && !(isLyricMatchOpen && isLocalPlaybackSong(currentSong)) && (",
    '                <PlayerPanel model={playerPanelModel} />',
    '            )}',
].join('\n');
const mountReplacement = mountAnchor + '\n\n            {/* Haloflux-style fullscreen: visible toggle, F key and double-click on the visualizer. */}\n            <QianzhiFullscreen />';
if (!app.includes('<QianzhiFullscreen />')) {
    app = replaceOnce(app, mountAnchor, mountReplacement, 'App fullscreen mount');
}
await fs.writeFile(appPath, app, 'utf8');

// The immersive class only hides chrome; the player, capsule, lyrics, queue and
// volume all stay mounted and keep working in and out of fullscreen.
const cssPath = path.join(foliaDir, 'src/index.css');
let css = await fs.readFile(cssPath, 'utf8');
const cssMarker = '/* Qianzhi fullscreen (haloflux-style) */';
if (!css.includes(cssMarker)) {
    css += `
${cssMarker}
html.qz-immersive-fullscreen,
html.qz-immersive-fullscreen body,
html.qz-immersive-fullscreen #root {
    height: 100dvh;
}

html.qz-immersive-fullscreen [data-wall-handoff-layer="home"],
html.qz-immersive-fullscreen [data-wall-handoff-layer="lattice"],
html.qz-immersive-fullscreen [data-wall-tools-dock],
html.qz-immersive-fullscreen .scratchpad-root {
    display: none !important;
}
`;
    await fs.writeFile(cssPath, css, 'utf8');
}

// Mobile web-app metas: upstream already ships theme-color, mobile-web-app-capable
// and apple-mobile-web-app-capable; viewport-fit=cover comes from the safe-area
// overlay when it runs first, so only add what is still missing here.
const indexPath = path.join(foliaDir, 'index.html');
let index = await fs.readFile(indexPath, 'utf8');
if (!index.includes('viewport-fit=cover')) {
    index = replaceOnce(index,
        '<meta name="viewport" content="width=device-width, initial-scale=1.0" />',
        '<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />',
        'viewport meta');
}
const requiredMetas = [
    '<meta name="theme-color" content="#09090b" />',
    '<meta name="mobile-web-app-capable" content="yes" />',
    '<meta name="apple-mobile-web-app-capable" content="yes" />',
    '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />',
];
for (const meta of requiredMetas) {
    if (!index.includes(meta)) {
        index = replaceOnce(index, '</head>', '    ' + meta + '\n  </head>', 'head for ' + meta);
    }
}
await fs.writeFile(indexPath, index, 'utf8');

// Focused regression test for the toggle decision logic (enter vs exit, and the
// typing guard that keeps F from hijacking text input).
const testPath = path.join(foliaDir, 'test/unit/qianzhiFullscreen/qianzhiFullscreen.test.ts');
const testSource = `import { describe, expect, it } from 'vitest';
import {
    ESCAPE_SUPPRESSION_WINDOW_MS,
    QIANZHI_FULLSCREEN_CLASS,
    QIANZHI_FULLSCREEN_TOGGLE_TESTID,
    isFullscreenToggleKey,
    resolveFullscreenToggleAction,
    shouldSwallowFullscreenEscape,
} from '@/components/qianzhi/qianzhiFullscreen';

describe('Qianzhi haloflux-style fullscreen helpers', () => {
    it('exits when already fullscreen, enters otherwise', () => {
        expect(resolveFullscreenToggleAction(true)).toBe('exit');
        expect(resolveFullscreenToggleAction(false)).toBe('enter');
    });

    it('toggles on f or F outside editable targets', () => {
        expect(isFullscreenToggleKey('f', false)).toBe(true);
        expect(isFullscreenToggleKey('F', false)).toBe(true);
        expect(isFullscreenToggleKey('g', false)).toBe(false);
    });

    it('never hijacks F while typing', () => {
        expect(isFullscreenToggleKey('f', true)).toBe(false);
        expect(isFullscreenToggleKey('F', true)).toBe(false);
    });

    it('keeps the immersive class and toggle test id stable for the overlay CSS and UI tests', () => {
        expect(QIANZHI_FULLSCREEN_CLASS).toBe('qz-immersive-fullscreen');
        expect(QIANZHI_FULLSCREEN_TOGGLE_TESTID).toBe('qz-fullscreen-toggle');
    });

    it('swallows Escape while fullscreen or in fallback mode', () => {
        const base = { hasBlockingWindow: false, isTextEntryTarget: false, nowMs: 1000, suppressUntilMs: 0 };
        expect(shouldSwallowFullscreenEscape({ ...base, mode: 'fullscreen' })).toBe(true);
        expect(shouldSwallowFullscreenEscape({ ...base, mode: 'fallback' })).toBe(true);
    });

    it('swallows the Escape that just exited fullscreen, but only inside the window', () => {
        const base = { hasBlockingWindow: false, isTextEntryTarget: false, mode: 'off' as const };
        expect(shouldSwallowFullscreenEscape({ ...base, nowMs: 1000, suppressUntilMs: 1000 + ESCAPE_SUPPRESSION_WINDOW_MS - 1 })).toBe(true);
        expect(shouldSwallowFullscreenEscape({ ...base, nowMs: 1000 + ESCAPE_SUPPRESSION_WINDOW_MS, suppressUntilMs: 1000 + ESCAPE_SUPPRESSION_WINDOW_MS })).toBe(false);
        expect(shouldSwallowFullscreenEscape({ ...base, nowMs: 2000, suppressUntilMs: 0 })).toBe(false);
    });

    it('never swallows Escape for a blocking window or a text-entry target', () => {
        const base = { mode: 'fullscreen' as const, nowMs: 1000, suppressUntilMs: 0 };
        expect(shouldSwallowFullscreenEscape({ ...base, hasBlockingWindow: true, isTextEntryTarget: false })).toBe(false);
        expect(shouldSwallowFullscreenEscape({ ...base, hasBlockingWindow: false, isTextEntryTarget: true })).toBe(false);
    });
});
`;
let existingTest = '';
try { existingTest = await fs.readFile(testPath, 'utf8'); }
catch (error) { if (error?.code !== 'ENOENT') throw error; }
if (existingTest && existingTest !== testSource) {
    throw new Error('Refusing to overwrite an existing fullscreen test with different contents.');
}
if (!existingTest) {
    await fs.mkdir(path.dirname(testPath), { recursive: true });
    await fs.writeFile(testPath, testSource, 'utf8');
}

console.log('Applied haloflux-style fullscreen toggle to Folia (button, F key, visualizer double-click).');
