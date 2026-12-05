import { supabase } from './supabase';
import type { Database } from './database.types';

export type AppealTargetType =
  | 'post' | 'comment' | 'love' | 'song'
  | 'album_photo' | 'timeline' | 'wish' | 'capsule' | 'discipline';

export type AppealRow = Database['public']['Tables']['appeals']['Row'];

export const APPEAL_TARGET_LABELS: Record<AppealTargetType, string> = {
  post: '动态',
  comment: '评论',
  love: '表白投稿',
  song: '歌声投稿',
  album_photo: '相册照片',
  timeline: '时间线',
  wish: '心愿',
  capsule: '时光胶囊',
  discipline: '纪律处理',
};

export const APPEAL_STATUS_LABELS: Record<string, string> = {
  pending: '待处理',
  approved: '已通过',
  rejected: '已驳回',
};

function appealKey(targetType: string, targetId: string) {
  return `${targetType}:${targetId}`;
}

// 同一页面里可能有多个申诉按钮，待处理集合只拉一次并共享。
let pendingCache: Promise<Set<string>> | null = null;

export function loadMyPendingAppeals(): Promise<Set<string>> {
  if (!pendingCache) {
    pendingCache = (async () => {
      const { data: auth } = await supabase.auth.getUser();
      const uid = auth.user?.id;
      if (!uid) return new Set<string>();
      const { data, error } = await supabase
        .from('appeals')
        .select('target_type,target_id')
        .eq('profile_id', uid)
        .eq('status', 'pending');
      if (error) return new Set<string>();
      return new Set((data ?? []).map(row => appealKey(row.target_type, row.target_id)));
    })();
  }
  return pendingCache;
}

export function markAppealPending(targetType: AppealTargetType, targetId: string) {
  if (pendingCache) {
    void pendingCache.then(set => set.add(appealKey(targetType, targetId)));
  }
}

export function hasPendingAppeal(set: Set<string>, targetType: AppealTargetType, targetId: string) {
  return set.has(appealKey(targetType, targetId));
}

export async function fetchMyAppeals(): Promise<AppealRow[]> {
  const { data: auth } = await supabase.auth.getUser();
  const uid = auth.user?.id;
  if (!uid) return [];
  const { data, error } = await supabase
    .from('appeals')
    .select('*')
    .eq('profile_id', uid)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw error;
  return (data ?? []) as AppealRow[];
}
