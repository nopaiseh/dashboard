import {
  agentAgAttr,
  agentSealChar,
  defaultOwnerSlugForCategory,
} from "@/lib/agent-role-style";
import type {
  DashboardBlockPublic,
  DashboardSectionPublic,
} from "@/lib/dashboard/types";
import {
  formatAbsoluteDateTime,
  formatRelativeTime,
} from "@/lib/ui/format";
import { categoryLabel } from "./labels";

export const OVERVIEW_EMPTY_TITLE = "还没有看板";
export const OVERVIEW_EMPTY_HINT = "专员创建分区后，会以卡片形式显示在这里。";
export const OVERVIEW_PAGE_TITLE = "全部看板";
export const OVERVIEW_BACK_LABEL = "← 全部看板";

function str(v: unknown): string | undefined {
  return typeof v === "string" ? v : undefined;
}

function firstLine(text: string): string {
  return text.split(/\n+/)[0]?.trim() ?? "";
}

/** Normalize category for grouping / matching. Do not decodeURIComponent — Next already decoded route params. */
export function normalizeCategory(category: string): string {
  return category.trim().toLowerCase();
}

/**
 * One-line board summary from title/conclusion blocks.
 * Prefers `cpf_conclusion` / `bank_conclusion` by block_key; then headline;
 * then text title/body; then list title.
 */
export function conclusionSummaryFromBlocks(
  blocks: DashboardBlockPublic[],
): string | null {
  const keyed = blocks.find((b) => {
    const key = str(b.payload.block_key)?.trim();
    return (
      key === "cpf_conclusion" ||
      key === "bank_conclusion" ||
      key === "sub_conclusion"
    );
  });
  if (keyed) {
    const title = str(keyed.payload.title)?.trim();
    const text = str(keyed.payload.text)?.trim();
    if (title) return firstLine(title);
    if (text) return firstLine(text);
  }

  const headlines = blocks
    .filter((b) => b.block_type === "headline")
    .sort((a, b) => a.sort_order - b.sort_order);
  for (const h of headlines) {
    const text = str(h.payload.text)?.trim();
    if (text) return firstLine(text);
  }

  const texts = blocks
    .filter((b) => b.block_type === "text")
    .sort((a, b) => a.sort_order - b.sort_order);
  for (const t of texts) {
    const title = str(t.payload.title)?.trim();
    if (title) return firstLine(title);
    const text = str(t.payload.text)?.trim();
    if (text) return firstLine(text);
  }

  const lists = blocks
    .filter((b) => b.block_type === "list")
    .sort((a, b) => a.sort_order - b.sort_order);
  for (const l of lists) {
    const title = str(l.payload.title)?.trim();
    if (title) return firstLine(title);
  }

  return null;
}

export function boardConclusionSummary(
  section: DashboardSectionPublic,
): string | null {
  return conclusionSummaryFromBlocks(section.blocks);
}

/** Summary across a category group (e.g. several agents' CPF sections). */
export function boardConclusionSummaryFromSections(
  sections: DashboardSectionPublic[],
): string | null {
  // Prefer the most recently updated section's blocks (home is last-updated ordered).
  const ordered = [...sections].sort((a, b) => {
    const aIso = boardLastUpdatedIso(a);
    const bIso = boardLastUpdatedIso(b);
    if (aIso !== bIso) return aIso < bIso ? 1 : -1;
    if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
    return a.created_at.localeCompare(b.created_at);
  });
  return conclusionSummaryFromBlocks(ordered.flatMap((s) => s.blocks));
}

/** Latest of section.updated_at and any block updated_at. */
export function boardLastUpdatedIso(section: DashboardSectionPublic): string {
  let latest = section.updated_at;
  for (const b of section.blocks) {
    if (b.updated_at > latest) latest = b.updated_at;
  }
  return latest;
}

export function boardLastUpdatedIsoFromSections(
  sections: DashboardSectionPublic[],
): string {
  let latest = "";
  for (const s of sections) {
    const iso = boardLastUpdatedIso(s);
    if (iso > latest) latest = iso;
  }
  return latest;
}

export function formatBoardUpdated(
  iso: string,
  now: Date = new Date(),
): string {
  const relative = formatRelativeTime(iso, now);
  return relative ? `更新于 ${relative}` : "";
}

export function formatBoardUpdatedAbsolute(iso: string): string {
  const abs = formatAbsoluteDateTime(iso);
  return abs ? `更新于 ${abs}` : "";
}

/** Headline text from matched sections only (not the global dashboard headline). */
export function sectionsHeadline(sections: DashboardSectionPublic[]): string {
  const headlines = sections
    .flatMap((s) => s.blocks)
    .filter((b) => b.block_type === "headline")
    .sort((a, b) => a.sort_order - b.sort_order);
  const text = headlines[0]?.payload.text;
  return typeof text === "string" ? text : "";
}

/**
 * Merge same-category (or CPF-pinned) sections so parseCpfModel can see
 * `cpf_conclusion` and other keyed blocks across agent partitions.
 */
