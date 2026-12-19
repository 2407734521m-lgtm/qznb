import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { supabase} from '../lib/supabase';
import { adminErrorMessage} from '../lib/errorMessage';
import {
ADMIN_OPS_CATEGORIES,
ADMIN_OPS_TOOLS,
ageLabel,
daysBetween,
dedupeLines,
formatBytes,
groupNames,
inspectUrl,
parseLines,
passwordStrength,
scanTextRisk,
seededShuffle,
textStats,
toCsv,
voteStats,
type AdminOpsTool,
} from '../lib/adminOps';
import {
ADMIN_PREFERENCES_EVENT,
loadAdminPreferences,
resetAdminPreferences,
updateAdminPreferences,
type AdminPreferences,
} from '../lib/adminPreferences';
import { fuzzyMatch } from './admin-pro/pinyin';

type TabDef = [string, string, boolean];
type Member = {
display_name: string | null;
username: string;
role: string;
joined: boolean;
created_at: string;
avatar_path: string | null;
bio: string | null;
real_name: string | null;
};
type Snapshot = {
loadedAt: string;
metrics: Record<string, number | null>;
oldest: Record<string, string | null>;
members: Member[];
reportTargets: Record<string, number>;
feedbackKinds: Record<string, number>;
auditActions: Record<string, number>;
errors: string[];
};
type Result = { title: string; body: string; go?: string; goLabel?: string};
type SavedView = { name: string; query: string; category: string};
type PersonalTodo = { id: string; text: string; done: boolean};

const METRIC_LABELS: Record<string, string> = {
members: '注册成员', joined: '已加入成员', admins: '管理员总数', superAdmins: '超级管理员',
newMembers7d: '近 7 天新成员', newMembers30d: '近 30 天新成员', noAvatar: '无头像成员',
noBio: '无简介成员', noRealName: '未填真实姓名', posts: '班级动态', postsToday: '今日动态',
posts7d: '近 7 天动态', dailyPosts: '日常帖子', dailyToday: '今日日常帖', comments: '评论',
comments7d: '近 7 天评论', photos: '相册照片', photos7d: '近 7 天照片', boardMessages: '留言',
featuredPosts: '精选动态', pinnedPosts: '置顶动态', hiddenPosts: '隐藏动态', deletedPosts: '已删除动态',
noImagePosts: '无图动态', reportsPending: '待处理举报', appealsPending: '待处理申诉',
feedbackOpen: '待处理反馈', lovePending: '表白墙待审', songPending: '歌声墙待审',
gamePending: '段位待审', moderationHits: '敏感词命中未处理', workOrdersAwaiting: '待确认工单',
workOrdersActive: '执行中工单', recruitPending: '待审应聘', eventsUpcoming: '未来活动',
inviteActive: '启用中邀请码', musicDownloads7d: '近 7 天音乐下载', notificationsUnread: '未读通知',
audit24h: '近 24 小时管理操作',
};

const QUEUES = [
{ key: 'reportsPending', oldest: 'reports', label: '举报', tab: 'reviewCenter', weight: 5},
{ key: 'appealsPending', oldest: 'appeals', label: '申诉', tab: 'reviewCenter', weight: 5},
{ key: 'moderationHits', oldest: 'hits', label: '敏感词命中', tab: 'security', weight: 4},
{ key: 'feedbackOpen', oldest: 'feedback', label: '成员反馈', tab: 'feedback', weight: 3},
{ key: 'lovePending', oldest: 'love', label: '表白墙', tab: 'loveWall', weight: 2},
{ key: 'songPending', oldest: 'song', label: '歌声墙', tab: 'songWall', weight: 2},
{ key: 'gamePending', oldest: 'game', label: '游戏段位', tab: 'game', weight: 1},
{ key: 'workOrdersAwaiting', oldest: 'workOrders', label: '待确认工单', tab: 'zhiOrders', weight: 3},
{ key: 'recruitPending', oldest: 'recruit', label: '招聘应聘', tab: 'recruit', weight: 2},
] as const;

function shanghaiDayStart(offsetDays = 0) {
const parts = new Intl.DateTimeFormat('en-CA', {
timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
}).formatToParts(new Date());
const get = (type: string) => Number(parts.find(part => part.type === type)?.value?? 0);
return new Date(Date.UTC(get('year'), get('month') - 1, get('day') + offsetDays, -8)).toISOString();
}

function loadJson<T>(key: string, fallback: T): T {
try {
const parsed = JSON.parse(localStorage.getItem(key) || 'null');
return parsed?? fallback;
} catch {
return fallback;
}
}

function saveJson(key: string, value: unknown) {
try { localStorage.setItem(key, JSON.stringify(value));} catch { /* storage unavailable */}
}

