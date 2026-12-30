/* site-health：公开健康检查探针（监控线）。
 *
 * 大厂监控的标配是一个无需鉴权的 /health 端点，供外部巡查（以后接
 * Uptime Kuma 自托管版时直接拿来用）定时轮询。现有探针
 * src/lib/healthProbe.ts 只会判定 email-dispatch 的 405，且只在
 * 测试里被引用、没有线上可轮询的端点——本函数补这个缺口。
 *
 * 行为：
 * - 只接受 GET，其他方法回 405（与 email-dispatch 的探针约定一致）。
 * - 用 service_role 客户端对 profiles 做 head 查询，证明数据库可达；
 *   只返回 ok/fail 布尔值，不返回任何行数、用户数据或密钥。
 * - 部署时 verify_jwt=false（公开探针，无需 token 才能轮询），见
 *   scripts/deploy-site-health.py；函数本身只读，不写任何数据。
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'GET') {
    return json({ status: 'error', error: 'method_not_allowed' }, 405);
  }
  const startedAt = Date.now();
  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  let db: 'ok' | 'fail' = 'fail';
  if (url && serviceKey) {
    try {
      const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
      const { error } = await admin
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .limit(0)
        .abortSignal(AbortSignal.timeout(5000));
      if (!error) db = 'ok';
    } catch {
      db = 'fail';
    }
  }
  const dbMs = Date.now() - startedAt;
  return json({
    status: db === 'ok' ? 'ok' : 'degraded',
    time: new Date().toISOString(),
    db,
    db_ms: dbMs,
  }, db === 'ok' ? 200 : 503);
});
