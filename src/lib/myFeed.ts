import { supabase } from './supabase';

/** “我发过的内容”统一条目：动态/日常、表白投稿、匿名回答。个人中心预览与内容管理完整列表共用。 */
export type FeedPostItem = {
  kind: 'post'; id: string; content: string; image_url: string | null; section: string;
  created_at: string; likes: number; comments: number;
};
export type FeedLoveItem = {
  kind: 'love'; id: string; content: string; recipient_name: string | null; category: string;
  is_anonymous: boolean; status: string; created_at: string;
};
export type FeedAnswerItem = {
  kind: 'answer'; id: string; question: string; answer: string; is_public: boolean; created_at: string;
};
export type FeedItem = FeedPostItem | FeedLoveItem | FeedAnswerItem;
export type FeedFilter = 'all' | 'post' | 'love' | 'answer';

export function formatFeedTime(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return date.toLocaleString('zh-CN', {
    month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

/** 拉取本人全部发布（每类最近 50 条），按时间混排。任一查询失败抛错，由调用方给提示。 */
export async function fetchMyFeed(me: string): Promise<FeedItem[]> {
  const [postResult, loveResult, inboxResult] = await Promise.all([
    supabase.from('posts')
      .select('id, content, image_url, created_at, section').eq('author_id', me)
      .is('deleted_at', null).order('created_at', { ascending: false }).limit(50),
    supabase.from('love_wall_posts')
      .select('id,author_id,recipient_name,category,content,is_anonymous,status,created_at')
      .eq('author_id', me).order('created_at', { ascending: false }).limit(50),
    (supabase as any).rpc('my_anonymous_question_inbox'),
  ]);
  if (postResult.error || loveResult.error || inboxResult.error) {
    throw new Error('feed-load-failed');
  }
  const postRows = (postResult.data ?? []) as any[];
  const postIds = postRows.map(row => row.id);
  const likeMap = new Map<string, number>();
  const commentMap = new Map<string, number>();
  if (postIds.length) {
    const [likeRows, commentRows] = await Promise.all([
      supabase.from('post_likes').select('post_id').in('post_id', postIds),
      supabase.from('comments').select('post_id').is('deleted_at', null).in('post_id', postIds),
    ]);
    for (const row of (likeRows.data ?? []) as any[]) likeMap.set(row.post_id, (likeMap.get(row.post_id) ?? 0) + 1);
    for (const row of (commentRows.data ?? []) as any[]) commentMap.set(row.post_id, (commentMap.get(row.post_id) ?? 0) + 1);
  }
  const items: FeedItem[] = [
    ...postRows.map((row): FeedPostItem => ({
      kind: 'post', id: row.id, content: row.content ?? '', image_url: row.image_url ?? null,
      section: row.section ?? 'feed', created_at: row.created_at,
      likes: likeMap.get(row.id) ?? 0, comments: commentMap.get(row.id) ?? 0,
    })),
    ...((loveResult.data ?? []) as any[]).map((row): FeedLoveItem => ({
      kind: 'love', id: row.id, content: row.content ?? '', recipient_name: row.recipient_name ?? null,
      category: row.category ?? '', is_anonymous: !!row.is_anonymous, status: row.status ?? '', created_at: row.created_at,
    })),
    ...((inboxResult.data ?? []) as any[])
      .filter(row => row && typeof row.answer === 'string' && row.answer.trim().length > 0)
      .map((row): FeedAnswerItem => ({
        kind: 'answer', id: row.id, question: row.question ?? '', answer: row.answer,
        is_public: !!row.is_public, created_at: row.answered_at ?? row.created_at,
      })),
  ];
  items.sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
  return items;
}

/** 发布卡片的点击去向：与改版前个人中心一致（动态走搜索定位、表白进我的投稿、回答进提问箱）。 */
export function feedItemTarget(item: FeedItem): { to: string; state?: { searchQuery: string } } {
  if (item.kind === 'post') {
    return {
      to: item.section === 'daily' ? '/daily' : '/feed',
      state: { searchQuery: String(item.content || '').slice(0, 32) },
    };
  }
  if (item.kind === 'love') return { to: '/love-wall?mine=1' };
  return { to: '/questions' };
}
