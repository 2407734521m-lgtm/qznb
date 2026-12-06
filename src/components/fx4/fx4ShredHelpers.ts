/**
 * fx4 批次4 纯函数助手：310 Shredder 碎纸机 / 356 LinkPreview 站内链接预览 /
 * 311 PaperCrumple 纸团揉皱 / 355 GooeyInput 果冻输入。
 * 全部无副作用，供单测与组件共用：只算动画数值与预览文案，
 * 不碰 DOM、不发请求（链接预览只认站内路由白名单，绝不抓取任意外链）。
 * 减弱动效口径与 fx3/fx4 一致：只减弱幅度与缩短时长，不整卡静止。
 */

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/* ---------- 310 Shredder 碎纸机 ---------- */

/** 碎纸条数：条越多越细碎；减弱动效时条数略减但仍是条带碎落。 */
export const SHRED_STRIP_COUNT = 9;
export const SHRED_STRIP_COUNT_REDUCED = 6;
/** 碎纸总时长上限（任务要求 ≤600ms）：常规 540ms，减弱动效 300ms。 */
export const SHRED_DURATION_MS = 540;
export const SHRED_DURATION_REDUCED_MS = 300;

export function shredStripCount(reduced = false): number {
  return reduced ? SHRED_STRIP_COUNT_REDUCED : SHRED_STRIP_COUNT;
}

export function shredDurationMs(reduced = false): number {
  return reduced ? SHRED_DURATION_REDUCED_MS : SHRED_DURATION_MS;
}

/**
 * 父级等待时长：动画时长 + 一帧余量，确保条带播完再走既有移除路径（load 重拉）。
 * 动画期间帖子仍留在列表里，虚拟列表行高与滚动逻辑零改动。
 */
export function shredWaitMs(reduced = false): number {
  return shredDurationMs(reduced) + 60;
}

export interface ShredStripMotion {
  /** 该条的入场延迟（ms）：自左向右依次碎落 */
  delayMs: number;
  /** 该条下落距离（px） */
  fallPx: number;
  /** 该条下落时的转角（度） */
  rotateDeg: number;
  /** 该条自身动画时长（ms）：延迟 + 时长不超过总时长 */
  durationMs: number;
}

/**
 * 第 index 条碎纸的运动参数：下落距离与转角按条序交替微调，避免整排齐落；
 * 减弱动效时落距与转角收小、时长缩短，但仍下落消散（不整卡静止）。
 */
export function shredStripMotion(index: number, count: number, reduced = false): ShredStripMotion {
  const total = Math.max(1, Math.floor(count) || 1);
  const at = Math.min(Math.max(Math.floor(index) || 0, 0), total - 1);
  const budget = shredDurationMs(reduced);
  const delayStep = reduced ? 14 : 22;
  const delayMs = at * delayStep;
  const durationMs = Math.max(120, budget - delayMs);
  const wave = ((at * 37) % 5) / 4; // 0..1 的确定性伪随机，避免同条参数一致
  const fallPx = reduced ? 22 + wave * 14 : 46 + wave * 44;
  const rotateDeg = (reduced ? 1.5 + wave * 2 : 3 + wave * 6) * (at % 2 === 0 ? 1 : -1);
  return { delayMs, fallPx, rotateDeg, durationMs };
}

/* ---------- 311 PaperCrumple 纸团揉皱 ---------- */

/** 揉纸总时长：常规 560ms，减弱动效 320ms。 */
export const CRUMPLE_DURATION_MS = 560;
export const CRUMPLE_DURATION_REDUCED_MS = 320;

export function crumpleDurationMs(reduced = false): number {
  return reduced ? CRUMPLE_DURATION_REDUCED_MS : CRUMPLE_DURATION_MS;
}

/** 父级等待时长：揉纸播完再走既有移除路径（load 重拉）。 */
export function crumpleWaitMs(reduced = false): number {
  return crumpleDurationMs(reduced) + 60;
}

export interface CrumpleMotion {
  durationMs: number;
  /** 揉皱中段缩放（先揉成团） */
  midScale: number;
  /** 滚走时终态缩放 */
  endScale: number;
  /** 揉皱中段转角（度） */
  midRotateDeg: number;
  /** 滚走终态转角（度） */
  endRotateDeg: number;
  /** 滚走横向位移（px） */
  travelXPx: number;
  /** 滚走纵向位移（px） */
  travelYPx: number;
}

/**
 * 纸团揉皱参数：先缩成团（midScale）再滚走消散（endScale + 位移）；
 * 减弱动效时缩放幅度、转角与位移全部收小、时长缩短，但仍揉皱滚走。
 */
