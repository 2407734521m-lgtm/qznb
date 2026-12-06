import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Maximize, Minimize } from 'lucide-react';
import { hasBlockingWindow, isTextEntryTarget } from '../../utils/keyboardTargets';
import { setIsPanelOpen, useAppViewStore } from '../../stores/useAppViewStore';
import { usePlaybackStore } from '../../stores/usePlaybackStore';
import { PlayerState } from '../../types';
import {
    AUTO_ENTER_GESTURE_WINDOW_MS,
    DOUBLE_CLICK_GESTURE_WINDOW_MS,
    ESCAPE_SUPPRESSION_WINDOW_MS,
    QIANZHI_COMMAND_PALETTE_BODY_TESTID,
    QIANZHI_FULLSCREEN_CLASS,
    QIANZHI_FULLSCREEN_TOGGLE_TESTID,
    QIANZHI_FULLSCREEN_VISUAL_SURFACE_TESTID,
    hasOpenModalDialog,
    isCoarsePointerDevice,
    isFullscreenToggleKey,
    isPlayIntentFresh,
    shouldAutoEnterFullscreen,
    shouldRefreshPanelSnapshot,
    shouldSwallowFullscreenEscape,
} from './qianzhiFullscreen';
import type { QianzhiFullscreenMode } from './qianzhiFullscreen';

