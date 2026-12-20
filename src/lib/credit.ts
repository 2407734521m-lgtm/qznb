// 工单 #55 第 12 批（511~519）成员信用分 / 信任等级：前端纯函数。
// 规则全部照抄后端契约 docs/wo55-big12-credit-contract.md，不自拟：
//   * 等级名：0 新手 / 1 初级 / 2 成员 / 3 活跃 / 4 领袖；4 级只走手动锁定；
//   * 分数与阈值（契约 §3，数值只进 credit_settings 配置表，
//     下面常量只是展示文案的副本，改数值只改配置行、不改代码）：
//     初始 100、举报成立 -10、禁言 -15、每日回分 +2（连续 7 天无违规）、
//     限制 <60、恢复 >=70、新人沙盒 7 天；举报权重按等级 1/2/3/5/8；
//   * 事件类型：report_upheld 举报成立 / mute 禁言 / manual_adjust 手动调整 /
//     daily_recovery 每日回分。
// 上游 discourse/discourse 的信任等级 0~4 模型、新人沙盒、举报扣分、每日回分、
// 低于阈值自动限制、申诉通道（GPL-2.0，见 THIRD_PARTY_NOTICES.md）；
// Discourse 本身没有数字信用分，分数与阈值是本站适配层（契约 §3），不重新设计模型。

export type CreditEventType = 'report_upheld' | 'mute' | 'manual_adjust' | 'daily_recovery';

export type CreditEventRow = {
  id: number | null;
  event_type: CreditEventType;
  points: number;
  ref_type: string | null;
  ref_id: string | null;
  reason: string | null;
  created_at: string;
};

export type MyCredit = {
  profile_id: string;
  username: string;
  display_name: string;
  avatar_path: string | null;
  score: number;
  level: number;
  level_name: string;
  manual_level: number | null;
  last_violation_at: string | null;
  consecutive_clean_days: number;
  report_weight: number;
  allows: { post_image: boolean; post_link: boolean };
  history: CreditEventRow[];
  recent_events: CreditEventRow[];
};

/** 契约 §3 的展示用副本：初始分（配置键 initial_score）。 */
export const CREDIT_INITIAL_SCORE = 100;
/** 契约 §3 的展示用副本：低于此分自动限制互动（配置键 restrict_threshold）。 */
export const CREDIT_RESTRICT_THRESHOLD = 60;
/** 契约 §3 的展示用副本：回到此分自动解除限制（配置键 restore_threshold）。 */
export const CREDIT_RESTORE_THRESHOLD = 70;
/** 契约 §3 的展示用副本：举报成立扣分（配置键 report_upheld_points）。 */
export const CREDIT_REPORT_UPHELD_POINTS = -10;
/** 契约 §3 的展示用副本：禁言扣分（配置键 mute_points）。 */
export const CREDIT_MUTE_POINTS = -15;
/** 契约 §3 的展示用副本：每日回分加分（配置键 daily_recovery_points）。 */
export const CREDIT_DAILY_RECOVERY_POINTS = 2;
/** 契约 §3 的展示用副本：回分要求连续无违规天数（配置键 daily_recovery_clean_days）。 */
export const CREDIT_DAILY_RECOVERY_CLEAN_DAYS = 7;

export const CREDIT_EVENT_LABELS: Record<CreditEventType, string> = {
  report_upheld: '举报成立',
  mute: '禁言',
  manual_adjust: '手动调整',
  daily_recovery: '每日回分',
};

export const CREDIT_LEVEL_NAMES: Record<number, string> = {
  0: '新手',
  1: '初级',
  2: '成员',
  3: '活跃',
  4: '领袖',
};

/** 等级数字 → 中文名；服务端 level_name 为准，缺失时按数字兜底。 */
export function creditLevelName(level: number, serverName?: string | null): string {
  if (serverName) return serverName;
  return CREDIT_LEVEL_NAMES[level] ?? '新手';
}

/** 事件类型 → 中文名；未知类型原样返回，不编造。 */
export function creditEventLabel(eventType: string): string {
  return (CREDIT_EVENT_LABELS as Record<string, string>)[eventType] ?? eventType;
}

/** 分数变动 → 带符号的文案（+2 / -10）。 */
export function formatCreditDelta(points: number): string {
  return points > 0 ? `+${points}` : String(points);
}

function toFiniteNumber(value: unknown, fallback: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function toNullableString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/** 解析一条信用分变动记录；history 快照没有 id，缺 id 时记 null。 */
export function parseCreditEventRow(value: unknown): CreditEventRow | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  const eventType = typeof row.event_type === 'string' ? row.event_type : '';
  if (!(eventType in CREDIT_EVENT_LABELS)) return null;
  const createdAt = typeof row.created_at === 'string' ? row.created_at : '';
  if (!createdAt) return null;
  const id = row.id === undefined || row.id === null ? null : toFiniteNumber(row.id, NaN);
  if (id !== null && !Number.isFinite(id)) return null;
  return {
    id,
    event_type: eventType as CreditEventType,
    points: toFiniteNumber(row.points, 0),
    ref_type: toNullableString(row.ref_type),
    ref_id: row.ref_id === undefined || row.ref_id === null ? null : String(row.ref_id),
    reason: toNullableString(row.reason),
    created_at: createdAt,
  };
}

/** 解析 get_my_credit / get_member_credit 返回的完整形状；形状不对返回 null。 */
export function parseMyCredit(data: unknown): MyCredit | null {
  if (!data || typeof data !== 'object') return null;
  const payload = data as Record<string, unknown>;
  const profileId = typeof payload.profile_id === 'string' ? payload.profile_id : '';
  if (!profileId) return null;
  const score = toFiniteNumber(payload.score, NaN);
  const level = toFiniteNumber(payload.level, NaN);
  if (!Number.isFinite(score) || !Number.isFinite(level)) return null;
  const allows = (payload.allows ?? {}) as Record<string, unknown>;
  const history = Array.isArray(payload.history)
    ? payload.history.map(parseCreditEventRow).filter((row): row is CreditEventRow => row !== null)
    : [];
  const recentEvents = Array.isArray(payload.recent_events)
    ? payload.recent_events.map(parseCreditEventRow).filter((row): row is CreditEventRow => row !== null)
    : [];
  return {
    profile_id: profileId,
    username: typeof payload.username === 'string' ? payload.username : '',
    display_name: typeof payload.display_name === 'string' ? payload.display_name : '',
    avatar_path: toNullableString(payload.avatar_path),
    score,
    level,
    level_name: typeof payload.level_name === 'string' ? payload.level_name : creditLevelName(level),
    manual_level: (() => {
      if (payload.manual_level === undefined || payload.manual_level === null) return null;
      const parsed = toFiniteNumber(payload.manual_level, NaN);
      return Number.isFinite(parsed) ? parsed : null;
    })(),
    last_violation_at: toNullableString(payload.last_violation_at),
    consecutive_clean_days: toFiniteNumber(payload.consecutive_clean_days, 0),
    report_weight: toFiniteNumber(payload.report_weight, 1),
    allows: {
      post_image: allows.post_image === true,
      post_link: allows.post_link === true,
    },
    history,
    recent_events: recentEvents,
  };
}
