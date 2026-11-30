import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  agentTokenIdSuffix,
  generateAgentBearerToken,
} from "@/lib/crypto/agent-token";
import { hashAgentToken } from "@/lib/crypto";
import { canonicalizeDashboardCategories } from "@/lib/dashboard/categories-hash";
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
    | "update_token_scopes";
  agent_slug: string;
  token_id?: string;
  credential_id?: string;
  at?: string;
  categories?: string[];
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
    }),
  );
}

export async function listAgentsWithTokens(
  supabase: SupabaseClient,
): Promise<AgentWithTokens[]> {
  const { data: agents, error: agentsError } = await supabase
    .from("agents")
    .select("id, slug, name, area, bot_id, created_at")
    .order("created_at", { ascending: true });
  if (agentsError) {
    throw new Error("failed to load agents");
  }

  const { data: tokens, error: tokensError } = await supabase
    .from("agent_tokens")
    .select("id, agent_id, name, alias, created_at, revoked_at")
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
  }>).map((agent) => ({
    ...agent,
    tokens: byAgent.get(agent.id) ?? [],
  }));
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
  const { data, error } = await supabase
    .from("agents")
    .insert({
      slug: input.slug,
      name: input.name,
      area: input.area,
      bot_id: input.bot_id,
    })
    .select("id, slug, name, area, bot_id, created_at")
    .single();

  if (error || !data) {
    if (error?.code === "23505") {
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
      tokens: [],
    },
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
      categories: string[];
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

  const categories = canonicalizeDashboardCategories(input.categories ?? []);
  const raw = generateAgentBearerToken();
  const tokenHash = hashAgentToken(raw);

  if (typeof supabase.rpc === "function") {
    const { data: rpcData, error: rpcError } = await supabase.rpc(
      "issue_agent_token_with_dashboards",
      {
        p_agent_id: input.agentId,
        p_token_hash: tokenHash,
        p_revoke_previous: input.revokePrevious,
        p_categories: categories,
      },
    );
    if (rpcError) {
      const code = (rpcError as { code?: string }).code;
      if (code === "XJ404") {
        return { ok: false, status: 404, error: "agent not found" };
      }
      if (code === "XJ400") {
        return { ok: false, status: 400, error: "invalid categories" };
      }
      return { ok: false, status: 500, error: "failed to issue token" };
    }
    const row = Array.isArray(rpcData) ? rpcData[0] : rpcData;
    if (row && typeof row.id === "string" && typeof row.created_at === "string") {
      return {
        ok: true,
        token: raw,
        tokenId: row.id,
        createdAt: row.created_at,
        agentSlug:
          typeof row.agent_slug === "string" ? row.agent_slug : agent.slug,
        categories,
      };
    }
    return { ok: false, status: 500, error: "failed to issue token" };
  }

  return { ok: false, status: 500, error: "failed to issue token" };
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
