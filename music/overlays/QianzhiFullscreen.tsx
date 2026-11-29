import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Maximize, Minimize } from 'lucide-react';
import { hasBlockingWindow, isTextEntryTarget } from '../../utils/keyboardTargets';
import {
    ESCAPE_SUPPRESSION_WINDOW_MS,
    QIANZHI_FULLSCREEN_CLASS,
    QIANZHI_FULLSCREEN_TOGGLE_TESTID,
    QIANZHI_FULLSCREEN_VISUAL_SURFACE_TESTID,
    isEditableTarget,
    isFullscreenToggleKey,
    shouldSwallowFullscreenEscape,
} from './qianzhiFullscreen';
import type { QianzhiFullscreenMode } from './qianzhiFullscreen';

// Haloflux-style fullscreen for the web player: a visible toggle button, F key and
// double-click / double-tap on the visualizer all toggle it, like haloflux's
// double-click / F toggle. The browser Fullscreen API hides the address bar and
// the immersive class hides the home/lattice walls, wall tools and scratchpad,
// so only the visualizer, the player capsule and the open player panel fill
// the viewport at 100dvh. Exiting restores the exact previous layout: nothing
// is unmounted, the chrome is only hidden by CSS while the class is present.
// Browsers without the Fullscreen API (older iOS Safari) get the fallback
// immersive mode: same hidden chrome, same exit paths, no browser fullscreen.
type FullscreenMode = QianzhiFullscreenMode;

