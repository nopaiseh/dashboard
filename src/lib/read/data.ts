import "server-only";

import { requireSession } from "@/lib/auth-guard";
import {
  decryptItemSensitiveFields,
  decryptItemsSensitiveFields,
} from "@/lib/crypto/fields";
import { decryptBlockPayload } from "@/lib/dashboard/crypto";
import { extractHeadline } from "@/lib/dashboard/logic";
import type {
  DashboardBlockPublic,
  DashboardBlockRow,
  DashboardReadResult,
  DashboardSectionPublic,
  DashboardSectionRow,
} from "@/lib/dashboard/types";
import {
  DataReadError,
  SessionRequiredError,
} from "@/lib/read/errors";
import { heldCutoffIso, isHeldItem } from "@/lib/read/held";
import { isValidUuid } from "@/lib/read/ids";
import { hasInvalidatedApproval } from "@/lib/read/invalidation";
import { getServiceClient } from "@/lib/supabase/server";
import {
  DECISION_STATUSES,
  type ItemAction,
  type ItemEventPublic,
  type ItemKind,
  type ItemRow,
  type ItemStatus,
} from "@/lib/types";

export interface AgentRow {
  id: string;
  slug: string;
  name: string;
  area: string;
  bot_id: string | null;
  created_at: string;
  archived_at: string | null;
  sort_order: number | null;
}

export interface DailySummaryRow {
  date: string;
  content: string;
  generated_by: string;
  created_at: string;
}

export interface ItemWithMeta extends ItemRow {
  agent_name: string;
  agent_area: string;
  invalidated_approval: boolean;
  /** null = 不适用（仍 open）；true/false = 已读/待读 */
  result_read: boolean | null;
  /** 该行敏感字段解密失败（占位文案）；不影响其它行。 */
  decrypt_failed?: boolean;
}

export interface Counts {
  approval: number;
  todo: number;
  waiting: number;
  held: number;
}

export interface SisterCard {
  agent: AgentRow;
  summary: string;
  openCount: number;
  pendingCount: number;
  writableDashboardCount: number;
  activeTokenCount: number;
}

const ITEM_COLUMNS =
  "id, kind, agent_id, project, title, body, options, due_at, source_url, status, content_hash, created_at, updated_at, last_activity_at, result_read_at";

const AGENT_COLUMNS =
  "id, slug, name, area, bot_id, created_at, archived_at, sort_order";


const SUMMARY_COLUMNS = "date, content, generated_by, created_at";

/** 绝不包含 credential_id */
const ITEM_EVENT_PUBLIC_COLUMNS =
  "id, item_id, actor_type, agent_id, action, option_key, reply_text, verified_at, content_hash, created_at";

const INVALIDATION_EVENT_COLUMNS = "item_id, action, content_hash";

async function ensureSession(): Promise<void> {
  const session = await requireSession();
  if (!session.ok) {
    throw new SessionRequiredError(session.error);
  }
}

function throwReadError(
  context: string,
  error: { message?: string } | null | undefined,
  table?: string,
): never {
  console.error(`[read] ${context}`, error);
  throw new DataReadError(context, { cause: error, table });
}

function assertNoError(
  context: string,
  error: { message?: string } | null | undefined,
  table?: string,
): void {
  if (error) {
    throwReadError(context, error, table);
  }
}

function resultReadFlag(
  item: Pick<ItemRow, "status" | "result_read_at">,
): boolean | null {
  if (!DECISION_STATUSES.has(item.status)) {
    return null;
  }
  return item.result_read_at != null;
}

/** Active (non-archived) agents only — used to hide archived agents' items. */
async function loadAgentsMap(): Promise<Map<string, AgentRow>> {
  const supabase = getServiceClient();
  const { data, error } = await supabase
    .from("agents")
    .select(AGENT_COLUMNS)
    .is("archived_at", null);
  assertNoError("failed to load agents map", error, "agents");
  return new Map(
    ((data ?? []) as AgentRow[]).map((a) => [
      a.id,
      {
        ...a,
        archived_at: a.archived_at ?? null,
        sort_order: a.sort_order ?? null,
      },
    ]),
  );
}

