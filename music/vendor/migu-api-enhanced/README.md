# Vendored: migu-api-enhanced (subset)

Source: https://github.com/Domdkw/migu-music-api-enhanced — actually
https://github.com/Domdkw/miguMusic-api-enhanced, pinned commit `b74100a`
(package version 2.28.4, not yet on npm; npm 2.28.3 has PQ-hardcoded URL
quality and unencoded search keywords).

License: MIT (see `LICENSE`, Copyright (c) 2026 Domdkw). Only the modules
the Folia Migu whitelist needs are vendored; the upstream Hono service layer
is deliberately not used (its in-memory cache keys include the pacmtoken).

Build-time patches are applied by
`music/scripts/apply-folia-migu-workers.mjs` when copying this tree into
`music/folia/worker/migu-sdk/`:

- `h5fetch`: axios adapter narrowed to `fetch`, `cache: 'no-store'`
  fetch option removed, per-request context (real client IP passthrough and
  stable device id) via AsyncLocalStorage, robust Set-Cookie parsing.
- `device`: `getDeviceId()` returns the session-stable id from context.
- `login_phone` / `login_np`: `Host` header removed; RSA via
  `utils/rsa-bigint.ts` (BigInt PKCS#1 v1.5, same `RSAKey`
  setPublic/encrypt surface) instead of the upstream `rsalib.js`, which
  rewrites `globalThis.navigator`/`window` and pulls in crypto-js.
- Copied files get a `// @ts-nocheck` header so Folia's strict typecheck
  does not re-litigate upstream types; the bundler still compiles them.

To upgrade: replace this directory with the newer upstream `src/modules`,
`src/utils`, `src/types` subset, keep `utils/rsa-bigint.ts`, re-run the
apply script and `music/scripts/test-migu.mjs`.
