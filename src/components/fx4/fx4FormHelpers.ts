/**
 * 第四轮批次1表单底座组纯函数助手：CodeSlots 分格分发 / CheckboxBounce 弹跳幅度 /
 * InputGlow 光晕色调 / BellToggle 摇摆与声波节奏。全部无副作用，供单测与组件共用。
 */

/* ---------------- CodeSlots（268） ---------------- */

/** 把受控字符串拆成逐格数字数组（非数字剔除，缺位补空串，超长截断）。 */
export function codeDigits(value: string, length: number): string[] {
  const clean = (value || '').replace(/\D/g, '');
  return Array.from({ length }, (_, i) => clean[i] || '');
}

export interface CodeWriteResult {
  digits: string[];
  value: string;
  /** 写完后应聚焦的格下标（夹紧在 0..length-1） */
  nextFocus: number;
}

/**
 * 从 start 格起把 text 里的数字逐格写入（粘贴整串 / 系统自动填充多位时自动分发）。
 * text 无数字时清空 start 格且焦点不动，与原 CodeInput 语义一致。
 */
export function distributeCodeText(digits: string[], start: number, text: string, length: number): CodeWriteResult {
  const next = Array.from({ length }, (_, i) => digits[i] || '');
  const from = Math.min(Math.max(start, 0), Math.max(length - 1, 0));
  const d = (text || '').replace(/\D/g, '');
  if (!d) {
    next[from] = '';
    return { digits: next, value: next.join(''), nextFocus: from };
  }
  let idx = from;
  for (const ch of d) {
    if (idx >= length) break;
    next[idx] = ch;
    idx += 1;
  }
  return { digits: next, value: next.join('').slice(0, length), nextFocus: Math.min(idx, length - 1) };
}

/**
 * 退格：当前格有数字先清当前格（焦点不动），当前格为空则清上一格并退回上一格。
 * 与原 CodeInput 语义一致。
 */
export function backspaceCode(digits: string[], index: number, length: number): CodeWriteResult {
  const next = Array.from({ length }, (_, i) => digits[i] || '');
  const at = Math.min(Math.max(index, 0), Math.max(length - 1, 0));
  if (next[at]) {
    next[at] = '';
    return { digits: next, value: next.join(''), nextFocus: at };
  }
  if (at > 0) {
    next[at - 1] = '';
    return { digits: next, value: next.join(''), nextFocus: at - 1 };
  }
  return { digits: next, value: next.join(''), nextFocus: 0 };
}

/** 已填格数（只数数字位，夹紧到 length）。 */
export function codeFilledCount(value: string, length: number): number {
  return Math.min((value || '').replace(/\D/g, '').length, length);
}

/** 是否填满（填满才触发微光扫过）。 */
export function isCodeComplete(value: string, length: number): boolean {
  return length > 0 && codeFilledCount(value, length) >= length;
}

/** 第一个空格下标；填满时返回最后一格（焦点停在末格）。 */
export function nextEmptySlot(value: string, length: number): number {
  const digits = codeDigits(value, length);
  const at = digits.findIndex(d => !d);
  return at === -1 ? Math.max(length - 1, 0) : at;
}

/** 登录页全局错误文案是否指向验证码/动态码（决定代码槽是否亮红错误态，纯视觉判定）。 */
export function isCodeErrorMessage(message: string): boolean {
  return /验证码|动态码/.test(message || '');
}

/* ---------------- CheckboxBounce（381） ---------------- */

/** 弹跳峰值缩放：正常 1.18，减动效只减弱到 1.06（仍有可见反馈，不静止）。 */
export function checkboxBouncePeak(reduceMotion: boolean): number {
  return reduceMotion ? 1.06 : 1.18;
}

/** 对勾描画时长（毫秒）：勾选描出 280，取消收回 160；减动效压到 90。 */
export function checkboxDrawMs(checked: boolean, reduceMotion: boolean): number {
  if (reduceMotion) return 90;
  return checked ? 280 : 160;
}

/* ---------------- InputGlow（382） ---------------- */

/** 光晕色调：有校验错误时红光优先，绝不被冷色光晕盖住；无错误用方向 A 冷色。 */
export function inputGlowTone(hasError: boolean): 'error' | 'cool' {
  return hasError ? 'error' : 'cool';
}

/** 光晕过渡时长（毫秒）：聚焦亮起 240，减动效 90（仍过渡，不瞬切）。 */
export function inputGlowMs(reduceMotion: boolean): number {
  return reduceMotion ? 90 : 240;
}

/* ---------------- BellToggle（266） ---------------- */

/** 铃铛摇摆峰值角度（度）：正常 16，减动效减弱到 5。 */
export function bellSwingDeg(reduceMotion: boolean): number {
  return reduceMotion ? 5 : 16;
}

/** 声波扩散延迟（毫秒）：两圈波依次扩散；减动效缩短间隔但保留先后。 */
export function bellWaveDelayMs(waveIndex: number, reduceMotion: boolean): number {
  const i = Math.max(0, Math.floor(waveIndex));
  return i * (reduceMotion ? 60 : 140);
}

/** 静音斜线扫入时长（毫秒）：关时 260 画出，开时 140 收回；减动效 80。 */
export function bellSlashMs(on: boolean, reduceMotion: boolean): number {
  if (reduceMotion) return 80;
  return on ? 140 : 260;
}
