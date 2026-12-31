import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

// 应聘者本人辞职（公开入口，凭 applicant session token 验身份）。
// Body（JSON）：{ session_token, position_id }
// - 凭会话 token 验身份（与 recruit-applicant-auth 的会话校验同口径：
//   token 只存 SHA-256 哈希到 recruit_applicant_sessions，30 天有效）。
// - 找该邮箱在该职位下 status='approved' 的申请，没有就报错（没担任这个职位）。
// - 名字在 holder_names 里就一并移除（防御性处理：管理员手动加过名字的情况）。
// - 把已通过申请改成 'dismissed'（留档不删，开除 RPC 同款处理；已通过数随即
//   下降，名额按“已通过申请数 + 任职人数”算，辞职后立即空出）。
// - 往 public.admin_audit_logs 记一条（actor NULL，应聘者没有站内 uuid；
//   action='recruit_resign'）。开除 RPC 本身不写审计，复用的是站内审计表本身。
// 注意：holder_names 存的是姓名不是邮箱，审核通过也不把名字写进
// holder_names——所以“邮箱在 holder_names 里”按字面无法成立；核对身份的
// 依据是该邮箱的已通过申请。种子任职人（只有名字、没有已通过申请）无法用
// 这个流程自助辞职，仍走管理员开除（admin_dismiss_employee）。
// 本函数是公开入口，部署时 verify_jwt 必须为 false（申请人没有登录态）。

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const SESSION_TOKEN_HEX_RE = /^[0-9a-f]{64}$/;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, '0')).join('');
}

/** 校验会话 token，返回对应的 QQ 邮箱；无效/过期返回 null（与 recruit-applicant-auth 同口径）。 */
async function verifySession(
  admin: SupabaseClient,
  pepper: string,
  token: string,
): Promise<string | null> {
  if (!SESSION_TOKEN_HEX_RE.test(token)) return null;
  const hash = await sha256Hex(`${pepper}:session:${token}`);
  const { data } = await admin
    .from('recruit_applicant_sessions')
    .select('qq_email, expires_at')
    .eq('token_hash', hash)
    .maybeSingle();
  if (!data) return null;
  if (Date.parse(data.expires_at) <= Date.now()) {
    await admin.from('recruit_applicant_sessions').delete().eq('token_hash', hash);
    return null;
  }
  return data.qq_email;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceKey) {
    return json({ ok: false, reason: '服务暂时不可用，请稍后重试。' }, 500);
  }
  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return json({ ok: false, reason: '请求内容读不出来，请重试。' }, 400);
  }

  const sessionToken = typeof body.session_token === 'string' ? body.session_token.trim() : '';
  const positionId = typeof body.position_id === 'number' ? body.position_id : NaN;
  if (!Number.isInteger(positionId) || (positionId as number) <= 0) {
    return json({ ok: false, reason: 'bad position' }, 400);
  }

  const email = await verifySession(admin, serviceKey, sessionToken);
  if (!email) return json({ ok: false, reason: '登录已过期，请重新登录。' }, 401);

  // 锁职位行：先确认职位存在，再核对该邮箱确实在该职位担任（已通过申请）。
  const { data: position } = await admin
    .from('recruit_positions')
    .select('id, title, holder_names')
    .eq('id', positionId)
    .maybeSingle();
  if (!position) return json({ ok: false, reason: 'position not found' }, 404);

  const { data: approved } = await admin
    .from('recruit_applications')
    .select('id, name')
    .eq('qq_email', email)
    .eq('position_id', positionId)
    .eq('status', 'approved')
    .order('created_at', { ascending: true });
  const rows = approved ?? [];
  if (rows.length === 0) {
    return json({ ok: false, reason: 'not holding this position' }, 400);
  }
  const name = (rows[0].name ?? '').trim();
  const applicationIds = rows.map((r) => r.id);

  // 名字在 holder_names 里就一并移除（管理员手动加过名字的情况）。
  const holders = (position.holder_names ?? []) as string[];
  let removedFromHolders = false;
  if (name && holders.includes(name)) {
    const { error } = await admin
      .from('recruit_positions')
      .update({
        holder_names: holders.filter((h) => h !== name),
        updated_at: new Date().toISOString(),
      })
      .eq('id', positionId);
    if (error) return json({ ok: false, reason: '服务暂时不可用，请稍后重试。' }, 500);
    removedFromHolders = true;
  }

  // 已通过申请改成离职（留档不删；已通过数随即下降，名额立即空出）。
  const { error: dismissError } = await admin
    .from('recruit_applications')
    .update({ status: 'dismissed', reviewed_at: new Date().toISOString() })
    .in('id', applicationIds)
    .eq('status', 'approved');
  if (dismissError) return json({ ok: false, reason: '服务暂时不可用，请稍后重试。' }, 500);

  // 审计：应聘者没有站内 uuid，actor 留空，detail 里记清邮箱与姓名。
  await admin.from('admin_audit_logs').insert({
    actor: null,
    action: 'recruit_resign',
    target: null,
    detail: {
      qq_email: email,
      name,
      position_id: positionId,
      position_title: position.title,
      removed_from_holders: removedFromHolders,
      dismissed_application_ids: applicationIds,
    },
  });

  return json({
    ok: true,
    position_id: positionId,
    position_title: position.title,
    name,
    removed_from_holders: removedFromHolders,
    dismissed_application_ids: applicationIds,
  });
});
