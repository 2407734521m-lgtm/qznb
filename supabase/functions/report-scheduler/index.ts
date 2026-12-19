// 工单 #55 第 5 批：定时 / 周期报表邮件（wo55-445~453）
// 定时发送 Edge Function report-scheduler。
//
// 触发：走已有 cron 机制——协调员的定时任务每小时 POST 一次本函数，
// 不另起不受管的定时器。调用方身份三选一：
// - 内部定时器（函数间调用）：apikey 头 = SUPABASE_SERVICE_ROLE_KEY
//   （与 email-dispatch 的内部调用同款做法，进程内取环境变量）；
// - 内部定时器（外部定时任务）：Bearer service_role JWT——网关
//   verify_jwt 已验签，函数只认 payload.role = 'service_role'。
//   这样写是因为外部拿不到函数进程内的新版 secret key：
//   Management API 返回的旧 secret key 网关直接拒（Invalid API key），
//   旧版 service_role JWT 又对不上进程内的环境变量值；
// - 超管手动触发：Bearer 用户 JWT + my_role() = 'super_admin'。
// verify_jwt 保持 true（默认），网关先验 JWT。
//
// 行为（run）：
// 1. 先处理 status='pending' 的重试记录（wo55-450，admin_retry_report_send
// 排队后由本轮重发，上限 3 次在 RPC 里拦）；
// 2. 再按订阅周期与发送时间（北京时间）发定期报表：
// 日报=昨日新增/待办/举报，周报=本周 vs 上周，月报=月度汇总
// （取数走 admin_generate_report，与 admin_analytics_overview 同口径）；
// 3. 阈值加急（wo55-448）：日报订阅开启阈值且今日举报+反馈 > 前 7 天日均
// 倍数（复用 wo55-144 判定）时，当天追加一封加急邮件；
// 4. 每封发送都写 report_send_logs（成功/失败/跳过），失败附失败原因；
// 有失败时给全部超管插一条 notifications 提醒（link 指向前端
// 「报表订阅」区，约定路由 /admin/reportSubscriptions）。
//
// 邮件只发给订阅人本人（report_subscriptions 里的邮箱，建订阅时只许
// admin/super_admin 账号邮箱）；测试只用测试订阅/测试邮箱，绝不给真实
// 成员批量发测试邮件。退订链接 token 从表里取原文拼，点链接即退订。
// 打开情况（opened_at）留空待以后，邮件打开追踪另立项再接。
import { createClient} from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
'Access-Control-Allow-Origin': '*',
'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const REPORT_TYPE_LABEL: Record<string, string> = {
daily: '日报',
weekly: '周报',
monthly: '月报',
};