/** Drop items whose agent is archived / missing from the active agents map. */
export function filterItemsForActiveAgents<T extends { agent_id: string }>(
  items: T[],
  agents: Map<string, AgentRow>,
): T[] {
  return items.filter((item) => agents.has(item.agent_id));
}

/** Active agent ids for `.in("agent_id", …)` item scoping (excludes archived). */
export async function loadActiveAgentIds(): Promise<string[]> {
  const agents = await loadAgentsMap();
  return Array.from(agents.keys());
}

function attachMeta(
  items: ItemRow[],
  agents: Map<string, AgentRow>,
  invalidatedIds: Set<string>,
): ItemWithMeta[] {
  return items.map((item) => {
    const agent = agents.get(item.agent_id);
    return {
      ...item,
      result_read_at: item.result_read_at ?? null,
      agent_name: agent?.name ?? "未知专员",
      agent_area: agent?.area ?? "",
      invalidated_approval: invalidatedIds.has(item.id),
      result_read: resultReadFlag(item),
      decrypt_failed: item.decrypt_failed === true ? true : undefined,
    };
  });
}

async function metaForScopedItems(
  items: ItemRow[],
  agents: Map<string, AgentRow>,
): Promise<ItemWithMeta[]> {
  const invalidated = await findInvalidatedApprovalIds(items);
  return attachMeta(items, agents, invalidated);
}

async function findInvalidatedApprovalIds(
  items: ItemRow[],
): Promise<Set<string>> {
  const candidates = items.filter(
    (i) => i.status === "open" && i.kind === "approval",
  );
  if (candidates.length === 0) return new Set();

  const supabase = getServiceClient();
  const ids = candidates.map((i) => i.id);
  const { data, error } = await supabase
    .from("item_events")
    .select(INVALIDATION_EVENT_COLUMNS)
    .in("item_id", ids)
    .eq("action", "approve");

  assertNoError(
    "failed to load approval events for invalidation check",
    error,
    "item_events",
  );

  const byItem = new Map<
    string,
    Array<{ action: ItemAction; content_hash: string | null }>
  >();
  for (const row of (data ?? []) as Array<{
    item_id: string;
    action: ItemAction;
    content_hash: string | null;
  }>) {
    const list = byItem.get(row.item_id) ?? [];
    list.push({ action: row.action, content_hash: row.content_hash });
    byItem.set(row.item_id, list);
  }

  const out = new Set<string>();
  for (const item of candidates) {
    const events = byItem.get(item.id) ?? [];
    if (hasInvalidatedApproval(item, events)) {
      out.add(item.id);
    }
  }
  return out;
}

async function countOpenByKind(
  kind: ItemKind,
  activeAgentIds: string[],
): Promise<number> {
  if (activeAgentIds.length === 0) return 0;
  const supabase = getServiceClient();
  const { count, error } = await supabase
    .from("items")
    .select("id", { count: "exact", head: true })
    .eq("status", "open")
    .eq("kind", kind)
    .in("agent_id", activeAgentIds);
  assertNoError(`failed to count open ${kind}`, error, "items");
  return count ?? 0;
}

async function countHeld(now: Date, activeAgentIds: string[]): Promise<number> {
  if (activeAgentIds.length === 0) return 0;
  const supabase = getServiceClient();
  const cutoff = heldCutoffIso(now);
  const { count, error } = await supabase
    .from("items")
    .select("id", { count: "exact", head: true })
    .eq("status", "open")
    .lt("last_activity_at", cutoff)
    .in("agent_id", activeAgentIds);
  assertNoError("failed to count held items", error, "items");
  return count ?? 0;
}

export async function loadAllItems(): Promise<ItemRow[]> {
  await ensureSession();
  const agents = await loadAgentsMap();
  const activeAgentIds = Array.from(agents.keys());
  if (activeAgentIds.length === 0) return [];

  const supabase = getServiceClient();
  const { data, error } = await supabase
    .from("items")
    .select(ITEM_COLUMNS)
    .in("agent_id", activeAgentIds)
    .order("last_activity_at", { ascending: false });
  assertNoError("failed to load items", error, "items");
  return decryptItemsSensitiveFields((data ?? []) as ItemRow[]);
}

