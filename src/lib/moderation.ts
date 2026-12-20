import { supabase } from './supabase';

export type ModerationKind = 'post' | 'comment' | 'love' | 'song';

/** 举报目标类型（reports.target_type），与各举报入口 insert 时用的值一致。 */
export type ReportTargetType = 'member' | 'post' | 'love_wall' | 'love_wall_comment' | 'song'; // P1-1: 'song' 与后台 insights 映射一致

/**
 * 举报去重（F7）：同一举报人对同一目标是否已有待处理举报。
 * 成员举报原有此查询，动态/表白墙举报补上后三处共用同一实现。
 * 查询失败时返回 false 放行提交（后端不拦重复，后台按目标聚合展示），
 * 不因一次读失败就挡住举报。
 */
export async function hasPendingReport(
  reporterId: string,
  targetType: ReportTargetType,
  targetId: string,
): Promise<boolean> {
  if (!reporterId || !targetId) return false;
  try {
    const { data, error } = await supabase.from('reports')
      .select('id')
      .eq('reporter_id', reporterId)
      .eq('target_type', targetType)
      .eq('target_id', targetId)
      .eq('status', 'pending')
      .limit(1)
      .maybeSingle();
    if (error || !data) return false;
    return true;
  } catch {
    return false;
  }
}

/**
 * 发布前敏感词预检：命中 block 级词时服务端写入命中记录并返回命中词，
 * 前端据此提示并中止发布。hide 级与连发限流由数据库触发器静默处理，
 * 不在此暴露。预检本身失败（网络等）时返回 null 放行插入，
 * 数据库触发器仍会 RAISE 拦截，错误信息由各发布入口透传展示。
 */
export async function moderationBlockMessage(text: string, kind: ModerationKind): Promise<string | null> {
  const trimmed = text.trim();
  if (!trimmed) return null;
  try {
    const { data, error } = await supabase.rpc('moderation_precheck', { p_text: trimmed, p_kind: kind });
    if (error || !data || typeof data !== 'object') return null;
    const result = data as { blocked?: boolean; word?: string };
    if (result.blocked && result.word) {
      return `内容包含敏感词「${result.word}」，请修改后重试`;
    }
    return null;
  } catch {
    return null;
  }
}