const QianzhiFullscreen: React.FC = () => {
    const { t } = useTranslation();
    const [mode, setModeState] = useState<FullscreenMode>('off');
    const modeRef = useRef<FullscreenMode>('off');
    // After the browser leaves fullscreen, the Escape press that exited it
    // can still be delivered to the page: Folia's playback bridge then reads
    // a null fullscreenElement and turns the press into navigate-back. Arm a
    // short window in which such a press is swallowed instead.
    const suppressEscUntilRef = useRef(0);
    // A requestFullscreen() call resolves asynchronously: a second toggle pressed
    // before the fullscreenchange event fires must not fire a second request.
    // A duplicate request rejects, and the rejection must not flip the mode to
    // the fallback while the browser is actually fullscreen.
    const enteringRef = useRef(false);

    const setMode = useCallback((next: FullscreenMode) => {
        modeRef.current = next;
        setModeState(next);
        document.documentElement.classList.toggle(QIANZHI_FULLSCREEN_CLASS, next !== 'off');
    }, []);

    const exitFullscreen = useCallback(async () => {
        if (document.fullscreenElement) {
            try {
                await document.exitFullscreen();
            } catch (error) {
                console.warn('[QianzhiFullscreen] Failed to exit browser fullscreen:', error);
            }
            // Sync immediately instead of waiting for fullscreenchange: under
            // load the event can lag the element state by hundreds of ms.
            if (!document.fullscreenElement) {
                setMode('off');
            }
            return;
        }
        setMode('off');
    }, [setMode]);

    const enterFullscreen = useCallback(async () => {
        if (document.fullscreenElement) {
            setMode('fullscreen');
            return;
        }
        if (enteringRef.current) return;
        const element = document.documentElement as HTMLElement & {
            webkitRequestFullscreen?: () => Promise<void> | void;
        };
        const request = element.requestFullscreen ?? element.webkitRequestFullscreen;
        if (!request) {
            setMode('fallback');
            return;
        }
        enteringRef.current = true;
        try {
            const result = request.call(element);
            if (result && typeof (result as Promise<void>).catch === 'function') {
                await result;
            }
            // Sync immediately instead of waiting for fullscreenchange: under
            // load the event can lag the element state by hundreds of ms. If
            // the browser silently refused, the mode stays off and nothing is hidden.
            if (document.fullscreenElement) {
                setMode('fullscreen');
            }
        } catch (error) {
            console.warn('[QianzhiFullscreen] Failed to enter browser fullscreen:', error);
            // A duplicate request can reject after the first one already put
            // the browser fullscreen: only fall back when it really is not.
            if (!document.fullscreenElement) {
                setMode('fallback');
            }
        } finally {
            enteringRef.current = false;
        }
    }, [setMode]);

    const toggleFullscreen = useCallback(() => {
        if (modeRef.current !== 'off') {
            void exitFullscreen();
            return;
        }
        void enterFullscreen();
    }, [enterFullscreen, exitFullscreen]);

    useEffect(() => {
        const syncFromBrowser = () => {
            enteringRef.current = false;
            if (document.fullscreenElement) {
                setMode('fullscreen');
                return;
            }
            // Esc in real fullscreen reaches here; the fallback mode has no
            // browser event, so it is only cleared by its own key handler.
            if (modeRef.current === 'fullscreen') {
                // The Escape press that exited fullscreen may still be
                // delivered after this event: swallow it for a short window
                // so Folia's playback bridge does not turn it into
                // navigate-back. Exiting via the button arms the same window;
                // a deliberate second Escape after it expires still goes back.
                suppressEscUntilRef.current = Date.now() + ESCAPE_SUPPRESSION_WINDOW_MS;
                setMode('off');
            }
        };
        document.addEventListener('fullscreenchange', syncFromBrowser);
        return () => document.removeEventListener('fullscreenchange', syncFromBrowser);
    }, [setMode]);

    useEffect(() => {
        // Capture phase, before Folia's window bubble-phase key handlers:
        // swallow an Escape that only means "exit fullscreen", so it never
        // reaches the playback bridge as navigate-back. Deliberately no
        // preventDefault: the navigation is caused by Folia's handler, not
        // by a default action, so stopping propagation is enough — and a
        // preventDefault on Escape must never be the thing standing between
        // the user and the browser leaving fullscreen.
        const onKeyDownCapture = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            if (!shouldSwallowFullscreenEscape({
                hasBlockingWindow: hasBlockingWindow(),
                isTextEntryTarget: isTextEntryTarget(event.target),
                mode: modeRef.current,
                nowMs: Date.now(),
                suppressUntilMs: suppressEscUntilRef.current,
            })) return;
            event.stopPropagation();
            event.stopImmediatePropagation();
            if (modeRef.current === 'fallback') {
                setMode('off');
            }
        };
        document.addEventListener('keydown', onKeyDownCapture, true);
        return () => document.removeEventListener('keydown', onKeyDownCapture, true);
    }, [setMode]);

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
            if (isFullscreenToggleKey(event.key, isEditableTarget(event.target))) {
                event.preventDefault();
                toggleFullscreen();
            }
        };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [toggleFullscreen]);

    useEffect(() => {
        const onDoubleClick = (event: MouseEvent) => {
            const target = event.target as Element | null;
            if (!target || typeof target.closest !== 'function') return;
            if (!target.closest(`[data-testid="${QIANZHI_FULLSCREEN_VISUAL_SURFACE_TESTID}"]`)) return;
            toggleFullscreen();
        };
        document.addEventListener('dblclick', onDoubleClick);
        return () => document.removeEventListener('dblclick', onDoubleClick);
    }, [toggleFullscreen]);

    const isActive = mode !== 'off';
    return (
        <button
            type="button"
            data-testid={QIANZHI_FULLSCREEN_TOGGLE_TESTID}
            aria-label={t(isActive ? 'ui.exitFullscreen' : 'ui.enterFullscreen')}
            title={t(isActive ? 'ui.exitFullscreen' : 'ui.enterFullscreen')}
            aria-pressed={isActive}
            onClick={toggleFullscreen}
            className="fixed z-[90] flex h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-black/45 text-white/85 shadow-[0_8px_24px_rgba(0,0,0,0.28)] backdrop-blur-md transition hover:bg-black/65 hover:text-white"
            style={{
                top: 'max(12px, env(safe-area-inset-top))',
                right: 'max(12px, env(safe-area-inset-right))',
            }}
        >
            {isActive ? <Minimize size={18} /> : <Maximize size={18} />}
        </button>
    );
};

export default QianzhiFullscreen;
