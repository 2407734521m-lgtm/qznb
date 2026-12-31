import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

// 代填通知退订（公开 GET，一次点击、无需登录）：
// 链接形如 /functions/v1/recruit-unsubscribe?email=<QQ 邮箱>&token=<token>，
// token 由 recruit-apply 在发代填通知时生成（randomUUID，只存 SHA-256
// 哈希，有效期 7 天）。校验 token 哈希 + 未过期，通过后把
// recruit_email_unsubscribes.unsubscribed_at 置为当前时间，返回确认页。
// 退订只停“有人帮你应聘”这类通知，录用/驳回的结果通知照常发。
// 注意：本函数是公开入口，部署时 verify_jwt 必须为 false（点链接的人没有登录态）。

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function htmlPage(title: string, body: string): Response {
  return new Response(
    `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">` +
      `<meta name="viewport" content="width=device-width, initial-scale=1">` +
      `<title>${title}</title>` +
      `<style>body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;` +
      `background:#f7f7f5;color:#222;display:flex;min-height:100vh;align-items:center;justify-content:center}` +
      `.card{max-width:420px;margin:24px;padding:32px 24px;background:#fff;border:1px solid #e5e5e0;border-radius:12px;text-align:center}` +
      `h1{font-size:19px;margin:0 0 12px}p{font-size:15px;line-height:1.8;color:#555;margin:0}</style>` +
      `</head><body><div class="card"><h1>${title}</h1><p>${body}</p></div></body></html>`,
    { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } },
  );
}

function constantTimeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let mismatch = 0;
  for (let i = 0; i < left.length; i += 1) mismatch |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return mismatch === 0;
}

async function hashUnsubscribeToken(email: string, token: string, pepper: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${pepper}:unsubscribe:${email}:${token}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'GET') {
    return new Response('Method not allowed', { status: 405 });
  }

  const url = new URL(req.url);
  const email = (url.searchParams.get('email') ?? '').trim().toLowerCase();
  const token = (url.searchParams.get('token') ?? '').trim();
  if (!EMAIL_RE.test(email) || !token) {
    return htmlPage('链接无效', '这个退订链接不对，请检查邮件里的链接是否完整。');
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceKey) {
    return htmlPage('服务暂时不可用', '请稍后再试。');
  }
  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

  const { data: row } = await admin
    .from('recruit_email_unsubscribes')
    .select('token_hash, token_expires_at, unsubscribed_at')
    .eq('qq_email', email)
    .maybeSingle();
  if (!row) {
    return htmlPage('链接无效', '这个退订链接不对，请检查邮件里的链接是否完整。');
  }
  if (row.unsubscribed_at) {
    return htmlPage('已退订', '这个邮箱已经退订过了，以后不再给你发“有人帮你应聘”这类通知；录用、驳回的结果通知还会照常发。');
  }
  if (Date.parse(row.token_expires_at) <= Date.now()) {
    return htmlPage('链接已过期', '这个退订链接已经过期（7 天有效）。下次再收到代填通知时，邮件里会有新的退订链接。');
  }
  const suppliedHash = await hashUnsubscribeToken(email, token, serviceKey);
  if (!constantTimeEqual(row.token_hash, suppliedHash)) {
    return htmlPage('链接无效', '这个退订链接不对，请检查邮件里的链接是否完整。');
  }

  await admin
    .from('recruit_email_unsubscribes')
    .update({ unsubscribed_at: new Date().toISOString() })
    .eq('qq_email', email);
  return htmlPage('已退订', '已退订，以后不再给你发“有人帮你应聘”这类通知；录用、驳回的结果通知还会照常发。');
});
