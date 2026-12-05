/**
 * Dashboard section category helpers. Categories are plaintext on
 * dashboard_sections; always compare normalized (trim + lowercase).
 *
 * Known assignable write categories live in DASHBOARD_CATEGORIES — add a
 * new board here (and its Chinese label in labels.ts). `home` is display-
 * only and must not be listed.
 */

/** Single source of truth for owner-assignable dashboard write categories. */
export const DASHBOARD_CATEGORIES = [
  "cpf",
  "bank",
  "travel",
  "subscription",
] as const;

export type DashboardCategory = (typeof DASHBOARD_CATEGORIES)[number];

const KNOWN_DASHBOARD_CATEGORY_SET: ReadonlySet<string> = new Set(
  DASHBOARD_CATEGORIES,
);

/** Trim + lowercase; empty input stays empty. */
export function normalizeDashboardCategory(category: string): string {
  return category.trim().toLowerCase();
}

/** True when normalized category is in DASHBOARD_CATEGORIES. */
export function isKnownDashboardCategory(
  category: string,
): category is DashboardCategory {
  return KNOWN_DASHBOARD_CATEGORY_SET.has(
    normalizeDashboardCategory(category),
  );
}

/** Normalize a list of category labels for storage / comparison. */
export function normalizeDashboardCategories(
  categories: readonly string[],
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of categories) {
    const n = normalizeDashboardCategory(raw);
    if (!n || seen.has(n)) continue;
    seen.add(n);
    out.push(n);
  }
  return out;
}
