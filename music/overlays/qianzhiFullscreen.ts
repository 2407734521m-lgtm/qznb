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
export const isFullscreenToggleKey = (key: string, isEditableTarget: boolean): boolean => (
    !isEditableTarget && (key === 'f' || key === 'F')
);

export type QianzhiFullscreenMode = 'off' | 'fullscreen' | 'fallback';

// How long after the browser leaves fullscreen an Escape press is still
// treated as the same press that exited it, rather than a fresh "go back".
export const ESCAPE_SUPPRESSION_WINDOW_MS = 500;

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
