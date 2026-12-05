/**
 * Per-category dashboard writers (many-to-many) ∩ per-token whitelist.
 * Effective write permission = agent writers ∩ token dashboards.
 * Empty either side → deny. 403 never reveals which categories exist.
 */

import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  DASHBOARD_CATEGORIES,
  normalizeDashboardCategory,
} from "@/lib/dashboard/category";
import { AGENT_ARCHIVED_MESSAGE } from "@/lib/pg-errors";

/** Categories that are never auto-backfilled as ordinary section owners. */
const BACKFILL_SKIP_CATEGORIES: ReadonlySet<string> = new Set(
  DASHBOARD_CATEGORIES,
);

export type DashboardWriterRow = {
  category: string;
  agent_id: string;
  created_at: string;
};

export type WriterCheckResult =
  | { ok: true }
  | { ok: false; status: 403; error: string };

/**
 * Fail closed: agent must be a dashboard_writers member for the category.
 */
export async function assertAgentIsCategoryWriter(
  supabase: SupabaseClient,
  agentId: string,
  category: string,
): Promise<WriterCheckResult> {
  const needle = normalizeDashboardCategory(category);
  if (!needle) {
    return { ok: false, status: 403, error: "forbidden" };
  }

  const { data, error } = await supabase
    .from("dashboard_writers")
    .select("agent_id, agents!inner(archived_at)")
    .eq("category", needle)
    .eq("agent_id", agentId)
    .is("agents.archived_at", null)
    .maybeSingle();

  if (error) {
    return { ok: false, status: 403, error: "forbidden" };
  }
  if (!data || data.agent_id !== agentId) {
    return { ok: false, status: 403, error: "forbidden" };
  }
  return { ok: true };
}

/**
 * Fail closed: agent writers ∩ token whitelist. Do not mention categories
 * in the error string (avoids leaking scope).
 */
export async function assertAgentTokenIsCategoryWriter(
  supabase: SupabaseClient,
  agentId: string,
  tokenId: string,
  category: string,
): Promise<WriterCheckResult> {
  const needle = normalizeDashboardCategory(category);
  if (!needle || !tokenId) {
    return { ok: false, status: 403, error: "forbidden" };
  }

  const agentOk = await assertAgentIsCategoryWriter(
    supabase,
    agentId,
    needle,
  );
  if (!agentOk.ok) {
    return agentOk;
  }

  const { data, error } = await supabase
    .from("agent_token_dashboards")
    .select("category")
    .eq("token_id", tokenId)
    .eq("category", needle)
    .maybeSingle();

  if (error) {
    return { ok: false, status: 403, error: "forbidden" };
  }
  if (!data || data.category !== needle) {
    return { ok: false, status: 403, error: "forbidden" };
  }
  return { ok: true };
}

export async function listDashboardWriters(
  supabase: SupabaseClient,
  options?: { category?: string },
): Promise<DashboardWriterRow[]> {
  // Hide archived agents from writer lists / pickers.
  let query = supabase
    .from("dashboard_writers")
    .select("category, agent_id, created_at, agents!inner(archived_at)")
    .is("agents.archived_at", null)
    .order("category", { ascending: true })
    .order("agent_id", { ascending: true });

  if (options?.category !== undefined) {
    const cat = normalizeDashboardCategory(options.category);
    if (!cat) return [];
    query = query.eq("category", cat);
  }

  const { data, error } = await query;
  if (error) {
    throw new Error("failed to load dashboard writers");
  }
  return ((data ?? []) as Array<DashboardWriterRow>).map((row) => ({
    category: row.category,
    agent_id: row.agent_id,
    created_at: row.created_at,
  }));
}

export async function addDashboardWriter(
  supabase: SupabaseClient,
  input: { category: string; agentId: string },
): Promise<
  | { ok: true; writer: DashboardWriterRow }
  | { ok: false; status: number; error: string }