function downloadText(filename: string, body: string, mime = 'text/plain;charset=utf-8') {
const url = URL.createObjectURL(new Blob([body], { type: mime}));
const anchor = document.createElement('a');
anchor.href = url;
anchor.download = filename;
anchor.click();
window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function aggregate(rows: Array<Record<string, unknown>>, field: string) {
const result: Record<string, number> = {};
for (const row of rows) {
const key = String(row[field]?? '未分类');
result[key] = (result[key]?? 0) + 1;
}
return result;
}

function sortedEntries(record: Record<string, number>) {
return Object.entries(record).sort((a, b) => b[1] - a[1]);
}

export default function AdminOpsStudio({ setMsg, go, isSuper, tabs}: {
setMsg: (message: string) => void;
go: (tab: string) => void;
isSuper: boolean;
tabs: TabDef[];
}) {
const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
const [loading, setLoading] = useState(true);
const [busyTool, setBusyTool] = useState('');
const [query, setQuery] = useState('');
const [category, setCategory] = useState<string>('all');
/* Pro 改版：自研轻量命令面板（kbar 思路，不引库）：搜 150 个工具，
   支持中文子串 + 拼音首字母模糊匹配（见 ./admin-pro/pinyin）。 */
const [paletteOpen, setPaletteOpen] = useState(false);
const [paletteQuery, setPaletteQuery] = useState('');
const [paletteIndex, setPaletteIndex] = useState(0);
const [result, setResult] = useState<Result>({
title: '运营指挥台已就绪',
body: '这里把分散在 38 个后台页签里的状态汇成一个工作面。先看健康分和待办优先级，再从下方 150 个工具里搜索、收藏和执行。所有导出都在浏览器本地生成；成员导出不包含邮箱和电话。',
});
const [inputText, setInputText] = useState('');
const [namesText, setNamesText] = useState('');
const [dateA, setDateA] = useState(() => new Date().toISOString().slice(0, 10));
const [dateB, setDateB] = useState(() => new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));
const [favorites, setFavorites] = useState<string[]>(() => loadJson('qznb-admin-ops-favorites', []));
const [recent, setRecent] = useState<string[]>(() => loadJson('qznb-admin-ops-recent', []));
const [savedViews, setSavedViews] = useState<SavedView[]>(() => loadJson('qznb-admin-ops-views', []));
const [viewName, setViewName] = useState('');
const [todos, setTodos] = useState<PersonalTodo[]>(() => loadJson('qznb-admin-personal-todos', []));
const [todoText, setTodoText] = useState('');
const [preferences, setPreferences] = useState(loadAdminPreferences);
const searchRef = useRef<HTMLInputElement>(null);
const resultRef = useRef<HTMLElement>(null);

const loadSnapshot = useCallback(async (announce = false) => {
setLoading(true);
const today = shanghaiDayStart();
const since7 = new Date(Date.now() - 7 * 86400000).toISOString();
const since30 = new Date(Date.now() - 30 * 86400000).toISOString();
const since24 = new Date(Date.now() - 24 * 3600000).toISOString();
const now = new Date().toISOString();

const count = async (table: string, build?: (query: any) => any) => {
let request = (supabase as any).from(table).select('id', { count: 'exact', head: true});
if (build) request = build(request);
const { count: value, error} = await request;
if (error) throw error;
return value?? 0;
};
const definitions: Array<[string, () => Promise<number>]> = [
['members', () => count('profiles')],
['joined', () => count('profiles', q => q.eq('joined', true))],
['admins', () => count('profiles', q => q.in('role', ['admin', 'super_admin']))],
['superAdmins', () => count('profiles', q => q.eq('role', 'super_admin'))],
['newMembers7d', () => count('profiles', q => q.gte('created_at', since7))],
['newMembers30d', () => count('profiles', q => q.gte('created_at', since30))],
['noAvatar', () => count('profiles', q => q.is('avatar_path', null))],
['noBio', () => count('profiles', q => q.or('bio.is.null,bio.eq.'))],
['noRealName', () => count('profiles', q => q.or('real_name.is.null,real_name.eq.'))],
['posts', () => count('posts', q => q.eq('section', 'feed').is('deleted_at', null))],
['postsToday', () => count('posts', q => q.eq('section', 'feed').is('deleted_at', null).gte('created_at', today))],
['posts7d', () => count('posts', q => q.eq('section', 'feed').is('deleted_at', null).gte('created_at', since7))],
['dailyPosts', () => count('posts', q => q.eq('section', 'daily').is('deleted_at', null))],
['dailyToday', () => count('posts', q => q.eq('section', 'daily').is('deleted_at', null).gte('created_at', today))],
['comments', () => count('comments', q => q.is('deleted_at', null))],
['comments7d', () => count('comments', q => q.is('deleted_at', null).gte('created_at', since7))],
['photos', () => count('album_photos', q => q.is('deleted_at', null))],
['photos7d', () => count('album_photos', q => q.is('deleted_at', null).gte('created_at', since7))],
['boardMessages', () => count('board_messages', q => q.is('deleted_at', null))],
['featuredPosts', () => count('posts', q => q.eq('is_featured', true).is('deleted_at', null))],
['pinnedPosts', () => count('posts', q => q.not('pinned_at', 'is', null).is('deleted_at', null))],
['hiddenPosts', () => count('posts', q => q.eq('moderation_status', 'hidden'))],
['deletedPosts', () => count('posts', q => q.not('deleted_at', 'is', null))],
['noImagePosts', () => count('posts', q => q.eq('section', 'feed').is('deleted_at', null).is('image_url', null))],
['reportsPending', () => count('reports', q => q.eq('status', 'pending'))],
['appealsPending', () => count('appeals', q => q.eq('status', 'pending'))],
['feedbackOpen', () => count('feedbacks', q => q.in('status', ['open', 'in_progress']))],
['lovePending', () => count('love_wall_posts', q => q.eq('status', 'pending'))],
['songPending', () => count('song_posts', q => q.eq('status', 'pending'))],
['gamePending', () => count('game_profiles', q => q.eq('status', 'pending'))],
['moderationHits', () => count('moderation_hits', q => q.is('resolved_at', null))],
['workOrdersAwaiting', () => count('zhi_work_orders', q => q.eq('status', 'awaiting_confirm'))],
['workOrdersActive', () => count('zhi_work_orders', q => q.in('status', ['confirmed', 'in_progress']))],
['recruitPending', () => count('recruit_applications', q => q.eq('status', 'pending'))],
['eventsUpcoming', () => count('events', q => q.gte('event_at', now))],
['inviteActive', () => count('invite_codes', q => q.eq('active', true))],
['musicDownloads7d', () => count('music_download_logs', q => q.gte('created_at', since7))],
['notificationsUnread', () => count('notifications', q => q.eq('is_read', false))],
['audit24h', () => count('admin_audit_logs', q => q.gte('created_at', since24))],
];

const oldest = async (table: string, build: (query: any) => any) => {
let request = (supabase as any).from(table).select('created_at').order('created_at', { ascending: true}).limit(1);
request = build(request);
const { data, error} = await request.maybeSingle();
if (error) throw error;
return data?.created_at?? null;
};
const oldestDefinitions: Array<[string, () => Promise<string | null>]> = [
['reports', () => oldest('reports', q => q.eq('status', 'pending'))],
['appeals', () => oldest('appeals', q => q.eq('status', 'pending'))],
['feedback', () => oldest('feedbacks', q => q.in('status', ['open', 'in_progress']))],
['love', () => oldest('love_wall_posts', q => q.eq('status', 'pending'))],
['song', () => oldest('song_posts', q => q.eq('status', 'pending'))],
['game', () => oldest('game_profiles', q => q.eq('status', 'pending'))],
['hits', () => oldest('moderation_hits', q => q.is('resolved_at', null))],
['workOrders', () => oldest('zhi_work_orders', q => q.eq('status', 'awaiting_confirm'))],
['recruit', () => oldest('recruit_applications', q => q.eq('status', 'pending'))],
];

const settleQuery = async (request: PromiseLike<any>) => {
try { return await request; } catch (error) { return { data: null, error }; }
};
const [metricResults, oldestResults, membersResult, reportsResult, feedbackResult, auditResult] = await Promise.all([
Promise.allSettled(definitions.map(([, run]) => run())),
Promise.allSettled(oldestDefinitions.map(([, run]) => run())),
settleQuery(supabase.from('profiles')
.select('display_name, username, role, joined, created_at, avatar_path, bio, real_name')
.order('created_at', { ascending: true})
.limit(500)),
settleQuery(supabase.from('reports').select('target_type, status, created_at').order('created_at', { ascending: false}).limit(200)),
settleQuery(supabase.from('feedbacks').select('kind, status, created_at').order('created_at', { ascending: false}).limit(200)),
settleQuery(supabase.from('admin_audit_logs').select('action, created_at').order('created_at', { ascending: false}).limit(200)),
]);

const errors: string[] = [];
const metrics: Record<string, number | null> = {};
definitions.forEach(([key], index) => {
const item = metricResults[index];
if (item.status === 'fulfilled') metrics[key] = item.value;
else {
metrics[key] = null;
errors.push(`${METRIC_LABELS[key]?? key}读取失败`);
}
});
const oldestMap: Record<string, string | null> = {};
oldestDefinitions.forEach(([key], index) => {
const item = oldestResults[index];
oldestMap[key] = item.status === 'fulfilled'? item.value: null;
});
if (membersResult.error) errors.push('成员名单读取失败');
if (reportsResult.error) errors.push('举报分类读取失败');
if (feedbackResult.error) errors.push('反馈分类读取失败');
if (auditResult.error) errors.push('审计摘要读取失败');

const next: Snapshot = {
loadedAt: new Date().toISOString(),
metrics,
oldest: oldestMap,
members: (membersResult.data?? []) as Member[],
reportTargets: aggregate((reportsResult.data?? []) as Array<Record<string, unknown>>, 'target_type'),
feedbackKinds: aggregate((feedbackResult.data?? []) as Array<Record<string, unknown>>, 'kind'),
auditActions: aggregate((auditResult.data?? []) as Array<Record<string, unknown>>, 'action'),
errors,
};
setSnapshot(next);
setLoading(false);
if (announce) setMsg(errors.length? `巡检完成，${errors.length} 项未能读取，已在指挥台标明。`: '全量巡检完成，运营数据已刷新。');
return next;
}, [setMsg]);

useEffect(() => { void loadSnapshot(false);}, [loadSnapshot]);
useEffect(() => {
const onPreferencesChanged = (event: Event) => {
const detail = (event as CustomEvent<AdminPreferences>).detail;
if (detail) setPreferences(detail);
};
window.addEventListener(ADMIN_PREFERENCES_EVENT, onPreferencesChanged);
return () => window.removeEventListener(ADMIN_PREFERENCES_EVENT, onPreferencesChanged);
}, []);
useEffect(() => { saveJson('qznb-admin-ops-favorites', favorites);}, [favorites]);
useEffect(() => { saveJson('qznb-admin-ops-recent', recent);}, [recent]);
useEffect(() => { saveJson('qznb-admin-ops-views', savedViews);}, [savedViews]);
useEffect(() => { saveJson('qznb-admin-personal-todos', todos);}, [todos]);

const metric = useCallback((data: Snapshot | null, key: string) => data?.metrics[key]?? null, []);
const queueRows = useCallback((data: Snapshot) => QUEUES.map(queue => {
const count = metric(data, queue.key)?? 0;
const oldestAt = data.oldest[queue.oldest];
const ageHours = oldestAt? Math.max(0, (Date.now() - new Date(oldestAt).getTime()) / 3600000): 0;
return {
...queue,
count,
oldestAt,
ageHours,
score: count * queue.weight + Math.min(40, ageHours / 6),
};
}).sort((a, b) => b.score - a.score), [metric]);

const healthScore = useCallback((data: Snapshot) => {
const queues = queueRows(data);
const totalPending = queues.reduce((sum, row) => sum + row.count, 0);
const overdue = queues.filter(row => row.count > 0 && row.ageHours >= 24).length;
const activity = (metric(data, 'posts7d')?? 0) + (metric(data, 'comments7d')?? 0) + (metric(data, 'photos7d')?? 0);
let score = 100 - Math.min(35, totalPending * 2) - overdue * 7 - data.errors.length * 3;
if (activity === 0) score -= 8;
if ((metric(data, 'hiddenPosts')?? 0) > 10) score -= 5;
return Math.max(0, Math.min(100, Math.round(score)));
}, [metric, queueRows]);

const brief = useCallback((data: Snapshot, mode: 'daily' | 'handover' | 'weekly' | 'monthly' = 'daily') => {
const queues = queueRows(data).filter(row => row.count > 0);
const title = mode === 'handover'? '管理员交接摘要': mode === 'weekly'? 'Class Memory 周报': mode === 'monthly'? 'Class Memory 月报': 'Class Memory 今日运营简报';
return [
`# ${title}`,
`生成时间：${new Date(data.loadedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai'})}`,
`后台健康分：${healthScore(data)} / 100`,
'',
'## 核心数据',
`- 注册成员：${metric(data, 'members')?? '未读取'}，已加入：${metric(data, 'joined')?? '未读取'}`,
`- 近 7 天新成员：${metric(data, 'newMembers7d')?? '未读取'}，近 30 天：${metric(data, 'newMembers30d')?? '未读取'}`,
`- 今日动态：${metric(data, 'postsToday')?? '未读取'}，近 7 天动态：${metric(data, 'posts7d')?? '未读取'}`,
`- 近 7 天评论：${metric(data, 'comments7d')?? '未读取'}，近 7 天照片：${metric(data, 'photos7d')?? '未读取'}`,
'',
'## 待处理',
...(queues.length? queues.map(row => `- ${row.label}：${row.count} 项，最久等待 ${ageLabel(row.oldestAt)}`): ['- 当前没有积压队列']),
'',
'## 下一步',
...(queues.length? queues.slice(0, 3).map((row, index) => `${index + 1}. 先处理${row.label}（${row.count} 项）`): ['1. 保持巡检，关注新成员和内容活跃']),
data.errors.length? `\n注意：${data.errors.join('、')}。`: '',
].filter(Boolean).join('\n');
}, [healthScore, metric, queueRows]);

const filteredTools = useMemo(() => {
const text = query.trim().toLocaleLowerCase();
return ADMIN_OPS_TOOLS.filter(tool => {
if (category === 'favorites' &&!favorites.includes(tool.id)) return false;
if (category === 'recent' &&!recent.includes(tool.id)) return false;
if (!['all', 'favorites', 'recent'].includes(category) && tool.category!== category) return false;
if (!text) return true;
return `${tool.title} ${tool.description} ${tool.keywords} ${tool.category}`.toLocaleLowerCase().includes(text);
}).sort((a, b) => {
if (category!== 'recent') return 0;
return recent.indexOf(a.id) - recent.indexOf(b.id);
});
}, [category, favorites, query, recent]);

const showResult = useCallback((next: Result) => {
setResult(next);
window.setTimeout(() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest'}), 30);
}, []);

/* 命令面板候选：标题 / 描述 / 关键词 / 分类名一起参与拼音首字母匹配，最多 8 条。 */
const paletteTools = useMemo(() => {
const text = paletteQuery.trim();
if (!text) return ADMIN_OPS_TOOLS.slice(0, 8);
return ADMIN_OPS_TOOLS.filter(tool => {
const categoryLabel = ADMIN_OPS_CATEGORIES.find(item => item.id === tool.category)?.label ?? tool.category;
return fuzzyMatch(text, tool.title, tool.description, tool.keywords, categoryLabel);
}).slice(0, 8);
}, [paletteQuery]);

useEffect(() => { setPaletteIndex(0); }, [paletteQuery]);

const openPalette = useCallback(() => {
setPaletteQuery('');
setPaletteIndex(0);
setPaletteOpen(true);
}, []);

const closePalette = useCallback(() => setPaletteOpen(false), []);

const ensureSnapshot = useCallback(async () => snapshot?? loadSnapshot(false), [loadSnapshot, snapshot]);

const runTool = useCallback(async (tool: AdminOpsTool) => {
setBusyTool(tool.id);
setRecent(previous => [tool.id,...previous.filter(id => id!== tool.id)].slice(0, 20));
try {
const action = tool.action;
const topic = inputText.trim() || '班级活动';
const names = dedupeLines(namesText);

if (action === 'refresh') {
const data = await loadSnapshot(true);
showResult({ title: tool.title, body: brief(data)});
return;
}
if (action.startsWith('pref:')) {
const key = action.slice(5);
let next = preferences;
if (key === 'density-compact') next = updateAdminPreferences({ density: 'compact'});
if (key === 'density-comfort') next = updateAdminPreferences({ density: 'comfort'});
if (key === 'large-text') next = updateAdminPreferences({ largeText:!preferences.largeText});
if (key === 'high-contrast') next = updateAdminPreferences({ highContrast:!preferences.highContrast});
if (key === 'reduce-motion') next = updateAdminPreferences({ reduceMotion: true});
if (key === 'full-motion') next = updateAdminPreferences({ reduceMotion: false});
if (key === 'focus-mode') next = updateAdminPreferences({ focusMode:!preferences.focusMode});
if (key === 'reset') next = resetAdminPreferences();
setPreferences(next);
showResult({ title: tool.title, body: `已应用到整个管理员后台，并保存在当前浏览器。\n\n密度：${next.density === 'compact'? '紧凑': '舒适'}\n大字号：${next.largeText? '开': '关'}\n高对比：${next.highContrast? '开': '关'}\n柔和动效：${next.reduceMotion? '开': '关'}\n专注模式：${next.focusMode? '开': '关'}`});
return;
}
if (action === 'privacyMask') {
const next = updateAdminPreferences({ privacyMask:!preferences.privacyMask});
setPreferences(next);
showResult({ title: tool.title, body: next.privacyMask? '隐私遮罩已开启：后台中被识别为邮箱、手机号或联系方式的文字会被模糊，适合截图和旁人围观时使用。再次运行此工具可关闭。': '隐私遮罩已关闭。'});
return;
}
if (action === 'fullscreen') {
if (document.fullscreenElement) await document.exitFullscreen();
else await document.documentElement.requestFullscreen();
showResult({ title: tool.title, body: document.fullscreenElement? '已进入全屏后台。': '已退出全屏。'});
return;
}
if (action === 'backTop') {
window.scrollTo({ top: 0, behavior: 'smooth'});
showResult({ title: tool.title, body: '已回到当前后台页顶部。'});
return;
}
if (action === 'printReport') {
showResult({ title: tool.title, body: '已打开浏览器打印窗口，可选择保存为 PDF。打印前建议先运行“今日运营简报”或导出 Markdown。'});
window.setTimeout(() => window.print(), 150);
return;
}
if (action === 'shortcuts') {
showResult({ title: tool.title, body: 'Ctrl / ⌘ + K 或 /：打开命令面板，可搜功能、拼音首字母、动作和具体记录\n?：打开快捷键说明\ng 后接 o/p/d/a/r/f/l/s/c/n/b：快速跳到总览/指挥台/数据分析/账号/审核/反馈/日志/设置/沟通/通知/广播\nAlt + 1–8：打开常用功能\nEsc：关闭命令面板或移动导航\n在指挥台搜索框输入关键词：筛选 150 个工具'});
return;
}

const localOnly = action.startsWith('template:') || action.startsWith('copyCheck:') || ['practical:links', 'practical:configExport', 'practical:configImport', 'practical:clearLocal'].includes(action) || [
'quietHours', 'topicIdeas', 'boardTitles', 'eventCopy', 'weeklyPlan',
'textRisk', 'contactScan', 'duplicateLines', 'readingTime', 'variablePreview',
'linkExtract', 'channelConvert', 'browserCheck', 'networkCheck', 'storageUsage',
'serviceWorker', 'timezoneCheck', 'viewportCheck', 'superFeatureList',
'adminFeatureList', 'sensitiveActions', 'passwordStrength', 'phishingCheck',
'urlParse', 'loginChecklist', 'releaseChecklist', 'backupChecklist',
'randomGroups', 'randomCall', 'lottery', 'countdown', 'dateDiff',
'checkinCode', 'voteStats', 'dedupeNames', 'sortNames', 'seatPlan',
'anniversary', 'slogan', 'roleCheck',
].includes(action);
const data = localOnly && !snapshot
? {
loadedAt: new Date().toISOString(), metrics: {}, oldest: {}, members: [],
reportTargets: {}, feedbackKinds: {}, auditActions: {}, errors: [],
} satisfies Snapshot
: await ensureSnapshot();
const m = (key: string) => metric(data, key);
const queues = queueRows(data);


if (action.startsWith('practical:')) {
const kind = action.slice('practical:'.length);
const memberName = (member: Member) => member.display_name || member.real_name || member.username;
const copyText = async (text: string) => {
try { await navigator.clipboard?.writeText(text); return true; } catch { return false; }
};
if (kind === 'urgent') {
const top = queues.find(row => row.count > 0);
showResult({
title: tool.title,
body: top ? `最紧急队列：${top.label}\n待处理：${top.count} 项\n最久等待：${ageLabel(top.oldestAt)}\n风险分：${top.score.toFixed(1)}\n\n点下方按钮直接去处理，处理完回指挥台再巡检一次。` : '当前没有待处理积压，队列是干净的。',
go: top?.tab,
goLabel: top ? `去处理${top.label}` : undefined,
});
return;
}
if (kind === 'todayPlan') {
const pending = queues.filter(row => row.count > 0);
const lines = [
`今日处理计划（${new Date().toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' })}）`,
`健康分 ${healthScore(data)}，待办共 ${pending.reduce((sum, row) => sum + row.count, 0)} 项`,
'',
...pending.map((row, index) => `${index + 1}. 处理${row.label} ${row.count} 项（最久等待 ${ageLabel(row.oldestAt)}）`),
pending.length ? '' : '1. 队列干净，重点跟进新成员和内容活跃',
`${pending.length + 1}. 跟进未完善资料成员，复制名单逐个提醒`,
`${pending.length + 2}. 发一条公告或活动预告，保持班级活跃`,
`${pending.length + 3}. 巡检站点入口，确认主站和后台都可达`,
];
showResult({ title: tool.title, body: lines.join('\n'), go: pending[0]?.tab, goLabel: pending[0] ? `先处理${pending[0].label}` : undefined });
return;
}
if (kind === 'incomplete' || kind === 'notJoined' || kind === 'usernames') {
let rows: string[] = [];
let heading = '';
if (kind === 'incomplete') {
heading = '未完善资料成员';
rows = data.members.filter(member => !member.avatar_path || !member.bio || !member.real_name)
.map(member => `${memberName(member)}（@${member.username}）：缺${[!member.avatar_path && '头像', !member.bio && '简介', !member.real_name && '真实姓名'].filter(Boolean).join('、')}`);
} else if (kind === 'notJoined') {
heading = '未加入班级成员';
rows = data.members.filter(member => !member.joined).map(member => `${memberName(member)}（@${member.username}）`);
} else {
heading = '全部成员用户名';
rows = data.members.map(member => member.username);
}
const copied = rows.length ? await copyText(rows.join('\n')) : false;
showResult({
title: tool.title,
body: rows.length ? `${heading}共 ${rows.length} 人${copied ? '，名单已复制到剪贴板' : '（自动复制失败，可点复制结果）'}：\n\n${rows.join('\n')}` : `${heading}：没有符合条件的成员。`,
go: 'accounts', goLabel: '去账号管理',
});
return;
}
if (kind === 'inviteCheck') {
const active = m('inviteActive');
const fresh = m('newMembers7d') ?? 0;
showResult({
title: tool.title,
body: `启用中邀请码：${active ?? '未读取'} 个\n近 7 天新成员：${fresh} 人\n\n${active === 0 ? '现在没有启用中的邀请码，新同学进不来，建议马上补一个。' : active !== null && active <= 2 ? '邀请码偏少，建议再生成几个备用。' : '邀请码库存正常。'}`,
go: 'invite', goLabel: '去邀请码管理',
});
return;
}
if (kind === 'announcement') {
const body = `【${topic === '班级活动' ? '班级公告' : topic}】\n\n同学们好，今天班级站有 ${m('postsToday') ?? 0} 条新动态，近 7 天共有 ${m('posts7d') ?? 0} 条动态、${m('comments7d') ?? 0} 条评论。\n还没完善头像和简介的同学，记得补一下，方便大家认人。\n有活动、照片和想说的话，都可以直接发到班级站。\n\n入口：https://qianzhi.pw/`;
const copied = await copyText(body);
showResult({ title: tool.title, body: `${body}\n\n${copied ? '公告已复制，可直接粘贴到公告或沟通中心。' : '自动复制失败，可点复制结果。'}`, go: 'board', goLabel: '去发公告' });
return;
}
if (kind === 'nudge') {
const incomplete = data.members.filter(member => !member.avatar_path || !member.bio || !member.real_name);
const notJoined = data.members.filter(member => !member.joined);
const body = `提醒一下：还有 ${incomplete.length} 位同学资料没完善（头像/简介/真实姓名），${notJoined.length} 位同学还没完成加入班级。\n麻烦大家花一分钟补一下，方便同学之间认人，也方便后面活动报名统计。\n入口：https://qianzhi.pw/`;
const copied = await copyText(body);
showResult({ title: tool.title, body: `${body}\n\n${copied ? '催办文案已复制。' : '自动复制失败，可点复制结果。'}`, go: 'communication', goLabel: '去沟通中心发送' });
return;
}
if (kind === 'links') {
const body = [
'Class Memory 入口链接包',
'主站：https://qianzhi.pw/',
'管理员后台：https://admin.qianzhi.pw/',
'运营指挥台：https://admin.qianzhi.pw/?tab=opsStudio',
'音乐站：https://music.qianzhi.pw/',
'圣诞贺卡：https://cards.qianzhi.pw/',
'情侣问答：https://love.qianzhi.pw/',
'招聘页：https://qianzhi.pw/#/jobs',
].join('\n');
const copied = await copyText(body);
showResult({ title: tool.title, body: `${body}\n\n${copied ? '链接包已复制，都是纯文本，手机长按可复制单条。' : '自动复制失败，可点复制结果。'}` });
return;
}
if (kind === 'exportMembers') {
const csv = toCsv([
['显示名', '用户名', '真实姓名', '角色', '已加入', '注册时间'],
...data.members.map(member => [member.display_name ?? '', member.username, member.real_name ?? '', member.role, member.joined ? '是' : '否', member.created_at]),
]);
downloadText(`class-members-${new Date().toISOString().slice(0, 10)}.csv`, csv, 'text/csv;charset=utf-8');
showResult({ title: tool.title, body: `已下载成员名单 CSV，共 ${data.members.length} 人。\n不包含邮箱和电话。`, go: 'accounts', goLabel: '去账号管理' });
return;
}
if (kind === 'exportQueues') {
const body = [
'# 待办清单',
`生成时间：${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}`,
'',
...queues.map(row => `- ${row.label}：${row.count} 项，最久等待 ${ageLabel(row.oldestAt)}`),
].join('\n');
downloadText(`admin-queues-${new Date().toISOString().slice(0, 10)}.md`, body, 'text/markdown;charset=utf-8');
showResult({ title: tool.title, body: `已下载待办清单。\n\n${body}`, go: 'reviewCenter', goLabel: '去处理待办' });
return;
}
if (kind === 'siteCheck') {
const sites: Array<[string, string]> = [
['主站', 'https://qianzhi.pw/'],
['管理员后台', 'https://admin.qianzhi.pw/'],
['音乐站', 'https://music.qianzhi.pw/'],
['圣诞贺卡', 'https://cards.qianzhi.pw/'],
['情侣问答', 'https://love.qianzhi.pw/'],
['招聘页', 'https://qianzhi.pw/#/jobs'],
];
const rows: string[] = [];
for (const [name, url] of sites) {
const started = performance.now();
try {
await fetch(url, { mode: 'no-cors', cache: 'no-store' });
rows.push(`${name}：可达（${Math.round(performance.now() - started)}ms）${url}`);
} catch {
rows.push(`${name}：当前浏览器无法到达 ${url}`);
}
}
showResult({ title: tool.title, body: `${rows.join('\n')}\n\n说明：跨站探测只能证明当前浏览器能连通，不能证明对方返回了正确页面；打不开时先换网络再判断。` });
return;
}
if (kind === 'contentAdvice') {
const posts = m('posts7d') ?? 0;
const comments = m('comments7d') ?? 0;
const photos = m('photos7d') ?? 0;
const advice: string[] = [];
if (posts === 0) advice.push('近 7 天没有新动态：先发一条班级公告或活动预告带头。');
else if (posts < 5) advice.push(`近 7 天动态只有 ${posts} 条：可以发起一个话题征集或照片分享。`);
else advice.push(`近 7 天动态 ${posts} 条，节奏不错，挑一条置顶或精选。`);
if (comments < posts) advice.push(`评论 ${comments} 条少于动态：管理员先去每条动态下留言互动。`);
if (photos === 0) advice.push('近 7 天没有新照片：提醒同学上传活动照片到相册。');
if ((m('noImagePosts') ?? 0) > 0) advice.push(`有 ${m('noImagePosts')} 条无图动态：鼓励发动态时带图，更容易被点开。`);
showResult({ title: tool.title, body: advice.map((item, index) => `${index + 1}. ${item}`).join('\n'), go: 'board', goLabel: '去发公告带头' });
return;
}
if (kind === 'configExport') {
const keys = [
'qznb-admin-favorites', 'qznb-admin-recent', 'qznb-admin-collapsed-groups',
'qznb-admin-sidebar-collapsed', 'qznb-admin-ops-favorites', 'qznb-admin-ops-recent',
'qznb-admin-ops-views', 'qznb-admin-personal-todos', 'qznb-admin-preferences-v1',
];
const payload: Record<string, unknown> = { version: 1, exportedAt: new Date().toISOString() };
for (const key of keys) payload[key] = loadJson(key, null);
downloadText(`admin-config-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(payload, null, 2), 'application/json;charset=utf-8');
showResult({ title: tool.title, body: '已下载后台个人配置 JSON：收藏、最近访问、分组折叠、侧栏状态、指挥台收藏/视图、个人待办和显示偏好。\n不包含账号、密码和任何成员数据。换手机或清缓存前先备份一份。' });
return;
}
if (kind === 'configImport') {
let payload: Record<string, unknown>;
try { payload = JSON.parse(inputText); } catch {
showResult({ title: tool.title, body: '没读到有效配置：先运行“备份后台个人配置”下载 JSON，把文件内容粘贴到上方“文案 / 文本输入”框，再运行本工具。' });
return;
}
const allowed = new Set([
'qznb-admin-favorites', 'qznb-admin-recent', 'qznb-admin-collapsed-groups',
'qznb-admin-sidebar-collapsed', 'qznb-admin-ops-favorites', 'qznb-admin-ops-recent',
'qznb-admin-ops-views', 'qznb-admin-personal-todos', 'qznb-admin-preferences-v1',
]);
let applied = 0;
for (const [key, value] of Object.entries(payload)) {
if (!allowed.has(key) || value === null) continue;
saveJson(key, value);
applied += 1;
}
const next = updateAdminPreferences(loadAdminPreferences());
setPreferences(next);
setFavorites(loadJson('qznb-admin-ops-favorites', []));
setRecent(loadJson('qznb-admin-ops-recent', []));
setSavedViews(loadJson('qznb-admin-ops-views', []));
setTodos(loadJson('qznb-admin-personal-todos', []));
showResult({ title: tool.title, body: applied ? `已恢复 ${applied} 项后台个人配置。指挥台收藏、视图、待办和显示偏好立即生效；侧栏收藏和分组折叠刷新后台后生效。` : '这份 JSON 里没有可恢复的后台配置项，请确认粘贴的是备份文件内容。' });
return;
}
if (kind === 'clearLocal') {
if (inputText.trim() !== '清理确认') {
showResult({ title: tool.title, body: '这是清理动作，不会直接执行。\n确认要清指挥台收藏、最近使用、保存视图和个人待办时，在上方“文案 / 文本输入”框输入：清理确认\n然后再运行本工具。后台收藏、成员数据和站点数据都不受影响。' });
return;
}
setFavorites([]);
setRecent([]);
setSavedViews([]);
setTodos([]);
showResult({ title: tool.title, body: '已清理指挥台本地记录：收藏、最近使用、保存视图、个人待办。后台导航收藏和站点数据未动。' });
return;
}
}

if (action === 'priority' || action === 'focusThree') {
const rows = queues.filter(row => row.count > 0).slice(0, action === 'focusThree'? 3: 9);
showResult({
title: tool.title,
body: rows.length? rows.map((row, index) => `${index + 1}. ${row.label}：${row.count} 项，最久等待 ${ageLabel(row.oldestAt)}，优先级分 ${row.score.toFixed(1)}`).join('\n'): '当前没有待处理积压。可以把时间用在新成员跟进和内容运营上。',
go: rows[0]?.tab,
goLabel: rows[0]? `去处理${rows[0].label}`: undefined,
});
return;
}
if (action === 'overdue' || action === 'oldestQueue') {
const rows = queues.filter(row => row.count > 0).sort((a, b) => b.ageHours - a.ageHours);
showResult({
title: tool.title,
body: rows.length? rows.map(row => `${row.label}：${row.count} 项，最久等待 ${ageLabel(row.oldestAt)}${row.ageHours >= 24? '（已超过 24 小时）': ''}`).join('\n'): '没有等待中的队列。',
go: rows[0]?.tab,
goLabel: rows[0]? `去处理${rows[0].label}`: undefined,
});
return;
}
if (action === 'dailyBrief' || action === 'copyDaily') {
showResult({ title: tool.title, body: brief(data)});
return;
}
if (action === 'handover') {
showResult({ title: tool.title, body: brief(data, 'handover')});
return;
}
if (action === 'weeklyReport') {
showResult({ title: tool.title, body: brief(data, 'weekly')});
return;
}
if (action === 'monthlyReport') {
showResult({ title: tool.title, body: brief(data, 'monthly')});
return;
}
if (action === 'checklist') {
const pending = queues.filter(row => row.count > 0);
const items = [
'查看后台健康分和异常提醒',
...pending.map(row => `处理${row.label} ${row.count} 项`),
'检查新成员是否完成加入和资料完善',
'确认公告、活动和维护计划没有过期',
'查看最近审计中的高风险操作',
'确认备份状态正常',
];
setTodos(previous => {
const existing = new Set(previous.map(item => item.text));
return [...items.filter(text =>!existing.has(text)).map(text => ({ id: `${Date.now()}-${text}`, text, done: false})),...previous];
});
showResult({ title: tool.title, body: items.map((item, index) => `${index + 1}. ${item}`).join('\n') + '\n\n已同步到下方“个人待办”，可以逐项勾选。'});
return;
}
if (action === 'riskList') {
const risks: string[] = [];
queues.filter(row => row.count > 0 && row.ageHours >= 24).forEach(row => risks.push(`${row.label}已积压超过 24 小时（${row.count} 项）`));
if ((m('reportsPending')?? 0) >= 5) risks.push('待处理举报达到 5 项以上');
if ((m('moderationHits')?? 0) >= 5) risks.push('敏感词命中积压较多');
if ((m('hiddenPosts')?? 0) >= 10) risks.push('隐藏动态较多，建议复核误伤');
if ((m('posts7d')?? 0) === 0) risks.push('近 7 天没有新动态，内容活跃偏低');
if (data.errors.length) risks.push(`数据读取异常：${data.errors.join('、')}`);
showResult({ title: tool.title, body: risks.length? risks.map((risk, index) => `${index + 1}. ${risk}`).join('\n'): '当前没有明显运营风险。保持日常巡检即可。'});
return;
}
if (action === 'healthScore') {
const score = healthScore(data);
showResult({ title: tool.title, body: `后台健康分：${score} / 100\n\n扣分因素来自待办数量、超过 24 小时的积压、数据读取失败、内容活跃和隐藏动态数量。分数只用于运营排序，不代表服务器可用性。`});
return;
}
if (action === 'anomaly') {
const postsToday = m('postsToday')?? 0;
const posts7 = m('posts7d')?? 0;
const avg = posts7 / 7;
const memberTodayApprox = (m('newMembers7d')?? 0) / 7;
showResult({ title: tool.title, body: `今日动态 ${postsToday} 条，近 7 天日均 ${avg.toFixed(1)} 条。\n${avg > 0 && postsToday > avg * 2? '提示：今日动态明显高于日均，留意活动或刷屏。': avg > 0 && postsToday === 0? '提示：今日暂无动态，内容活跃偏低。': '动态节奏在正常范围内。'}\n近 7 天日均新成员 ${memberTodayApprox.toFixed(1)} 人。`});
return;
}
if (action === 'quietHours') {
const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Shanghai', hour: '2-digit', hour12: false}).format(new Date()));
const advice = hour < 7 || hour >= 22? '现在是夜间，不建议发送非紧急弹窗和邮件；公告可以定时到明早。'
: hour < 9? '适合发送今日提醒，但弹窗不要连续轰炸。'
: hour < 12? '适合发布公告和活动提醒。'
: hour < 14? '午休时段，适合轻量通知，不适合长公告。'
: hour < 18? '适合处理审核和发布运营内容。'
: '晚间活跃时段，适合活动提醒和内容精选。';
showResult({ title: tool.title, body: `当前上海时间约 ${hour}:00。\n${advice}\n\n建议：同一成员一天内弹窗不超过 2 次，邮件只用于重要事项。`});
return;
}
if (action.startsWith('metric:')) {
const key = action.slice(7);
if (key === 'joinRate') {
const total = m('members');
const joined = m('joined');
showResult({ title: tool.title, body: total && joined !== null
? `成员加入率：${Math.round(joined / total * 100)}%（已加入 ${joined} / 注册 ${total}）。`
: '成员数据未读取成功，暂时无法计算加入率。' });
return;
}
const value = m(key);
showResult({ title: tool.title, body: `${METRIC_LABELS[key]?? tool.title}：${value === null? '未读取成功': value.toLocaleString('zh-CN')}\n数据更新于 ${new Date(data.loadedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai'})}。`});
return;
}
if (action.startsWith('memberList:')) {
const kind = action.slice(11);
const rows = data.members.filter(member => {
if (kind === 'notJoined') return!member.joined;
if (kind === 'noAvatar') return!member.avatar_path;
if (kind === 'noBio') return!member.bio?.trim();
if (kind === 'noRealName') return!member.real_name?.trim();
return false;
});
showResult({
title: tool.title,
body: rows.length? `共 ${rows.length} 人：\n${rows.map(member => `- ${member.display_name || member.username}（@${member.username}）`).join('\n')}`: '没有符合条件的成员。',
go: 'accounts', goLabel: '去账号管理',
});
return;
}
if (action === 'profileScore') {
const total = Math.max(1, m('members')?? data.members.length);
const score = Math.round((1 - (((m('noAvatar')?? 0) + (m('noBio')?? 0) + (m('noRealName')?? 0) + (total - (m('joined')?? 0))) / (total * 4))) * 100);
showResult({ title: tool.title, body: `资料完整度约 ${Math.max(0, Math.min(100, score))}%。\n无头像 ${m('noAvatar')?? '—'} 人，无简介 ${m('noBio')?? '—'} 人，未填真实姓名 ${m('noRealName')?? '—'} 人，未加入 ${total - (m('joined')?? 0)} 人。`});
return;
}
if (action === 'roleDistribution') {
showResult({ title: tool.title, body: `注册成员 ${m('members')?? '—'} 人\n已加入 ${m('joined')?? '—'} 人\n管理员 ${m('admins')?? '—'} 人，其中超级管理员 ${m('superAdmins')?? '—'} 人\n普通成员约 ${Math.max(0, (m('members')?? 0) - (m('admins')?? 0))} 人。`});
return;
}
if (action === 'growthRate') {
showResult({ title: tool.title, body: `近 7 天日均新增 ${((m('newMembers7d')?? 0) / 7).toFixed(1)} 人。\n近 30 天日均新增 ${((m('newMembers30d')?? 0) / 30).toFixed(1)} 人。\n${(m('newMembers7d')?? 0) / 7 > (m('newMembers30d')?? 0) / 30? '最近一周增长快于月均。': '最近一周增长不高于月均。'}`});
return;
}
if (action === 'randomMember') {
const pool = data.members.filter(member => member.joined);
const picked = pool[Math.floor(Math.random() * pool.length)];
showResult({ title: tool.title, body: picked? `抽中：${picked.display_name || picked.username}（@${picked.username}）`: '暂无已加入成员可抽取。'});
return;
}
if (action === 'noImageRate') {
const total = Math.max(1, m('posts')?? 0);
showResult({ title: tool.title, body: `无图动态 ${m('noImagePosts')?? '—'} 条，占全部班级动态约 ${Math.round((m('noImagePosts')?? 0) / total * 100)}%。`});
return;
}
if (action === 'contentScore') {
const score = Math.min(100, Math.round(((m('posts7d')?? 0) * 4 + (m('comments7d')?? 0) * 2 + (m('photos7d')?? 0) * 3 + (m('dailyToday')?? 0) * 5)));
showResult({ title: tool.title, body: `内容活跃度评分：${score} / 100\n近 7 天动态 ${m('posts7d')?? '—'}，评论 ${m('comments7d')?? '—'}，照片 ${m('photos7d')?? '—'}。`});
return;
}
if (action === 'contentGap') {
const gaps = [
['动态', m('posts7d')?? 0], ['评论', m('comments7d')?? 0], ['照片', m('photos7d')?? 0], ['今日日常', m('dailyToday')?? 0],
].sort((a, b) => Number(a[1]) - Number(b[1]));
showResult({ title: tool.title, body: `当前最缺的是「${gaps[0][0]}」（${gaps[0][1]}）。\n建议今天补一个轻量话题或活动，优先让成员能一句话参与。`});
return;
}
if (action === 'topicIdeas') {
const weekday = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', weekday: 'long'}).format(new Date());
showResult({ title: tool.title, body: `${weekday}选题：\n1. 今天最开心的一件小事\n2. 用一张照片形容现在的班级\n3. 最近学会的一个新技能\n4. 想对同桌说的一句话\n5. 本周班级之最提名\n6. 一首适合放学听的歌`});
return;
}
if (action === 'boardTitles') {
showResult({ title: tool.title, body: [`${topic}｜重要通知`, `关于${topic}的安排`, `${topic}来了，请大家留意`, `班级提醒：${topic}`, `${topic}参与指南`].join('\n')});
return;
}
if (action === 'eventCopy') {
showResult({ title: tool.title, body: `\n同学们，${topic}即将开始。欢迎大家积极参与，一起留下属于我们班的回忆。\n\n参与方式：在活动页报名后按时到场。\n温馨提示：请提前确认时间地点，带好需要的物品。`});
return;
}
if (action === 'weeklyPlan') {
showResult({ title: tool.title, body: '周一：本周目标与公告\n周二：学习方法分享\n周三：照片征集\n周四：表白墙/歌声墙精选\n周五：周末活动提醒\n周六：日常照片精选\n周日：下周预告与班级之最'});
return;
}
if (action.startsWith('oldest:')) {
const key = action.slice(7);
const queue = queues.find(row => row.oldest === key);
showResult({ title: tool.title, body: queue && queue.count? `${queue.label}待处理 ${queue.count} 项，最久等待 ${ageLabel(queue.oldestAt)}。`: '当前没有待处理内容。', go: queue?.tab, goLabel: queue? `去处理${queue.label}`: undefined});
return;
}
if (action === 'reviewSla') {
const pending = queues.reduce((sum, row) => sum + row.count, 0);
const overdue = queues.filter(row => row.count > 0 && row.ageHours >= 24).length;
showResult({ title: tool.title, body: `审核队列共 ${pending} 项，${overdue} 个队列已超过 24 小时。\n${overdue? '建议先处理超时队列，再处理新进入的普通内容。': '当前没有超过 24 小时的审核积压。'}`});
return;
}
if (action === 'reportReasons') {
const entries = sortedEntries(data.reportTargets);
showResult({ title: tool.title, body: entries.length? entries.map(([key, value]) => `${key}：${value} 条`).join('\n') + '\n\n只聚合目标类型，不展示举报正文。': '最近没有举报记录。'});
return;
}
if (action === 'feedbackKinds') {
const entries = sortedEntries(data.feedbackKinds);
showResult({ title: tool.title, body: entries.length? entries.map(([key, value]) => `${key}：${value} 条`).join('\n'): '最近没有反馈记录。'});
return;
}
if (action.startsWith('template:')) {
const kind = action.slice(9);
const templates: Record<string, string> = {
welcome: `欢迎来到 Class Memory！我是管理员。先完善头像和简介，再发一条动态和大家打个招呼吧。遇到问题可以在反馈里告诉我们。`,
profileReminder: `你好，你的班级档案还差一点就完整啦。补上头像和简介后，同学们更容易认出你。`,
joinReminder: `你好，你已经注册 Class Memory，但还没有完成加入班级。完成加入后就能参与班级动态和活动。`,
approve: `你好，你提交的内容已审核通过，感谢你为班级留下这份记录。`,
reject: `你好，你提交的内容暂时没有通过审核。原因：${topic}。修改后欢迎重新提交。`,
appeal: `你好，我们已经复核你的申诉。处理结果：${topic}。如仍有疑问，可以补充说明后再次反馈。`,
notification: `${topic}\n请大家及时查看，如有疑问可以在反馈中联系管理员。`,
maintenance: `${topic}\n维护期间部分功能可能暂时不可用，恢复后会第一时间通知大家。感谢理解。`,
update: `${topic}\n新版已经上线，刷新页面或在 App 内检查更新即可体验。`,
eventReminder: `${topic}即将开始，请已报名的同学提前确认时间和地点，不要迟到哦。`,
reviewResult: `${topic}\n感谢你的参与，如对结果有疑问可以提交申诉或反馈。`,
};
showResult({ title: tool.title, body: templates[kind]?? topic});
return;
}
if (action === 'textRisk' || action === 'contactScan') {
const risks = scanTextRisk(inputText);
showResult({ title: tool.title, body: inputText.trim()? (risks.length? risks.map((risk, index) => `${index + 1}. ${risk}`).join('\n'): '未发现明显风险。仍建议发布前人工确认语气和隐私。'): '请先在上方“文案 / 文本输入”里粘贴要检查的内容。'});
return;
}
if (action === 'duplicateLines') {
const lines = parseLines(inputText);
const counts = new Map<string, number>();
lines.forEach(line => counts.set(line, (counts.get(line)?? 0) + 1));
const duplicates = [...counts.entries()].filter(([, count]) => count > 1);
showResult({ title: tool.title, body: duplicates.length? duplicates.map(([line, count]) => `${line}：重复 ${count} 次`).join('\n'): '没有发现重复行。'});
return;
}
if (action.startsWith('copyCheck:')) {
const kind = action.slice(10);
const stats = textStats(inputText);
const limit = kind === 'popup'? 90: kind === 'email'? 32: 220;
const risks = scanTextRisk(inputText);
showResult({ title: tool.title, body: inputText.trim()? `字数：${stats.chars}，建议上限约 ${limit}。\n阅读时长约 ${stats.readingMinutes} 分钟。\n链接：${stats.links.length} 个。\n${stats.chars > limit? '提示：文案偏长，手机端可能显得拥挤。\n': '长度适合当前渠道。\n'}${risks.length? `风险：${risks.join('；')}`: '未发现明显风险。'}`: '请先在上方输入要检查的文案。'});
return;
}
if (action === 'readingTime') {
const stats = textStats(inputText);
showResult({ title: tool.title, body: `总字符 ${stats.chars}，中文 ${stats.chinese}，句子 ${stats.sentences}，预计阅读 ${stats.readingMinutes} 分钟。`});
return;
}
if (action === 'variablePreview') {
const preview = (inputText || '你好 {name}，{event} 将在 {date} 开始。')
.split('{name}').join('小明').split('{event}').join('班级活动').split('{date}').join('本周五 15:00')
.split('{class}').join('13班').split('{site}').join('Class Memory');
showResult({ title: tool.title, body: preview});
return;
}
if (action === 'linkExtract') {
const links = textStats(inputText).links;
showResult({ title: tool.title, body: links.length? links.map(link => `${link}\n ${inspectUrl(link).risks.join('；') || '未发现明显风险'}`).join('\n'): '输入文本中没有链接。'});
return;
}
if (action === 'channelConvert') {
showResult({ title: tool.title, body: `公告版：${topic}，请大家及时查看。\n\n私信版：你好，提醒一下：${topic}。有问题可以回复管理员。\n\n邮件版：主题：${topic}\n正文：同学们好，${topic}。请留意后续安排，感谢配合。`});
return;
}
if (action.startsWith('export:')) {
const kind = action.slice(7);
const stamp = new Date().toISOString().slice(0, 10);
let filename = `class-memory-${kind}-${stamp}.txt`;
let body = '';
let mime = 'text/plain;charset=utf-8';
if (kind === 'snapshotJson') {
filename = `class-memory-ops-${stamp}.json`; mime = 'application/json;charset=utf-8';
body = JSON.stringify({ loadedAt: data.loadedAt, metrics: data.metrics, oldest: data.oldest, errors: data.errors}, null, 2);
} else if (kind === 'snapshotCsv') {
filename = `class-memory-ops-${stamp}.csv`; mime = 'text/csv;charset=utf-8';
body = toCsv([['指标', '数值'],...Object.entries(data.metrics).map(([key, value]) => [METRIC_LABELS[key]?? key, value?? ''])]);
} else if (kind === 'snapshotMd' || kind === 'dailyMd') {
filename = `class-memory-daily-${stamp}.md`; mime = 'text/markdown;charset=utf-8'; body = brief(data);
} else if (kind === 'handoverMd') {
filename = `class-memory-handover-${stamp}.md`; mime = 'text/markdown;charset=utf-8'; body = brief(data, 'handover');
} else if (kind === 'todoCsv') {
filename = `class-memory-todo-${stamp}.csv`; mime = 'text/csv;charset=utf-8';
body = toCsv([['队列', '数量', '最久等待', '优先级分'],...queues.map(row => [row.label, row.count, ageLabel(row.oldestAt), row.score.toFixed(1)])]);
} else if (kind === 'contentCsv') {
filename = `class-memory-content-${stamp}.csv`; mime = 'text/csv;charset=utf-8';
body = toCsv([['内容', '总量', '近7天'], ['动态', m('posts'), m('posts7d')], ['日常', m('dailyPosts'), m('dailyToday')], ['评论', m('comments'), m('comments7d')], ['照片', m('photos'), m('photos7d')]]);
} else if (kind === 'memberSummaryCsv') {
filename = `class-memory-members-summary-${stamp}.csv`; mime = 'text/csv;charset=utf-8';
body = toCsv([['指标', '数值'], ['注册成员', m('members')], ['已加入', m('joined')], ['无头像', m('noAvatar')], ['无简介', m('noBio')], ['未填真实姓名', m('noRealName')]]);
} else if (kind === 'reviewCsv') {
filename = `class-memory-review-${stamp}.csv`; mime = 'text/csv;charset=utf-8';
body = toCsv([['队列', '数量', '最久等待'],...queues.map(row => [row.label, row.count, ageLabel(row.oldestAt)])]);
} else if (kind === 'diagnosticJson') {
filename = `class-memory-diagnostic-${stamp}.json`; mime = 'application/json;charset=utf-8';
body = JSON.stringify({ generatedAt: new Date().toISOString(), userAgent: navigator.userAgent, language: navigator.language, online: navigator.onLine, viewport: [window.innerWidth, window.innerHeight], timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, metrics: data.metrics, errors: data.errors}, null, 2);
} else if (kind === 'memberCsv') {
filename = `class-memory-members-${stamp}.csv`; mime = 'text/csv;charset=utf-8';
body = toCsv([['显示名', '用户名', '角色', '已加入', '注册时间'],...data.members.map(member => [member.display_name || '', member.username, member.role, member.joined? '是': '否', member.created_at])]);
} else if (kind === 'memberMd') {
filename = `class-memory-members-${stamp}.md`; mime = 'text/markdown;charset=utf-8';
body = ['# 成员汇总', '', '| 显示名 | 用户名 | 角色 | 已加入 | 注册时间 |', '|---|---|---|---|---|',...data.members.map(member => `| ${member.display_name || ''} | ${member.username} | ${member.role} | ${member.joined? '是': '否'} | ${member.created_at.slice(0, 10)} |`)].join('\n');
}
downloadText(filename, body, mime);
showResult({ title: tool.title, body: `已生成并下载 ${filename}。\n导出只包含运营汇总和最小成员资料，不包含邮箱、电话或聊天正文。`});
return;
}
if (action.startsWith('probe:')) {
const sites: Record<string, [string, string]> = {
main: ['主站', 'https://qianzhi.pw/'], admin: ['后台', 'https://admin.qianzhi.pw/'],
music: ['音乐站', 'https://music.qianzhi.pw/'], cards: ['贺卡站', 'https://cards.qianzhi.pw/'],
love: ['情侣问答站', 'https://love.qianzhi.pw/'],
};
const [label, url] = sites[action.slice(6)]?? sites.main;
const started = performance.now();
try {
const response = await fetch(url, { mode: 'no-cors', cache: 'no-store'});
const ms = Math.round(performance.now() - started);
showResult({ title: tool.title, body: `${label}在当前浏览器中可达，耗时约 ${ms} ms。\n跨域响应类型：${response.type}。浏览器不允许读取外部站点的真实状态码，因此这里只证明网络可达，不伪报 HTTP 200。`});
} catch (error) {
showResult({ title: tool.title, body: `${label}探活失败：${error instanceof Error? error.message: '网络不可达'}。请换网络或稍后重试。`});
}
return;
}
if (action === 'dbLatency') {
const started = performance.now();
const { error} = await supabase.from('profiles').select('id', { count: 'exact', head: true});
showResult({ title: tool.title, body: error? `数据库查询失败：${adminErrorMessage(error)}`: `数据库轻量查询耗时约 ${Math.round(performance.now() - started)} ms。`});
return;
}
if (action === 'sessionStatus') {
const { data: sessionData, error} = await supabase.auth.getSession();
const session = sessionData.session;
showResult({ title: tool.title, body: error? `会话读取失败：${adminErrorMessage(error)}`: session? `登录会话存在。\n过期时间：${session.expires_at? new Date(session.expires_at * 1000).toLocaleString('zh-CN'): '未提供'}\n不会在这里展示令牌。`: '当前没有登录会话。'});
return;
}
if (action === 'roleCheck') {
showResult({ title: tool.title, body: `当前角色：${isSuper? '超级管理员': '内容管理员'}。\n可见后台功能：${tabs.filter(([,, superOnly]) =>!superOnly || isSuper).length} 个。\n超级管理员专属功能：${tabs.filter(([,, superOnly]) => superOnly).length} 个。`});
return;
}
if (action === 'browserCheck') {
showResult({ title: tool.title, body: `触控：${'ontouchstart' in window? '支持': '未检测到'}\n剪贴板：${navigator.clipboard? '支持': '不支持'}\n全屏：${document.fullscreenEnabled? '支持': '不支持'}\n本地存储：${(() => { try { localStorage.setItem('__qz_test', '1'); localStorage.removeItem('__qz_test'); return '支持';} catch { return '不可用';}})()}\n语言：${navigator.language}`});
return;
}
if (action === 'networkCheck') {
const connection = (navigator as any).connection;
showResult({ title: tool.title, body: `在线状态：${navigator.onLine? '在线': '离线'}\n网络类型：${connection?.effectiveType?? '浏览器未提供'}\n估算下行：${connection?.downlink? `${connection.downlink} Mbps`: '浏览器未提供'}\n估算延迟：${connection?.rtt? `${connection.rtt} ms`: '浏览器未提供'}`});
return;
}
if (action === 'storageUsage') {
let localBytes = 0;
for (let index = 0; index < localStorage.length; index += 1) {
const key = localStorage.key(index)?? '';
localBytes += (key.length + (localStorage.getItem(key)?.length?? 0)) * 2;
}
const estimate = navigator.storage?.estimate? await navigator.storage.estimate(): null;
showResult({ title: tool.title, body: `localStorage 约 ${formatBytes(localBytes)}。\n浏览器站点存储用量：${estimate?.usage? formatBytes(estimate.usage): '未提供'}。\n配额：${estimate?.quota? formatBytes(estimate.quota): '未提供'}。`});
return;
}
if (action === 'serviceWorker') {
const registration = 'serviceWorker' in navigator? await navigator.serviceWorker.getRegistration(): null;
showResult({ title: tool.title, body: registration? `Service Worker 已注册，作用域 ${registration.scope}。\n当前页面${navigator.serviceWorker.controller? '受其控制': '暂未受其控制'}。`: '当前页面没有检测到 Service Worker 注册。'});
return;
}
if (action === 'timezoneCheck') {
showResult({ title: tool.title, body: `设备时区：${Intl.DateTimeFormat().resolvedOptions().timeZone}\n设备时间：${new Date().toLocaleString('zh-CN')}\n上海时间：${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai'})}`});
return;
}
if (action === 'viewportCheck') {
showResult({ title: tool.title, body: `视口：${window.innerWidth} × ${window.innerHeight}\n像素比：${window.devicePixelRatio}\n最大触控点：${navigator.maxTouchPoints}\n方向：${window.innerWidth >= window.innerHeight? '横屏': '竖屏'}`});
return;
}
if (action === 'superFeatureList' || action === 'adminFeatureList') {
const rows = tabs.filter(([,, superOnly]) => action === 'superFeatureList'? superOnly:!superOnly);
showResult({ title: tool.title, body: rows.map(([, label], index) => `${index + 1}. ${label}`).join('\n')});
return;
}
if (action === 'sensitiveActions') {
showResult({ title: tool.title, body: '高风险操作包括：永久删号、删除成员全部帖子、修改角色、封禁成员、批量邮件、导出业务数据、撤销维护通行码、修改全站设置、发布强制更新、删除邀请码。\n执行前应确认对象、影响范围和可恢复性。'});
return;
}
if (action === 'passwordStrength') {
const value = inputText.trim();
const strength = passwordStrength(value);
showResult({ title: tool.title, body: value? `强度：${strength.label}（${strength.score} / 5）\n长度：${value.length}\n检查只在本地完成，没有保存或发送。`: '请先在上方输入要检查的密码。不要输入正在使用的真实密码也可以用相似结构测试。'});
return;
}
if (action === 'phishingCheck' || action === 'urlParse') {
const inspected = inspectUrl(inputText);
showResult({ title: tool.title, body: inspected.ok? `协议：${inspected.url.protocol}\n域名：${inspected.url.hostname}\n路径：${inspected.url.pathname}\n参数：${inspected.url.search || '无'}\n风险：${inspected.risks.length? inspected.risks.join('；'): '未发现明显风险'}`: '请在上方输入完整链接，例如 https://qianzhi.pw/'});
return;
}
if (action === 'loginChecklist') {
showResult({ title: tool.title, body: '1. 后台独立密码已设置\n2. 二级密码已设置\n3. 身份验证器已绑定\n4. 不在公共设备保持登录\n5. 定期查看当前管理员会话\n6. 密码不与主站、邮箱共用'});
return;
}
if (action === 'releaseChecklist') {
showResult({ title: tool.title, body: '1. 类型检查和构建通过\n2. 手机宽度实查无横向溢出\n3. 权限在后端校验，不只靠前端隐藏\n4. 数据库迁移可回滚或已备份\n5. 部署完成后实查线上版本\n6. 真机未验项如实标注'});
return;
}
if (action === 'backupChecklist') {
showResult({ title: tool.title, body: '1. 查看最近自动备份时间\n2. 确认数据库与 Storage 都在备份范围\n3. 记录恢复点和负责人\n4. 定期做恢复演练，不只看备份成功\n5. 恢复后核对成员、动态、照片和设置'});
return;
}
if (action === 'auditSummary' || action === 'highRiskAudit') {
const highRisk = ['setting_change', 'member_ban', 'member_unban', 'set_role', 'database_export', 'invite_delete', 'maintenance_codes_revoked'];
const entries = sortedEntries(data.auditActions).filter(([key]) => action === 'auditSummary' || highRisk.includes(key));
showResult({ title: tool.title, body: entries.length? entries.map(([key, value]) => `${key}：${value} 次`).join('\n'): '最近审计中没有符合条件的操作。', go: 'logs', goLabel: '去日志页'});
return;
}

// 班级活动工具：只处理本地输入。
if (action === 'randomGroups') {
const groups = groupNames(names, 4, `${Date.now()}`);
showResult({ title: tool.title, body: names.length? groups.map((group, index) => `第 ${index + 1} 组：${group.join('、')}`).join('\n'): '请先在“名单输入”里粘贴姓名，每行一个。'});
return;
}
if (action === 'randomCall' || action === 'lottery') {
const picked = names[Math.floor(Math.random() * names.length)];
showResult({ title: tool.title, body: picked? `${action === 'lottery'? '中奖者': '抽中'}：${picked}`: '请先在“名单输入”里粘贴姓名。'});
return;
}
if (action === 'countdown') {
const days = daysBetween(new Date().toISOString().slice(0, 10), dateB);
showResult({ title: tool.title, body: days === null? '日期无效。': days >= 0? `距离 ${dateB} 还有 ${days} 天。`: `${dateB} 已经过去 ${Math.abs(days)} 天。`});
return;
}
if (action === 'dateDiff') {
const days = daysBetween(dateA, dateB);
showResult({ title: tool.title, body: days === null? '日期无效。': `${dateA} 到 ${dateB} 相隔 ${Math.abs(days)} 天。`});
return;
}
if (action === 'checkinCode') {
const code = Math.random().toString(36).slice(2, 8).toUpperCase();
showResult({ title: tool.title, body: `活动签到码：${code}\n建议只在活动现场公布，活动结束后不要重复使用。`});
return;
}
if (action === 'voteStats') {
const rows = voteStats(namesText || inputText);
showResult({ title: tool.title, body: rows.length? rows.map(row => `${row.name}：${row.count} 票（${row.percent}%）`).join('\n'): '请在名单输入框中每行填写一个投票选项。'});
return;
}
if (action === 'dedupeNames') {
showResult({ title: tool.title, body: names.length? `去重后共 ${names.length} 人：\n${names.join('\n')}`: '请先粘贴名单。'});
return;
}
if (action === 'sortNames') {
const sorted = [...names].sort((a, b) => a.localeCompare(b, 'zh-CN'));
showResult({ title: tool.title, body: sorted.length? sorted.join('\n'): '请先粘贴名单。'});
return;
}
if (action === 'seatPlan') {
const shuffled = seededShuffle(names, `${Date.now()}`);
const rows: string[] = [];
for (let index = 0; index < shuffled.length; index += 6) rows.push(shuffled.slice(index, index + 6).join('　'));
showResult({ title: tool.title, body: rows.length? rows.join('\n'): '请先粘贴名单。'});
return;
}
if (action === 'anniversary') {
const days = daysBetween(dateA, new Date().toISOString().slice(0, 10));
showResult({ title: tool.title, body: days === null? '日期无效。': `从 ${dateA} 到今天已经 ${days} 天。`});
return;
}
if (action === 'slogan') {
showResult({ title: tool.title, body: [`${topic}，一起向前`, `青春有我，${topic}有光`, `同心同行，${topic}必胜`, `把${topic}写进我们的青春`, `13班因${topic}更闪亮`].join('\n')});
return;
}

showResult({ title: tool.title, body: '这个工具已登记，但当前版本还没有接上执行逻辑。'});
} catch (error) {
showResult({ title: `${tool.title}未完成`, body: adminErrorMessage(error)});
setMsg(`${tool.title}未完成：${adminErrorMessage(error)}`);
} finally {
setBusyTool('');
}
}, [brief, ensureSnapshot, healthScore, inputText, isSuper, loadSnapshot, metric, namesText, dateA, dateB, preferences, queueRows, setMsg, showResult, tabs]);

function runPaletteTool(tool: AdminOpsTool) {
setPaletteOpen(false);
setPaletteQuery('');
setRecent(previous => [tool.id, ...previous.filter(id => id !== tool.id)].slice(0, 20));
void runTool(tool);
}

function handlePaletteKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
if (event.key === 'ArrowDown') {
event.preventDefault();
setPaletteIndex(index => Math.min(index + 1, Math.max(0, paletteTools.length - 1)));
} else if (event.key === 'ArrowUp') {
event.preventDefault();
setPaletteIndex(index => Math.max(index - 1, 0));
} else if (event.key === 'Enter') {
event.preventDefault();
const tool = paletteTools[paletteIndex];
if (tool) runPaletteTool(tool);
} else if (event.key === 'Escape') {
event.preventDefault();
closePalette();
}
}

const totalPending = snapshot? queueRows(snapshot).reduce((sum, row) => sum + row.count, 0): 0;
const score = snapshot? healthScore(snapshot): 0;

const toolCard = (tool: AdminOpsTool, index: number) => {
const favorite = favorites.includes(tool.id);
return (
<article key={tool.id} className="admin-ops-card" style={{ '--ops-index': index} as CSSProperties}>
<div className="admin-ops-card-top">
<span>{ADMIN_OPS_CATEGORIES.find(item => item.id === tool.category)?.label}</span>
<button type="button" aria-label={`${favorite? '取消收藏': '收藏'}：${tool.title}`} aria-pressed={favorite}
className={favorite? 'is-favorite': ''}
onClick={() => setFavorites(previous => favorite? previous.filter(id => id!== tool.id): [tool.id,...previous])}>
{favorite? '★': '☆'}
</button>
</div>
<h3>{tool.title}</h3>
<p>{tool.description}</p>
<button type="button" className="admin-ops-run" disabled={busyTool === tool.id} onClick={() => void runTool(tool)}>
{busyTool === tool.id? '执行中…': '运行'}
</button>
</article>
);
};

return (
<div className="admin-ops-studio">
<section className="admin-ops-hero" aria-label="运营指挥台概览">
<div className="admin-ops-hero-copy">
<span className="admin-ops-kicker">OPS COMMAND CENTER</span>
<h2>今日运营状态</h2>
<p>把待办、成员、内容、健康与安全汇到一个工作面；150 个工具可搜索、收藏、执行和导出。</p>
<div className="admin-ops-hero-actions">
<button type="button" className="admin-ops-primary" disabled={loading} onClick={() => void loadSnapshot(true)}>
{loading? '巡检中…': '一键全量巡检'}
</button>
<button type="button" onClick={() => go('reviewCenter')}>处理待办</button>
<button type="button" onClick={() => searchRef.current?.focus()}>搜索 150 个工具</button>
</div>
<small>{snapshot? `数据更新于 ${new Date(snapshot.loadedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai'})}`: '正在读取运营数据…'}</small>
{snapshot?.errors.length? <small className="admin-ops-error">部分数据未读取：{snapshot.errors.join('、')}</small>: null}
</div>
<div className="admin-ops-score" style={{ '--ops-score': `${score * 3.6}deg`} as CSSProperties} aria-label={`后台健康分 ${score}`}>
<strong>{loading &&!snapshot? '—': score}</strong>
<span>健康分</span>
</div>
<div className="admin-ops-kpis">
<button type="button" onClick={() => go('accounts')}><span>注册成员</span><strong>{snapshot?.metrics.members?? '—'}</strong><small>已加入 {snapshot?.metrics.joined?? '—'}</small></button>
<button type="button" onClick={() => go('reviewCenter')}><span>待办积压</span><strong>{snapshot? totalPending: '—'}</strong><small>按风险排序处理</small></button>
<button type="button" onClick={() => go('analytics')}><span>今日动态</span><strong>{snapshot?.metrics.postsToday?? '—'}</strong><small>近 7 天 {snapshot?.metrics.posts7d?? '—'}</small></button>
<button type="button" onClick={() => go('system')}><span>近 24 小时操作</span><strong>{snapshot?.metrics.audit24h?? '—'}</strong><small>审计日志计数</small></button>
</div>
</section>


{/* Pro 改版：顶部搜索框常驻（手机不只靠 Ctrl+K）+ 命令面板入口；与下方工具筛选共用同一 query。 */}
<div className="admin-pro-ops-topsearch">
<label>
<span aria-hidden="true">搜</span>
<input value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索 150 个工具：中文、关键词或拼音首字母" aria-label="搜索 150 个工具" />
</label>
<button type="button" onClick={openPalette} aria-haspopup="dialog">命令面板</button>
</div>

<section className="admin-ops-panel admin-ops-practical" aria-label="常用实用功能">
<div className="admin-ops-practical-head">
<div><span>常用实用功能</span><h3>点一下就出结果</h3></div>
<p>名单直接复制、文件直接下载、待办直接跳转，不用在 150 个工具里翻。</p>
</div>
<div className="admin-ops-practical-grid">
{[
['practical:urgent', '处理最紧急待办', '直达风险最高队列'],
['practical:incomplete', '复制未完善名单', '缺头像/简介/姓名'],
['practical:notJoined', '复制未加入名单', '还没加入班级的人'],
['practical:exportMembers', '下载成员名单', 'CSV，不含邮箱电话'],
['practical:exportQueues', '下载待办清单', '各队列数量与等待'],
['practical:siteCheck', '站点入口巡检', '主站/后台/音乐/贺卡'],
['practical:announcement', '生成今日公告', '生成并复制草稿'],
['practical:links', '复制入口链接包', '纯文本链接一键复制'],
['practical:configExport', '备份后台配置', '收藏/视图/待办/偏好'],
['practical:inviteCheck', '邀请码库存', '不够会提醒补码'],
].map(([action, title, desc]) => {
const tool = ADMIN_OPS_TOOLS.find(item => item.action === action);
if (!tool) return null;
return (
<button key={action} type="button" disabled={busyTool === tool.id} onClick={() => void runTool(tool)}>
<strong>{busyTool === tool.id ? '处理中…' : title}</strong>
<small>{desc}</small>
</button>
);
})}
</div>
</section>

<section className="admin-ops-panel admin-ops-inputs" aria-label="工具输入">
<div>
<label htmlFor="admin-ops-text">文案 / 文本输入</label>
<textarea id="admin-ops-text" value={inputText} onChange={event => setInputText(event.target.value)} placeholder="粘贴公告、弹窗、邮件主题、链接或要检查的文本；模板工具也会把这里当主题。" />
</div>
<div>
<label htmlFor="admin-ops-names">名单输入</label>
<textarea id="admin-ops-names" value={namesText} onChange={event => setNamesText(event.target.value)} placeholder="每行一个姓名或投票选项，用于分组、点名、抽奖、去重和投票统计。" />
</div>
<div className="admin-ops-dates">
<label>开始日期<input type="date" value={dateA} onChange={event => setDateA(event.target.value)} /></label>
<label>目标日期<input type="date" value={dateB} onChange={event => setDateB(event.target.value)} /></label>
<p>输入只在当前浏览器处理，不会上传。密码强度工具也只在本地计算。</p>
</div>
</section>

<section ref={resultRef} className="admin-ops-panel admin-ops-result" aria-live="polite">
<div className="admin-ops-result-head">
<div><span>执行结果</span><h3>{result.title}</h3></div>
<div>
<button type="button" onClick={() => void navigator.clipboard?.writeText(result.body).then(() => setMsg('结果已复制。')).catch(() => setMsg('复制失败，请长按结果文本手动复制。'))}>复制结果</button>
<button type="button" onClick={() => downloadText(`admin-ops-result-${new Date().toISOString().slice(0, 10)}.md`, `# ${result.title}\n\n${result.body}`, 'text/markdown;charset=utf-8')}>下载结果</button>
{result.go? <button type="button" className="admin-ops-primary" onClick={() => go(result.go!)}>{result.goLabel?? '打开相关页签'}</button>: null}
</div>
</div>
<pre>{result.body}</pre>
</section>

<section className="admin-ops-panel" aria-label="个人待办与保存视图">
<div className="admin-ops-two-col">
<div>
<h3>个人待办</h3>
<form className="admin-ops-inline-form" onSubmit={event => {
event.preventDefault();
const text = todoText.trim();
if (!text) return;
setTodos(previous => [{ id: `${Date.now()}`, text, done: false},...previous]);
setTodoText('');
}}>
<input value={todoText} onChange={event => setTodoText(event.target.value)} placeholder="添加管理员个人待办" aria-label="添加管理员个人待办" />
<button type="submit">添加</button>
</form>
<div className="admin-ops-todos">
{todos.length? todos.map(todo => (
<label key={todo.id} className={todo.done? 'is-done': ''}>
<input type="checkbox" checked={todo.done} onChange={() => setTodos(previous => previous.map(item => item.id === todo.id? {...item, done:!item.done}: item))} />
<span>{todo.text}</span>
<button type="button" aria-label={`删除待办：${todo.text}`} onClick={() => setTodos(previous => previous.filter(item => item.id!== todo.id))}>删除</button>
</label>
)): <p>暂无个人待办。运行“今日值班清单”可自动生成。</p>}
</div>
</div>
<div>
<h3>保存的工具视图</h3>
<form className="admin-ops-inline-form" onSubmit={event => {
event.preventDefault();
const name = viewName.trim();
if (!name) return;
setSavedViews(previous => [{ name, query, category},...previous.filter(view => view.name!== name)].slice(0, 12));
setViewName('');
setMsg('工具视图已保存到当前浏览器。');
}}>
<input value={viewName} onChange={event => setViewName(event.target.value)} placeholder="视图名称，如：审核工具" aria-label="保存视图名称" />
<button type="submit">保存当前筛选</button>
</form>
<div className="admin-ops-views">
{savedViews.length? savedViews.map(view => (
<span key={view.name}>
<button type="button" onClick={() => { setQuery(view.query); setCategory(view.category);}}>{view.name}</button>
<button type="button" aria-label={`删除视图：${view.name}`} onClick={() => setSavedViews(previous => previous.filter(item => item.name!== view.name))}>×</button>
</span>
)): <p>保存常用分类和搜索词，下次一键恢复。</p>}
</div>
<h3>当前偏好</h3>
<p className="admin-ops-muted">
密度 {preferences.density === 'compact'? '紧凑': '舒适'} · 大字号 {preferences.largeText? '开': '关'} · 高对比 {preferences.highContrast? '开': '关'} · 柔和动效 {preferences.reduceMotion? '开': '关'} · 专注 {preferences.focusMode? '开': '关'} · 隐私遮罩 {preferences.privacyMask? '开': '关'}
</p>
</div>
</div>
</section>

<section className="admin-ops-toolbar" aria-label="工具筛选">
<label className="admin-ops-search">
<span>搜索工具</span>
<input ref={searchRef} value={query} onChange={event => setQuery(event.target.value)} placeholder="例如：导出、举报、健康、分组、密码" />
</label>
<div className="admin-ops-categories" role="tablist" aria-label="工具分类">
{ADMIN_OPS_CATEGORIES.map(item => (
<button key={item.id} type="button" role="tab" aria-selected={category === item.id}
className={category === item.id? 'is-active': ''} onClick={() => setCategory(item.id)}>
{item.label}
{item.id === 'all'? ` ${ADMIN_OPS_TOOLS.length}`: ''}
</button>
))}
</div>
<p>当前显示 {filteredTools.length} 个工具。收藏和最近使用保存在当前浏览器。</p>
</section>

{/* Pro 改版：无搜索、无分类筛选时按分组出网格卡片（shadcn-admin 侧栏分组思路）；
   一旦搜索或切了分类，回到扁平列表，不藏结果。 */}
{!query.trim() && category === 'all' ? (
<div aria-label="管理员工具列表（按分类分组）">
{ADMIN_OPS_CATEGORIES.filter(item => !['all', 'favorites', 'recent'].includes(item.id)).map(cat => {
const tools = filteredTools.filter(tool => tool.category === cat.id);
if (!tools.length) return null;
return (
<section key={cat.id} className="admin-pro-ops-group" aria-label={`${cat.label}工具`}>
<div className="admin-pro-ops-group-head"><h3>{cat.label}</h3><span>{tools.length} 个工具</span></div>
<div className="admin-ops-grid">{tools.map((tool, index) => toolCard(tool, index))}</div>
</section>
);
})}
</div>
) : (
<section className="admin-ops-grid" aria-label="管理员工具列表">
{filteredTools.map((tool, index) => toolCard(tool, index))}
{!filteredTools.length? <div className="admin-ops-empty">没有匹配的工具。换一个关键词，或清除分类筛选。</div>: null}
</section>
)}

{/* Pro 改版：自研轻量命令面板（kbar 版式思路，不引库）：↑↓ 选、Enter 运行、Esc 关闭。 */}
{paletteOpen && (
<div className="admin-pro-palette-overlay" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) closePalette(); }}>
<section className="admin-pro-palette" role="dialog" aria-modal="true" aria-label="命令面板：搜索 150 个工具">
<input autoFocus value={paletteQuery} onChange={event => setPaletteQuery(event.target.value)}
onKeyDown={handlePaletteKeyDown} placeholder="搜工具：中文、关键词或拼音首字母，例如 yyzx、db、导出…" aria-label="搜索工具" />
<div className="admin-pro-palette-list">
{paletteTools.map((tool, index) => (
<button key={tool.id} type="button"
className={['admin-pro-palette-item', index === paletteIndex ? 'is-active' : ''].join(' ')}
onMouseEnter={() => setPaletteIndex(index)} onClick={() => runPaletteTool(tool)}>
<span>{tool.title}</span>
<small>{ADMIN_OPS_CATEGORIES.find(item => item.id === tool.category)?.label ?? tool.category}</small>
</button>
))}
{paletteTools.length === 0 && <div className="admin-pro-palette-foot">没有匹配的工具，换一个关键词或拼音首字母试试。</div>}
</div>
<div className="admin-pro-palette-foot">↑ ↓ 选择 · Enter 运行 · Esc 关闭 · 支持拼音首字母</div>
</section>
</div>
)}
</div>
);
}
