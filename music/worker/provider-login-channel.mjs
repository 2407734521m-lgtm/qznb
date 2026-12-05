// Worker wiring for the per-device login Durable Object: binds the generated
// Qishui/Bodian/Migu api creators into the channel class. The class itself
// lives in provider-login-channel-class.mjs so the Node test suite can import
// it without the generated TypeScript registries.
import {
  createQishuiApi,
  QISHUI_OPERATIONS,
  createBodianApi,
  BODIAN_OPERATIONS,
} from "../folia/worker/provider-modules.generated.ts";
import { createMiguApi, MIGU_OPERATIONS } from "../folia/worker/migu/modules.generated.ts";
import { ProviderLoginChannelBase } from "./provider-login-channel-class.mjs";

const OPERATIONS = { qishui: QISHUI_OPERATIONS, bodian: BODIAN_OPERATIONS, migu: MIGU_OPERATIONS };

export class ProviderLoginChannel extends ProviderLoginChannelBase {
  constructor(ctx, env) {
    super(ctx, env, {
      creators: { qishui: createQishuiApi, bodian: createBodianApi, migu: createMiguApi },
      operations: OPERATIONS,
    });
  }
}
