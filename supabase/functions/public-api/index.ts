// 工单 #55 第 15 批（538~546）：开放 API Edge Function public-api。
//
// 直接抄 Kong（https://github.com/Kong/kong，Apache-2.0）的 key-auth +
// rate-limiting 插件模型，按原样逐行移植成 Deno Edge Function，只改必须
// 适配本站的地方（Supabase 表代替 Kong 的 DB、SHA-256 哈希比对代替明文
// 比对、公开 RPC 前置验签改由本函数内的 internal_verify_api_key 承担）。
// 见 THIRD_PARTY_NOTICES.md 与 docs/wo55-big15-openapi-contract.md。
//
// 逐项出处（上游 main 分支，2026-12-31 实查）：
//   * key-auth（kong/plugins/key-auth）：key_names 默认 `apikey` 查询参数
//     与 `X-API-Key` 等头——本函数同款认法：`X-API-Key` 头优先，
//     `apikey` 查询参数次之；无 Key 回 401（Kong 同款：WWW-Authenticate 头
//     + 401）；Key 不存在 / 已吊销 / 已过期回 401。
//   * rate-limiting（kong/plugins/rate-limiting）：按 consumer / credential
//     计数，超限回 429 + `RateLimit-Limit` / `RateLimit-Remaining` /
//     `RateLimit-Reset` 头——本函数同款（窗口 60 秒，限额取 Key 的
//     per_minute_limit；Reset 为窗口剩余秒数）。
//   * 权限范围：Kong 的 ACL 插件按 consumer 分组放行——本批 scopes 即此模型
//     的移植：`posts.read`（公开动态列表）、`members.stats`（成员统计）；
//     范围不对回 403（Kong ACL 同款 403）。
//   * 用量：每次调用记一行 api_key_usage（endpoint、状态码），由
//     internal_log_api_key_usage 写；Key 未知时无 key_id 可记，只记 401 不记行。
//
// 触发身份：verify_jwt=false（调用方没有本站 JWT，Key 本身就是凭证；同款
// 先例 recruit-apply 公开入口 --no-verify-jwt）。部署命令：
//   supabase functions deploy public-api --no-verify-jwt
// 公开读只开放只读类两项（543），不开放写接口。
//
// 路由（pathname 后缀）：
// - GET /posts?limit=20：公开动态列表（section='feed'、未删、可见）。
// - GET /members/stats：成员统计（入班总数）。
// - POST /verify：只验 Key，返回 {valid, scopes, per_minute_limit, ...}，
//   供调用方在正式调公开接口前自查（541 的 verify_api_key 即本函数的验签步骤）。
// - GET /ping：部署 tick 用，只回 {ok:true}，不认 Key、不读库。
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-api-key',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

// Kong key-auth 的 key_names 同款：X-API-Key 头优先，apikey 查询参数次之。
function extractApiKey(req: Request): string {
  const fromHeader = req.headers.get('x-api-key')?.trim();
  if (fromHeader) return fromHeader;
  const fromQuery = new URL(req.url).searchParams.get('apikey')?.trim();
  if (fromQuery) return fromQuery;
  return '';
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function response(body: unknown, status = 200, extraHeaders: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extraHeaders },
  });
}

type Db = ReturnType<typeof createClient>;

type VerifyResult = {
  valid: boolean;
  reason?: string;
  key_id?: number;
  consumer_id?: number;
  scopes?: string[];
  per_minute_limit?: number;
  used_in_window?: number;
};

async function verifyKey(admin: Db, rawKey: string): Promise<VerifyResult> {
  const hash = await sha256Hex(rawKey);
  const { data, error } = await admin.rpc('internal_verify_api_key', { p_key_hash: hash });
  if (error || !data || typeof data !== 'object') {
    console.error('internal_verify_api_key failed', error?.message);
    return { valid: false, reason: 'verify failed' };
  }
  return data as VerifyResult;
}

async function logUsage(admin: Db, keyId: number, endpoint: string, statusCode: number) {
  const { error } = await admin.rpc('internal_log_api_key_usage', {
    p_key_id: keyId,
    p_endpoint: endpoint,
    p_status_code: statusCode,
  });
  if (error) console.error('log api usage failed', keyId, endpoint, error.message);
}

