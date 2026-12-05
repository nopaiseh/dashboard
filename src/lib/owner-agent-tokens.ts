import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  agentTokenIdSuffix,
  generateAgentBearerToken,
} from "@/lib/crypto/agent-token";
import { hashAgentToken } from "@/lib/crypto";
import { canonicalizeDashboardCategories } from "@/lib/dashboard/categories-hash";
import {
  isKnownDashboardCategory,
  normalizeDashboardCategory,
} from "@/lib/dashboard/category";
import {
  AGENT_ARCHIVED_MESSAGE,
  isPgArchived,
  isPgBadRequest,
  isPgNotFound,
  isPgValidation,
  PG_ARCHIVED,
  xj422ToZodFlatten,
  type ZodFlattenLike,
} from "@/lib/pg-errors";
import type {
  AgentTokenListItem,
  AgentWithTokens,
} from "@/lib/owner-agent-tokens-types";

export type { AgentTokenListItem, AgentWithTokens };

export function auditOwnerAgentToken(event: {
  action:
    | "issue"
    | "revoke"
    | "create_agent"
    | "patch_token"
    | "update_token_scopes"
    | "patch_agent"
    | "patch_agent_bot_id"
    | "archive_agent"
    | "unarchive_agent";
  agent_slug: string;
  token_id?: string;
  credential_id?: string;
  at?: string;
  categories?: string[];
  /** Token ids revoked by rotation during issue (when known). */
  revoked_token_ids?: string[];
}): void {
  console.info(
    JSON.stringify({
      audit: "owner_agent_token",
      action: event.action,
      agent_slug: event.agent_slug,
      token_id: event.token_id ?? null,
      at: event.at ?? new Date().toISOString(),
      credential_id: event.credential_id ?? null,
      categories: event.categories ?? null,
      revoked_token_ids: event.revoked_token_ids ?? null,
    }),
  );
}

const AGENT_LIST_COLUMNS =
  "id, slug, name, area, bot_id, created_at, archived_at, sort_order";

export async function listAgentsWithTokens(
  supabase: SupabaseClient,
): Promise<AgentWithTokens[]> {
  const { data: agents, error: agentsError } = await supabase
    .from("agents")
    .select(AGENT_LIST_COLUMNS)
    .is("archived_at", null)
    .order("sort_order", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: true });
  if (agentsError) {
    throw new Error("failed to load agents");
  }

  // Owner UI hides revoked tokens entirely (no toggle).
  const { data: tokens, error: tokensError } = await supabase
    .from("agent_tokens")
    .select("id, agent_id, name, alias, created_at, revoked_at")
    .is("revoked_at", null)
    .order("created_at", { ascending: false });
  if (tokensError) {
    throw new Error("failed to load agent tokens");
  }

  const tokenIds = (tokens ?? []).map((t) => t.id as string);
  const categoriesByToken = new Map<string, string[]>();
  if (tokenIds.length > 0) {
    const { data: scopes, error: scopesError } = await supabase
      .from("agent_token_dashboards")
      .select("token_id, category")
      .in("token_id", tokenIds);
    if (scopesError) {
      throw new Error("failed to load agent token dashboards");
    }
    for (const row of scopes ?? []) {
      const list = categoriesByToken.get(row.token_id) ?? [];
      list.push(row.category);
      categoriesByToken.set(row.token_id, list);
    }
  }

  const byAgent = new Map<string, AgentTokenListItem[]>();
  for (const row of tokens ?? []) {
    const list = byAgent.get(row.agent_id) ?? [];
    list.push({
      id: row.id,
      id_suffix: agentTokenIdSuffix(row.id),
      name: typeof row.name === "string" ? row.name : "",
      alias: row.alias ?? null,
      created_at: row.created_at,
      revoked_at: row.revoked_at,
      categories: canonicalizeDashboardCategories(
        categoriesByToken.get(row.id) ?? [],
      ),
    });
    byAgent.set(row.agent_id, list);
  }

  return ((agents ?? []) as Array<{
    id: string;
    slug: string;
    name: string;
    area: string;
    bot_id: string | null;
    created_at: string;
    archived_at: string | null;
    sort_order: number | null;
  }>).map((agent) => ({
    ...agent,
    archived_at: agent.archived_at ?? null,
    sort_order: agent.sort_order ?? null,
    tokens: byAgent.get(agent.id) ?? [],
  }));
}

