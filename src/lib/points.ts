// 工单 #55 第 11 批（501~510）积分 / 徽章 / 等级：前端纯函数。
// 规则全部照抄后端契约 docs/wo55-big11-points-contract.md，不自拟：
//   * 等级分段：上游 config/gamify.php 的 badge_levels（beginner=1 /
//     intermediate=2 / advanced=3，默认 1）；成员等级 = 已解锁徽章最高 level。
//   * 数字格式化：上游 helpers.php 的 short_number()——1000+ 显示 1K+、
//     1000000+ 显示 1M+、1000000000+ 显示 1B+，1000 以下显示原数。
//   * 徽章规则 JSON：上游 BadgeType::qualifier() 的移植
//     {"kind": "total_points"|"post_count"|"like_count"|"checkin_count",
//      "op": "="|">="（缺省 ">="）, "min": 正整数}。
//   * 种子徽章中文显示名是契约 §5.1 的前端展示建议，不存库。
// 上游 qcod/laravel-gamify，许可证实查为 MIT（见 THIRD_PARTY_NOTICES.md）。

export type BadgeRuleKind = 'total_points' | 'post_count' | 'like_count' | 'checkin_count';

export type BadgeRule = {
  kind: BadgeRuleKind;
  op?: '=' | '>=';
  min: number;
};

export type PointsBadge = {
  id: string;
  name: string;
  icon: string;
  description: string;
  level: number;
  rule: BadgeRule | null;
  unlocked: boolean;
  unlocked_at: string | null;
};

export type LedgerRow = {
  id: number;
  points: number;
  reason: string;
  ref_type: string | null;
  ref_id: number | null;
  actor_id: string | null;
  created_at: string;
};

export type MemberLevel = {
  profile_id: string;
  total_points: number;
  level: number;
  level_name: string;
};

export type LeaderboardEntry = {
  rank: number;
  profile_id: string;
  username: string;
  display_name: string;
  avatar_path: string | null;
  total_points: number;
  level: number;
  level_name: string;
};

export type BadgeTotals = {
  totalPoints: number;
  postCount: number;
  likeCount: number;
};

/** 上游 short_number()：1000+ 显示 1K+、1000000+ 显示 1M+、1000000000+ 显示 1B+，1000 以下显示原数。 */
export function shortNumber(value: number): string {
  if (!Number.isFinite(value)) return '0';
  if (value >= 1_000_000_000) return `${Math.floor(value / 1_000_000_000)}B+`;
  if (value >= 1_000_000) return `${Math.floor(value / 1_000_000)}M+`;
  if (value >= 1000) return `${Math.floor(value / 1000)}K+`;
  return String(value);
}

/** 等级名（配置键原文 beginner / intermediate / advanced）→ 中文显示。 */
export function levelNameZh(levelName: string): string {
  if (levelName === 'beginner') return '初级';
  if (levelName === 'intermediate') return '中级';
  if (levelName === 'advanced') return '高级';
  return levelName || '初级';
}

const BADGE_DISPLAY_NAMES: Record<string, string> = {
  'First Contribution': '初露锋芒',
  'First Thousand Points': '千分达成',
};

/** 徽章中文显示名（契约 §5.1 的展示建议）；未知徽章用库里的原名。 */
export function badgeDisplayName(name: string): string {
  return BADGE_DISPLAY_NAMES[name] ?? name;
}

/** 徽章规则 JSON → 中文解锁条件。规则形状不对时返回通用文案，不抛错。 */
export function badgeRuleText(rule: BadgeRule | null): string {
  if (!rule) return '达成指定条件即可解锁';
  const labels: Record<BadgeRuleKind, string> = {
    total_points: '累计积分',
    post_count: '发布动态',
    like_count: '被点赞',
    checkin_count: '活动签到',
  };
  const units: Record<BadgeRuleKind, string> = {
    total_points: '分',
    post_count: '条',
    like_count: '次',
    checkin_count: '次',
  };
  const label = labels[rule.kind];
  const unit = units[rule.kind];
  if (!label || !Number.isFinite(rule.min) || rule.min <= 0) return '达成指定条件即可解锁';
  if (rule.op === '=') return `${label}恰好为 ${rule.min} ${unit}`;
  return `${label}达到 ${rule.min} ${unit}`;
}

/** 账本 reason（PointType 名）→ 中文。 */
export function ledgerReasonText(reason: string): string {
  if (reason === 'post_published') return '发布动态';
  if (reason === 'event_checkin') return '活动签到';
  if (reason === 'post_liked') return '被点赞';
  if (reason === 'manual') return '手动调整';
  return reason;
}

/** 积分变动值 → 带符号的展示（+20 / -10）。 */
export function formatPointsDelta(points: number): string {
  return points > 0 ? `+${points}` : String(points);
}