// Haloflux-style fullscreen for the web player: a visible toggle button, F key and
// double-click / double-tap on the visualizer all toggle it, like haloflux's
// double-click / F toggle. On touch-first devices playback starting also
// enters fullscreen by itself ("play = fullscreen"); pausing never exits,
// and a manual exit holds for the song that was playing, so the player never
// fights the user. The browser Fullscreen API hides the address bar and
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
    // Playback state drives the mobile auto-enter below (play = fullscreen).
    const playerState = usePlaybackStore(state => state.playerState);
    const currentSongId = usePlaybackStore(state => state.currentSong?.id ?? null);
    // Last real tap/keypress, for the auto-enter gesture check: a play tap
    // reaches the store through async audio work, so the effect checks
    // recency instead of requiring the request to sit in the handler.
    const lastInteractionMsRef = useRef(0);
    // When the user last tapped/pressed while nothing was playing: a play
    // intent. A slow song load can outlast the gesture window, so the
    // auto-enter effect accepts a fresh intent as the user's own play
    // action. Consumed when playback starts; cleared on manual exit.
    const playIntentMsRef = useRef(0);
    // Song that was playing when the user last left fullscreen by hand.
    // Auto-enter stays off for this song until the song changes or playback
    // stops (no current song); a different song plus a deliberate play tap
    // enters again. Null means no manual exit is being held against anyone.
    const manualExitSongIdRef = useRef<string | number | null>(null);
    const noteManualExit = useCallback(() => {
        manualExitSongIdRef.current = usePlaybackStore.getState().currentSong?.id ?? null;
        playIntentMsRef.current = 0;
    }, []);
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
    // Whether the player panel was open when the current click gesture on the
    // visual surface started. A double-click is two clicks before dblclick
    // fires, and each click's bubble onClick closes the open panel — so the
    // panel must be snapshotted on the gesture's first click (capture phase,
    // before React's onClick runs) and re-opened after the dblclick toggle,
    // or double-clicking would always shut a panel the user had open.
    const panelOpenAtGestureStartRef = useRef(false);
    // Same snapshot for the command palette: the clicks leading into a
    // double-click dismiss it (outside-click close), so it is read on the
    // gesture's first click and reopened after the toggle. The palette's
    // typed query does not survive its own close; reopening the root list
    // still beats losing the palette entirely to a fullscreen toggle.
    const paletteOpenAtGestureStartRef = useRef(false);
    // Gesture tracking for the palette snapshot and the palette-dismiss
    // double-click: the palette's backdrop takes the first click of a
    // double-click (dismissing the palette), so the native dblclick target
    // can miss the surface entirely. The snapshot therefore reads on any
    // click, and a surface click right after a palette-dismiss click counts
    // as the double-click's second half.
    const paletteSnapshotStaleRef = useRef(false);
    const lastGestureClickMsRef = useRef(0);
    const prevClickKindRef = useRef<'surface' | 'palette-dismiss' | 'other'>('other');
    const manualToggleAtMsRef = useRef(0);
    const lastSurfaceClickMsRef = useRef(0);
    // Set when a double-click gesture has been consumed: the next click
    // starts a new gesture and must snapshot fresh, even if it arrives
    // inside the gesture window of the previous gesture's last click.
    const panelSnapshotStaleRef = useRef(false);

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
                // Arm the window here, not only in the fullscreenchange
                // handler: by the time that event fires the mode is already
                // 'off', so its "still fullscreen" branch never runs and the
                // Escape that exited fullscreen would reach Folia's bridge
                // as navigate-back.
                suppressEscUntilRef.current = Date.now() + ESCAPE_SUPPRESSION_WINDOW_MS;
                setMode('off');
                noteManualExit();
            }
            return;
        }
        setMode('off');
        noteManualExit();
    }, [noteManualExit, setMode]);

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
            // No Fullscreen API at all (older iOS Safari): the class-only
            // fallback is the only way in, for manual and auto entry alike.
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
            // load the event can lag the element state by hundreds of ms. A
            // browser that silently refused (the request settled without an
            // element) gets the same immersive fallback as a rejection.
            if (document.fullscreenElement) {
                setMode('fullscreen');
            } else {
                setMode('fallback');
            }
        } catch (error) {
            console.warn('[QianzhiFullscreen] Failed to enter browser fullscreen:', error);
            // A duplicate request can reject after the first one already put
            // the browser fullscreen: only fall back when it really is not.
            // Auto-enter falls back too: its guards (coarse pointer, a fresh
            // gesture or play intent, no manual exit on this song, no
            // blocking window) already establish that the user asked for
            // playback, and phone WebViews reject the Fullscreen API
            // outright — without the fallback, "play = fullscreen" silently
            // never happens there. The immersive class alone still hides
            // the site chrome, and the embed bridge reports the immersive
            // state so the parent page can hide its own return pill.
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
        // Fullscreen belongs to the player view: the immersive class hides
        // the home/lattice layers, so navigating away while it is on (the
        // back button, history back) would land on a hidden home layer and
        // strand the user on a bare visualizer. Leaving the player view
        // ends fullscreen; coming back does not re-enter on its own —
        // auto-enter still needs a fresh play action.
        const unsubscribe = useAppViewStore.subscribe((state) => {
            if (state.view !== 'player' && modeRef.current !== 'off') {
                if (document.fullscreenElement) {
                    void document.exitFullscreen().catch(() => undefined);
                }
                setMode('off');
            }
        });
        return unsubscribe;
    }, [setMode]);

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
                // navigate-back. This branch covers the browser exiting on
                // its own (the user pressed Escape); exiting via the button
                // or F arms the same window in exitFullscreen() instead,
                // since the mode is already 'off' by the time this fires.
                // A deliberate second Escape after the window expires still
                // goes back.
                suppressEscUntilRef.current = Date.now() + ESCAPE_SUPPRESSION_WINDOW_MS;
                setMode('off');
                noteManualExit();
            }
        };
        document.addEventListener('fullscreenchange', syncFromBrowser);
        return () => document.removeEventListener('fullscreenchange', syncFromBrowser);
    }, [noteManualExit, setMode]);

    // A modal owns the keyboard whether or not it set
    // data-folia-keyboard-window: that marker is a convention and several
    // dialogs never set it, so the role-based check covers them too.
    const hasBlockingWindowOrDialog = () => hasBlockingWindow() || hasOpenModalDialog(document);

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
                hasBlockingWindow: hasBlockingWindowOrDialog(),
                isTextEntryTarget: isTextEntryTarget(event.target),
                mode: modeRef.current,
                nowMs: Date.now(),
                suppressUntilMs: suppressEscUntilRef.current,
            })) return;
            event.stopPropagation();
            event.stopImmediatePropagation();
            if (modeRef.current === 'fallback') {
                setMode('off');
                noteManualExit();
            }
        };
        document.addEventListener('keydown', onKeyDownCapture, true);
        return () => document.removeEventListener('keydown', onKeyDownCapture, true);
    }, [noteManualExit, setMode]);

    useEffect(() => {
        // Timestamp every real tap/keypress for the auto-enter gesture check.
        // A tap made while nothing is playing also records a play intent, so
        // a song that takes longer than the gesture window to load still
        // counts as the user's own play action when it finally starts.
        const markInteraction = () => {
            const nowMs = Date.now();
            lastInteractionMsRef.current = nowMs;
            if (usePlaybackStore.getState().playerState !== PlayerState.PLAYING) {
                playIntentMsRef.current = nowMs;
            }
        };
        window.addEventListener('pointerdown', markInteraction, true);
        window.addEventListener('keydown', markInteraction, true);
        return () => {
            window.removeEventListener('pointerdown', markInteraction, true);
            window.removeEventListener('keydown', markInteraction, true);
        };
    }, []);

    useEffect(() => {
        // Mobile auto-enter: playing means fullscreen. The user asked for
        // "play = fullscreen" on their phone, so a play tap hides the
        // browser chrome and the site chrome. Pausing never exits — exiting
        // stays manual (button / Esc / double-click) — and a track starting
        // on its own (auto-advance, autoplay) has neither a gesture nor a
        // play intent behind it, so it never yanks the user in. A play tap
        // whose song loads slowly still counts through the play intent, so
        // a slow network no longer skips the auto-enter.
        if (currentSongId === null) {
            manualExitSongIdRef.current = null;
        }
        if (playerState !== PlayerState.PLAYING) return;
        const nowMs = Date.now();
        const activation = (navigator as Navigator & { userActivation?: { isActive?: boolean } }).userActivation;
        const shouldEnter = shouldAutoEnterFullscreen({
            currentSongId,
            hasBlockingWindow: hasBlockingWindowOrDialog(),
            hasPlayIntent: isPlayIntentFresh({ intentMs: playIntentMsRef.current, nowMs }),
            hasUserGesture: activation?.isActive === true
                || nowMs - lastInteractionMsRef.current < AUTO_ENTER_GESTURE_WINDOW_MS,
            isCoarsePointer: isCoarsePointerDevice(),
            isFullscreen: modeRef.current !== 'off',
            manualExitSongId: manualExitSongIdRef.current,
        });
        // Playback starting consumes the intent either way: it must not
        // linger and pull a later auto-advance track into fullscreen.
        playIntentMsRef.current = 0;
        if (!shouldEnter) return;
        void enterFullscreen();
    }, [currentSongId, enterFullscreen, playerState]);

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
            // A modal, sheet or the command palette owns the keyboard: F there
            // belongs to it, not to fullscreen — same guard as the Escape path.
            // isTextEntryTarget (upstream) also covers combobox/menu/key-capture
            // targets, which the local isEditableTarget check missed.
            if (hasBlockingWindowOrDialog()) return;
            if (isFullscreenToggleKey(event.key, isTextEntryTarget(event.target))) {
                event.preventDefault();
                toggleFullscreen();
            }
        };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [toggleFullscreen]);

    useEffect(() => {
        // The clicks before a double-click already closed an open panel via
        // the surface onClick (and dismissed an open command palette); put
        // both back so double-clicking to toggle fullscreen never shuts what
        // the user had open. Mark the snapshots stale instead of clearing
        // them: the next gesture's first click must snapshot fresh even if
        // it lands inside the gesture window of this gesture's last click.
        const toggleWithRestore = () => {
            const wasPanelOpen = panelOpenAtGestureStartRef.current;
            const wasPaletteOpen = paletteOpenAtGestureStartRef.current;
            panelSnapshotStaleRef.current = true;
            paletteSnapshotStaleRef.current = true;
            toggleFullscreen();
            if (wasPanelOpen) {
                setIsPanelOpen(true);
            }
            if (wasPaletteOpen) {
                useAppViewStore.getState().requestCommandPalette('root');
            }
        };

        // Capture phase, before React's root-bubble onClick: snapshot whether
        // the player panel is open when a click gesture on the visual surface
        // starts. Only the gesture's first click is snapshotted — the second
        // click of a double-click arrives after the first click already
        // closed the panel, so reading the state then would always see it
        // shut. Clicks arriving inside the gesture window belong to the same
        // gesture and leave the snapshot alone — except the first click after
        // a double-click was consumed, which starts a new gesture even inside
        // the window (a fast double-click out right after a double-click in
        // would otherwise read the consumed snapshot and lose the panel).
        // The palette snapshot reads on any click, not just surface clicks:
        // with the palette open, its backdrop takes the gesture's first
        // click, and that click is the one that dismisses the palette.
        const onClickCapture = (event: MouseEvent) => {
            const target = event.target as Element | null;
            if (!target || typeof target.closest !== 'function') return;
            const now = Date.now();
            const paletteBody = document.querySelector(
                `[data-testid="${QIANZHI_COMMAND_PALETTE_BODY_TESTID}"]`,
            );
            if (shouldRefreshPanelSnapshot({
                gestureConsumed: paletteSnapshotStaleRef.current,
                lastClickMs: lastGestureClickMsRef.current,
                nowMs: now,
            })) {
                paletteOpenAtGestureStartRef.current = paletteBody !== null;
                // The panel snapshot rides along: a gesture that starts on
                // the palette backdrop never reaches the surface-click
                // snapshot below, but the panel state right now is still
                // the state the gesture started with.
                panelOpenAtGestureStartRef.current = useAppViewStore.getState().isPanelOpen;
                paletteSnapshotStaleRef.current = false;
                panelSnapshotStaleRef.current = false;
            }
            const prevClickMs = lastGestureClickMsRef.current;
            const prevClickKind = prevClickKindRef.current;
            lastGestureClickMsRef.current = now;
            const isSurfaceClick = target.closest(`[data-testid="${QIANZHI_FULLSCREEN_VISUAL_SURFACE_TESTID}"]`) !== null;
            const isPaletteDismissClick = paletteBody !== null && !isSurfaceClick
                && target.closest(`[data-testid="${QIANZHI_COMMAND_PALETTE_BODY_TESTID}"]`) === null;
            prevClickKindRef.current = isSurfaceClick ? 'surface' : isPaletteDismissClick ? 'palette-dismiss' : 'other';
            // Palette-dismiss double-click: the palette backdrop stays up
            // through both clicks of a double-click outside the palette, so
            // neither click lands on the surface and the native dblclick
            // target misses it too. Two dismiss clicks inside the window
            // are the user's double-click on the visual area with the
            // palette in the way: toggle, and restore the palette.
            if (isPaletteDismissClick && prevClickKind === 'palette-dismiss'
                && now - prevClickMs < DOUBLE_CLICK_GESTURE_WINDOW_MS) {
                manualToggleAtMsRef.current = now;
                toggleWithRestore();
                return;
            }
            if (!isSurfaceClick) return;
            if (shouldRefreshPanelSnapshot({
                gestureConsumed: panelSnapshotStaleRef.current,
                lastClickMs: lastSurfaceClickMsRef.current,
                nowMs: now,
            })) {
                panelOpenAtGestureStartRef.current = useAppViewStore.getState().isPanelOpen;
                panelSnapshotStaleRef.current = false;
            }
            lastSurfaceClickMsRef.current = now;
            // Palette-dismiss double-click: the first click dismissed the
            // palette instead of landing on the surface, so the native
            // dblclick target can miss the surface. A surface click landing
            // inside the double-click window right after it is the second
            // half of the user's double-click: toggle here, and let the
            // dblclick handler below skip the native event that follows.
            if (prevClickKind === 'palette-dismiss' && now - prevClickMs < DOUBLE_CLICK_GESTURE_WINDOW_MS) {
                manualToggleAtMsRef.current = now;
                toggleWithRestore();
            }
        };
        document.addEventListener('click', onClickCapture, true);

        const onDoubleClick = (event: MouseEvent) => {
            // The palette-dismiss path already toggled on the second click.
            if (Date.now() - manualToggleAtMsRef.current < DOUBLE_CLICK_GESTURE_WINDOW_MS) return;
            const target = event.target as Element | null;
            if (!target || typeof target.closest !== 'function') return;
            if (!target.closest(`[data-testid="${QIANZHI_FULLSCREEN_VISUAL_SURFACE_TESTID}"]`)) return;
            toggleWithRestore();
        };
        document.addEventListener('dblclick', onDoubleClick);
        return () => {
            document.removeEventListener('click', onClickCapture, true);
            document.removeEventListener('dblclick', onDoubleClick);
        };
    }, [toggleFullscreen]);

    const isActive = mode !== 'off';
    // Embedded in the main site, the parent's "返回 Class Memory" pill sits in
    // the same top-right corner and covers this button while fullscreen is
    // off (the pill hides itself once the bridge reports immersive). Step
    // down below the pill in that state; in fullscreen the pill is gone and
    // the button returns to the corner. z-[195] keeps the button tappable
    // over Folia's ponder tutorial hotspot (z-[190], same corner) while the
    // ponder stage itself (z-[220]) still covers it during a tutorial.
    const isEmbedded = typeof window !== 'undefined' && window.parent !== window;
    const steppedDownForPill = isEmbedded && !isActive;
    return (
        <button
            type="button"
            data-testid={QIANZHI_FULLSCREEN_TOGGLE_TESTID}
            aria-label={t(isActive ? 'ui.exitFullscreen' : 'ui.enterFullscreen')}
            title={t(isActive ? 'ui.exitFullscreen' : 'ui.enterFullscreen')}
            aria-pressed={isActive}
            onClick={toggleFullscreen}
            className="fixed z-[195] flex h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-black/45 text-white/85 shadow-[0_8px_24px_rgba(0,0,0,0.28)] backdrop-blur-md transition hover:bg-black/65 hover:text-white"
            style={{
                top: steppedDownForPill
                    ? 'calc(max(12px, env(safe-area-inset-top)) + 56px)'
                    : 'max(12px, env(safe-area-inset-top))',
                right: 'max(12px, env(safe-area-inset-right))',
            }}
        >
            {isActive ? <Minimize size={18} /> : <Maximize size={18} />}
        </button>
    );
};

export default QianzhiFullscreen;
