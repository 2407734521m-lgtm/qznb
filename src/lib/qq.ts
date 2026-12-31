// QQ 号提取：只认数字 + @qq.com 的邮箱（与后台成员页 qqFromEmail 同口径）。
// 非 QQ 邮箱不产生 QQ 号，调用方按 skipped 计数跳过并告知用户，不要把邮箱
// 原样当 QQ 号复制出去。纯函数，不依赖 supabase / window，可在 node 单测里跑。

/** 邮箱里的 QQ 号：仅 `数字@qq.com` 返回数字部分，其余返回 ''。 */
export function qqFromEmail(email: string | null | undefined): string {
  if (!email) return '';
  const m = email.trim().toLocaleLowerCase().match(/^(\d+)@qq\.com$/);
  return m ? m[1] : '';
}

export interface ExtractQqNumbersResult {
  /** 去重后的 QQ 号（按首次出现顺序）。 */
  qq: string[];
  /** 没有 QQ 号、已跳过的邮箱个数（非 QQ 邮箱、空值、格式不对都算）。 */
  skipped: number;
}

/**
 * 批量取 QQ 号：只收 @qq.com 的数字部分，其余跳过并计数。
 * 去重：同一 QQ 号只留一次，复制到 QQ 群发时不重复粘贴（后台成员页目前不去重，
 *   这里按更好的来直接去重；后台后续同步此口径时以这里为准）。
 */
export function extractQqNumbers(emails: Array<string | null | undefined>): ExtractQqNumbersResult {
  const seen = new Set<string>();
  const qq: string[] = [];
  let skipped = 0;
  for (const email of emails) {
    const num = qqFromEmail(email);
    if (!num) {
      skipped += 1;
      continue;
    }
    if (!seen.has(num)) {
      seen.add(num);
      qq.push(num);
    }
  }
  return { qq, skipped };
}
