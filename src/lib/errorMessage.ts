// Extract a human-readable message from an unknown thrown value.
// Handles Error instances and plain error-shaped objects (e.g. PostgrestError,
// which carries a string `message` without extending Error). Falls back to
// the provided text when no usable message exists.
export function errorMessage(error: unknown, fallback = ''): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string' && message) return message;
  }
  return fallback;
}

// 后台权限类错误的人话提示：二级验证过期时 my_role() 降为 member，
// 数据库以 RLS 策略拒绝写入并返回英文原文（new row violates
// row-level security policy ...），直接展示用户看不懂。
export const PERMISSION_ERROR_MESSAGE = '权限不足：可能是二级验证已过期，请退出后台重新登录后再试。';

function rawMessage(error: unknown): string {
  if (error instanceof Error) return error.message ?? '';
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string') return message;
  }
  return '';
}

function rawCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string') return code;
    if (typeof code === 'number') return String(code);
  }
  return '';
}

// 识别数据库权限拒绝：RLS 策略违反（PostgREST 42501 + 英文原文）。
// RPC 自定义的中文权限提示（如「需要超级管理员权限」）不拦截，保留原文。
export function isPermissionError(error: unknown): boolean {
  const message = rawMessage(error);
  if (!message) return false;
  if (/row-level security/i.test(message)) return true;
  if (rawCode(error) === '42501' && /^[\x00-\x7F]*$/.test(message) && /permission|denied|violates|policy/i.test(message)) return true;
  return false;
}

export function isPermissionErrorMessage(message: string): boolean {
  return /row-level security/i.test(message);
}

// 后台专用：权限类错误统一翻译成人话，其余与 errorMessage 一致。
export function adminErrorMessage(error: unknown, fallback = ''): string {
  if (isPermissionError(error)) return PERMISSION_ERROR_MESSAGE;
  return errorMessage(error, fallback);
}