/** Detail view: one active (non-archived) agent by id with active tokens only. */
export async function getAgentWithTokens(
  supabase: SupabaseClient,
  agentId: string,
): Promise<AgentWithTokens | null> {
  const { data: agent, error: agentsError } = await supabase
    .from("agents")
    .select(AGENT_LIST_COLUMNS)
    .eq("id", agentId)
    .is("archived_at", null)
    .maybeSingle();
  if (agentsError) {
    throw new Error("failed to load agent");
  }
  if (!agent) return null;

  const { data: tokens, error: tokensError } = await supabase
    .from("agent_tokens")
    .select("id, agent_id, name, alias, created_at, revoked_at")
    .eq("agent_id", agentId)
    .is("revoked_at", null)
    .order("created_at", { ascending: false });
  if (tokensError) {
    throw new Error("failed to load agent tokens");
  }

  const tokenIds = (tokens ?? []).map((t) => t.id as string);
  const categoriesByToken = new Map<string, string[]>();
  if (tokenIds.length > 0) {
    const { data: scopes, error: scopesError } = await supabase
      .from("agent_token_dashboards")
      .select("token_id, category")
      .in("token_id", tokenIds);
    if (scopesError) {
      throw new Error("failed to load agent token dashboards");
    }
    for (const row of scopes ?? []) {
      const list = categoriesByToken.get(row.token_id) ?? [];
      list.push(row.category);
      categoriesByToken.set(row.token_id, list);
    }
  }

  return {
    id: agent.id,
    slug: agent.slug,
    name: agent.name,
    area: agent.area,
    bot_id: agent.bot_id,
    created_at: agent.created_at,
    archived_at: agent.archived_at ?? null,
    sort_order: agent.sort_order ?? null,
    tokens: (tokens ?? []).map((row) => ({
      id: row.id,
      id_suffix: agentTokenIdSuffix(row.id),
      name: typeof row.name === "string" ? row.name : "",
      alias: row.alias ?? null,
      created_at: row.created_at,
      revoked_at: row.revoked_at,
      categories: canonicalizeDashboardCategories(
        categoriesByToken.get(row.id) ?? [],
      ),
    })),
  };
}

export async function createAgentRow(
  supabase: SupabaseClient,
  input: {
    slug: string;
    name: string;
    area: string;
    bot_id: string | null;
  },
): Promise<
  | { ok: true; agent: AgentWithTokens }
  | { ok: false; status: number; error: string }
> {
  const { data: maxRow } = await supabase
    .from("agents")
    .select("sort_order")
    .not("sort_order", "is", null)
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();
  const nextSort =
    typeof maxRow?.sort_order === "number" ? maxRow.sort_order + 1 : 1;

  const { data, error } = await supabase
    .from("agents")
    .insert({
      slug: input.slug,
      name: input.name,
      area: input.area,
      bot_id: input.bot_id,
      sort_order: nextSort,
    })
    .select(AGENT_LIST_COLUMNS)
    .single();

  if (error || !data) {
    if (error?.code === "23505") {
      if (error.message?.includes("agents_active_bot_id")) {
        return { ok: false, status: 409, error: "bot_id already in use" };
      }
      return { ok: false, status: 409, error: "slug already exists" };
    }
    return { ok: false, status: 500, error: "failed to create agent" };
  }

  return {
    ok: true,
    agent: {
      id: data.id,
      slug: data.slug,
      name: data.name,
      area: data.area,
      bot_id: data.bot_id,
      created_at: data.created_at,
      archived_at: data.archived_at ?? null,
      sort_order: data.sort_order ?? null,
      tokens: [],
    },
  };
}

type PatchAgentAuditAction =
  | "patch_agent"
  | "patch_agent_bot_id"
  | "archive_agent"
  | "unarchive_agent";

type PatchAgentFail = {
  ok: false;
  status: number;
  error: string;
  details?: ZodFlattenLike;
};

function mapUpdateAgentRpcError(error: {
  code?: string;
  message?: string;
}): PatchAgentFail {
  if (isPgNotFound(error)) {
    return { ok: false, status: 404, error: "agent not found" };
  }
  if (isPgArchived(error)) {
    return { ok: false, status: 409, error: AGENT_ARCHIVED_MESSAGE };
  }
  if (isPgValidation(error)) {
    return {
      ok: false,
      status: 400,
      error: "invalid body",
      details: xj422ToZodFlatten(error.message),
    };
  }
  if (isPgBadRequest(error)) {
    return {
      ok: false,
      status: 400,
      error: error.message?.trim() || "invalid body",
    };
  }
  return { ok: false, status: 500, error: "failed to update agent" };
}

