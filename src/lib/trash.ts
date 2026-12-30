// 工单 #55 第 16 批（547~555）：回收站前端 RPC 封装。
//
// 只调契约 RPC：trash_delete_content / restore_trash_item /
// list_my_trash_items（后端迁移
// supabase/migrations/20261231020000_wo55_big15_openapi_recycle.sql）。
// 权限走后端：删只许本人或管理员（公告只许管理员）；恢复只许本人或超管。
// 不自拟 RPC 名、参数名或返回值形状。
import { supabase } from './supabase';

export type TrashKind = 'post' | 'confession' | 'announcement' | 'photo';

export const TRASH_KIND_LABEL: Record<TrashKind, string> = {
  post: '动态',
  confession: '表白',
  announcement: '公告',
  photo: '照片',
};

export interface MyTrashItem {
  id: number;
  kind: TrashKind;
  original_table: string;
  original_id: string;
  preview: string;
  deleted_at: string;
  expires_at: string;
}

/** 删进回收站：快照 + 置 deleted_at，不真删行、不清存储文件（恢复要它）。 */
export async function trashDeleteContent(
  kind: TrashKind,
  originalId: string | number,
): Promise<{ trashId: number; expiresAt: string }> {
  const { data, error } = await supabase.rpc('trash_delete_content', {
    p_kind: kind,
    p_original_id: String(originalId),
  });
  if (error) throw new Error(error.message);
  const row = data as { trash_id?: number; expires_at?: string } | null;
  if (!row || typeof row.trash_id !== 'number') {
    throw new Error('回收站未返回记录，请稍后重试。');
  }
  return { trashId: row.trash_id, expiresAt: String(row.expires_at ?? '') };
}

/** 从回收站恢复：只许本人或超管（后端再校验一次）。 */
export async function restoreTrashItem(trashId: number): Promise<void> {
  const { error } = await supabase.rpc('restore_trash_item', { p_trash_id: trashId });
  if (error) throw new Error(error.message);
}

/** 成员端找回：本人 30 天内的回收站项。 */
export async function listMyTrashItems(): Promise<MyTrashItem[]> {
  const { data, error } = await supabase.rpc('list_my_trash_items');
  if (error) throw new Error(error.message);
  return (data as unknown as MyTrashItem[]) ?? [];
}

/** 剩几天过期（551：回收站“超期倒计时”显示用）。 */
export function trashDaysLeft(expiresAt: string): number {
  const ms = new Date(expiresAt).getTime() - Date.now();
  if (Number.isNaN(ms)) return 0;
  return Math.max(0, Math.ceil(ms / (24 * 3600 * 1000)));
}
