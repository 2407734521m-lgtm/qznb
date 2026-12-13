import { supabase } from './supabase';

/**
 * 探测某张表的某个列是否存在（用于迁移执行前后的过渡期）。
 * 后台新字段随迁移上线，但 PR 合并与迁移执行之间有时间差：迁移没跑之前，
 * 前端按新列查会直接报错。需要新列的 UI 先用它探测，列不存在时隐藏新
 * 入口、走旧逻辑；列存在后再启用新功能。后端 RLS/策略是真正的强制点，
 * 这里只决定 UI 显隐，不做权限判断。
 */
export async function tableHasColumn(table: string, column: string): Promise<boolean> {
  const { error } = await (supabase as any).from(table).select(column).limit(1);
  return !error;
}

/** PostgREST「找不到函数」：调用的 RPC 签名在当前数据库上还不存在（迁移未执行）。 */
export function isMissingFunctionError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'PGRST202';
}