export async function loadItemsByKind(
  kind: ItemKind,
  status?: ItemStatus,
): Promise<ItemWithMeta[]> {
  await ensureSession();
  const agents = await loadAgentsMap();
  const activeAgentIds = Array.from(agents.keys());
  if (activeAgentIds.length === 0) return [];

  const supabase = getServiceClient();
  let query = supabase
    .from("items")
    .select(ITEM_COLUMNS)
    .eq("kind", kind)
    .in("agent_id", activeAgentIds);
  if (status) query = query.eq("status", status);
  const { data, error } = await query.order("last_activity_at", {
    ascending: false,
  });
  assertNoError(`failed to load items kind=${kind}`, error, "items");
  const items = decryptItemsSensitiveFields((data ?? []) as ItemRow[]);
  return metaForScopedItems(items, agents);
}

export async function loadHeldItems(): Promise<ItemWithMeta[]> {
  await ensureSession();
  const agents = await loadAgentsMap();
  const activeAgentIds = Array.from(agents.keys());
  if (activeAgentIds.length === 0) return [];

  const supabase = getServiceClient();
  const cutoff = heldCutoffIso();
  const { data, error } = await supabase
    .from("items")
    .select(ITEM_COLUMNS)
    .eq("status", "open")
    .lt("last_activity_at", cutoff)
    .in("agent_id", activeAgentIds)
    .order("last_activity_at", { ascending: false });
  assertNoError("failed to load held items", error, "items");
  const items = decryptItemsSensitiveFields((data ?? []) as ItemRow[]);
  return metaForScopedItems(items, agents);
}

export async function loadOpenApprovals(limit = 20): Promise<ItemWithMeta[]> {
  await ensureSession();
  const agents = await loadAgentsMap();
  const activeAgentIds = Array.from(agents.keys());
  if (activeAgentIds.length === 0) return [];

  const supabase = getServiceClient();
  // Scope to active agents before limit so archived rows cannot eat slots.
  const { data, error } = await supabase
    .from("items")
    .select(ITEM_COLUMNS)
    .eq("kind", "approval")
    .eq("status", "open")
    .in("agent_id", activeAgentIds)
    .order("last_activity_at", { ascending: false })
    .limit(limit);
  assertNoError("failed to load open approvals", error, "items");
  const items = decryptItemsSensitiveFields((data ?? []) as ItemRow[]);
  return metaForScopedItems(items, agents);
}

export async function loadCounts(now: Date = new Date()): Promise<Counts> {
  await ensureSession();
  const agents = await loadAgentsMap();
  const activeAgentIds = Array.from(agents.keys());
  const [approval, todo, waiting, held] = await Promise.all([
    countOpenByKind("approval", activeAgentIds),
    countOpenByKind("todo", activeAgentIds),
    countOpenByKind("waiting", activeAgentIds),
    countHeld(now, activeAgentIds),
  ]);
  return {
    approval,
    todo,
    waiting,
    held,
  };
}

export async function loadLatestSummary(): Promise<DailySummaryRow | null> {
  await ensureSession();
  const supabase = getServiceClient();
  const { data, error } = await supabase
    .from("daily_summaries")
    .select(SUMMARY_COLUMNS)
    .order("date", { ascending: false })
    .limit(1)
    .maybeSingle();
  assertNoError("failed to load daily summary", error, "daily_summaries");
  return (data as DailySummaryRow | null) ?? null;
}

const SECTION_COLUMNS =
  "id, category, sort_order, agent_id, created_at, updated_at";

const BLOCK_COLUMNS =
  "id, section_id, block_type, sort_order, agent_id, payload, created_at, updated_at";

/**
 * Owner dashboard read (encrypted blocks decrypted in memory).
 * `headline` is "" when no headline block exists (frontend fallback).
 */
