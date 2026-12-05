# Music site deployment

The music hostname is isolated from the existing site:

- Web app: `music.qianzhi.pw`
- Runtime/build environment: Node.js 24+
- Hosting runtime: Cloudflare Workers + Static Assets
- Production Worker: `qianzhi-music`
- Preview Worker: `qianzhi-music-preview`
- Source: Folia `v0.7.29`, pinned in `music/folia`

## Build locally

From the repository root:

```bash
git submodule update --init --recursive
node music/scripts/apply-folia-mobile-gestures.mjs
node music/scripts/apply-qianzhi-account.mjs
cd music/folia
npm ci
cd ../..
node music/scripts/apply-folia-netease-workers.mjs
node music/scripts/apply-folia-kugou-workers.mjs
node music/scripts/apply-folia-qishui-workers.mjs
node music/scripts/apply-folia-bodian-workers.mjs
node music/scripts/test-provider-logins.mjs
node music/scripts/test-free-music-api.mjs
node music/scripts/apply-folia-free-catalog.mjs
cd music/folia
npm install --no-save --package-lock=false --ignore-scripts @supabase/supabase-js@2.119.0
npm run typecheck
npm run test:unit -- test/unit/components/playerSwipe.test.ts
npm run test:unit -- test/unit/qianzhiAccount/loginMethod.test.ts
VITE_QQ_API_BASE=/api/qq VITE_NETEASE_API_BASE=/api/netease VITE_KUGOU_API_BASE=/api/kugou VITE_QISHUI_API_BASE=/api/qishui VITE_BODIAN_API_BASE=/api/bodian VITE_QZNB_SUPABASE_URL=https://ldypnxxxgscibopgiaso.supabase.co VITE_QZNB_SUPABASE_ANON_KEY=YOUR_PUBLIC_ANON_KEY npm run build
```

The overlays apply the Lark swipe resolver to Folia's existing mobile player capsule and add the optional Qianzhi account row to Settings → Help → About. The music account uses the same Supabase Auth user pool as the main site, but it stores a separate local session. It is not seamless SSO; a user signs in once on the music hostname. Music playback remains available without an account.

The Supabase browser client is pinned at `@supabase/supabase-js@2.119.0`. The account panel requires the public anon/publishable key. Never supply a service-role key or any privileged server key to `VITE_*` variables.

## Preview first — no production DNS

The preview config is `music/wrangler.preview.jsonc`. It creates a separate Worker named `qianzhi-music-preview` with `workers.dev` enabled and **no custom domain route**.

From `music/folia`, after authenticating Wrangler:

```bash
npx wrangler@4.120.0 deploy --config ../wrangler.preview.jsonc
```

The first deployed URL is the preview's `workers.dev` hostname. Verify this URL before touching the production hostname:

- `/healthz` and static app loading
- `/api/qq/login/channels` includes `qqmusic` (QQ Music App scan channel)
- `/api/netease/healthz` reports the allowlisted upstream API routes
- `/api/kugou/healthz`, `/api/qishui/healthz`, `/api/bodian/healthz` report their adapters configured
- Kugou, Qishui and Bodian QR key/create/check steps and search return waiting states and results
- Bodian preview audio plays through `/api/media/bodian` with Range (`206`) and CORS headers
- `/api/free-music/search?q=...` returns only audio items with an accepted Creative Commons / public-domain license
- NetEase QR login, search, song detail, playback URL and lyrics
- Kugou and QQ search/playback behavior
- lyrics, playlist and mobile touch interactions
- Qianzhi email and username login, session persistence, and local-only sign-out
- error states when the QQ service or Supabase is unavailable

The GitHub Actions workflow `.github/workflows/deploy-music.yml` automatically deploys pushes to this feature branch to the isolated **preview** Worker. A manual `workflow_dispatch` run also offers a required target choice and defaults to **preview**. Select **production** only after the preview has been tested and explicitly approved; that target uses `music/wrangler.jsonc` and activates the `music.qianzhi.pw` custom domain.

## Qianzhi account and GitHub secrets

Before production deployment, add the project's public anon/publishable key as the GitHub Actions repository secret `QZNB_SUPABASE_ANON_KEY`. It is a browser-visible public key, not a service-role key. The Supabase URL is configured in the workflow.