function agentFromRow(row: {
  id: string;
  slug: string;
  name: string;
  area: string;
  bot_id: string | null;
  created_at: string;
  archived_at?: string | null;
  sort_order?: number | null;
}): Omit<AgentWithTokens, "tokens"> {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    area: row.area,
    bot_id: row.bot_id,
    created_at: row.created_at,
    archived_at: row.archived_at ?? null,
    sort_order: row.sort_order ?? null,
  };
}

/**
 * PATCH agent profile: name/area (+ optional archive) via update_agent RPC
 * so rename/role + soft-archive stay one transaction. bot_id remains a
 * table update; unarchive uses unarchive_agent. Trim name/area in JS first
 * (String.prototype.trim) before calling the RPC.
 */
export async function patchAgentProfile(
  supabase: SupabaseClient,
  input: {
    agentId: string;
    name?: string;
    area?: string;
    bot_id?: string | null;
    archived?: boolean;
  },
): Promise<
  | {
      ok: true;
      agent: Omit<AgentWithTokens, "tokens">;
      auditActions: PatchAgentAuditAction[];
    }
  | PatchAgentFail
> {
  const { data: existing, error: loadError } = await supabase
    .from("agents")
    .select(AGENT_LIST_COLUMNS)
    .eq("id", input.agentId)
    .maybeSingle();
  if (loadError) {
    return { ok: false, status: 500, error: "failed to load agent" };
  }
  if (!existing) {
    return { ok: false, status: 404, error: "agent not found" };
  }

  // Trim before RPC (also strips tab/newline/NBSP/full-width space).
  const trimmedName =
    input.name !== undefined ? String.prototype.trim.call(input.name) : undefined;
  const trimmedArea =
    input.area !== undefined ? String.prototype.trim.call(input.area) : undefined;

  const auditActions: PatchAgentAuditAction[] = [];

  let wantName: string | undefined;
  let wantArea: string | undefined;
  if (trimmedName !== undefined && trimmedName !== existing.name) {
    wantName = trimmedName;
  }
  if (trimmedArea !== undefined && trimmedArea !== existing.area) {
    wantArea = trimmedArea;
  }

  let botIdPatch: string | null | undefined;
  if (input.bot_id !== undefined) {
    const nextBot = input.bot_id;
    const prevBot = existing.bot_id ?? null;
    if (nextBot !== prevBot) {
      botIdPatch = nextBot;
      auditActions.push("patch_agent_bot_id");
    }
  }

  const currentlyArchived = existing.archived_at != null;
  let wantArchive = false;
  let wantUnarchive = false;
  if (input.archived !== undefined) {
    if (input.archived && !currentlyArchived) {
      wantArchive = true;
    } else if (!input.archived && currentlyArchived) {
      wantUnarchive = true;
    }
  }

  const useUpdateAgent =
    wantName !== undefined || wantArea !== undefined || wantArchive;

  if (
    !useUpdateAgent &&
    !wantUnarchive &&
    botIdPatch === undefined
  ) {
    return {
      ok: true,
      agent: agentFromRow(existing),
      auditActions: [],
    };
  }

  // bot_id is outside update_agent; apply before profile/archive RPC.
  if (botIdPatch !== undefined) {
    const { error: updateError } = await supabase
      .from("agents")
      .update({ bot_id: botIdPatch })
      .eq("id", input.agentId);
    if (updateError) {
      if (updateError.code === "23505") {
        if (updateError.message?.includes("agents_active_bot_id")) {
          return { ok: false, status: 409, error: "bot_id already in use" };
        }
        return { ok: false, status: 409, error: "conflict" };
      }
      return { ok: false, status: 500, error: "failed to update agent" };
    }
  }

  // Unarchive first when combining restore + rename/role in one PATCH.
  if (wantUnarchive) {
    const { error: unarchiveError } = await supabase.rpc("unarchive_agent", {
      p_agent_id: input.agentId,
    });
    if (unarchiveError) {
      if (isPgNotFound(unarchiveError)) {
        return { ok: false, status: 404, error: "agent not found" };
      }
      return { ok: false, status: 500, error: "failed to unarchive agent" };
    }
    auditActions.push("unarchive_agent");
  }

  let updatedRow:
    | {
        id: string;
        slug: string;
        name: string;
        area: string;
        bot_id: string | null;
        created_at: string;
        archived_at?: string | null;
        sort_order?: number | null;
      }
    | null = null;

  if (useUpdateAgent) {
    if (wantName !== undefined || wantArea !== undefined) {
      auditActions.push("patch_agent");
    }
    if (wantArchive) {
      auditActions.push("archive_agent");
    }

    const { data: rpcData, error: rpcError } = await supabase.rpc(
      "update_agent",
      {
        p_agent_id: input.agentId,
        p_name: wantName ?? null,
        p_area: wantArea !== undefined ? wantArea : null,
        p_archive: wantArchive,
      },
    );
    if (rpcError) {
      return mapUpdateAgentRpcError(rpcError);
    }
    const row = Array.isArray(rpcData) ? rpcData[0] : rpcData;
    if (
      row &&
      typeof row === "object" &&
      typeof (row as { id?: unknown }).id === "string"
    ) {
      updatedRow = row as typeof updatedRow & object;
    } else {
      // Empty SETOF from update_agent → missing; do not re-read the table.
      return { ok: false, status: 404, error: "agent not found" };
    }
  }

  // bot_id / unarchive-only paths still need a reload for the response row.
  if (!updatedRow) {
    const { data: reloaded, error: reloadError } = await supabase
      .from("agents")
      .select(AGENT_LIST_COLUMNS)
      .eq("id", input.agentId)
      .maybeSingle();
    if (reloadError) {
      return { ok: false, status: 500, error: "failed to load agent" };
    }
    if (!reloaded) {
      return { ok: false, status: 404, error: "agent not found" };
    }
    updatedRow = reloaded;
  }

  return {
    ok: true,
    agent: agentFromRow(updatedRow),
    auditActions,
  };
}