export function crumpleMotion(reduced = false): CrumpleMotion {
  if (reduced) {
    return {
      durationMs: CRUMPLE_DURATION_REDUCED_MS,
      midScale: 0.78,
      endScale: 0.62,
      midRotateDeg: -3,
      endRotateDeg: 6,
      travelXPx: 14,
      travelYPx: 4,
    };
  }
  return {
    durationMs: CRUMPLE_DURATION_MS,
    midScale: 0.52,
    endScale: 0.24,
    midRotateDeg: -9,
    endRotateDeg: 24,
    travelXPx: 52,
    travelYPx: 12,
  };
}

/* ---------- 355 GooeyInput 果冻输入 ---------- */

export interface GooeyMotion {
  /** 聚焦时弹性放大倍率 */
  focusScale: number;
  /** 输入时果冻形变：横向拉伸 */
  typingScaleX: number;
  /** 输入时果冻形变：纵向压缩 */
  typingScaleY: number;
  /** 提交后回弹时长（ms） */
  bounceMs: number;
  /** 回弹关键帧缩放序列：起止为 1，中途下压再过冲 */
  bounceStops: number[];
}

/**
 * 果冻输入参数：只动 transform。减弱动效时形变幅度减半、回弹更快，
 * 但仍有弹性反馈（不整卡静止）。
 */
export function gooeyMotion(reduced = false): GooeyMotion {
  if (reduced) {
    return {
      focusScale: 1.006,
      typingScaleX: 1.004,
      typingScaleY: 0.997,
      bounceMs: 240,
      bounceStops: [1, 0.988, 1.008, 1],
    };
  }
  return {
    focusScale: 1.014,
    typingScaleX: 1.01,
    typingScaleY: 0.992,
    bounceMs: 420,
    bounceStops: [1, 0.972, 1.02, 0.994, 1],
  };
}

/**
 * 回弹在进度 progress（0..1）处的缩放：按 bounceStops 分段线性插值，
 * 供组件逐帧驱动或测试断言；起止恒为 1。
 */
export function gooeyBounceScaleAt(progress: number, reduced = false): number {
  const stops = gooeyMotion(reduced).bounceStops;
  const p = clamp01(progress);
  const seg = p * (stops.length - 1);
  const at = Math.min(Math.floor(seg), stops.length - 2);
  const frac = seg - at;
  return stops[at] + (stops[at + 1] - stops[at]) * frac;
}

/* ---------- 356 LinkPreview 站内链接预览 ---------- */

/**
 * 站内路由白名单（与 App.tsx 的 Routes 对照，只收可分享的站内页面）：
 * 静态段精确匹配；:id 段接受任意非空单段（成员 id / 相册 id / 问题 id 等）。
 * 私聊（/chat/:cid）、后台（/admin）与个人设置页不进白名单，不生成预览。
 */
const INTERNAL_ROUTE_PATTERNS: string[][] = [
  ['home'],
  ['board'],
  ['explore'],
  ['feed'],
  ['daily'],
  ['members', ':id'],
  ['albums'],
  ['albums', ':id'],
  ['greetings'],
  ['events'],
  ['calendar'],
  ['capsule'],
  ['wishes'],
  ['love-wall'],
  ['questions'],
  ['questions', ':id'],
  ['songs'],
  ['hot'],
  ['timeline'],
  ['timeline', ':id'],
  ['topics'],
  ['jobs'],
  ['jobs', ':id'],
  ['friends'],
];

/** 路径是否命中站内路由白名单（pathname 不带 # 与 query）。 */
export function isInternalRoute(pathname: string): boolean {
  const clean = (pathname || '').split('?')[0].split('#')[0];
  const segments = clean.split('/').filter(Boolean);
  if (!segments.length) return false;
  return INTERNAL_ROUTE_PATTERNS.some(pattern => (
    pattern.length === segments.length
    && pattern.every((seg, i) => seg === ':id' ? segments[i].length > 0 : seg === segments[i])
  ));
}

/** 去掉链接尾部粘连的标点（中文句号、括号等），不误伤路径内部字符。 */
function stripTrailingPunctuation(token: string): string {
  return token.replace(/[。，、；：！？…·」』】》〉）\]\)\.,;:!\?'"’”]+$/u, '');
}

export interface InternalRouteHit {
  /** 归一化站内路由（pathname + 可选 query），可直接交给 react-router 跳转 */
  to: string;
  /** pathname 部分（不带 query） */
  pathname: string;
  /** 路径最后一段（:id 型路由的 id，否则为空串） */
  param: string;
}

/**
 * 从正文里提取站内路由：认 `#/albums/1`、`#/members/xxx`、裸 `/events`，
 * 以及完整 URL 里的 `#/...` 段（如从浏览器地址栏复制的本站链接）。
 * 只保留命中白名单的路由；外链本身永不保留、永不抓取（防 SSRF，纯静态识别）。
 * 按出现顺序去重，最多返回 max 条（默认 2，避免正文下方堆满预览卡）。
 */
