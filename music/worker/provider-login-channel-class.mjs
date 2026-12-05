// Durable Object holding one browser device's Qishui/Bodian/Migu login state.
// The protocol packages keep pending QR sessions in memory, so one api instance per
// device lives here; the account session is sealed with AES-GCM into DO storage and
// restored after eviction. Pending QR state is memory-only (five-minute TTL; QR
// polling keeps the object warm, and an eviction simply expires the code).
//
// Requests are serialized through a promise chain (B7): an upstream await must
// not let a second operation interleave and overwrite the first one's session
// write-back. Persists are chained the same way and guarded by revision, so a
// slow storage write can never land after a newer one. Identity alone is
// never persisted (S9): the sealed snapshot is written only when a session
// actually changes, and anonymous read-only traffic leaves storage untouched.
//
// The api creators are injected (provider-login-channel.mjs wires the real
// generated registries) so this class stays importable by the Node tests.
import { sealSession, unsealSession, isValidDeviceId } from "./provider-token.mjs";
import { describeErrorForLog } from "./netease-security.mjs";

const SESSION_STORAGE_KEY = "provider-session-v1";

const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
});

export class ProviderLoginChannelBase {
  constructor(ctx, env, { creators, operations }) {
    this.ctx = ctx;
    this.env = env;
    this.creators = creators;
    this.operations = operations;
    this.provider = null;
    this.deviceId = null;
    this.api = null;
    this.session = null;
    this.revision = 0;
    this.persistedRevision = 0;
    this.queue = Promise.resolve();
    this.persistQueue = Promise.resolve();
    this.loaded = ctx.blockConcurrencyWhile(async () => {
      const sealed = await ctx.storage.get(SESSION_STORAGE_KEY);
      if (typeof sealed === "string" && env.MUSIC_PROVIDER_SESSION_SECRET) {
        const restored = await unsealSession(env.MUSIC_PROVIDER_SESSION_SECRET, sealed);
        if (restored && typeof restored === "object") {
          this.provider = restored.provider || null;
          this.deviceId = restored.deviceId || null;
          this.session = restored.session || null;
          this.revision = Number.isSafeInteger(restored.revision) ? restored.revision : 0;
          this.persistedRevision = this.revision;
        }
      }
    });
  }

  persist() {
    const secret = this.env.MUSIC_PROVIDER_SESSION_SECRET;
    if (!secret) return;
    // Chain the writes and snapshot at execution time: bursts coalesce into
    // the newest state, and the revision guard drops any write that a newer
    // revision has already superseded.
    this.persistQueue = this.persistQueue.then(async () => {
      if (this.revision <= this.persistedRevision) return;
      const snapshot = {
        provider: this.provider,
        deviceId: this.deviceId,
        session: this.session,
        revision: this.revision,
      };
      try {
        await this.ctx.storage.put(SESSION_STORAGE_KEY, await sealSession(secret, snapshot));
        this.persistedRevision = snapshot.revision;
      } catch (error) {
        console.error("[provider-login] session persist failed:", describeErrorForLog(error));
      }
    });
    this.ctx.waitUntil(this.persistQueue);
  }

  sessionsRepository() {
    const channel = this;
    return {
      get deviceId() { return channel.deviceId; },
      get revision() { return channel.revision; },
      get() { return channel.session; },
      set(session) {
        channel.session = session;
        channel.revision += 1;
        channel.persist();
      },
      clear() {
        channel.session = null;
        channel.revision += 1;
        channel.persist();
      },
    };
  }

  ensureApi() {
    if (this.api) return this.api;
    const sessions = this.sessionsRepository();
    if (this.provider === "qishui") {
      this.api = this.creators.qishui({
        deviceId: this.deviceId,
        sessions,
        fetch: (url, options = {}) => fetch(url, { ...options, credentials: "omit" }),
      });
    } else if (this.provider === "migu") {
      this.api = this.creators.migu({ deviceId: this.deviceId, sessions });
    } else {
      this.api = this.creators.bodian({ deviceId: this.deviceId, sessions });
    }
    return this.api;
  }

  async fetch(request) {
    await this.loaded;
    const task = this.queue.then(() => this.handleFetch(request));
    this.queue = task.catch(() => undefined);
    return task;
  }

  async handleFetch(request) {
    if (request.method !== "POST") return json(405, { ok: false, error: { code: "unsupported", message: "Method not allowed" } });
    const provider = request.headers.get("x-provider") || "";
    const deviceId = request.headers.get("x-device-id") || "";
    if (!Object.hasOwn(this.operations, provider) || !isValidDeviceId(provider, deviceId)) {
      return json(400, { ok: false, error: { code: "unsupported", message: "Invalid provider device" } });
    }
    if (this.provider && (this.provider !== provider || this.deviceId !== deviceId)) {
      return json(409, { ok: false, error: { code: "unavailable", message: "Login channel identity mismatch" } });
    }
    if (!this.provider) {
      // Identity is re-supplied by the adapter on every request and only
      // reaches storage as part of a real session snapshot (S9).
      this.provider = provider;
      this.deviceId = deviceId;
    }
    let body;
    try {
      body = await request.json();
    } catch {
      return json(400, { ok: false, error: { code: "invalid-response", message: "Invalid request body" } });
    }
    const operation = body?.operation;
    if (!this.operations[provider].includes(operation)) {
      return json(400, { ok: false, error: { code: "unsupported", message: "Unsupported operation" } });
    }
    const params = body?.params && typeof body.params === "object" && !Array.isArray(body.params) ? body.params : {};
    const clientIp = request.headers.get("x-client-ip") || "";
    try {
      const result = await this.ensureApi().request(operation, params, { clientIp });
      return json(200, result);
    } catch (error) {
      console.error("[provider-login] operation failed:", { provider, operation, error: describeErrorForLog(error) });
      return json(200, { ok: false, error: { code: "invalid-response", message: "Provider operation failed" } });
    }
  }
}
