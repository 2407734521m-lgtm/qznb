# Music open-source components

This folder prepares the independent `music.qianzhi.pw` service. It pins Folia as the complete Web music-player base and vendors selected reusable source modules from other open-source players.

## Runtime base

- Folia: `v0.7.29`
- Pinned commit: `4c4c3c3befee3f3305832fff958f14167e8d7537`
- Location: `music/folia` Git submodule
- Build: Node.js 24+
- Runtime: Cloudflare Workers + Static Assets
- Isolated worker name: `qianzhi-music`
- Custom domain: `music.qianzhi.pw`

The pin was advanced after reviewing the v0.7.29 release notes and comparing it with v0.7.28: Lattice radio wall, Metaphor lyric style, shuffle options and the line-level TTML fix. The settings touch-targets overlay needed anchor updates for this release (the settings search field moved to `SettingsSearchField.tsx`); the overlay will be validated again by CI.

See [Folia upstream and license](FOLIA_UPSTREAM.md) and [deployment instructions](DEPLOYMENT.md).

## Album-art-reactive player background

The default player background is Folia's existing Monet mode with the `cover-derived` source and `full-overlay` layout. It uses the displayed track's actual cover art—including portrait and people-focused covers—and crossfades when the track changes. The build-time overlay changes only the default for installations without a saved background choice; an explicit user-selected background remains respected. The maintained overlay is `scripts/apply-folia-cover-following-background.mjs`.


## Screenshot-style mobile player card

The compact mobile capsule expands into a dark translucent album-art card with track metadata, a playback spectrum, a seek bar, ten-second backward/forward seeking, previous/next track controls and play/pause. It reuses Folia's current playback state, queue, analyser and transport callbacks. The overlay is maintained in `scripts/apply-folia-screenshot-player.mjs` and is applied in both the music verification and deployment workflows. It changes only the expanded compact/mobile presentation; the collapsed capsule and desktop player stay on Folia's existing layout.

## Main-site account connection

An optional Settings → Help → About account row uses the existing Qianzhi Supabase Auth project. It supports email login and the main site's username-login Edge Function, stores a separate `qznb-music-auth-v1` session, and clears only that local session on sign-out. It shares the same Supabase user ID but is not seamless SSO; the user signs in once on the music hostname. Playback remains available without login. The build-time overlay is applied by `scripts/apply-qianzhi-account.mjs`; the GitHub deploy workflow expects the public key in `QZNB_SUPABASE_ANON_KEY`. Never use a service-role key in the frontend.

## Vendored source modules

### Lark
- Upstream: https://github.com/ca-x/lark
- Source commit: `c5ae829dae661446e090014637d44ae0e1017ea1`
- License: AGPL-3.0
- Copied: mobile mini-player component and touch-swipe gesture resolver
- Original `LICENSE` and `NOTICE.md` retained under `vendor/lark/`

### Listen1
- Upstream: https://github.com/listen1/listen1_chrome_extension
- Source commit: `3f24efa045125875a609dcb0f3f3f0be4edb8b37`
- License: MIT
- Copied: NetEase, QQ Music, Kugou, Kuwo and Migu provider adapters
- Original MIT license retained under `vendor/listen1/LICENSE`

## Folia host overlay

The original Lark player component depends on Lark-specific types, theme styles and Phosphor icons, while Folia already has its own integrated player capsule and playback store. To avoid mounting a second player UI, `scripts/apply-folia-mobile-gestures.mjs` applies the Lark swipe resolver to Folia's existing capsule at build time.

The overlay enables:
- Swipe right / left to move to the previous / next track while in the player view
- Swipe up to expand the capsule or enter the player view
- Swipe down to collapse the expanded capsule
- Existing seek-track and button touches are excluded, so the gesture layer does not steal their interactions

The overlay is idempotent, validates its source anchors, and creates a focused unit test inside the checked-out Folia submodule. Both verification and deployment workflows apply it before typecheck/build. The pinned Folia upstream source itself is not modified.

## Main-site persistent player integration

The main Qianzhi site opens this service in a persistent, hidden cross-origin iframe after the user enters the Music page. Route changes only move the iframe off-screen; they do not unmount its browsing context or create a second audio element. A small bridge is applied to Folia's app-level overlay and synchronizes only the current track metadata, playback state, queue availability, progress and transport commands with the exact Qianzhi main-site origins.

