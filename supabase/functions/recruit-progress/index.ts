import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const QQ_NUMBER_RE = /^\d{5,12}$/;
const CODE_RE = /^\d{8}$/;
const CODE_TTL_MS = 10 * 60 * 1000;
const SEND_COOLDOWN_MS = 60 * 1000;
const SEND_WINDOW_MS = 60 * 60 * 1000;
const MAX_SENDS_PER_WINDOW = 5;
const MAX_ATTEMPTS = 5;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function normalizedEmail(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function createCode(): string {
  const range = 0x1_0000_0000;
  const limit = Math.floor(range / 100_000_000) * 100_000_000;
  const random = new Uint32Array(1);
  do {
    crypto.getRandomValues(random);
  } while (random[0] >= limit);
  return String(random[0] % 100_000_000).padStart(8, '0');
}

async function hashCode(email: string, code: string, pepper: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${pepper}:${email}:${code}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, '0')).join('');
}

function constantTimeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let mismatch = 0;
  for (let i = 0; i < left.length; i += 1) mismatch |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return mismatch === 0;
}

function genericRequestResponse() {
  return json({ ok: true });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) return json({ error: '服务暂时不可用。' }, 503);

  let payload: Record<string, unknown>;
  try {
    payload = await req.json();
  } catch {
    return json({ error: '请求内容格式不正确。' }, 400);
  }

  const action = payload.action;
  const qqEmail = normalizedEmail(payload.qqEmail);
  const qqNumber = qqEmail.split('@')[0] ?? '';
  if (!EMAIL_RE.test(qqEmail) || qqEmail.length > 254 || !QQ_NUMBER_RE.test(qqNumber)) {
    return json({ error: 'QQ 邮箱格式不正确。' }, 400);
  }

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  if (action === 'request_code') {
    const { data: application } = await admin
      .from('recruit_applications')
      .select('id')
      .eq('qq_email', qqEmail)
      .limit(1)
      .maybeSingle();

    if (!application) return genericRequestResponse();

    const now = new Date();
    const nowIso = now.toISOString();
    const { data: existing } = await admin
      .from('recruit_progress_challenges')
      .select('qq_email, code_hash, last_sent_at, expires_at, attempt_count, send_count, send_window_started_at')
      .eq('qq_email', qqEmail)
      .maybeSingle();

    if (existing && now.getTime() - Date.parse(existing.last_sent_at) < SEND_COOLDOWN_MS) {
      return genericRequestResponse();
    }

    const inSendWindow = Boolean(
      existing && now.getTime() - Date.parse(existing.send_window_started_at) < SEND_WINDOW_MS,
    );
    const previousSendCount = inSendWindow ? existing!.send_count : 0;
    if (previousSendCount >= MAX_SENDS_PER_WINDOW) return genericRequestResponse();

    const code = createCode();
    const codeHash = await hashCode(qqEmail, code, serviceKey);
    const expiresAt = new Date(now.getTime() + CODE_TTL_MS).toISOString();
    const nextSendCount = previousSendCount + 1;
    let reserved = false;

    if (existing) {
      const { data: updated, error: updateError } = await admin
        .from('recruit_progress_challenges')
        .update({
          code_hash: codeHash,
          last_sent_at: nowIso,
          expires_at: expiresAt,
          attempt_count: 0,
          send_count: nextSendCount,
          send_window_started_at: inSendWindow ? existing!.send_window_started_at : nowIso,
        })
        .eq('qq_email', qqEmail)
        .eq('last_sent_at', existing.last_sent_at)
        .select('qq_email')
        .maybeSingle();
      reserved = !updateError && Boolean(updated);
    } else {
      const { data: inserted, error: insertError } = await admin
        .from('recruit_progress_challenges')
        .insert({
          qq_email: qqEmail,
          code_hash: codeHash,
          last_sent_at: nowIso,
          expires_at: expiresAt,
          attempt_count: 0,
          send_count: 1,
          send_window_started_at: nowIso,
        })
        .select('qq_email')
        .maybeSingle();
      reserved = !insertError && Boolean(inserted);
    }

    if (!reserved) return genericRequestResponse();

    try {
      const mailResponse = await fetch(`${url}/functions/v1/email-dispatch`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${serviceKey}`,
          apikey: serviceKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          to: qqEmail,
          subject: '瑞氏集团招聘申请进度验证码',
          text: `您好：\n\n你的招聘申请进度查询验证码为：${code}\n\n验证码 10 分钟内有效，最多可尝试 5 次。请勿将验证码告知他人。\n\n瑞氏集团人事部`,
          category: 'recruit_notice',
          source: 'recruit-notify',
          eventKey: `recruit:progress:${crypto.randomUUID()}`,
        }),
      });
      const result = await mailResponse.json().catch(() => ({}));
      if (!mailResponse.ok || result?.ok !== true) {
        // Keep the challenge row so failed mail delivery cannot reset the per-email send counter.
        console.warn('Recruit progress verification email was not accepted by the mail service.');
      }
    } catch {
      // Keep the challenge row so failed mail delivery cannot reset the per-email send counter.
      console.warn('Recruit progress verification email could not reach the mail service.');
    }

    return genericRequestResponse();
  }

  if (action === 'verify_code') {
    const code = typeof payload.code === 'string' ? payload.code.trim() : '';
    if (!CODE_RE.test(code)) return json({ error: '验证码错误或已过期。' }, 400);

    const { data: challenge } = await admin
      .from('recruit_progress_challenges')
      .select('code_hash, expires_at, attempt_count')
      .eq('qq_email', qqEmail)
      .maybeSingle();

    if (
      !challenge ||
      Date.parse(challenge.expires_at) <= Date.now() ||
      challenge.attempt_count >= MAX_ATTEMPTS
    ) {
      return json({ error: '验证码错误或已过期。' }, 400);
    }

    const nextAttempt = challenge.attempt_count + 1;
    const { data: bumped } = await admin
      .from('recruit_progress_challenges')
      .update({ attempt_count: nextAttempt })
      .eq('qq_email', qqEmail)
      .eq('code_hash', challenge.code_hash)
      .eq('attempt_count', challenge.attempt_count)
      .select('qq_email')
      .maybeSingle();
    if (!bumped) return json({ error: '验证码错误或已过期。' }, 400);

    const suppliedHash = await hashCode(qqEmail, code, serviceKey);
    if (!constantTimeEqual(challenge.code_hash, suppliedHash)) {
      return json({ error: '验证码错误或已过期。' }, 400);
    }

    const { data: consumed } = await admin
      .from('recruit_progress_challenges')
      .delete()
      .eq('qq_email', qqEmail)
      .eq('code_hash', challenge.code_hash)
      .eq('attempt_count', nextAttempt)
      .select('qq_email')
      .maybeSingle();
    if (!consumed) return json({ error: '验证码错误或已过期。' }, 400);

    const { data: applications, error } = await admin.rpc('recruit_my_applications', {
      p_qq_email: qqEmail,
    });
    if (error) return json({ error: '查询暂时不可用，请稍后重试。' }, 503);
    return json({ ok: true, applications: applications ?? [] });
  }

  return json({ error: 'Unsupported action' }, 400);
});