export async function issueAgentToken(
  supabase: SupabaseClient,
  input: {
    agentId: string;
    revokePrevious: boolean;
    categories?: readonly string[];
  },
): Promise<
  | {
      ok: true;
      token: string;
      tokenId: string;
      createdAt: string;
      agentSlug: string;
      /** Actual scopes on the new token (inherited writers after rotation). */
      categories: string[];
      /** Prior active token ids revoked by this issue (when revokePrevious). */
      revokedTokenIds: string[];
    }
  | { ok: false; status: number; error: string }
> {
  const { data: agent, error: agentError } = await supabase
    .from("agents")
    .select("id, slug, archived_at")
    .eq("id", input.agentId)
    .maybeSingle();
  if (agentError) {
    return { ok: false, status: 500, error: "failed to load agent" };
  }
  if (!agent) {
    return { ok: false, status: 404, error: "agent not found" };
  }
  if (agent.archived_at) {
    return { ok: false, status: 409, error: AGENT_ARCHIVED_MESSAGE };
  }

  // Requested categories may be ignored by the DB after the rotation migration
  // (new token inherits current writers). Always re-read actual scopes below.
  const requestedCategories = canonicalizeDashboardCategories(
    input.categories ?? [],
  );
  const raw = generateAgentBearerToken();
  const tokenHash = hashAgentToken(raw);

  let revokedTokenIds: string[] = [];
  if (input.revokePrevious) {
    const { data: prior, error: priorError } = await supabase
      .from("agent_tokens")
      .select("id")
      .eq("agent_id", input.agentId)
      .is("revoked_at", null);
    if (priorError) {
      return { ok: false, status: 500, error: "failed to load agent tokens" };
    }
    revokedTokenIds = (prior ?? [])
      .map((row) => row.id as string)
      .filter(Boolean);
  }

  if (typeof supabase.rpc === "function") {
    const { data: rpcData, error: rpcError } = await supabase.rpc(
      "issue_agent_token_with_dashboards",
      {
        p_agent_id: input.agentId,
        p_token_hash: tokenHash,
        p_revoke_previous: input.revokePrevious,
        p_categories: requestedCategories,
      },
    );
    if (rpcError) {
      const code = (rpcError as { code?: string }).code;
      if (code === "XJ404") {
        return { ok: false, status: 404, error: "agent not found" };
      }
      if (code === PG_ARCHIVED) {
        return { ok: false, status: 409, error: AGENT_ARCHIVED_MESSAGE };
      }
      if (code === "XJ400") {
        return { ok: false, status: 400, error: "invalid categories" };
      }
      return { ok: false, status: 500, error: "failed to issue token" };
    }
    const row = Array.isArray(rpcData) ? rpcData[0] : rpcData;
    if (row && typeof row.id === "string" && typeof row.created_at === "string") {
      const categories = await resolveIssuedTokenCategories(supabase, {
        tokenId: row.id,
        rpcRow: row,
        fallback: requestedCategories,
      });
      return {
        ok: true,
        token: raw,
        tokenId: row.id,
        createdAt: row.created_at,
        agentSlug:
          typeof row.agent_slug === "string" ? row.agent_slug : agent.slug,
        categories,
        revokedTokenIds: revokedTokenIds.filter((id) => id !== row.id),
      };
    }
    return { ok: false, status: 500, error: "failed to issue token" };
  }

  return { ok: false, status: 500, error: "failed to issue token" };
}

