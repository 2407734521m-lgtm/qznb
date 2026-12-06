/**
 * 第三轮批次1底座组纯函数助手：BlurFade stagger / FxLoader 尺寸 /
 * Stepper 步骤状态 / StatefulButton 状态机。全部无副作用，供单测与组件共用。
 */

/** BlurFade 首屏批次默认条数：只有前 N 条做 stagger，其余直接入场，避免长列表逐条延迟。 */
export const BLUR_FADE_FIRST_SCREEN_COUNT = 8;
/** BlurFade stagger 每条间隔秒。 */
export const BLUR_FADE_STAGGER_STEP_S = 0.05;
/** BlurFade stagger 延迟上限秒。 */
export const BLUR_FADE_MAX_DELAY_S = 0.35;

export interface BlurFadeDelayOptions {
  step?: number;
  firstScreenCount?: number;
  maxDelay?: number;
}

/**
 * 列表第 index 条的 BlurFade 入场延迟（秒）。
 * 首屏批次内按 step 递增并封顶 maxDelay；超出首屏批次返回 0（进视口即入场，不排队）。
 */
export function blurFadeDelay(index: number, options: BlurFadeDelayOptions = {}): number {
  const step = options.step ?? BLUR_FADE_STAGGER_STEP_S;
  const firstScreenCount = options.firstScreenCount ?? BLUR_FADE_FIRST_SCREEN_COUNT;
  const maxDelay = options.maxDelay ?? BLUR_FADE_MAX_DELAY_S;
  if (!Number.isFinite(index) || index <= 0) return 0;
  if (index >= firstScreenCount) return 0;
  return Math.min(index * step, maxDelay);
}

export type FxLoaderSize = 'sm' | 'md' | 'lg' | number;

const LOADER_SIZE_PX: Record<'sm' | 'md' | 'lg', number> = { sm: 14, md: 22, lg: 34 };

/** FxLoader 尺寸档位转像素；数字入参夹在 8–64px，避免过小看不清或过大撑布局。 */
export function loaderSizePx(size: FxLoaderSize = 'md'): number {
  if (typeof size === 'number') {
    if (!Number.isFinite(size)) return LOADER_SIZE_PX.md;
    return Math.min(64, Math.max(8, Math.round(size)));
  }
  return LOADER_SIZE_PX[size] ?? LOADER_SIZE_PX.md;
}

export type StepStatus = 'done' | 'current' | 'upcoming';

export interface StepperState {
  /** 夹紧后的当前步下标（0 起） */
  current: number;
  /** 每步状态，与 steps 一一对应 */
  states: StepStatus[];
  /** 每段连接线是否已走完（长度 total-1），true 表示填满 */
  segments: boolean[];
  /** 整体进度 0–1（当前步 / 总段数），单步时为 1 */
  progress: number;
}

/** 由总步数与当前步算出每步状态、连接线填充与整体进度；current 越界自动夹紧。 */
export function stepperState(total: number, current: number): StepperState {
  const count = Number.isFinite(total) ? Math.max(0, Math.floor(total)) : 0;
  if (count === 0) return { current: 0, states: [], segments: [], progress: 0 };
  const raw = Number.isFinite(current) ? Math.floor(current) : 0;
  const clamped = Math.min(count - 1, Math.max(0, raw));
  const states: StepStatus[] = Array.from({ length: count }, (_, i) =>
    i < clamped ? 'done' : i === clamped ? 'current' : 'upcoming');
  const segments: boolean[] = Array.from({ length: count - 1 }, (_, i) => i < clamped);
  const progress = count <= 1 ? 1 : clamped / (count - 1);
  return { current: clamped, states, segments, progress };
}

/** 胶囊创建四步（写标题 / 写内容 / 选日期 / 封存）的当前步：按已填字段推进，不改表单逻辑。 */
export function capsuleCreateStep(fields: { title: string; content: string; openAt: string }): number {
  if (!fields.title.trim()) return 0;
  if (!fields.content.trim()) return 1;
  if (!fields.openAt) return 2;
  return 3;
}

/** 注册三步（填写信息 / 邮箱验证 / 进入班级）的当前步：验证码已发即进入验证步。 */
export function registrationStep(codeSent: boolean): number {
  return codeSent ? 1 : 0;
}

/** 找回密码三步（输入邮箱 / 填验证码 / 重设密码）的当前步：重置码已发即进入填码步。 */
export function forgotStep(forgotSent: boolean): number {
  return forgotSent ? 1 : 0;
}

export type ButtonState = 'idle' | 'loading' | 'success' | 'error';
export type ButtonEvent = 'submit' | 'resolve' | 'reject' | 'reset' | 'timeout';

/**
 * StatefulButton 状态机：idle→loading→success/error，success/error 经 timeout/reset 回 idle。
 * - submit：非 loading 时进入 loading；loading 中重复 submit 忽略（防连点重复提交）。
 * - resolve：只有 loading 能进 success（没在提交却 resolve 视为无效事件）。
 * - reject：任何状态进 error（表单校验失败时从 idle 直接亮错误态）。
 * - reset/timeout：success/error 回 idle；loading 不被打断。
 */
export function nextButtonState(current: ButtonState, event: ButtonEvent): ButtonState {
  switch (event) {
    case 'submit':
      return 'loading';
    case 'resolve':
      return current === 'loading' ? 'success' : current;
    case 'reject':
      return 'error';
    case 'reset':
    case 'timeout':
      return current === 'success' || current === 'error' ? 'idle' : current;
    default:
      return current;
  }
}

/** success/error 停留多久后自动回 idle（毫秒）；idle/loading 不自动复位返回 null。 */
export function buttonStateResetDelay(state: ButtonState): number | null {
  if (state === 'success') return 1600;
  if (state === 'error') return 2400;
  return null;
}

/** 按钮是否处于忙碌（提交中）态：只有 loading 算忙，success/error 展示期仍可再次点击。 */
export function buttonStateIsBusy(state: ButtonState): boolean {
  return state === 'loading';
}
