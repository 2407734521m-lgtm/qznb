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
const originalApp = app;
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
if (app !== originalApp) {
    await fs.writeFile(appPath, app, 'utf8');
}

// Upstream's player back button is hover-only: it reveals when the pointer
// moves into the top-left hotspot, and touch has no hover, so on phones the
// button stays at opacity 0 with pointer-events none and the player page
// has no visible way back to the library. Keep it always visible on
// coarse-pointer (touch) devices; desktop hover behavior is unchanged.
const chromePath = path.join(foliaDir, 'src/components/visualizer/usePlayerChrome.tsx');
let chrome = await fs.readFile(chromePath, 'utf8');
const originalChrome = chrome;
const backVisibilityAnchor = '    const isBackButtonVisible = props?.alwaysShowBackButton || showBackButton;';
const backVisibilityReplacement = [
    "    const isCoarsePointer = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;",
    '    const isBackButtonVisible = props?.alwaysShowBackButton || showBackButton || isCoarsePointer;',
].join('\n');
if (!chrome.includes('isCoarsePointer')) {
    chrome = replaceOnce(chrome, backVisibilityAnchor, backVisibilityReplacement, 'player back button touch visibility');
}
if (chrome !== originalChrome) {
    await fs.writeFile(chromePath, chrome, 'utf8');
}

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
const originalIndex = index;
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
if (index !== originalIndex) {
    await fs.writeFile(indexPath, index, 'utf8');
}

