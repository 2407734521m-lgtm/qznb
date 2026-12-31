// 招聘纯函数：不依赖 supabase / window，可在 node 单测环境里跑。
// recruit.ts 会 re-export 它们，页面照旧从 ../lib/recruit 引用。

// ---------- 日期 ----------

/** 带时间的日期，如“2026年11月30日 14:30”，供面试时间显示。 */
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// ---------- 招聘关闭时间 ----------

/** 关闭时间到了没有：没设 / 非法值都算未关闭。 */
export function isRecruitClosed(closeAt: string | null | undefined, now: Date = new Date()): boolean {
  if (!closeAt) return false;
  const d = new Date(closeAt);
  if (Number.isNaN(d.getTime())) return false;
  return now.getTime() >= d.getTime();
}

/** 报名截止时间，如“12月1日 14:30”，按北京时间显示（服务器与用户都在东八区口径）。 */
export function formatCloseDeadline(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  const parts = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: 'numeric', day: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: false, hourCycle: 'h23',
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('month')}月${get('day')}日 ${get('hour')}:${get('minute')}`;
}

// ---------- 收藏（只存本机 localStorage，不用登录、不用建表） ----------

const FAVORITE_KEY = 'rj_fav_positions_v1';

type FavoriteStorage = Pick<Storage, 'getItem' | 'setItem'>;

function favoriteStorage(storage?: FavoriteStorage | null): FavoriteStorage | null {
  if (storage) return storage;
  try {
    const ls = (globalThis as unknown as { localStorage?: FavoriteStorage }).localStorage;
    return ls ?? null;
  } catch {
    return null;
  }
}

export function loadFavoritePositionIds(storage?: FavoriteStorage | null): number[] {
  const store = favoriteStorage(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(FAVORITE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((v): v is number => typeof v === 'number' && Number.isInteger(v));
  } catch {
    return [];
  }
}

export function isFavoritePositionId(id: number, storage?: FavoriteStorage | null): boolean {
  return loadFavoritePositionIds(storage).includes(id);
}

/** 切换收藏，返回切换后是否已收藏。 */
export function toggleFavoritePositionId(id: number, storage?: FavoriteStorage | null): boolean {
  const store = favoriteStorage(storage);
  const current = loadFavoritePositionIds(store);
  const next = current.includes(id) ? current.filter(v => v !== id) : [...current, id];
  try {
    store?.setItem(FAVORITE_KEY, JSON.stringify(next));
  } catch {
    // 本机存不下也不影响浏览，只是不记收藏。
  }
  return next.includes(id);
}

// ---------- 进度时间线 ----------

export interface TimelineStep {
  key: string;
  label: string;
  time: string | null;
  state: 'done' | 'current' | 'todo' | 'bad';
  note?: string;
}

export interface TimelineApplicationInput {
  status: 'pending' | 'approved' | 'rejected' | 'dismissed';
  created_at: string;
  reviewed_at: string | null;
  admin_note: string;
  interview_at: string | null;
  interview_note: string;
}

/** 把一条申请转成时间线：已提交 → 审核中/通过/未通过 → 面试安排（有才显示）。 */
export function applicationTimelineSteps(app: TimelineApplicationInput): TimelineStep[] {
  const steps: TimelineStep[] = [
    { key: 'submitted', label: '已提交申请', time: app.created_at, state: 'done' },
  ];
  if (app.status === 'pending') {
    steps.push({ key: 'reviewing', label: '审核中', time: null, state: 'current' });
    steps.push({ key: 'result', label: '等待审核结果', time: null, state: 'todo' });
  } else if (app.status === 'approved') {
    steps.push({ key: 'reviewing', label: '审核通过', time: app.reviewed_at, state: 'done' });
    if (app.interview_at) {
      steps.push({
        key: 'interview',
        label: '面试安排',
        time: app.interview_at,
        state: 'done',
        note: app.interview_note || undefined,
      });
    }
  } else if (app.status === 'dismissed') {
    steps.push({
      key: 'reviewing',
      label: '已离职',
      time: app.reviewed_at,
      state: 'bad',
      note: app.admin_note || undefined,
    });
  } else {
    steps.push({
      key: 'reviewing',
      label: '未通过',
      time: app.reviewed_at,
      state: 'bad',
      note: app.admin_note || undefined,
    });
  }
  return steps;
}

// ---------- 申请新增岗位：薪资范围解析 ----------

export interface ParsedSalaryRange { min: number | null; max: number | null; }

/**
 * 解析薪资范围文本，如“6000–9000”“6000-9000”“6000~9000”“6000”“6000–9000元/月”。
 * 空白或“面议”返回 {min:null,max:null}（面议）；单个数字算下限；格式不对返回 null。
 */
export function parseSalaryRange(text: string): ParsedSalaryRange | null {
  const raw = text.trim();
  if (raw === '' || raw === '面议') return { min: null, max: null };
  const cleaned = raw.replace(/[^\d–—\-~～至到]/g, '');
  const parts = cleaned.split(/[–—\-~～至到]/).filter(Boolean);
  if (parts.length === 0 || parts.length > 2) return null;
  const nums = parts.map(s => (/^\d+$/.test(s) ? Number(s) : NaN));
  if (nums.some(n => !Number.isInteger(n) || n < 0 || n > 10000000)) return null;
  if (parts.length === 1) return { min: nums[0], max: null };
  if (nums[0] > nums[1]) return null;
  return { min: nums[0], max: nums[1] };
}

// ---------- 部门配色 ----------

/** 部门配色：按部门名稳定取一个暖色，用于卡片上的部门圆点。 */
const DEPARTMENT_COLORS = ['#b0404f', '#a96f19', '#23845b', '#4776b8', '#7a5ea8', '#c47a3a'];

export function departmentColor(department: string): string {
  let hash = 0;
  for (let i = 0; i < department.length; i++) {
    hash = (hash * 31 + department.charCodeAt(i)) >>> 0;
  }
  return DEPARTMENT_COLORS[hash % DEPARTMENT_COLORS.length];
}

// ---------- 任职人（已入职人员，存在库里 recruit_positions.holder_names） ----------

/**
 * 解析任职人输入：多个名字用顿号、逗号、分号或空格隔开；去空、去重、保序。
 * 每人 20 字以内的校验由调用方（后台表单）与服务端共同做，这里只做切分清洗。
 */
export function parseHolderNames(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of text.split(/[、，,；;\s]+/)) {
    const name = part.trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    out.push(name);
  }
  return out;
}

/** 任职人数组转回输入框文本，多个名字用顿号隔开。 */
export function formatHolderNames(names: string[] | null | undefined): string {
  return (names ?? []).join('、');
}

/** 已占名额 = 已通过申请数 + 任职人数。 */
export function positionOccupied(approvedCount: number, holderNames: string[] | null | undefined): number {
  return (approvedCount || 0) + (holderNames?.length ?? 0);
}

// ---------- 现任团队 ----------

/** 现任团队名单：从已加载的职位 holder_names 实时拼。每个有任职人的职位按职位
 *  顺序出 {role: 职位名，name: 任职人}，同一职位多人按 holder_names 顺序。
 *  没人时返回空数组，页面把整个栏目隐藏；重新招人后自动出现。 */
export function buildTeamRoster(
  positions: { title: string; holder_names?: string[] | null }[],
): { role: string; name: string }[] {
  return positions.flatMap(p => (p.holder_names ?? []).map(name => ({ role: p.title, name })));
}

/** 剩余名额 = 名额 − 已占，最小为 0。 */
export function positionRemaining(quota: number, approvedCount: number, holderNames: string[] | null | undefined): number {
  return Math.max(0, quota - positionOccupied(approvedCount, holderNames));
}

/** 名额满了没有：已占 >= 名额。 */
export function isPositionFull(quota: number, approvedCount: number, holderNames: string[] | null | undefined): boolean {
  return positionOccupied(approvedCount, holderNames) >= quota;
}

// ---------- 入职照片 ----------

/** 入职照片与站内头像同一口径（MyProfile pickAvatar）：JPG/PNG/WebP，2MB 以内。 */
export const RECRUIT_PHOTO_MAX_BYTES = 2 * 1024 * 1024;
export const RECRUIT_PHOTO_TYPES: readonly string[] = ['image/jpeg', 'image/png', 'image/webp'];

/** 前端校验一张入职照片：类型或大小不对返回中文原因，通过返回 null。
 *  服务端 recruit-apply 会按魔数再验一次，这里只做即时提示。 */
export function validateRecruitPhotoFile(file: { type: string; size: number }): string | null {
  if (!RECRUIT_PHOTO_TYPES.includes(file.type)) return '仅支持 JPG / PNG / WebP 格式的照片';
  if (file.size === 0) return '照片是空的，请重新选择';
  if (file.size > RECRUIT_PHOTO_MAX_BYTES) return '照片不能超过 2MB，请换一张小一点的';
  return null;
}

/** 扩招申请：增加名额只能是 1 到 10 人（服务端 RPC 同口径）。 */
export function isValidQuotaIncreaseCount(n: number): boolean {
  return Number.isInteger(n) && n >= 1 && n <= 10;
}

/** 扩招申请提交失败文案：服务端错误串映射成中文，验码服务没上线也直说。 */
export function describeQuotaRequestError(message: string): string {
  if (message.includes('position not full')) return '这个职位还有名额，不用申请增加名额。';
  if (message.includes('position closed')) return '这个职位已经关闭报名了。';
  if (message.includes('recruit closed')) return '招聘已结束，不能再申请了。';
  if (message.includes('already requested')) return '这个 QQ 邮箱已经提交过这个职位的扩招申请，正在审核中，请耐心等一下。';
  if (message.includes('bad count')) return '增加名额只能是 1 到 10 人。';
  if (message.includes('bad email')) return 'QQ 邮箱格式不对，请检查一下。';
  if (message.includes('bad text')) return '申请理由太长了（500 字以内）。';
  if (message.includes('bad position')) return '这个职位不存在。';
  if (message.includes('今日提交次数过多')) return '今日提交次数过多，请明天再试。';
  if (message.includes('邮箱验证服务尚未上线')) return '邮箱验证服务尚未上线，请稍后再试。';
  if (message.includes('验证码错误或已过期')) return '验证码错误或已过期，请重新申请验证码。';
  if (message.includes('请先输入邮箱验证码')) return '请先输入邮箱验证码。';
  return message || '提交失败，请稍后重试。';
}

// ---------- 专属代码（功能 C） ----------

/** 专属代码小黑名单：常见弱码（与 recruit-applicant-auth 后端同口径）。 */
export const RECRUIT_PIN_BLACKLIST: readonly string[] = [
  '123456', '111111', '000000', '123123', '666666', '888888',
  '12345678', '87654321', '00000000', '11111111',
  '123456789', '987654321', '112233', '123321', '520520', '1314520',
];

/**
 * 专属代码强度：纯数字 6–12 位；拒绝全相同、连续递增/递减、黑名单弱码。
 * 通过返回 null，不通过返回中文原因（后端 recruit-applicant-auth 用同一份规则再拦一遍）。
 */
export function validateRecruitPin(pin: string): string | null {
  if (!/^\d{6,12}$/.test(pin)) return '代码只能是 6 到 12 位纯数字。';
  if (/^(\d)\1+$/.test(pin)) return '代码不能是全相同的数字，例如 111111。';
  if (RECRUIT_PIN_BLACKLIST.includes(pin)) return '这个代码太常见了，换一个不好猜的。';
  let ascending = true;
  let descending = true;
  for (let i = 1; i < pin.length; i++) {
    const diff = pin.charCodeAt(i) - pin.charCodeAt(i - 1);
    if (diff !== 1) ascending = false;
    if (diff !== -1) descending = false;
  }
  if (ascending || descending) return '代码不能是连续的数字，例如 123456、654321。';
  return null;
}

// ---------- 驳回理由（与审核中心批量驳回同口径：驳回必须填理由） ----------

/** 批量驳回快捷理由：点一下填进理由框，可再改；服务端同样强制校验，绕过前端也拦得住。 */
export const RECRUIT_REJECT_REASONS = [
  '资料不完整，请补充后重新申请',
  '与岗位要求不符',
  '联系方式无效，无法核实',
  '岗位名额已满',
  '申请信息与实际情况不符',
] as const;

/** 驳回理由是否有效：去空白后非空、且不超过 500 字（与服务端校验一致）。 */
export function isRejectReasonValid(reason: string | null | undefined): boolean {
  const trimmed = (reason ?? '').trim();
  return trimmed.length > 0 && trimmed.length <= 500;
}

/** 驳回时校验理由：无效直接抛错，调用方在发 RPC 前调；通过不校验。 */
export function assertRejectReason(status: 'approved' | 'rejected', reason: string | null | undefined): void {
  if (status === 'rejected' && !isRejectReasonValid(reason)) {
    throw new Error('驳回须填写理由，请先填写统一驳回理由。');
  }
}