// Kong rate-limiting 同款 429 头：窗口 60 秒。
function rateLimitHeaders(limit: number, used: number): Record<string, string> {
  return {
    'RateLimit-Limit': String(limit),
    'RateLimit-Remaining': String(Math.max(0, limit - used - 1)),
    'RateLimit-Reset': '60',
    'Retry-After': '60',
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) {
    return response({ error: 'Supabase 函数环境变量未配置。' }, 500);
  }
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  const pathname = new URL(req.url).pathname;
  const route = pathname.replace(/^.*\/public-api/, '') || '/';

  // ping：部署 tick 用，不认 Key、不读库。
  if (route === '/ping') {
    return response({ ok: true, at: new Date().toISOString() });
  }

  if (!['/posts', '/members/stats', '/verify'].includes(route)) {
    return response({ error: 'unknown route' }, 404);
  }
  if (route === '/verify' && req.method !== 'POST') {
    return response({ error: 'Method not allowed' }, 405);
  }
  if (route !== '/verify' && req.method !== 'GET') {
    return response({ error: 'Method not allowed' }, 405);
  }

  const rawKey = extractApiKey(req);
  if (!rawKey) {
    return response({ error: 'missing api key' }, 401, { 'WWW-Authenticate': 'Key realm="public-api"' });
  }
  const verified = await verifyKey(admin, rawKey);
  if (!verified.valid) {
    if (verified.reason === 'rate limited' && verified.key_id) {
      await logUsage(admin, verified.key_id, route === '/posts' ? 'posts' : 'members.stats', 429);
      return response(
        { error: 'rate limited', per_minute_limit: verified.per_minute_limit },
        429,
        rateLimitHeaders(verified.per_minute_limit ?? 60, verified.used_in_window ?? 0),
      );
    }
    return response({ error: verified.reason ?? 'invalid api key' }, 401, { 'WWW-Authenticate': 'Key realm="public-api"' });
  }
  const keyId = verified.key_id!;
  const scopes = verified.scopes ?? [];

  // POST /verify：只验 Key，不读业务表（541 的 verify_api_key 前置调用入口）。
  if (route === '/verify') {
    return response({
      valid: true,
      key_id: keyId,
      consumer_id: verified.consumer_id,
      scopes,
      per_minute_limit: verified.per_minute_limit,
      used_in_window: verified.used_in_window,
    });
  }

  const endpoint = route === '/posts' ? 'posts' : 'members.stats';
  const neededScope = route === '/posts' ? 'posts.read' : 'members.stats';
  if (!scopes.includes(neededScope)) {
    await logUsage(admin, keyId, endpoint, 403);
    return response({ error: `scope ${neededScope} required` }, 403);
  }

  if (route === '/posts') {
    const params = new URL(req.url).searchParams;
    const limitRaw = Number(params.get('limit') ?? '20');
    const limit = Number.isFinite(limitRaw) ? Math.min(50, Math.max(1, Math.floor(limitRaw))) : 20;
    const { data, error } = await admin
      .from('posts')
      .select('id, author_id, content, image_url, created_at')
      .eq('section', 'feed')
      .is('deleted_at', null)
      .eq('moderation_status', 'visible')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) {
      console.error('public-api posts failed', error.message);
      await logUsage(admin, keyId, 'posts', 500);
      return response({ error: 'posts read failed' }, 500);
    }
    await logUsage(admin, keyId, 'posts', 200);
    return response(
      { posts: data ?? [], limit },
      200,
      rateLimitHeaders(verified.per_minute_limit ?? 60, verified.used_in_window ?? 0),
    );
  }

  // GET /members/stats：成员统计（入班总数 + 成员总数）。
  const { count: joinedCount, error: joinedError } = await admin
    .from('profiles')
    .select('id', { count: 'exact', head: true })
    .eq('joined', true);
  const { count: totalCount, error: totalError } = await admin
    .from('profiles')
    .select('id', { count: 'exact', head: true });
  if (joinedError || totalError) {
    console.error('public-api members.stats failed', joinedError?.message ?? totalError?.message);
    await logUsage(admin, keyId, 'members.stats', 500);
    return response({ error: 'member stats read failed' }, 500);
  }
  await logUsage(admin, keyId, 'members.stats', 200);
  return response(
    { total_members: totalCount ?? 0, joined_members: joinedCount ?? 0 },
    200,
    rateLimitHeaders(verified.per_minute_limit ?? 60, verified.used_in_window ?? 0),
  );
});