// Focused regression test for the toggle decision logic (enter vs exit, and the
// typing guard that keeps F from hijacking text input).
const testPath = path.join(foliaDir, 'test/unit/qianzhiFullscreen/qianzhiFullscreen.test.ts');
const testSource = `// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
    AUTO_ENTER_GESTURE_WINDOW_MS,
    DOUBLE_CLICK_GESTURE_WINDOW_MS,
    ESCAPE_SUPPRESSION_WINDOW_MS,
    PLAY_INTENT_WINDOW_MS,
    QIANZHI_FULLSCREEN_CLASS,
    QIANZHI_FULLSCREEN_TOGGLE_TESTID,
    hasOpenModalDialog,
    isCoarsePointerDevice,
    isEditableTarget,
    isFullscreenToggleKey,
    isPlayIntentFresh,
    resolveFullscreenToggleAction,
    shouldAutoEnterFullscreen,
    shouldRefreshPanelSnapshot,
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

    it('detects editable targets for the typing guard', () => {
        expect(isEditableTarget(document.createElement('input'))).toBe(true);
        expect(isEditableTarget(document.createElement('textarea'))).toBe(true);
        expect(isEditableTarget(document.createElement('select'))).toBe(true);
        // No contenteditable assertion: jsdom 24 does not implement
        // isContentEditable at all, so that branch is only exercisable in a
        // real browser (covered by the Playwright fullscreen pass).
        expect(isEditableTarget(document.createElement('div'))).toBe(false);
        expect(isEditableTarget(document.createElement('button'))).toBe(false);
        expect(isEditableTarget(null)).toBe(false);
    });

    it('keeps the double-click gesture window at the OS double-click interval', () => {
        expect(DOUBLE_CLICK_GESTURE_WINDOW_MS).toBe(500);
    });

    it('refreshes the panel snapshot for a new gesture, not for the second click of one', () => {
        // A click long after the previous one starts a new gesture.
        expect(shouldRefreshPanelSnapshot({ gestureConsumed: false, lastClickMs: 1000, nowMs: 2000 })).toBe(true);
        // The second click of the same double-click must not overwrite the
        // snapshot with the already-closed panel.
        expect(shouldRefreshPanelSnapshot({ gestureConsumed: false, lastClickMs: 1000, nowMs: 1200 })).toBe(false);
        // The first click after a double-click was consumed starts a new
        // gesture even inside the window — otherwise a fast double-click
        // out right after a double-click in reads the consumed snapshot and
        // loses the panel.
        expect(shouldRefreshPanelSnapshot({ gestureConsumed: true, lastClickMs: 1000, nowMs: 1200 })).toBe(true);
    });

    it('auto-enters on a phone play tap with a gesture behind it', () => {
        const base = {
            currentSongId: 'song-1',
            hasBlockingWindow: false,
            hasPlayIntent: false,
            hasUserGesture: true,
            isCoarsePointer: true,
            isFullscreen: false,
            manualExitSongId: null,
        };
        expect(shouldAutoEnterFullscreen(base)).toBe(true);
        expect(shouldAutoEnterFullscreen({ ...base, isFullscreen: true })).toBe(false);
        expect(shouldAutoEnterFullscreen({ ...base, isCoarsePointer: false })).toBe(false);
        expect(shouldAutoEnterFullscreen({ ...base, hasBlockingWindow: true })).toBe(false);
        expect(shouldAutoEnterFullscreen({ ...base, hasUserGesture: false })).toBe(false);
    });

    it('auto-enters on a pending play intent when the gesture window already expired', () => {
        const base = {
            currentSongId: 'song-1',
            hasBlockingWindow: false,
            hasPlayIntent: true,
            hasUserGesture: false,
            isCoarsePointer: true,
            isFullscreen: false,
            manualExitSongId: null,
        };
        // A slow-loading song still counts as the user's own play action.
        expect(shouldAutoEnterFullscreen(base)).toBe(true);
        // The intent never overrides the other guards.
        expect(shouldAutoEnterFullscreen({ ...base, isCoarsePointer: false })).toBe(false);
        expect(shouldAutoEnterFullscreen({ ...base, hasBlockingWindow: true })).toBe(false);
        expect(shouldAutoEnterFullscreen({ ...base, manualExitSongId: 'song-1' })).toBe(false);
    });

    it('keeps a play intent fresh only inside its window', () => {
        expect(isPlayIntentFresh({ intentMs: 1000, nowMs: 1000 })).toBe(true);
        expect(isPlayIntentFresh({ intentMs: 1000, nowMs: 1000 + PLAY_INTENT_WINDOW_MS - 1 })).toBe(true);
        expect(isPlayIntentFresh({ intentMs: 1000, nowMs: 1000 + PLAY_INTENT_WINDOW_MS })).toBe(false);
        // No intent recorded.
        expect(isPlayIntentFresh({ intentMs: 0, nowMs: 1000 })).toBe(false);
    });

    it('auto-enter stays off for the song the user just left fullscreen on', () => {
        const base = {
            currentSongId: 'song-1',
            hasBlockingWindow: false,
            hasPlayIntent: false,
            hasUserGesture: true,
            isCoarsePointer: true,
            isFullscreen: false,
            manualExitSongId: 'song-1',
        };
        expect(shouldAutoEnterFullscreen(base)).toBe(false);
        // A different song plus a deliberate play tap enters again.
        expect(shouldAutoEnterFullscreen({ ...base, currentSongId: 'song-2' })).toBe(true);
        // No manual exit held: nothing is suppressed.
        expect(shouldAutoEnterFullscreen({ ...base, manualExitSongId: null })).toBe(true);
    });

    it('keeps the auto-enter gesture window short', () => {
        expect(AUTO_ENTER_GESTURE_WINDOW_MS).toBe(3000);
    });

    it('reports a coarse pointer only where the device has one', () => {
        // jsdom has no touch primary input, so this is false here; the true
        // branch is exercised by the Playwright mobile-width pass.
        expect(isCoarsePointerDevice()).toBe(false);
    });

    it('never swallows Escape for a blocking window or a text-entry target', () => {
        const base = { mode: 'fullscreen' as const, nowMs: 1000, suppressUntilMs: 0 };
        expect(shouldSwallowFullscreenEscape({ ...base, hasBlockingWindow: true, isTextEntryTarget: false })).toBe(false);
        expect(shouldSwallowFullscreenEscape({ ...base, hasBlockingWindow: false, isTextEntryTarget: true })).toBe(false);
    });

    it('sees a real modal dialog even when it never set the keyboard-window marker', () => {
        expect(hasOpenModalDialog(document)).toBe(false);
        const dialog = document.createElement('div');
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-modal', 'true');
        document.body.appendChild(dialog);
        try {
            expect(hasOpenModalDialog(document)).toBe(true);
        } finally {
            dialog.remove();
        }
        expect(hasOpenModalDialog(document)).toBe(false);
    });

    it('counts an alert dialog, but not a bare popover or a hidden dialog', () => {
        const alert = document.createElement('div');
        alert.setAttribute('role', 'alertdialog');
        document.body.appendChild(alert);
        try {
            expect(hasOpenModalDialog(document)).toBe(true);
        } finally {
            alert.remove();
        }
        // A popover/picker is role="dialog" without aria-modal: not a modal.
        const popover = document.createElement('div');
        popover.setAttribute('role', 'dialog');
        document.body.appendChild(popover);
        try {
            expect(hasOpenModalDialog(document)).toBe(false);
        } finally {
            popover.remove();
        }
        // Mounted but display:none is not an open dialog.
        const hidden = document.createElement('div');
        hidden.setAttribute('role', 'dialog');
        hidden.setAttribute('aria-modal', 'true');
        hidden.style.display = 'none';
        document.body.appendChild(hidden);
        try {
            expect(hasOpenModalDialog(document)).toBe(false);
        } finally {
            hidden.remove();
        }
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
