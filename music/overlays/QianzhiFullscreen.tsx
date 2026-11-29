import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Maximize, Minimize } from 'lucide-react';
import {
    QIANZHI_FULLSCREEN_CLASS,
    QIANZHI_FULLSCREEN_TOGGLE_TESTID,
    QIANZHI_FULLSCREEN_VISUAL_SURFACE_TESTID,
    isEditableTarget,
    isFullscreenToggleKey,
} from './qianzhiFullscreen';

// Haloflux-style fullscreen for the web player: a visible toggle button, F key and
// double-click / double-tap on the visualizer all toggle it, like haloflux's
// double-click / F toggle. The browser Fullscreen API hides the address bar and
// the immersive class hides the home/lattice walls, wall tools and scratchpad,
// so only the visualizer, the player capsule and the open player panel fill
// the viewport at 100dvh. Exiting restores the exact previous layout: nothing
// is unmounted, the chrome is only hidden by CSS while the class is present.
// Browsers without the Fullscreen API (older iOS Safari) get the fallback
// immersive mode: same hidden chrome, same exit paths, no browser fullscreen.
type FullscreenMode = 'off' | 'fullscreen' | 'fallback';

const QianzhiFullscreen: React.FC = () => {
    const { t } = useTranslation();
    const [mode, setModeState] = useState<FullscreenMode>('off');
    const modeRef = useRef<FullscreenMode>('off');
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
                setMode('off');
            }
        };
        document.addEventListener('fullscreenchange', syncFromBrowser);
        return () => document.removeEventListener('fullscreenchange', syncFromBrowser);
    }, [setMode]);

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
            if (event.key === 'Escape' && modeRef.current === 'fallback') {
                setMode('off');
                return;
            }
            if (isFullscreenToggleKey(event.key, isEditableTarget(event.target))) {
                event.preventDefault();
                toggleFullscreen();
            }
        };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [setMode, toggleFullscreen]);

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
