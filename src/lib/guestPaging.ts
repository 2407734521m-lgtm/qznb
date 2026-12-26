// 游客端分页/定位共用纯函数（P2-1/P2-2/P2-4/P2-7）。
// 只含纯逻辑，不碰 supabase/DOM，便于单测；GuestPosts 与 GuestLoveWall 共用。

/** 按 id 去重合并：已有列表在前，新行中与已有 id 重复的丢弃（P2-1/P2-2 兜底）。 */
export function dedupeById<T extends { id: string | number }>(current: T[], rows: T[]): T[] {
  const seen = new Set<string | number>(current.map(item => item.id));
  const fresh = rows.filter(item => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
  return [...current, ...fresh];
}

/** 解析 ?post= 参数：空串/只有空白视为无目标。 */
export function parsePostParam(search: string): string | null {
  const target = new URLSearchParams(search).get('post');
  if (!target) return null;
  const trimmed = target.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * 正文是否需要“展开全文”按钮（P2-7，6 行折叠）。
 * 按约每行 42 字估算视觉行数（与游客卡片 14px/行高 1.8、卡片宽约 700px 的
 * 实际排版接近）；超过 6 行即需折叠。短文返回 false，不显示按钮。
 */
export function needsExpand(content: string, charsPerLine = 42, maxLines = 6): boolean {
  if (!content) return false;
  let lines = 0;
  for (const rawLine of content.split('\n')) {
    lines += Math.max(1, Math.ceil(rawLine.length / charsPerLine));
    if (lines > maxLines) return true;
  }
  return lines > maxLines;
}