export function extractInternalRoutes(content: string, max = 2): InternalRouteHit[] {
  const text = content || '';
  const limit = Math.max(0, Math.floor(max) || 0);
  if (!limit) return [];
  const hits: InternalRouteHit[] = [];
  const seen = new Set<string>();
  // 候选 token：#/… 或 /…（路径字符集限 ASCII 路径字符，遇中文/空白自然截断）
  const tokenRe = /#\/[A-Za-z0-9\-._~%\/]+(?:\?[A-Za-z0-9\-._~%&=+]*)?|\/[A-Za-z0-9\-._~%\/]+(?:\?[A-Za-z0-9\-._~%&=+]*)?/g;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(text)) !== null) {
    const raw = stripTrailingPunctuation(match[0]);
    const route = raw.startsWith('#') ? raw.slice(1) : raw;
    const pathname = route.split('?')[0].replace(/\/+$/, '') || '/';
    if (!isInternalRoute(pathname)) continue;
    if (seen.has(route)) continue;
    seen.add(route);
    const segments = pathname.split('/').filter(Boolean);
    hits.push({ to: route, pathname, param: segments.length > 1 ? segments[segments.length - 1] : '' });
    if (hits.length >= limit) break;
  }
  return hits;
}

export type LinkPreviewIcon = 'album' | 'member' | 'calendar' | 'greeting' | 'feed' | 'home' | 'link';

export interface LinkPreviewData {
  to: string;
  title: string;
  description: string;
  icon: LinkPreviewIcon;
}

export interface LinkPreviewContext {
  /** 已加载的成员名映射（id → 显示名），有则预览显示真名；无则用通用文案，不新增请求 */
  memberNames?: Record<string, string>;
  /** 已加载的相册名映射（id → 相册名），同上 */
  albumNames?: Record<string, string>;
}

/**
 * 由站内路由静态生成预览文案（路由映射表，不抓取任何链接内容）。
 * 成员/相册若已有映射数据则显示真名，否则用通用文案。
 */
export function routePreview(hit: InternalRouteHit, ctx: LinkPreviewContext = {}): LinkPreviewData {
  const { to, pathname, param } = hit;
  const head = pathname.split('/').filter(Boolean)[0] ?? '';
  switch (head) {
    case 'members': {
      const name = param ? ctx.memberNames?.[param]?.trim() : '';
      return name
        ? { to, title: `${name} 的主页`, description: '看看 TA 的档案与最近动态', icon: 'member' }
        : { to, title: '同学主页', description: '看看这位同学的档案与最近动态', icon: 'member' };
    }
    case 'albums': {
      const name = param ? ctx.albumNames?.[param]?.trim() : '';
      if (param) {
        return name
          ? { to, title: name, description: '打开这个相册，看大家的照片', icon: 'album' }
          : { to, title: '班级相册', description: '打开这个相册，看大家的照片', icon: 'album' };
      }
      return { to, title: '全部相册', description: '班级照片都在这里', icon: 'album' };
    }
    case 'events':
      return { to, title: '班级活动', description: '看看最近的活动安排', icon: 'calendar' };
    case 'calendar':
      return { to, title: '回忆日历', description: '按日子翻看班级的回忆', icon: 'calendar' };
    case 'greetings':
      return { to, title: '留言祝福墙', description: '给全班或某位同学留一句祝福', icon: 'greeting' };
    case 'feed':
      return { to, title: '动态', description: '看看同学们最近的分享', icon: 'feed' };
    case 'daily':
      return { to, title: '日常', description: '记录生活里的小片段', icon: 'feed' };
    case 'home':
      return { to, title: 'Class Memory 首页', description: '回到班级的起点', icon: 'home' };
    case 'explore':
      return { to, title: '发现', description: '逛逛站内的各个角落', icon: 'home' };
    case 'board':
      return { to, title: '班级公告', description: '看看最近的公告', icon: 'feed' };
    case 'love-wall':
      return { to, title: '表白墙', description: '匿名说出心里话', icon: 'greeting' };
    case 'capsule':
      return { to, title: '时光胶囊', description: '把想说的话留给未来', icon: 'greeting' };
    case 'wishes':
      return { to, title: '心愿墙', description: '看看大家的心愿', icon: 'greeting' };
    case 'questions':
      return { to, title: '问答', description: '看看这个问题', icon: 'link' };
    case 'songs':
      return { to, title: '点歌墙', description: '听听大家点的歌', icon: 'link' };
    case 'hot':
      return { to, title: '热门片段', description: '看看大家最近在聊什么', icon: 'feed' };
    case 'timeline':
      return { to, title: '时光轴', description: '沿着时间翻看回忆', icon: 'calendar' };
    case 'topics':
      return { to, title: '话题', description: '参与正在聊的话题', icon: 'feed' };
    case 'jobs':
      return { to, title: '瑞氏集团招聘', description: '看看正在招的职位', icon: 'link' };
    case 'friends':
      return { to, title: '好友', description: '看看你的好友', icon: 'member' };
    default:
      return { to, title: '站内链接', description: '打开这个站内页面', icon: 'link' };
  }
}