/**
 * Prefer categories from the issue RPC row when present; otherwise re-read
 * agent_token_dashboards for the new token (rotation inherits writers).
 */
async function resolveIssuedTokenCategories(
  supabase: SupabaseClient,
  input: {
    tokenId: string;
    rpcRow: Record<string, unknown>;
    fallback: string[];
  },
): Promise<string[]> {
  const fromRpc = input.rpcRow.categories;
  if (Array.isArray(fromRpc)) {
    return canonicalizeDashboardCategories(
      fromRpc.filter((v): v is string => typeof v === "string"),
    );
  }

  const { data, error } = await supabase
    .from("agent_token_dashboards")
    .select("category")
    .eq("token_id", input.tokenId);
  if (error) {
    // Fail closed for audit accuracy: do not invent empty when load fails.
    console.error("[owner-agent-tokens] failed to load issued token scopes", {
      code: (error as { code?: string }).code ?? "unknown",
    });
    return input.fallback;
  }
  return canonicalizeDashboardCategories(
    (data ?? []).map((row) => String(row.category ?? "")),
  );
}

export async function revokeAgentToken(
  supabase: SupabaseClient,
  input: { agentId: string; tokenId: string },
): Promise<
  | { ok: true; tokenId: string; agentSlug: string; revokedAt: string }
  | { ok: false; status: number; error: string }
> {
  const { data: agent, error: agentError } = await supabase
    .from("agents")
    .select("id, slug")
    .eq("id", input.agentId)
    .maybeSingle();
  if (agentError) {
    return { ok: false, status: 500, error: "failed to load agent" };
  }
  if (!agent) {
    return { ok: false, status: 404, error: "agent not found" };
  }

  const { data: existing, error: loadError } = await supabase
    .from("agent_tokens")
    .select("id, agent_id, revoked_at")
    .eq("id", input.tokenId)
    .maybeSingle();
  if (loadError) {
    return { ok: false, status: 500, error: "failed to load token" };
  }
  if (!existing || existing.agent_id !== input.agentId) {
    return { ok: false, status: 404, error: "token not found" };
  }
  if (existing.revoked_at) {
    return { ok: false, status: 409, error: "token already revoked" };
  }

  const revokedAt = new Date().toISOString();
  const { data: updated, error: updateError } = await supabase
    .from("agent_tokens")
    .update({ revoked_at: revokedAt })
    .eq("id", input.tokenId)
    .is("revoked_at", null)
    .select("id, revoked_at")
    .maybeSingle();

  if (updateError) {
    return { ok: false, status: 500, error: "failed to revoke token" };
  }
  if (!updated) {
    return { ok: false, status: 409, error: "token already revoked" };
  }

  return {
    ok: true,
    tokenId: updated.id,
    agentSlug: agent.slug,
    revokedAt: updated.revoked_at ?? revokedAt,
  };
}

export async function patchAgentTokenMeta(
  supabase: SupabaseClient,
  input: {
    agentId: string;
    tokenId: string;
    name?: string;
    alias?: string | null;
  },
): Promise<
  | {
      ok: true;
      token: {
        id: string;
        name: string;
        alias: string | null;
        created_at: string;
        revoked_at: string | null;
      };
      agentSlug: string;
    }
  | { ok: false; status: number; error: string }