export async function loadDashboard(): Promise<DashboardReadResult> {
  await ensureSession();
  const supabase = getServiceClient();
  const [sectionsRes, blocksRes] = await Promise.all([
    supabase
      .from("dashboard_sections")
      .select(SECTION_COLUMNS)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true }),
    supabase
      .from("dashboard_blocks")
      .select(BLOCK_COLUMNS)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true }),
  ]);
  assertNoError(
    "failed to load dashboard sections",
    sectionsRes.error,
    "dashboard_sections",
  );
  assertNoError(
    "failed to load dashboard blocks",
    blocksRes.error,
    "dashboard_blocks",
  );

  const sections = (sectionsRes.data ?? []) as DashboardSectionRow[];
  const blocks = (blocksRes.data ?? []) as DashboardBlockRow[];

  const publicBlocks: DashboardBlockPublic[] = blocks.map((row) => {
    const decrypted = decryptBlockPayload(row);
    return {
      id: row.id,
      section_id: row.section_id,
      block_type: row.block_type,
      sort_order: row.sort_order,
      agent_id: row.agent_id,
      payload: decrypted.payload,
      created_at: row.created_at,
      updated_at: row.updated_at,
      decrypt_failed: decrypted.decrypt_failed,
    };
  });

  const bySection = new Map<string, DashboardBlockPublic[]>();
  for (const block of publicBlocks) {
    const list = bySection.get(block.section_id) ?? [];
    list.push(block);
    bySection.set(block.section_id, list);
  }

  const sectionPublic: DashboardSectionPublic[] = sections.map((s) => ({
    ...s,
    blocks: bySection.get(s.id) ?? [],
  }));

  return {
    headline: extractHeadline(publicBlocks),
    sections: sectionPublic,
  };
}

export async function loadAgents(): Promise<AgentRow[]> {
  await ensureSession();
  const supabase = getServiceClient();
  const { data, error } = await supabase
    .from("agents")
    .select(AGENT_COLUMNS)
    .is("archived_at", null)
    .order("sort_order", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: true });
  assertNoError("failed to load agents", error, "agents");
  return ((data ?? []) as AgentRow[]).map((a) => ({
    ...a,
    archived_at: a.archived_at ?? null,
    sort_order: a.sort_order ?? null,
  }));
}

export async function loadSisterCards(): Promise<SisterCard[]> {
  await ensureSession();
  const supabase = getServiceClient();
  const agents = await loadAgents();
  const activeAgentIds = agents.map((a) => a.id);
  const [openRes, writersRes, tokensRes] = await Promise.all([
    activeAgentIds.length === 0
      ? Promise.resolve({ data: [] as unknown[], error: null })
      : supabase
          .from("items")
          .select("agent_id, kind, last_activity_at")
          .eq("status", "open")
          .in("agent_id", activeAgentIds),
    supabase
      .from("dashboard_writers")
      .select("agent_id, category, agents!inner(archived_at)")
      .is("agents.archived_at", null),
    supabase
      .from("agent_tokens")
      .select("agent_id")
      .is("revoked_at", null),
  ]);
  assertNoError(
    "failed to load open items for sister cards",
    openRes.error,
    "items",
  );
  assertNoError(
    "failed to load dashboard writers for sister cards",
    writersRes.error,
    "dashboard_writers",
  );
  assertNoError(
    "failed to load agent tokens for sister cards",
    tokensRes.error,
    "agent_tokens",
  );

  const openRows = (openRes.data ?? []) as Array<{
    agent_id: string;
    kind: ItemKind;
    last_activity_at: string;
  }>;
  const writerCount = new Map<string, number>();
  for (const row of writersRes.data ?? []) {
    writerCount.set(
      row.agent_id,
      (writerCount.get(row.agent_id) ?? 0) + 1,
    );
  }
  const tokenCount = new Map<string, number>();
  for (const row of tokensRes.data ?? []) {
    tokenCount.set(row.agent_id, (tokenCount.get(row.agent_id) ?? 0) + 1);
  }

  return agents.map((agent) => {
    const open = openRows.filter((i) => i.agent_id === agent.id);
    const parts: string[] = [];
    const byKind: Partial<Record<ItemKind, number>> = {};
    let held = 0;
    for (const item of open) {
      byKind[item.kind] = (byKind[item.kind] ?? 0) + 1;
      if (isHeldItem("open", item.last_activity_at)) held += 1;
    }
    const kindOrder: ItemKind[] = ["approval", "todo", "waiting"];
    const kindLabels: Record<ItemKind, string> = {
      approval: "待批",
      todo: "待办",
      waiting: "待回音",
    };
    for (const k of kindOrder) {
      const n = byKind[k];
      if (n) parts.push(`${kindLabels[k]} ${n}`);
    }
    if (held) parts.push(`搁置 ${held}`);
    return {
      agent,
      openCount: open.length,
      pendingCount: byKind.approval ?? 0,
      writableDashboardCount: writerCount.get(agent.id) ?? 0,
      activeTokenCount: tokenCount.get(agent.id) ?? 0,
      summary: parts.length ? parts.join(" · ") : "无未处理",
    };
  });
}

