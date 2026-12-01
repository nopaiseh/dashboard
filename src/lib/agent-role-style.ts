/**
 * Per-role accent colors derived from 青简 chart/ink tokens.
 * Used for seal cards / detail banners via data-role + CSS (no inline styles;
 * CSP style-src is nonce-only).
 */

/** Stable data-role attribute values (ASCII) for CSS selectors. */
export type AgentRoleAttr =
  | "secretary"
  | "fullstack"
  | "review"
  | "intel"
  | "writing"
  | "media"
  | "health"
  | "finance"
  | "default";

const AREA_TO_ATTR: Record<string, AgentRoleAttr> = {
  秘书: "secretary",
  全栈: "fullstack",
  审查: "review",
  情报: "intel",
  写作: "writing",
  媒体: "media",
  健康: "health",
  财务: "finance",
};

export function agentRoleAttr(area: string | null | undefined): AgentRoleAttr {
  const key = (area ?? "").trim();
  return AREA_TO_ATTR[key] ?? "default";
}

/** One character for the seal avatar (last char of CJK name, else first). */
export function agentSealChar(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "专";
  const chars = Array.from(trimmed);
  return chars[chars.length - 1] ?? "专";
}
