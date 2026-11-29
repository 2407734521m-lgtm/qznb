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

export const isEditableTarget = (target: EventTarget | null): boolean => {
    if (!(target instanceof HTMLElement)) return false;
    if (target.isContentEditable) return true;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
};
