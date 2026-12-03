/** Category display labels; unknown categories fall back to raw slug. */
const CATEGORY_LABELS: Record<string, string> = {
  cpf: "公积金",
  bank: "银行",
  travel: "旅行",
  subscription: "订阅",
  home: "家居",
};

export const PINNED_CATEGORY = "cpf";
export const BANK_CATEGORY = "bank";
export const TRAVEL_CATEGORY = "travel";
export const SUBSCRIPTION_CATEGORY = "subscription";

export const PROJECTION_NOTE = "按现行利率计息，未计入利率调整";

export const PAGE_EMPTY_TEXT = "暂无看板内容。专员写入分区后，会显示在这里。";

export const BLOCK_EMPTY_DEFAULT = "暂无数据";

export function categoryLabel(category: string): string {
  const key = category.trim().toLowerCase();
  return CATEGORY_LABELS[key] ?? category;
}

export function isPinnedCategory(category: string): boolean {
  return category.trim().toLowerCase() === PINNED_CATEGORY;
}

/** 银行看板走方案 C 组合布局（非通用 BlockRenderer）。 */
export function isBankCategory(category: string): boolean {
  return category.trim().toLowerCase() === BANK_CATEGORY;
}

/** 旅行看板走方案 C（侧栏行程 + 顶栏九页签）。 */
export function isTravelCategory(category: string): boolean {
  return category.trim().toLowerCase() === TRAVEL_CATEGORY;
}

/** 订阅看板走方案 A 单页纵览（非通用 BlockRenderer）。 */
export function isSubscriptionCategory(category: string): boolean {
  return category.trim().toLowerCase() === SUBSCRIPTION_CATEGORY;
}

export function chartEventLabel(kind: string, fallback?: string): string {
  if (fallback?.trim()) return fallback.trim();
  if (kind === "employer_change") return "换雇主";
  if (kind === "lump_sum") return "一次性转入";
  return "标注";
}