/** Archived roster for the agents-page restore sheet (newest first). */
export async function listArchivedAgents(): Promise<AgentRow[]> {
  await ensureSession();
  const supabase = getServiceClient();
  const { data, error } = await supabase
    .from("agents")
    .select(AGENT_COLUMNS)
    .not("archived_at", "is", null)
    .order("archived_at", { ascending: false });
  assertNoError("failed to load archived agents", error, "agents");
  return ((data ?? []) as AgentRow[]).map((a) => ({
    ...a,
    archived_at: a.archived_at ?? null,
    sort_order: a.sort_order ?? null,
  }));
}

export async function loadItemsForAgent(
  agentId: string,
): Promise<{ agent: AgentRow; items: ItemWithMeta[] } | null> {
  await ensureSession();
  if (!isValidUuid(agentId)) return null;

  const supabase = getServiceClient();
  const { data: agent, error: agentError } = await supabase
    .from("agents")
    .select(AGENT_COLUMNS)
    .eq("id", agentId)
    .is("archived_at", null)
    .maybeSingle();
  assertNoError("failed to load agent", agentError, "agents");
  if (!agent) return null;

  const { data, error } = await supabase
    .from("items")
    .select(ITEM_COLUMNS)
    .eq("agent_id", agentId)
    .order("last_activity_at", { ascending: false });
  assertNoError("failed to load agent items", error, "items");
  const items = decryptItemsSensitiveFields((data ?? []) as ItemRow[]);
  const invalidated = await findInvalidatedApprovalIds(items);
  const agents = new Map([[(agent as AgentRow).id, agent as AgentRow]]);
  return {
    agent: agent as AgentRow,
    items: attachMeta(items, agents, invalidated),
  };
}

export async function loadItemDetail(id: string): Promise<{
  item: ItemWithMeta;
  events: ItemEventPublic[];
} | null> {
  await ensureSession();
  if (!isValidUuid(id)) return null;

  const supabase = getServiceClient();
  const { data: item, error } = await supabase
    .from("items")
    .select(ITEM_COLUMNS)
    .eq("id", id)
    .maybeSingle();
  assertNoError("failed to load item", error, "items");
  if (!item) return null;

  const agents = await loadAgentsMap();
  // Archived (or unknown) agent → treat as missing so /items/:id hits notFound().
  // Check before decrypt so sealed fields are not processed for hidden items.
  if (!agents.has((item as ItemRow).agent_id)) {
    return null;
  }

  const typed = decryptItemSensitiveFields(item as ItemRow);
  const [eventsRes, invalidated] = await Promise.all([
    supabase
      .from("item_events")
      .select(ITEM_EVENT_PUBLIC_COLUMNS)
      .eq("item_id", id)
      .order("created_at", { ascending: false }),
    findInvalidatedApprovalIds([typed]),
  ]);
  assertNoError("failed to load item events", eventsRes.error, "item_events");

  const withMeta = attachMeta([typed], agents, invalidated)[0];
  return {
    item: withMeta,
    events: (eventsRes.data ?? []) as ItemEventPublic[],
  };
}
