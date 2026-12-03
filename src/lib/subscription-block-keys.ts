/**
 * Whitelisted `block_key` values for encrypted subscription dashboard payloads.
 * Shared by API validation and the frontend subscription view model.
 * Keys are semantic slot names only — never personal identifiers, card numbers,
 * emails, or subscription account names.
 *
 * FAKE: slot names for fixtures / agents; not live billing identifiers.
 */
export const SUBSCRIPTION_BLOCK_KEYS = [
  "sub_conclusion",
  "sub_total_month",
  "sub_total_year",
  "sub_next30",
  "sub_all",
  "sub_by_category",
  "sub_by_card",
  "sub_review",
  "sub_todos",
  "sub_assumptions",
] as const;

export type SubscriptionBlockKey = (typeof SUBSCRIPTION_BLOCK_KEYS)[number];

/** True when `key` is a whitelisted subscription block_key. */
export function isSubscriptionBlockKey(
  key: string,
): key is SubscriptionBlockKey {
  return (SUBSCRIPTION_BLOCK_KEYS as readonly string[]).includes(key);
}
