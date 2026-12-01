/**
 * Per-agent accent slot (1–8) for seal cards / detail banners via data-accent + CSS
 * (no inline styles; CSP style-src is nonce-only).
 *
 * Slot = ((sort_order - 1) mod 8) + 1 when sort_order is set; otherwise a stable
 * hash of agent id mapped into 1–8.
 */

export type AgentAccentSlot = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

const ACCENT_COUNT = 8;

/** Stable positive hash of an id string → [0, ACCENT_COUNT). */
function hashIdMod(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % ACCENT_COUNT;
}

/**
 * Map agent sort_order / id to accent slot 1–8 for `data-accent`.
 * Computed server-side (or at render) — never as inline style.
 */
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

/** One character for the seal avatar (last char of CJK name, else first). */
export function agentSealChar(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "专";
  const chars = Array.from(trimmed);
  return chars[chars.length - 1] ?? "专";
}
