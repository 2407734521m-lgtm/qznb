// 工单 #55 第 16 批（547~555）：回收站每日清理 Edge Function trash-cleanup。
//
// Directus 修订快照模型的清理侧：超 30 天的回收站项真删。两步走（551：
// 清理前先把清单备份到 ~/workspace/backups/）：
//   1. `list-expired`：只列出已过期（expires_at <= now()、status='trashed'）
//      的项（含完整快照），不删任何东西；tick 脚本先调它、把返回的清单写进
//      ~/workspace/backups/trash-cleanup-YYYYMMDD-HHMMSS.json，写盘失败
//      就停下，绝不走到第 2 步。
//   2. `purge`：{ids}——只清调用方给的 id（应与第 1 步的清单一致）：
//      删原表行（posts/love_wall_posts/app_announcements/album_photos），
//      顺手清存储文件（快照里的 image_url / photo_url 在 media 桶里、
//      非 http(s) 的路径，尽力而为、失败不阻断），回收站行记 purged。
//
// 触发身份（二选一，与 emit-webhook 同款）：
// - 内部调用：apikey 头 = SUPABASE_SERVICE_ROLE_KEY，或 Bearer <redacted> JWT；
// - 管理员手动触发：Bearer 用户 JWT + my_role() = 'admin' / 'super_admin'。
// verify_jwt 保持 true（默认），网关先验 JWT。
// 部署命令：supabase functions deploy trash-cleanup
// 每日触发：trash-cleanup-tick.py（抄 emit-webhook-tick.py 的模式），
// 每天 03:30 跑一次（见 docs/wo55-big15-openapi-contract.md §7）。
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

function jwtRole(authHeader: string): string {
  const token = authHeader.replace(/^Bearer\s+/i, '');
  const parts = token.split('.');
  if (parts.length !== 3) return '';
  try {
    let b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    const payload = JSON.parse(atob(b64)) as { role?: unknown };
    return typeof payload.role === 'string' ? payload.role : '';
  } catch {
    return '';
  }
}

type Db = ReturnType<typeof createClient>;

type TrashRow = {
  id: number;
  kind: string;
  original_table: string;
  original_id: string;
  deleted_by: string | null;
  snapshot: Record<string, unknown>;
  status: string;
  deleted_at: string;
  expires_at: string;
};

const KIND_TABLE: Record<string, string> = {
  post: 'posts',
  confession: 'love_wall_posts',
  announcement: 'app_announcements',
  photo: 'album_photos',
};

