import { sha256Hex } from "@/lib/crypto/hash";
import { normalizeDashboardCategories } from "@/lib/dashboard/category";

/**
 * Deduplicate, normalize (trim+lower), and sort categories for hashing /
 * stable comparison. Empty input → empty array.
 */
export function canonicalizeDashboardCategories(
  categories: readonly string[],
): string[] {
  // Default .sort() = UTF-16 code-unit order (stable for normalized lowercase).
  return [...normalizeDashboardCategories(categories)].sort();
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
