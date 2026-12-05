/**
 * Per-agent colour via data-ag + CSS (no inline styles; CSP style-src is nonce-only).
 * Colour is fixed by agent slug — never by sort_order. Always pair with seal char + name.
 */

/** Known roster colour tokens (also used as data-ag values for CSS). */
export const AGENT_COLOUR_TOKENS = [
  "white",
  "blue",
  "yellow",
  "green",
  "red",
  "purple",
  "orange",
  "pink",
  "owner",
] as const;

export type AgentColourToken = (typeof AGENT_COLOUR_TOKENS)[number];

/** Roster slug → colour (owner-approved 2026-12-05). */
export const AGENT_SLUG_COLOUR: Record<string, AgentColourToken> = {
  "shen-qingci": "white",
  "ji-anlan": "blue",
  "lu-yunshu": "yellow",
  "bai-zhining": "green",
  "gu-mingzhao": "red",
  "lin-xingyao": "purple",
  "su-zhiwei": "orange",
  "ye-shuying": "pink",
};

/** Default board owner colour when a category has no sections yet. */
export const CATEGORY_DEFAULT_OWNER_SLUG: Record<string, string> = {
  cpf: "ji-anlan",
  bank: "ji-anlan",
  subscription: "ji-anlan",
  travel: "shen-qingci",
};

/** Owner-created calendar events: brand green + seal 「阁」. */
export const OWNER_SEAL_CHAR = "阁";
export const OWNER_AG_ATTR = "owner";

/**
 * Map agent slug to data-ag colour token.
 * Unknown slugs → empty string (CSS falls back to neutral; still show seal + name).
 */
export function agentColourToken(
  slug: string | null | undefined,
): AgentColourToken | "" {
  if (!slug) return "";
  const key = slug.trim().toLowerCase();
  return AGENT_SLUG_COLOUR[key] ?? "";
}

/** data-ag value for an agent slug (colour token, or empty). */
export function agentAgAttr(slug: string | null | undefined): string {
  return agentColourToken(slug);
}

/** data-ag for owner-authored UI (calendar chips, etc.). */
export function ownerAgAttr(): string {
  return OWNER_AG_ATTR;
}

/**
 * Default colour slug for a dashboard category when there are no sections.
 */
export function defaultOwnerSlugForCategory(category: string): string | null {
  const key = category.trim().toLowerCase();
  return CATEGORY_DEFAULT_OWNER_SLUG[key] ?? null;
}

/** One character for the seal avatar (last char of CJK name, else first). */
export function agentSealChar(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "专";
  const chars = Array.from(trimmed);
  return chars[chars.length - 1] ?? "专";
}

/**
 * @deprecated Prefer agentAgAttr(slug). Kept for any residual sort_order callers;
 * maps sort_order to a stable 1–8 slot only as a last resort when slug is unknown.
 */
export type AgentAccentSlot = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

const ACCENT_COUNT = 8;

function hashIdMod(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % ACCENT_COUNT;
}

/** @deprecated Use agentAgAttr(slug) + data-ag. */
export function agentAccentSlot(
  sortOrder: number | null | undefined,
  id: string,
): AgentAccentSlot {
  if (sortOrder != null && Number.isFinite(sortOrder)) {
    const n = Math.trunc(sortOrder);
    const mod = (((n - 1) % ACCENT_COUNT) + ACCENT_COUNT) % ACCENT_COUNT;
    return (mod + 1) as AgentAccentSlot;
  }
  return (hashIdMod(id) + 1) as AgentAccentSlot;
}