export function mergeSectionBlocks(
  sections: DashboardSectionPublic[],
): DashboardSectionPublic | null {
  if (sections.length === 0) return null;
  const first = sections[0]!;
  return {
    ...first,
    blocks: sections.flatMap((s) => s.blocks),
  };
}

export type BoardOwnerInfo = {
  /** data-ag colour token (may be empty). */
  ag: string;
  seal: string;
  name: string;
  /** Extra co-authors beyond the primary (most recently updated). */
  extraCount: number;
};

export type BoardCardModel = {
  /** Normalized category slug (unique card key). */
  category: string;
  href: string;
  name: string;
  summary: string;
  updatedLabel: string;
  updatedAbsolute: string;
  updatedIso: string;
  owner: BoardOwnerInfo | null;
};

export type AgentDisplay = {
  id: string;
  slug: string;
  name: string;
};

/**
 * Pick the board card owner colour from sections:
 * most recently updated section.agent_id (by boardLastUpdatedIso);
 * others contribute to +N. When no sections / no agent_id, use category default slug.
 */
export function boardOwnerFromSections(
  category: string,
  sections: DashboardSectionPublic[],
  agentsById: Map<string, AgentDisplay>,
  agentsBySlug: Map<string, AgentDisplay>,
): BoardOwnerInfo | null {
  const ranked = [...sections]
    .map((s) => ({ section: s, iso: boardLastUpdatedIso(s) }))
    .sort((a, b) => (a.iso < b.iso ? 1 : a.iso > b.iso ? -1 : 0));

  const authorIds: string[] = [];
  for (const { section } of ranked) {
    if (section.agent_id && !authorIds.includes(section.agent_id)) {
      authorIds.push(section.agent_id);
    }
  }

  let primary: AgentDisplay | null = null;
  if (authorIds[0]) {
    primary = agentsById.get(authorIds[0]) ?? null;
  }
  if (!primary) {
    const defSlug = defaultOwnerSlugForCategory(category);
    if (defSlug) primary = agentsBySlug.get(defSlug) ?? null;
    if (!primary && defSlug) {
      // Fallback seal/name from slug alone when agent row missing in this env.
      return {
        ag: agentAgAttr(defSlug),
        seal: "专",
        name: defSlug,
        extraCount: 0,
      };
    }
  }
  if (!primary) return null;

  return {
    ag: agentAgAttr(primary.slug),
    seal: agentSealChar(primary.name),
    name: primary.name,
    extraCount: Math.max(0, authorIds.length - 1),
  };
}

/**
 * Group sections by normalized category; home order is last-updated desc
 * (no CPF pin / sort_order on the home overview).
 */
export function groupSectionsByCategory(
  sections: DashboardSectionPublic[],
): Array<{ category: string; sections: DashboardSectionPublic[] }> {
  const groups = new Map<string, DashboardSectionPublic[]>();
  for (const section of sections) {
    const key = normalizeCategory(section.category);
    if (!key) continue;
    const existing = groups.get(key);
    if (existing) existing.push(section);
    else groups.set(key, [section]);
  }
  return [...groups.entries()]
    .map(([category, group]) => ({ category, sections: group }))
    .sort((a, b) => {
      const aIso = boardLastUpdatedIsoFromSections(a.sections);
      const bIso = boardLastUpdatedIsoFromSections(b.sections);
      if (aIso !== bIso) return aIso < bIso ? 1 : -1;
      return a.category.localeCompare(b.category);
    });
}

export function buildBoardCards(
  sections: DashboardSectionPublic[],
  now: Date = new Date(),
  agents: AgentDisplay[] = [],
): BoardCardModel[] {
  const agentsById = new Map(agents.map((a) => [a.id, a]));
  const agentsBySlug = new Map(agents.map((a) => [a.slug, a]));

  return groupSectionsByCategory(sections).map(({ category, sections: group }) => {
    const updatedIso = boardLastUpdatedIsoFromSections(group);
    const updatedLabel = formatBoardUpdated(updatedIso, now);
    const updatedAbsolute = formatBoardUpdatedAbsolute(updatedIso);
    const conclusion = boardConclusionSummaryFromSections(group);
    const labelSource = group[0]?.category ?? category;
    return {
      category,
      href: `/dashboard/${encodeURIComponent(category)}`,
      name: categoryLabel(labelSource),
      summary: conclusion ?? updatedLabel,
      updatedLabel,
      updatedAbsolute,
      updatedIso,
      owner: boardOwnerFromSections(
        category,
        group,
        agentsById,
        agentsBySlug,
      ),
    };
  });
}

/** All sections whose category matches (case-insensitive, trimmed). No URI decoding. */
export function findSectionsByCategory(
  sections: DashboardSectionPublic[],
  categoryParam: string,
): DashboardSectionPublic[] {
  const needle = normalizeCategory(categoryParam);
  if (!needle) return [];
  return sections.filter(
    (s) => normalizeCategory(s.category) === needle,
  );
}
