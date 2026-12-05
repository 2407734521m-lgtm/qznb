// Durable Object holding one browser device's Qishui/Bodian login state.
// The protocol packages keep pending QR sessions in memory, so one api instance per
// device lives here; the account session is sealed with AES-GCM into DO storage and
// restored after eviction. Pending QR state is memory-only (five-minute TTL; QR
// polling keeps the object warm, and an eviction simply expires the code).
import {
  createQishuiApi,
  QISHUI_OPERATIONS,
  createBodianApi,
  BODIAN_OPERATIONS,
} from "../folia/worker/provider-modules.generated.ts";
import { createMiguApi, MIGU_OPERATIONS } from "../folia/worker/migu/modules.generated.ts";
import { sealSession, unsealSession, isValidDeviceId } from "./provider-token.mjs";

const SESSION_STORAGE_KEY = "provider-session-v1";
const OPERATIONS = { qishui: QISHUI_OPERATIONS, bodian: BODIAN_OPERATIONS, migu: MIGU_OPERATIONS };

const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
});

export class ProviderLoginChannel {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.provider = null;
    this.deviceId = null;
    this.api = null;
    this.session = null;
    this.revision = 0;
    // Migu SMS send-code rate record ({ phoneHash, lastSentAt, dayKey, dayCount });
    // only the phone hash is stored, never the number itself.
    this.miguRate = null;
    this.loaded = ctx.blockConcurrencyWhile(async () => {
      const sealed = await ctx.storage.get(SESSION_STORAGE_KEY);
      if (typeof sealed === "string" && env.MUSIC_PROVIDER_SESSION_SECRET) {
        const restored = await unsealSession(env.MUSIC_PROVIDER_SESSION_SECRET, sealed);
        if (restored && typeof restored === "object") {
          this.provider = restored.provider || null;
          this.deviceId = restored.deviceId || null;
          this.session = restored.session || null;
          this.revision = Number.isSafeInteger(restored.revision) ? restored.revision : 0;
          this.miguRate = restored.miguRate && typeof restored.miguRate === "object" ? restored.miguRate : null;
        }
      }
    });
  }

  persist() {
    const secret = this.env.MUSIC_PROVIDER_SESSION_SECRET;
    if (!secret) return;
    const snapshot = {
      provider: this.provider,
      deviceId: this.deviceId,
      session: this.session,
      revision: this.revision,
      miguRate: this.miguRate,
    };
    this.ctx.waitUntil((async () => {
      try {
        await this.ctx.storage.put(SESSION_STORAGE_KEY, await sealSession(secret, snapshot));
      } catch (error) {
        console.error("[provider-login] session persist failed:", error);
      }
    })());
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
      getRate() { return channel.miguRate; },
      setRate(rate) {
        channel.miguRate = rate;
        channel.revision += 1;
        channel.persist();
      },
    };
  }

  ensureApi() {
    if (this.api) return this.api;
    const sessions = this.sessionsRepository();
    if (this.provider === "qishui") {
      this.api = createQishuiApi({
        deviceId: this.deviceId,
        sessions,
        fetch: (url, options = {}) => fetch(url, { ...options, credentials: "omit" }),
      });
    } else if (this.provider === "migu") {
      this.api = createMiguApi({ deviceId: this.deviceId, sessions });
    } else {
      this.api = createBodianApi({ deviceId: this.deviceId, sessions });
    }
    return this.api;
  }

  async fetch(request) {
    await this.loaded;
    if (request.method !== "POST") return json(405, { ok: false, error: { code: "unsupported", message: "Method not allowed" } });
    const provider = request.headers.get("x-provider") || "";
    const deviceId = request.headers.get("x-device-id") || "";
    if (!OPERATIONS[provider] || !isValidDeviceId(provider, deviceId)) {
      return json(400, { ok: false, error: { code: "unsupported", message: "Invalid provider device" } });
    }
    if (this.provider && (this.provider !== provider || this.deviceId !== deviceId)) {
      return json(409, { ok: false, error: { code: "unavailable", message: "Login channel identity mismatch" } });
    }
    if (!this.provider) {
      this.provider = provider;
      this.deviceId = deviceId;
      this.persist();
    }
    let body;
    try {
      body = await request.json();
    } catch {
      return json(400, { ok: false, error: { code: "invalid-response", message: "Invalid request body" } });
    }
    const operation = body?.operation;
    if (!OPERATIONS[provider].includes(operation)) {
      return json(400, { ok: false, error: { code: "unsupported", message: "Unsupported operation" } });
    }
    const params = body?.params && typeof body.params === "object" && !Array.isArray(body.params) ? body.params : {};
    const clientIp = request.headers.get("x-client-ip") || "";
    try {
      const result = await this.ensureApi().request(operation, params, { clientIp });
      return json(200, result);
    } catch (error) {
      console.error("[provider-login] operation failed:", { provider, operation, error });
      return json(200, { ok: false, error: { code: "invalid-response", message: "Provider operation failed" } });
    }
  }
}