export type BadgeProgress = {
  /** 当前进度值；checkin_count 在本页算不出来（没有签到次数入参），为 null。 */
  current: number | null;
  target: number;
  /** 0~1；current 为 null 时为 null。 */
  fraction: number | null;
};

/** 某枚徽章的解锁进度。total_points / post_count / like_count 用本页已有数据算；checkin_count 算不出。 */
export function badgeProgress(rule: BadgeRule | null, totals: BadgeTotals): BadgeProgress | null {
  if (!rule || !Number.isFinite(rule.min) || rule.min <= 0) return null;
  let current: number | null;
  if (rule.kind === 'total_points') current = totals.totalPoints;
  else if (rule.kind === 'post_count') current = totals.postCount;
  else if (rule.kind === 'like_count') current = totals.likeCount;
  else return { current: null, target: rule.min, fraction: null };
  return { current, target: rule.min, fraction: Math.max(0, Math.min(1, current / rule.min)) };
}

export type NextBadgeProgress = {
  badge: PointsBadge;
  current: number;
  remaining: number;
  fraction: number;
};

/**
 * 距离解锁最近的一枚未解锁徽章（进度占比最高的、且进度可算的那枚）。
 * 全部已解锁、没有徽章、或剩下的都算不出进度时返回 null。
 */
export function nextBadgeProgress(badges: PointsBadge[], totals: BadgeTotals): NextBadgeProgress | null {
  let best: NextBadgeProgress | null = null;
  for (const badge of badges) {
    if (badge.unlocked) continue;
    const progress = badgeProgress(badge.rule, totals);
    if (!progress || progress.fraction === null || progress.current === null) continue;
    if (!best || progress.fraction > best.fraction) {
      best = {
        badge,
        current: progress.current,
        remaining: Math.max(0, progress.target - progress.current),
        fraction: progress.fraction,
      };
    }
  }
  return best;
}

/** 宽松解析 list_badges() 返回的徽章行；形状不对的行返回 null（调用方跳过）。 */
export function parseBadgeRow(row: unknown): PointsBadge | null {
  if (!row || typeof row !== 'object') return null;
  const r = row as Record<string, unknown>;
  if (typeof r.id !== 'string' || typeof r.name !== 'string') return null;
  const rawRule = r.rule as Record<string, unknown> | null;
  let rule: BadgeRule | null = null;
  if (rawRule && typeof rawRule === 'object') {
    const kind = rawRule.kind;
    const min = Number(rawRule.min);
    if (
      (kind === 'total_points' || kind === 'post_count' || kind === 'like_count' || kind === 'checkin_count') &&
      Number.isFinite(min) &&
      min > 0
    ) {
      rule = { kind, min, op: rawRule.op === '=' ? '=' : '>=' };
    }
  }
  return {
    id: r.id,
    name: r.name,
    icon: typeof r.icon === 'string' ? r.icon : '',
    description: typeof r.description === 'string' ? r.description : '',
    level: Number(r.level) || 1,
    rule,
    unlocked: r.unlocked === true,
    unlocked_at: typeof r.unlocked_at === 'string' ? r.unlocked_at : null,
  };
}

/** 宽松解析 get_my_ledger() 返回的账本行；形状不对的行返回 null（调用方跳过）。 */
export function parseLedgerRow(row: unknown): LedgerRow | null {
  if (!row || typeof row !== 'object') return null;
  const r = row as Record<string, unknown>;
  if (typeof r.id !== 'number' || typeof r.points !== 'number' || typeof r.reason !== 'string') return null;
  return {
    id: r.id,
    points: r.points,
    reason: r.reason,
    ref_type: typeof r.ref_type === 'string' ? r.ref_type : null,
    ref_id: typeof r.ref_id === 'number' ? r.ref_id : null,
    actor_id: typeof r.actor_id === 'string' ? r.actor_id : null,
    created_at: typeof r.created_at === 'string' ? r.created_at : '',
  };
}

/** 宽松解析 get_points_leaderboard() 返回的榜单行；形状不对的行返回 null（调用方跳过）。 */
export function parseLeaderboardRow(row: unknown): LeaderboardEntry | null {
  if (!row || typeof row !== 'object') return null;
  const r = row as Record<string, unknown>;
  if (typeof r.profile_id !== 'string' || typeof r.total_points !== 'number') return null;
  return {
    rank: typeof r.rank === 'number' ? r.rank : 0,
    profile_id: r.profile_id,
    username: typeof r.username === 'string' ? r.username : '',
    display_name: typeof r.display_name === 'string' ? r.display_name : '',
    avatar_path: typeof r.avatar_path === 'string' ? r.avatar_path : null,
    total_points: r.total_points,
    level: Number(r.level) || 1,
    level_name: typeof r.level_name === 'string' ? r.level_name : 'beginner',
  };
}