> {
  const category = normalizeDashboardCategory(input.category);
  if (!category) {
    return { ok: false, status: 400, error: "invalid body" };
  }

  const { data: agent, error: agentError } = await supabase
    .from("agents")
    .select("id, archived_at")
    .eq("id", input.agentId)
    .maybeSingle();
  if (agentError) {
    return { ok: false, status: 500, error: "failed to load agent" };
  }
  if (!agent) {
    return { ok: false, status: 404, error: "agent not found" };
  }
  if (agent.archived_at != null) {
    return { ok: false, status: 409, error: AGENT_ARCHIVED_MESSAGE };
  }

  const { data, error } = await supabase
    .from("dashboard_writers")
    .upsert(
      {
        category,
        agent_id: input.agentId,
      },
      { onConflict: "category,agent_id", ignoreDuplicates: true },
    )
    .select("category, agent_id, created_at")
    .maybeSingle();

  if (error) {
    return { ok: false, status: 500, error: "failed to add writer" };
  }

  // ignoreDuplicates may return null; re-read the row.
  if (!data) {
    const { data: existing, error: loadError } = await supabase
      .from("dashboard_writers")
      .select("category, agent_id, created_at")
      .eq("category", category)
      .eq("agent_id", input.agentId)
      .maybeSingle();
    if (loadError || !existing) {
      return { ok: false, status: 500, error: "failed to add writer" };
    }
    return { ok: true, writer: existing as DashboardWriterRow };
  }

  return { ok: true, writer: data as DashboardWriterRow };
}

export async function removeDashboardWriter(
  supabase: SupabaseClient,
  input: { category: string; agentId: string },
): Promise<
  | { ok: true; category: string; agentId: string }
  | { ok: false; status: number; error: string }
> {
  const category = normalizeDashboardCategory(input.category);
  if (!category) {
    return { ok: false, status: 400, error: "invalid body" };
  }

  const { data, error } = await supabase
    .from("dashboard_writers")
    .delete()
    .eq("category", category)
    .eq("agent_id", input.agentId)
    .select("category, agent_id")
    .maybeSingle();

  if (error) {
    return { ok: false, status: 500, error: "failed to remove writer" };
  }
  if (!data) {
    return { ok: false, status: 404, error: "writer not found" };
  }
  return { ok: true, category, agentId: input.agentId };
}

/**
 * Pure backfill helper (mirrors migration; no agent ids hardcoded).
 * - Ordinary categories: every section owner becomes a writer
 * - cpf / bank: only when exactly one agent owns a cpf section → that
 *   agent is the sole writer for both; otherwise neither is backfilled
 * - travel / subscription: never auto-backfilled (owner assigns via API;
 *   empty → 403). Subscription is not coupled to CPF/bank.
 */
export function backfillDashboardWriters(
  sections: ReadonlyArray<{ category: string; agent_id: string | null }>,
): Array<{ category: string; agent_id: string }> {
  const byCat = new Map<string, Set<string>>();
  for (const row of sections) {
    if (row.agent_id == null) continue;
    const cat = normalizeDashboardCategory(row.category);
    if (!cat) continue;
    const set = byCat.get(cat) ?? new Set<string>();
    set.add(row.agent_id);
    byCat.set(cat, set);
  }

  const out: Array<{ category: string; agent_id: string }> = [];

  for (const [category, agents] of [...byCat.entries()].sort((a, b) =>
    a[0].localeCompare(b[0]),
  )) {
    if (BACKFILL_SKIP_CATEGORIES.has(category)) {
      continue;
    }
    for (const agent_id of [...agents].sort()) {
      out.push({ category, agent_id });
    }
  }

  const cpfOwners = byCat.get("cpf") ?? new Set<string>();
  if (cpfOwners.size === 1) {
    const [agent_id] = cpfOwners;
    if (agent_id) {
      out.push({ category: "bank", agent_id });
      out.push({ category: "cpf", agent_id });
    }
  }

  return out.sort(
    (a, b) =>
      a.category.localeCompare(b.category) ||
      a.agent_id.localeCompare(b.agent_id),
  );
}
