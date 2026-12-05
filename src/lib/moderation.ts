import { supabase } from './supabase';

export type ModerationKind = 'post' | 'comment' | 'love' | 'song';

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