async function removeMediaFile(admin: Db, snapshot: Record<string, unknown>): Promise<boolean> {
  const path = snapshot.image_url ?? snapshot.photo_url;
  if (typeof path !== 'string' || !path) return false;
  if (path.startsWith('http://') || path.startsWith('https://')) return false;
  const { error } = await admin.storage.from('media').remove([path]);
  if (error) {
    console.error('trash-cleanup media remove failed', path, error.message);
    return false;
  }
  return true;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return response({ error: 'Method not allowed' }, 405);

  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !anonKey || !serviceKey) {
    return response({ error: 'Supabase 函数环境变量未配置。' }, 500);
  }

  const apikey = req.headers.get('apikey') ?? '';
  const authHeader = req.headers.get('Authorization') ?? '';
  const isInternal = apikey === serviceKey || jwtRole(authHeader) === 'service_role';
  if (!isInternal) {
    if (!authHeader.startsWith('Bearer ')) {
      return response({ error: '请先登录。' }, 401);
    }
    const caller = createClient(url, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false },
    });
    const { data: userData, error: userError } = await caller.auth.getUser();
    if (userError || !userData.user) {
      return response({ error: '登录已失效，请重新登录。' }, 401);
    }
    const { data: role, error: roleError } = await caller.rpc('my_role');
    if (roleError || !['admin', 'super_admin'].includes(role as string)) {
      return response({ error: '仅管理员可以清理回收站。' }, 403);
    }
  }

  let body: Record<string, unknown> = {};
  try {
    body = await req.json().catch(() => ({}));
  } catch {
    body = {};
  }
  const action = typeof body.action === 'string' ? body.action : 'ping';
  if (!['list-expired', 'purge', 'ping'].includes(action)) {
    return response({ error: 'unknown action' }, 400);
  }

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  // ping：只验身份 + 读过期计数，不删任何东西（部署 tick 用）。
  if (action === 'ping') {
    const { count: expiredCount } = await admin
      .from('trash_items')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'trashed')
      .lte('expires_at', new Date().toISOString());
    const { count: trashedCount } = await admin
      .from('trash_items')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'trashed');
    return response({ ok: true, expired: expiredCount ?? 0, trashed: trashedCount ?? 0, at: new Date().toISOString() });
  }

  // list-expired：只列清单，不删东西（tick 脚本先调它、备份清单再 purge）。
  if (action === 'list-expired') {
    const { data, error } = await admin
      .from('trash_items')
      .select('id, kind, original_table, original_id, deleted_by, snapshot, status, deleted_at, expires_at')
      .eq('status', 'trashed')
      .lte('expires_at', new Date().toISOString())
      .order('expires_at', { ascending: true })
      .limit(100);
    if (error) {
      console.error('trash-cleanup list-expired failed', error.message);
      return response({ error: 'list expired failed' }, 500);
    }
    const items = (data ?? []) as TrashRow[];
    return response({ expired: items.length, items });
  }

  // purge：只清调用方给的 id（应与 list-expired 的清单一致）。
  const idsRaw = body.ids;
  if (!Array.isArray(idsRaw) || idsRaw.length === 0 || idsRaw.length > 100) {
    return response({ error: 'ids must contain 1 to 100 items' }, 400);
  }
  const ids = idsRaw.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0);
  if (ids.length !== idsRaw.length) {
    return response({ error: 'ids must be positive integers' }, 400);
  }
  const { data, error } = await admin
    .from('trash_items')
    .select('id, kind, original_table, original_id, deleted_by, snapshot, status, deleted_at, expires_at')
    .in('id', ids)
    .eq('status', 'trashed');
  if (error) {
    console.error('trash-cleanup purge read failed', error.message);
    return response({ error: 'purge read failed' }, 500);
  }
  const rows = (data ?? []) as TrashRow[];
  const purged: Array<Record<string, unknown>> = [];
  const skipped: Array<{ id: number; reason: string }> = [];
  const foundIds = new Set(rows.map((r) => r.id));
  for (const id of ids) {
    if (!foundIds.has(id)) skipped.push({ id, reason: 'not found or not trashed' });
  }
  for (const row of rows) {
    const table = KIND_TABLE[row.kind] ?? row.original_table;
    const idValue = table === 'love_wall_posts' ? row.original_id : Number(row.original_id);
    const { error: delError } = await admin.from(table).delete().eq('id', idValue as never);
    if (delError) {
      console.error('trash-cleanup delete original failed', row.id, table, delError.message);
      skipped.push({ id: row.id, reason: `original delete failed: ${delError.message}` });
      continue;
    }
    const mediaRemoved = await removeMediaFile(admin, row.snapshot);
    const { error: markError } = await admin
      .from('trash_items')
      .update({ status: 'purged', purged_at: new Date().toISOString() })
      .eq('id', row.id)
      .eq('status', 'trashed');
    if (markError) {
      console.error('trash-cleanup mark purged failed', row.id, markError.message);
      skipped.push({ id: row.id, reason: `mark purged failed: ${markError.message}` });
      continue;
    }
    purged.push({
      id: row.id,
      kind: row.kind,
      original_table: row.original_table,
      original_id: row.original_id,
      deleted_by: row.deleted_by,
      deleted_at: row.deleted_at,
      expires_at: row.expires_at,
      snapshot: row.snapshot,
      media_removed: mediaRemoved,
    });
  }
  return response({ purged: purged.length, skipped, items: purged });
});
