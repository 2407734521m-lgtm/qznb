// Pure helpers for the haloflux-style fullscreen toggle (Qianzhi music overlay).
// Kept free of DOM access so the decision logic is unit-testable without a browser.

export const QIANZHI_FULLSCREEN_CLASS = 'qz-immersive-fullscreen';
export const QIANZHI_FULLSCREEN_TOGGLE_TESTID = 'qz-fullscreen-toggle';
export const QIANZHI_FULLSCREEN_VISUAL_SURFACE_TESTID = 'player-visual-surface';

// The Fullscreen API is not available everywhere (older iOS Safari): the caller
// falls back to the immersive CSS class alone, which still hides the site chrome.
export const resolveFullscreenToggleAction = (isFullscreen: boolean): 'enter' | 'exit' => (
    isFullscreen ? 'exit' : 'enter'
);

// 'f' toggles fullscreen like haloflux, but never while the user is typing.
export const isFullscreenToggleKey = (key: string, isTextEntryTarget: boolean): boolean => (
    !isTextEntryTarget && (key === 'f' || key === 'F')
);

export type QianzhiFullscreenMode = 'off' | 'fullscreen' | 'fallback';

// How long after the browser leaves fullscreen an Escape press is still
// treated as the same press that exited it, rather than a fresh "go back".
export const ESCAPE_SUPPRESSION_WINDOW_MS = 500;

// How long after a tap/keypress a playback start still counts as the user's
// own play action. requestFullscreen needs transient user activation, and a
// play tap reaches the store through async audio work, so the auto-enter
// effect checks recency instead of requiring the call to sit inside the
// event handler.
export const AUTO_ENTER_GESTURE_WINDOW_MS = 3000;

// A real modal dialog owns the keyboard even when it never set
// data-folia-keyboard-window: that marker is a Folia convention, and
// several dialogs never set it (StudioWindow, PlaybackEntryViewPrompt and
// the TUI alert dialogs). A bare role="dialog" without aria-modal is a
// popover or picker, not a modal, so it does not count. Elements that are
// mounted but not shown (display:none) do not count either — the check
// reads the computed style, which jsdom also answers, so this stays
// unit-testable. Takes the document explicitly instead of reading the
// global, for the same reason.
export const hasOpenModalDialog = (doc: Document = document): boolean => {
    const dialogs = doc.querySelectorAll('[role="dialog"][aria-modal="true"], [role="alertdialog"]');
    for (const dialog of dialogs) {
        const style = doc.defaultView?.getComputedStyle(dialog);
        if (style && (style.display === 'none' || style.visibility === 'hidden')) continue;
        return true;
    }
    return false;
};

// True on touch-first devices (phones/tablets). Auto-enter is mobile-only:
// on desktop an automatic fullscreen on every play would surprise.
export const isCoarsePointerDevice = (): boolean => (
    typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(pointer: coarse)').matches
);

// Should playback starting right now pull the player into fullscreen?
// Suppressed when already in, when a window owns the keyboard, when the
// user just left fullscreen by hand on this same song, and when the start
// had no user gesture behind it (auto-advance, autoplay). Pausing never
// exits — exiting stays manual — so this only ever enters.
export const shouldAutoEnterFullscreen = ({
    currentSongId,
    hasBlockingWindow,
    hasUserGesture,
    isCoarsePointer,
    isFullscreen,
    manualExitSongId,
}: {
    currentSongId: string | number | null;
    hasBlockingWindow: boolean;
    hasUserGesture: boolean;
    isCoarsePointer: boolean;
    isFullscreen: boolean;
    manualExitSongId: string | number | null;
}): boolean => {
    if (isFullscreen) return false;
    if (!isCoarsePointer) return false;
    if (hasBlockingWindow) return false;
    if (manualExitSongId !== null && manualExitSongId === currentSongId) return false;
    if (!hasUserGesture) return false;
    return true;
};

// Longest gap between the two clicks of one double-click gesture. The panel
// snapshot for a double-click is taken on the gesture's first click (capture
// phase, before React's bubble onClick closes the panel); a second click
// arriving inside this window belongs to the same gesture and must not
// overwrite the snapshot with the already-closed state.
export const DOUBLE_CLICK_GESTURE_WINDOW_MS = 500;

// Whether a click on the visual surface should (re-)take the panel snapshot.
// A click arriving after the gesture window expired starts a new gesture and
// snapshots fresh; so does the first click after a double-click was already
// consumed — the double-click handler re-opened the panel, and without a
// fresh snapshot the next gesture would read the consumed (false) value and
// lose the panel on a fast double-click out. Clicks inside the window belong
// to the same gesture and leave the snapshot alone.
export const shouldRefreshPanelSnapshot = ({
    gestureConsumed,
    lastClickMs,
    nowMs,
}: {
    gestureConsumed: boolean;
    lastClickMs: number;
    nowMs: number;
}): boolean => gestureConsumed || nowMs - lastClickMs > DOUBLE_CLICK_GESTURE_WINDOW_MS;

// Should an Escape keydown be swallowed so it only exits fullscreen?
// Folia's playback bridge resolves Escape from document.fullscreenElement at
// handler time: when the browser has already exited fullscreen before the
// keydown is delivered, it reads null and turns the press into navigate-back,
// landing one view back instead of staying in place. Swallowing covers both
// delivery orders: while fullscreen is active, and inside the short window
// after the browser just exited. A modal/sheet that owns the keyboard, or a
// text-entry target, keeps the key: Escape there belongs to the window or
// the field, not to fullscreen exit.
export const shouldSwallowFullscreenEscape = ({
    hasBlockingWindow,
    isTextEntryTarget,
    mode,
    nowMs,
    suppressUntilMs,
}: {
    hasBlockingWindow: boolean;
    isTextEntryTarget: boolean;
    mode: QianzhiFullscreenMode;
    nowMs: number;
    suppressUntilMs: number;
}): boolean => {
    if (hasBlockingWindow || isTextEntryTarget) return false;
    if (mode === 'fullscreen' || mode === 'fallback') return true;
    return nowMs < suppressUntilMs;
};

export const isEditableTarget = (target: EventTarget | null): boolean => {
    if (!(target instanceof HTMLElement)) return false;
    if (target.isContentEditable) return true;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
};