const WEEKDAY_LABEL = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function response(body: unknown, status = 200) {
return new Response(JSON.stringify(body), {
status,
headers: {...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store'},
});
}

function pad(n: number) {
return String(n).padStart(2, '0');
}

function dateStr(y: number, m: number, d: number) {
return `${y}-${pad(m)}-${pad(d)}`;
}

// 北京时间现在：{y, m, d, hour, weekday}（weekday 0=周日 … 6=周六）
function shanghaiNow(now = new Date()) {
const parts = new Intl.DateTimeFormat('en-US', {
timeZone: 'Asia/Shanghai',
year: 'numeric',
month: 'numeric',
day: 'numeric',
hour: 'numeric',
hourCycle: 'h23',
}).formatToParts(now);
const get = (type: string) =>
Number(parts.find((p) => p.type === type)?.value?? 0);
const y = get('year');
const m = get('month');
const d = get('day');
const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
return { y, m, d, hour: get('hour'), weekday, date: dateStr(y, m, d)};
}

function shanghaiDateOf(iso: string | null) {
if (!iso) return null;
const d = new Date(iso);
if (Number.isNaN(d.getTime())) return null;
const s = shanghaiNow(d);
return {...s, time: d.getTime()};
}

function weekStartDate(y: number, m: number, d: number) {
// 本周一（ISO 周一为一周第一天）
const utc = Date.UTC(y, m - 1, d);
const weekday = new Date(utc).getUTCDay(); // 0=周日
const mondayOffset = (weekday + 6) % 7;
const monday = new Date(utc - mondayOffset * 86400000);
return dateStr(
monday.getUTCFullYear(),
monday.getUTCMonth() + 1,
monday.getUTCDate(),
);
}

type Subscription = {
id: string;
subscriber_email: string;
subscriber_user_id: string | null;
report_type: 'daily' | 'weekly' | 'monthly';
send_time: string;
send_weekday: number | null;
send_day: number | null;
threshold_enabled: boolean;
threshold_multiplier: number;
is_enabled: boolean;
unsubscribed_at: string | null;
unsubscribe_token: string;
last_sent_at: string | null;
};

type SendLog = {
id: string;
subscription_id: string | null;
report_type: 'daily' | 'weekly' | 'monthly';
recipient_email: string;
status: string;
is_urgent: boolean;
report_date: string | null;
retry_count: number;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AdminClient = any;

function sendHour(sendTime: string) {
const m = /^(\d{1,2}):/.exec(sendTime?? '');
return m? Number(m[1]): 8;
}

function isDue(sub: Subscription, now: ReturnType<typeof shanghaiNow>) {
if (!sub.is_enabled || sub.unsubscribed_at) return false;
if (sendHour(sub.send_time)!== now.hour) return false;
const last = shanghaiDateOf(sub.last_sent_at);
if (sub.report_type === 'daily') {
return!last || last.date < now.date;
}
if (sub.report_type === 'weekly') {
if (now.weekday!== (sub.send_weekday?? 1)) return false;
if (!last) return true;
return weekStartDate(last.y, last.m, last.d) <
weekStartDate(now.y, now.m, now.d);
}
// monthly
if (now.d!== (sub.send_day?? 1)) return false;
if (!last) return true;
return last.y!== now.y || last.m!== now.m;
}

function buildReportText(
report: Record<string, unknown>,
sub: Subscription,
isUrgent: boolean,
) {
const metrics = (report.metrics?? {}) as Record<string, number>;
const backlog = (report.backlog?? {}) as Record<string, number>;
const totals = (report.totals?? {}) as Record<string, number>;
const threshold = report.threshold as {
today: number;
avg_7d: number;
multiplier: number;
exceeded: boolean;
comparable: boolean;
} | null;
const period = report.period as { start: string; end: string};
const label = REPORT_TYPE_LABEL[sub.report_type]?? '报表';
const lines: string[] = [];
if (isUrgent) {
lines.push(
`今日举报与反馈 ${threshold?.today?? '—'} 条，超过前 7 天日均 ${
typeof threshold?.avg_7d === 'number'? threshold.avg_7d.toFixed(1): '—'
} 条的 ${threshold?.multiplier?? 2} 倍，请留意审核队列。`,
'',
);
}
lines.push(`Class Memory ${label}（${period.start} ~ ${period.end}）`, '');
if (sub.report_type === 'daily') {
lines.push(
`昨日新增成员：${metrics.new_members?? '未统计'} 人`,
`昨日举报：${metrics.reports?? '未统计'} 条`,
`昨日反馈：${metrics.feedbacks?? '未统计'} 条`,
);
} else if (sub.report_type === 'weekly') {
lines.push(
`本周新增成员：${metrics.new_members_this_week?? '未统计'} 人（上周 ${
metrics.new_members_last_week?? '未统计'
} 人）`,
`本周举报：${metrics.reports_this_week?? '未统计'} 条（上周 ${
metrics.reports_last_week?? '未统计'
} 条）`,
`本周反馈：${metrics.feedbacks_this_week?? '未统计'} 条（上周 ${
metrics.feedbacks_last_week?? '未统计'
} 条）`,
);
} else {
lines.push(
`本月新增成员：${metrics.new_members_mtd?? '未统计'} 人`,
`本月举报：${metrics.reports_mtd?? '未统计'} 条`,
`本月反馈：${metrics.feedbacks_mtd?? '未统计'} 条`,
);
}
lines.push(
'',
`待办积压：举报待处理 ${backlog.pending_reports?? '未统计'} 条、反馈待处理 ${
backlog.open_feedbacks?? '未统计'
} 条`,
`成员总数：${totals.members?? '未统计'} 人，举报累计：${totals.reports?? '未统计'} 条`,
);
if (sub.report_type === 'daily' && threshold) {
lines.push(
'',
threshold.comparable
? (threshold.exceeded
? `阈值提醒：今日举报与反馈 ${threshold.today} 条，超过前 7 天日均 ${threshold.avg_7d.toFixed(1)} 条的 ${threshold.multiplier} 倍`
: `阈值提醒：今日举报与反馈 ${threshold.today} 条，未超过前 7 天日均 ${threshold.avg_7d.toFixed(1)} 条的 ${threshold.multiplier} 倍，无异常`)
: '阈值提醒：未统计（历史数据不足 7 天，无法对比）',
);
}
lines.push(
'',
'——',
'不想再收到这类报表？点这里退订：',
`https://qianzhi.pw/report/unsubscribe?token=${sub.unsubscribe_token}`,
);
return lines.join('\n');
}

async function sendReportEmail(
admin: AdminClient,
url: string,
serviceKey: string,
sub: Subscription,
report: Record<string, unknown>,
opts: { isUrgent: boolean; eventKey: string; actorId: string | null},
) {
const label = REPORT_TYPE_LABEL[sub.report_type]?? '报表';
const period = report.period as { start: string; end: string};
const subject = opts.isUrgent
? `Class Memory ${label} · ${period.start}~${period.end}`
: `Class Memory ${label} · ${period.start}~${period.end}`;
const text = buildReportText(report, sub, opts.isUrgent);
const dispatchResponse = await fetch(`${url}/functions/v1/email-dispatch`, {
method: 'POST',
headers: {
Authorization: `Bearer ${serviceKey}`,
apikey: serviceKey,
'Content-Type': 'application/json',
},
body: JSON.stringify({
to: sub.subscriber_email,
subject,
text,
category: 'report_digest',
source: 'report-scheduler',
eventKey: opts.eventKey,
referenceId: `report-scheduler:${sub.id}`,
actorId: opts.actorId,
recipientUserId: sub.subscriber_user_id,
}),
});
const result = await dispatchResponse.json().catch(() => ({}));
if (dispatchResponse.ok && result?.ok === true) return { ok: true as const};
return {
ok: false as const,
error: typeof result?.errorCode === 'string'
? result.errorCode
: `email_dispatch_http_${dispatchResponse.status}`,
};
}

async function generateReport(
admin: AdminClient,
sub: Subscription,
referenceDate: string,
) {
const { data, error} = await admin.rpc('admin_generate_report', {
p_report_type: sub.report_type,
p_reference_date: referenceDate,
p_threshold_multiplier: sub.threshold_multiplier,
});
if (error) throw new Error(`generate_report_failed: ${error.message?? 'unknown'}`);
return data as Record<string, unknown>;
}

async function writeLog(
admin: AdminClient,
row: {
subscription_id: string | null;
report_type: string;
recipient_email: string;
status: string;
is_urgent: boolean;
report_date: string | null;
error_message: string | null;
summary: unknown;
},
) {
const { error} = await admin.from('report_send_logs').insert({
subscription_id: row.subscription_id,
report_type: row.report_type,
recipient_email: row.recipient_email,
status: row.status,
is_urgent: row.is_urgent,
report_date: row.report_date,
error_message: row.error_message,
summary: row.summary?? null,
});
if (error) console.error('report send log insert failed', error.message);
}

async function updateLog(
admin: AdminClient,
logId: string,
patch: Record<string, unknown>,
) {
const { error} = await admin.from('report_send_logs').update(patch).eq('id', logId);
if (error) console.error('report send log update failed', error.message);
}

async function notifySuperAdmins(
admin: AdminClient,
failed: number,
total: number,
) {
try {
const { data: admins} = await admin.from('profiles').select('id').eq(
'role',
'super_admin',
);
const adminIds = (admins?? []).map((a: { id: string}) => a.id).filter(Boolean);
if (!adminIds.length) return;
const { error} = await admin.from('notifications').insert(
adminIds.map((profileId: string) => ({
profile_id: profileId,
type: 'report_send_failed',
title: `报表邮件有 ${failed} 封发送失败`,
body: `本次报表发送共 ${total} 封、失败 ${failed} 封，请去数据看板「报表订阅」区查看失败清单并重试`,
link: '/admin/reportSubscriptions',
})),
);
if (error) console.error('report failure notification insert failed');
} catch {
console.error('report failure notification failed');
}
}

Deno.serve(async (req: Request) => {
if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders});
if (req.method!== 'POST') return response({ error: 'Method not allowed'}, 405);

const url = Deno.env.get('SUPABASE_URL');
const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
if (!url ||!anonKey ||!serviceKey) {
return response({ error: 'Supabase 函数环境变量未配置。'}, 500);
}

// 身份三选一：内部定时器（service key 或网关已验签的 service_role JWT）
// 或超管手动触发（用户 JWT）。网关 verify_jwt=true 已验过 Authorization
// 里 JWT 的签名，函数读 payload.role 是可信的；service_role 只有持有
// 本项目 service key 的一方才能拿到。
function jwtRole(authHeader: string): string {
const token = authHeader.replace(/^Bearer\s+/i, '');
const parts = token.split('.');
if (parts.length!== 3) return '';
try {
let b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
while (b64.length % 4) b64 += '=';
const payload = JSON.parse(atob(b64)) as { role?: unknown };
return typeof payload.role === 'string' ? payload.role : '';
} catch {
return '';
}
}
const apikey = req.headers.get('apikey')?? '';
const authHeader = req.headers.get('Authorization')?? '';
const isInternal = apikey === serviceKey || jwtRole(authHeader) === 'service_role';
let actorId: string | null = null;
if (!isInternal) {
if (!authHeader.startsWith('Bearer ')) {
return response({ error: '请先登录。'}, 401);
}
const caller = createClient(url, anonKey, {
global: { headers: { Authorization: authHeader}},
auth: { persistSession: false},
});
const { data: userData, error: userError} = await caller.auth.getUser();
if (userError ||!userData.user) {
return response({ error: '登录已失效，请重新登录。'}, 401);
}
const { data: role, error: roleError} = await caller.rpc('my_role');
if (roleError || role!== 'super_admin') {
return response({ error: '仅超管可以触发报表发送。'}, 403);
}
actorId = userData.user.id;
}

let body: Record<string, unknown> = {};
try {
body = await req.json().catch(() => ({}));
} catch {
body = {};
}
const action = typeof body.action === 'string'? body.action: 'run';

const admin = createClient(url, serviceKey, { auth: { persistSession: false}});
const now = shanghaiNow();
let sent = 0;
let failed = 0;
let skipped = 0;
let retried = 0;
let retriedFailed = 0;
let urgent = 0;
let firstErrorCode = '';

const noteError = (code: string) => {
if (!firstErrorCode) firstErrorCode = code;
};

// wo55-450：先处理排队重试的失败记录 ------------------------------------------
const retryTargets: SendLog[] = [];
if (action === 'run') {
const { data: pending} = await admin
.from('report_send_logs')
.select('id, subscription_id, report_type, recipient_email, status, is_urgent, report_date, retry_count')
.eq('status', 'pending')
.order('sent_at', { ascending: true})
.limit(20);
retryTargets.push(...(pending?? []));
} else if (action === 'retry') {
const logId = typeof body.log_id === 'string'? body.log_id: '';
if (!logId) return response({ error: 'log_id 必填。'}, 400);
const { data: one} = await admin
.from('report_send_logs')
.select('id, subscription_id, report_type, recipient_email, status, is_urgent, report_date, retry_count')
.eq('id', logId)
.maybeSingle();
if (!one) return response({ error: '发送记录不存在。'}, 404);
if (one.status!== 'pending') {
return response({ error: '只有排队中的记录可以重试。'}, 409);
}
retryTargets.push(one);
} else {
return response({ error: 'action 应为 run 或 retry。'}, 400);
}

for (const log of retryTargets) {
const { data: sub} = log.subscription_id
? await admin.from('report_subscriptions').select('*').eq('id', log.subscription_id)
.maybeSingle()
: { data: null};
if (!sub ||!sub.is_enabled || sub.unsubscribed_at) {
await updateLog(admin, log.id, { status: 'skipped', error_message: 'subscription_disabled'});
skipped++;
continue;
}
try {
const report = await generateReport(admin, sub, log.report_date?? now.date);
const eventKey = `report:${sub.id}:${log.report_date?? now.date}:${sub.report_type}:retry:${log.retry_count}`;
const result = await sendReportEmail(admin, url, serviceKey, sub, report, {
isUrgent: log.is_urgent,
eventKey,
actorId: actorId?? sub.subscriber_user_id,
});
if (result.ok) {
await updateLog(admin, log.id, {
status: 'sent',
error_message: null,
summary: report,
sent_at: new Date().toISOString(),
});
retried++;
} else {
await updateLog(admin, log.id, {
status: 'failed',
error_message: result.error,
sent_at: new Date().toISOString(),
});
retriedFailed++;
noteError(result.error);
}
} catch (e) {
const code = e instanceof Error? e.message: 'generate_report_failed';
await updateLog(admin, log.id, {
status: 'failed',
error_message: code,
sent_at: new Date().toISOString(),
});
retriedFailed++;
noteError(code);
}
}

if (action === 'retry') {
return response({
retried,
retried_failed: retriedFailed,
...(firstErrorCode? { detail: firstErrorCode}: {}),
});
}

// wo55-447：定期发送 ------------------------------------------------------------
const { data: subs, error: subsError} = await admin
.from('report_subscriptions')
.select('*')
.eq('is_enabled', true)
.is('unsubscribed_at', null)
.order('created_at', { ascending: true});
if (subsError) return response({ error: '读取订阅列表失败。'}, 500);

for (const sub of (subs?? []) as Subscription[]) {
if (!isDue(sub, now)) continue;
const reportDate = (sub.report_type === 'daily'
? (() => {
const d = new Date(Date.UTC(now.y, now.m - 1, now.d) - 86400000);
return dateStr(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
})()
: now.date);
// 先记 last_sent_at，避免同一小时内重复触发重复发送。
await admin.from('report_subscriptions').update({
last_sent_at: new Date().toISOString(),
}).eq('id', sub.id);
try {
const report = await generateReport(admin, sub, now.date);
const eventKey = `report:${sub.id}:${reportDate}:${sub.report_type}`;
const result = await sendReportEmail(admin, url, serviceKey, sub, report, {
isUrgent: false,
eventKey,
actorId: actorId?? sub.subscriber_user_id,
});
if (result.ok) {
sent++;
await writeLog(admin, {
subscription_id: sub.id,
report_type: sub.report_type,
recipient_email: sub.subscriber_email,
status: 'sent',
is_urgent: false,
report_date: reportDate,
error_message: null,
summary: report,
});
} else {
failed++;
noteError(result.error);
await writeLog(admin, {
subscription_id: sub.id,
report_type: sub.report_type,
recipient_email: sub.subscriber_email,
status: 'failed',
is_urgent: false,
report_date: reportDate,
error_message: result.error,
summary: report,
});
}

// wo55-448：阈值加急（只对日报；当天只加急一封）----------------------------
if (
result.ok && sub.report_type === 'daily' && sub.threshold_enabled
) {
const threshold = report.threshold as {
exceeded: boolean;
comparable: boolean;
} | null;
if (threshold?.comparable && threshold.exceeded) {
const dayStart = `${now.date}T00:00:00+08:00`;
const { data: urgentToday} = await admin
.from('report_send_logs')
.select('id')
.eq('subscription_id', sub.id)
.eq('is_urgent', true)
.eq('status', 'sent')
.gte('sent_at', dayStart)
.limit(1);
if (!urgentToday?.length) {
const urgentResult = await sendReportEmail(
admin,
url,
serviceKey,
sub,
report,
{
isUrgent: true,
eventKey: `${eventKey}:urgent`,
actorId: actorId?? sub.subscriber_user_id,
},
);
if (urgentResult.ok) {
urgent++;
await writeLog(admin, {
subscription_id: sub.id,
report_type: sub.report_type,
recipient_email: sub.subscriber_email,
status: 'sent',
is_urgent: true,
report_date: reportDate,
error_message: null,
summary: report,
});
} else {
failed++;
noteError(urgentResult.error);
await writeLog(admin, {
subscription_id: sub.id,
report_type: sub.report_type,
recipient_email: sub.subscriber_email,
status: 'failed',
is_urgent: true,
report_date: reportDate,
error_message: urgentResult.error,
summary: report,
});
}
}
}
}
} catch (e) {
const code = e instanceof Error? e.message: 'generate_report_failed';
failed++;
noteError(code);
await writeLog(admin, {
subscription_id: sub.id,
report_type: sub.report_type,
recipient_email: sub.subscriber_email,
status: 'failed',
is_urgent: false,
report_date: reportDate,
error_message: code,
summary: null,
});
}
}

const total = sent + failed;
if (failed > 0) {
await notifySuperAdmins(admin, failed, total);
}

return response({
sent,
failed,
skipped,
retried,
retried_failed: retriedFailed,
urgent,
...(firstErrorCode? { detail: firstErrorCode}: {}),
});
});
