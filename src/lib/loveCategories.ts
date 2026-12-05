export type LoveCategoryColor = {
  bg: string;
  fg: string;
};

/**
 * 表白分类色全站统一（首页 / 表白墙 / 游客表白墙共用）。
 * 语义分档：认真表白用深玫瑰，暗恋心事与未知分类用普通表白浅玫瑰，
 * 感谢与祝福、毕业寄语用琥珀。分类色只用于标签，不染卡片主体。
 */
export const LOVE_CATEGORY_COLORS: Record<string, LoveCategoryColor> = {
  '认真表白': { bg: '#FBEAEC', fg: '#B34B5A' },
  '暗恋心事': { bg: '#FCEDEF', fg: '#B75B68' },
  '感谢与祝福': { bg: '#FBF2DF', fg: '#9B773D' },
  '毕业寄语': { bg: '#FBF2DF', fg: '#9B773D' },
};

export const LOVE_CATEGORY_FALLBACK: LoveCategoryColor = {
  bg: '#FCEDEF',
  fg: '#B75B68',
};

export function loveCategoryColor(category: string | null | undefined): LoveCategoryColor {
  return LOVE_CATEGORY_COLORS[category ?? ''] ?? LOVE_CATEGORY_FALLBACK;
}