> {
  const { data: agent, error: agentError } = await supabase
    .from("agents")
    .select("id, slug")
    .eq("id", input.agentId)
    .maybeSingle();
  if (agentError) {
    return { ok: false, status: 500, error: "failed to load agent" };
  }
  if (!agent) {
    return { ok: false, status: 404, error: "agent not found" };
  }

  const { data: existing, error: loadError } = await supabase
    .from("agent_tokens")
    .select("id, agent_id, name, alias, created_at, revoked_at")
    .eq("id", input.tokenId)
    .maybeSingle();
  if (loadError) {
    return { ok: false, status: 500, error: "failed to load token" };
  }
  // IDOR: only the owning agent's tokens.
  if (!existing || existing.agent_id !== input.agentId) {
    return { ok: false, status: 404, error: "token not found" };
  }
  if (existing.revoked_at) {
    return { ok: false, status: 409, error: "token already revoked" };
  }

  const patch: { name?: string; alias?: string | null } = {};
  if (input.name !== undefined) patch.name = input.name;
  if (input.alias !== undefined) patch.alias = input.alias;

  const { data: updated, error: updateError } = await supabase
    .from("agent_tokens")
    .update(patch)
    .eq("id", input.tokenId)
    .eq("agent_id", input.agentId)
    .select("id, name, alias, created_at, revoked_at")
    .maybeSingle();

  if (updateError) {
    if (updateError.code === "23505") {
      return { ok: false, status: 409, error: "alias 已被其它有效令牌使用" };
    }
    if (updateError.code === "23514") {
      return { ok: false, status: 400, error: "alias 格式不正确" };
    }
    return { ok: false, status: 500, error: "failed to update token" };
  }
  if (!updated) {
    return { ok: false, status: 404, error: "token not found" };
  }

  return {
    ok: true,
    agentSlug: agent.slug,
    token: {
      id: updated.id,
      name: typeof updated.name === "string" ? updated.name : "",
      alias: updated.alias ?? null,
      created_at: updated.created_at,
      revoked_at: updated.revoked_at,
    },
  };
}

export async function replaceAgentTokenDashboards(
  supabase: SupabaseClient,
  input: {
    agentId: string;
    tokenId: string;
    categories: readonly string[];
  },
): Promise<
  | { ok: true; categories: string[]; agentSlug: string }
  | { ok: false; status: number; error: string }
> {
  const { data: agent, error: agentError } = await supabase
    .from("agents")
    .select("id, slug")
    .eq("id", input.agentId)
    .maybeSingle();
  if (agentError) {
    return { ok: false, status: 500, error: "failed to load agent" };
  }
  if (!agent) {
    return { ok: false, status: 404, error: "agent not found" };
  }

  const { data: existing, error: loadError } = await supabase
    .from("agent_tokens")
    .select("id, agent_id, revoked_at")
    .eq("id", input.tokenId)
    .maybeSingle();
  if (loadError) {
    return { ok: false, status: 500, error: "failed to load token" };
  }
  if (!existing || existing.agent_id !== input.agentId) {
    return { ok: false, status: 404, error: "token not found" };
  }
  if (existing.revoked_at) {
    return { ok: false, status: 409, error: "token already revoked" };
  }

  const categories = canonicalizeDashboardCategories(input.categories);

  const { error: rpcError } = await supabase.rpc(
    "replace_agent_token_dashboards",
    {
      p_agent_id: input.agentId,
      p_token_id: input.tokenId,
      p_categories: categories,
    },
  );

  if (rpcError) {
    const code = (rpcError as { code?: string }).code;
    if (code === "XJ404") {
      return { ok: false, status: 404, error: "token not found" };
    }
    if (code === PG_ARCHIVED) {
      return { ok: false, status: 409, error: AGENT_ARCHIVED_MESSAGE };
    }
    if (code === "XJ409") {
      return { ok: false, status: 409, error: "token already revoked" };
    }
    if (code === "XJ400") {
      return { ok: false, status: 400, error: "invalid categories" };
    }
    return { ok: false, status: 500, error: "failed to update scopes" };
  }

  return { ok: true, categories, agentSlug: agent.slug };
}

export type SetAgentDashboardAccessResult = {
  categories: string[];
  tokenIds: string[];
  added: string[];
  removed: string[];
  agentSlug: string;
};

