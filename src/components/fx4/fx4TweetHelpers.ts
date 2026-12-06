/**
 * fx4 批次1 推文卡纯函数助手（259 TweetCard / 344 ClientTweetCard）。
 * 全部无副作用：推文风 @用户名、元信息行、互动计数文案、点赞微动效参数、
 * 寄语首字头像色调与寄语元信息行。供组件与单测共用，不发请求、不改数据逻辑。
 * 寄语署名/日期/首字沿用 fx3 的 greetingSignature / formatGreetingDate / initialOf，不重复造。
 */

/**
 * 推文风 @用户名：优先 username，缺失时回落 display_name；
 * 去掉开头多余的 @ 与全部空白（用户名里不留空格）。两者都为空时返回空串，
 * 组件据此隐藏该段（资料未加载完时不编造用户名）。
 */
export function tweetHandle(username?: string | null, displayName?: string | null): string {
  const source = username?.trim() ? username : (displayName ?? '');
  const cleaned = source.trim().replace(/^@+/, '').replace(/\s+/g, '');
  return cleaned ? `@${cleaned}` : '';
}

/**
 * 推文元信息行片段：[@用户名, 时间]，空片段剔除，组件用「·」连接渲染。
 * 两者都空时返回空数组（整行不渲染）。
 */
export function tweetMetaParts(handle: string, timeLabel: string): string[] {
  return [handle.trim(), timeLabel.trim()].filter(part => part.length > 0);
}

/** 万/亿缩写的小数处理：保留一位小数，整数时不带「.0」。 */
function trimScaled(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/**
 * 推文风互动计数：万以下原样，万起缩写「1.2万」，亿起「1.2亿」。
 * 非有限数或非正数回落「0」，小数向下取整。
 */
export function formatTweetCount(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0';
  const n = Math.floor(value);
  if (n < 10000) return String(n);
  if (n < 100000000) return `${trimScaled(n / 10000)}万`;
  return `${trimScaled(n / 100000000)}亿`;
}

/** 点赞计数文案：0 赞时不显示数字（与原动态卡行为一致），有赞才显示缩写计数。 */
export function likeCountLabel(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '';
  return formatTweetCount(value);
}

/** 评论计数文案：推文风始终显示数字（0 也显示），无障碍名仍由组件给出「N 条评论」。 */
export function commentCountLabel(value: number): string {
  return formatTweetCount(value);
}

export interface LikePopMotion {
  /** 爱心弹出峰值缩放 */
  peakScale: number;
  /** 弹出动画时长毫秒 */
  durationMs: number;
}

/**
 * 点赞微动效参数：只动 transform；减动效时峰值与时长减小但不停摆，
 * 与 LikeBurst 粒子爆裂叠加（减动效时粒子由 LikeBurst 自行关闭）。
 */
export function likePopMotion(reduced: boolean): LikePopMotion {
  return reduced
    ? { peakScale: 1.12, durationMs: 180 }
    : { peakScale: 1.35, durationMs: 340 };
}

/**
 * 首字头像色调下标：按名字码点做确定性哈希，同一人恒定同色，
 * 色调总数异常时回落 5；空名字回落 0。
 */
export function avatarToneIndex(seed: string, toneCount = 5): number {
  const total = Number.isFinite(toneCount) && toneCount > 0 ? Math.floor(toneCount) : 5;
  let hash = 0;
  for (const ch of seed) {
    hash = (Math.imul(hash, 31) + (ch.codePointAt(0) ?? 0)) >>> 0;
  }
  return hash % total;
}

/**
 * 寄语推文卡元信息行：署名（fx3 greetingSignature 产物）与日期用「·」连接，
 * 日期为空只留署名，署名为空只留日期，两者皆空返回空串。
 */
export function clientTweetMetaLine(signature: string, dateLabel: string): string {
  return [signature.trim(), dateLabel.trim()].filter(part => part.length > 0).join(' · ');
}