- Main-site parent origins allowed by the music Worker: `https://qianzhi.pw` and `https://www.qianzhi.pw` only.
- Parent-to-child and child-to-parent messages validate both the exact origin and `event.source`; the protocol is versioned and exposes only play/pause, previous/next and seek.
- The Worker adds a restrictive `frame-ancestors` directive to HTML responses and removes `X-Frame-Options` only for those HTML responses. Other CSP directives are retained.
- The main-site bridge is presentation and transport only. Folia remains the single audio engine and queue owner.
- This is strictly an in-site UI integration. It does not register system media controls, alter other apps, or add Android system-level playback integration.
- If the bridge cannot connect, the embedded page offers an explicit fallback to open the music service separately.

The maintained overlay source lives at `music/overlays/QianzhiEmbedBridge.tsx`; `music/scripts/apply-qianzhi-embed-bridge.mjs` applies it to the pinned Folia checkout during both verification and deployment. The pinned upstream commit is not changed.

## Integration status

- Current preview verification: the Workers adapter, 52 allowlisted routes, QR SVG rendering, search, song details and lyrics have returned successful responses. XEAPI now uses Web Crypto X25519 instead of the unsupported Node `diffieHellman()` call. QR polling also relays NetEase's original rejected status/body so Folia can distinguish transient network failures from expired codes and account risk-control responses. The upstream guest-registration route has returned business code `400` in recent tests, and test tracks have returned `url: null` / `code: 404`; therefore actual playable audio URLs and signed-in account playback are **not yet verified**. Availability remains dependent on NetEase's own account, catalog, region and rights responses.


- Folia's own playback state, queue, player and audio pipeline remain the runtime foundation.
- Lark's gesture resolver is now connected through the build-time host overlay; the complete Lark mini-player component remains vendored for further review, not mounted as a duplicate player.
- Folia's NetEase API `v4.41.1` is exposed through an isolated Express 5 / Cloudflare Node HTTP adapter at `/api/netease`. The build overlay limits requests to the exact provider routes used by Folia, uses Axios's Fetch adapter instead of Node sockets, removes temporary-file state and outbound proxy options, and keeps login cookies in the browser session. QR login, search, song URL and all upstream behaviors still require live preview validation; no provider is considered production-ready before those checks pass.
- Kugou, Qishui and Bodian web login channels are wired the same way: build overlays patch the pinned Folia packages for Workers (Fetch-based HTTP, SVG QR rendering, Workers-safe fetch options), a stateless adapter serves 35 allowlisted Kugou routes at `/api/kugou`, per-device Durable Object channels serve Qishui and Bodian at `/api/qishui` and `/api/bodian`, and the QQ Music App scan channel is enabled by binding its Durable Object. Provider audio URLs are rewritten through a signed same-origin media proxy so the CORS-bound audio element can play them. Local Workers-runtime checks pass for the QR steps, search and Bodian preview playback; real-device QR sign-in, signed-in playback, Bodian full-track region limits and Kugou device-registration reliability with real visitor IPs are **not yet verified**.
- Listen1's copied master adapters are pinned to a repository revision last updated on 2025-06-17. Folia already has native NetEase, QQ and Kugou providers; the copied adapters for those services are not needed for a second implementation. Kuwo and Migu are the unique candidate additions, but their copied code depends on legacy browser-extension globals and provider endpoints. They need current endpoint tests and native Folia provider adapters before being enabled in Cloudflare Workers.

## Login expansion, batch 2

Batch 1 (Kugou, Qishui, Bodian, QQ Music App scan login) is live since 2026-12-06 (PR #899). Batch 2 was re-verified on 2026-12-31 and **none of its five platforms can be built for the web build for free**: Spotify and Apple Music need paid accounts (Premium + own developer app, $99/year MusicKit); YouTube Music search answers but its player endpoint returns `UNPLAYABLE` with zero formats without a BotGuard poToken, which cannot be minted in Workers; Feiniu Music needs the user's own public fnOS NAS and its provider is desktop-only; Navidrome needs no code at all — it is already in Folia's web Settings → Integrations (server URL, username, password, test connection) and only waits for the user to have a server. Migu stays cancelled. Full evidence, unblock conditions and a re-runnable probe live in [BATCH2_LOGIN_VERDICT.md](BATCH2_LOGIN_VERDICT.md) and `scripts/verify-batch2-conditions.mjs`.

Do not present an unverified provider as working. Do not remove upstream licenses or notices. The music service remains non-commercial under the Folia project's usage statement. Publish the full corresponding source and applicable notices for the modified hosted service.