/**
 * Validate dashboard-access categories before consuming a passkey challenge.
 * Known DASHBOARD_CATEGORIES always allowed; unknown only if already a writer
 * (legacy keep/remove).
 */
export async function validateAgentDashboardAccessCategories(
  supabase: SupabaseClient,
  input: { agentId: string; categories: readonly string[] },
): Promise<
  | { ok: true; categories: string[]; agentSlug: string }
  | { ok: false; status: number; error: string }
> {
  const { data: agent, error: agentError } = await supabase
    .from("agents")
    .select("id, slug, archived_at")
    .eq("id", input.agentId)
    .maybeSingle();
  if (agentError) {
    return { ok: false, status: 500, error: "failed to load agent" };
  }
  if (!agent) {
    return { ok: false, status: 404, error: "agent not found" };
  }
  if (agent.archived_at) {
    return { ok: false, status: 409, error: AGENT_ARCHIVED_MESSAGE };
  }

  const { data: writerRows, error: writersError } = await supabase
    .from("dashboard_writers")
    .select("category")
    .eq("agent_id", input.agentId);
  if (writersError) {
    return { ok: false, status: 500, error: "failed to load writers" };
  }
  const currentWriters = new Set(
    (writerRows ?? []).map((row) =>
      normalizeDashboardCategory(String(row.category ?? "")),
    ),
  );

  for (const raw of input.categories) {
    const cat = normalizeDashboardCategory(raw);
    if (!cat) {
      return { ok: false, status: 400, error: "unknown category" };
    }
    if (!isKnownDashboardCategory(cat) && !currentWriters.has(cat)) {
      return { ok: false, status: 400, error: "unknown category" };
    }
  }

  return {
    ok: true,
    categories: canonicalizeDashboardCategories(input.categories),
    agentSlug: agent.slug,
  };
}

/**
 * Whole-replace agent dashboard writers + all non-revoked token scopes
 * via set_agent_dashboard_access (single transaction on the DB side).
 * Call validateAgentDashboardAccessCategories first (before passkey consume).
 */
export async function setAgentDashboardAccess(
  supabase: SupabaseClient,
  input: {
    agentId: string;
    categories: readonly string[];
    credentialId: string;
    /** Pre-validated agent slug from validateAgentDashboardAccessCategories. */
    agentSlug: string;
  },
): Promise<
  | { ok: true; result: SetAgentDashboardAccessResult }
  | { ok: false; status: number; error: string }
> {
  const categories = canonicalizeDashboardCategories(input.categories);

  const { data: rpcData, error: rpcError } = await supabase.rpc(
    "set_agent_dashboard_access",
    {
      p_agent_id: input.agentId,
      p_categories: categories,
      p_credential_id: input.credentialId,
    },
  );

  if (rpcError) {
    const code = (rpcError as { code?: string }).code;
    if (code === "XJ404") {
      return { ok: false, status: 404, error: "agent not found" };
    }
    if (code === PG_ARCHIVED) {
      return { ok: false, status: 409, error: AGENT_ARCHIVED_MESSAGE };
    }
    if (code === "XJ400") {
      return { ok: false, status: 400, error: "unknown category" };
    }
    return { ok: false, status: 500, error: "failed to set dashboard access" };
  }

  const row = (Array.isArray(rpcData) ? rpcData[0] : rpcData) as
    | {
        categories?: unknown;
        token_ids?: unknown;
        added?: unknown;
        removed?: unknown;
      }
    | null
    | undefined;

  const asStringArray = (value: unknown): string[] => {
    if (!Array.isArray(value)) return [];
    return value
      .filter((v): v is string => typeof v === "string")
      .map((v) => normalizeDashboardCategory(v))
      .filter(Boolean);
  };

  const rpcCategories =
    row && "categories" in row
      ? canonicalizeDashboardCategories(asStringArray(row.categories))
      : categories;

  return {
    ok: true,
    result: {
      categories: rpcCategories,
      tokenIds: Array.isArray(row?.token_ids)
        ? row.token_ids.filter((v): v is string => typeof v === "string")
        : [],
      added: canonicalizeDashboardCategories(asStringArray(row?.added)),
      removed: canonicalizeDashboardCategories(asStringArray(row?.removed)),
      agentSlug: input.agentSlug,
    },
  };
}
