import { sha256Hex } from "@/lib/crypto/hash";
import { normalizeDashboardCategories } from "@/lib/dashboard/category";

/**
 * Deduplicate, normalize (trim+lower), and sort categories for hashing /
 * stable comparison. Empty input → empty array.
 */
export function canonicalizeDashboardCategories(
  categories: readonly string[],
): string[] {
  return [...normalizeDashboardCategories(categories)].sort((a, b) =>
    a.localeCompare(b),
  );
}

/**
 * categories_hash = SHA-256(sorted unique normalized categories joined by `\n`).
 * Empty list → SHA-256 of the empty string.
 */
export function computeCategoriesHash(
  categories: readonly string[],
): string {
  return sha256Hex(canonicalizeDashboardCategories(categories).join("\n"));
}