The manual deployment workflow requires these repository secrets:
- `CLOUDFLARE_API_TOKEN`
- `CLOUDFLARE_ACCOUNT_ID`
- `QQ_SESSION_SECRET`
- `MUSIC_PROVIDER_SESSION_SECRET`
- `QZNB_SUPABASE_ANON_KEY`

Do not put `QQ_SESSION_SECRET` or `MUSIC_PROVIDER_SESSION_SECRET` in `VITE_*` variables, frontend source, Git, or public build logs. They are stored as Cloudflare Worker secrets for whichever target you publish. `MUSIC_PROVIDER_SESSION_SECRET` signs the Qishui/Bodian device tokens and media-proxy URLs and seals their account sessions in Durable Object storage; rotating it signs out every web Qishui/Bodian device channel and invalidates outstanding media URLs.

Both Wrangler configs bind two Durable Objects with a `new_sqlite_classes` migration (`v1`): `QQ_QR_CHANNEL` (`QqQrChannel`, enables the QQ Music App scan channel) and `PROVIDER_LOGIN_CHANNEL` (`ProviderLoginChannel`, one login channel per Qishui/Bodian browser device). The workflow installs the provider secret after the first deploy and republishes, the same two-step pattern as the QQ secret.

## Free legal music catalog

The Web build includes an accountless `免费曲库` provider backed by Internet Archive audio items with an explicit accepted Creative Commons or public-domain license. Search rows link to the license and source item. Audio is played directly from the official source URL; it is not proxied or rehosted. Jamendo is an optional second source. Its official API requires a free read-only developer Client ID; add it to the preview Worker as a secret with `npx wrangler@4.120.0 secret put JAMENDO_CLIENT_ID --config music/wrangler.preview.jsonc`. Configure production only after separately approving production deployment. Jamendo queries request non-commercial Creative Commons tracks (`ccnc=true`) and use the official `audio` stream field, never `audiodownload`. Without the Jamendo secret, Internet Archive remains available.

These sources are not a replacement for a mainstream commercial catalog. Items without an explicit accepted license are omitted. Follow each track's license and attribution terms; non-commercial restrictions still apply.

## Sync server

The Sync Server is a separate service and is not included in this first Web Worker. It needs a separate Worker, D1 database, `SYNC_TOKEN`, and a separate hostname/configuration. Do not expose its token in the browser.

## Safety and scope

The preview and production music Workers are separate from the existing `qianzhi.pw` and `admin.qianzhi.pw` Workers. The music deployment does not modify the production Supabase schema.

No production deployment should be considered complete until preview, provider, account and mobile checks pass.

### Provider login verification status

Kugou, Qishui and Bodian web login channels and the QQ Music App scan channel are implemented as build overlays plus Worker adapters (`music/worker/kugou-api-adapter.mjs`, `music/worker/provider-api-adapter.mjs`, `music/worker/provider-login-channel.mjs`). Kugou runs the pinned KuGouMusicApi modules statelessly with per-browser device cookies and passes the visitor IP to the upstream risk service. Qishui and Bodian keep one Durable Object per browser device because their protocol packages hold pending QR state in memory; account sessions are AES-GCM-sealed into DO storage and the browser holds only an HMAC device token. Audio URLs from all three providers are rewritten to signed same-origin `/api/media/<provider>` URLs (two-hour expiry, per-provider host allowlist, Range passthrough) because the Folia audio element requires CORS and the provider CDNs do not send it.

Local Workers-runtime checks have confirmed the QR key/create/check steps, search, the QQ `qqmusic` channel listing, and Bodian preview playback through the media proxy. Real-device QR sign-in for Kugou, Qishui, Bodian and the QQ Music App, signed-in playback, Bodian full-track playback (the upstream restricts it to mainland-China IPs), and Kugou `register_dev` reliability with real visitor IPs still require on-device verification; do not treat those paths as production-ready until they pass.

### NetEase preview verification status

The isolated preview has confirmed the Express/Workers adapter, health check, allowlisted search, song metadata, lyrics, and SVG QR request routes. XEAPI's X25519 key exchange is implemented with Web Crypto because the Workers Node compatibility layer does not provide `crypto.diffieHellman()`. The upstream anonymous-registration route has returned business code `400` during recent checks, and the sample track URL checks returned `url: null` / `code: 404`. Do not treat playback as production-ready until a real account QR sign-in and an eligible track return an actual audio URL and play successfully in the browser.
