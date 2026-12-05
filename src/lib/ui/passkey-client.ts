"use client";

import {
  startAuthentication,
  startRegistration,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/browser";
import { sessionFetch } from "@/lib/ui/session-client";

export class PasskeyError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = "PasskeyError";
    this.status = status;
  }
}

async function readError(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: string };
    return body.error ?? res.statusText;
  } catch {
    return res.statusText || "request failed";
  }
}

export async function loginWithPasskey(): Promise<void> {
  const optRes = await sessionFetch("/api/auth/options", { method: "GET" });
  if (optRes.status === 429) {
    throw new PasskeyError("locked", 429);
  }
  if (!optRes.ok) {
    throw new PasskeyError(await readError(optRes), optRes.status);
  }
  const optBody = (await optRes.json()) as {
    challenge_id: string;
    options: PublicKeyCredentialRequestOptionsJSON;
  };

  const assertion = await startAuthentication({
    optionsJSON: optBody.options,
  });

  const verifyRes = await sessionFetch("/api/auth/verify", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      challenge_id: optBody.challenge_id,
      assertion,
    }),
  });

  if (verifyRes.status === 429) {
    throw new PasskeyError("locked", 429);
  }
  if (!verifyRes.ok) {
    throw new PasskeyError(await readError(verifyRes), verifyRes.status);
  }
}

/**
 * 已登录所有者签发新设备登记令牌：
 * POST /api/auth/options (register_invite) → 断言 → POST /api/auth/register/invite。
 * 不把 token 写入 storage / 控制台。
 */
export async function issueRegisterInviteWithPasskey(): Promise<{
  token: string;
  expires_at: string;
}> {
  const step = await assertWithBoundStepUp({
    purpose: "step_up",
    action: "register_invite",
  });

  const inviteRes = await sessionFetch("/api/auth/register/invite", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      challenge_id: step.challenge_id,
      assertion: step.assertion,
      binding: step.binding,
    }),
  });
  if (!inviteRes.ok) {
    throw new PasskeyError(await readError(inviteRes), inviteRes.status);
  }
  return (await inviteRes.json()) as {
    token: string;
    expires_at: string;
  };
}

/**
 * 新设备登记：须带 invite 一次性 token → options → startRegistration → verify。
 */
export async function registerWithPasskey(token: string): Promise<void> {
  const optRes = await sessionFetch("/api/auth/register/options", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
  if (!optRes.ok) {
    throw new PasskeyError(await readError(optRes), optRes.status);
  }
  const optBody = (await optRes.json()) as {
    challenge_id: string;
    options: PublicKeyCredentialCreationOptionsJSON;
  };

  const attestation = await startRegistration({
    optionsJSON: optBody.options,
  });

  const verifyRes = await sessionFetch("/api/auth/register/verify", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      challenge_id: optBody.challenge_id,
      attestation,
    }),
  });
  if (!verifyRes.ok) {
    throw new PasskeyError(await readError(verifyRes), verifyRes.status);
  }
}

export type DecisionAction = "approve" | "reject" | "reply";

async function requestStepUpOptions(body: Record<string, unknown>): Promise<{
  challenge_id: string;
  options: PublicKeyCredentialRequestOptionsJSON;
  binding?: string;
}> {
  const optRes = await sessionFetch("/api/auth/options", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!optRes.ok) {
    throw new PasskeyError(await readError(optRes), optRes.status);
  }
  return (await optRes.json()) as {
    challenge_id: string;
    options: PublicKeyCredentialRequestOptionsJSON;
    binding?: string;
  };
}

export async function decideWithPasskey(input: {
  itemId: string;
  action: DecisionAction;
  contentHash: string;
  optionKey?: string;
  replyText?: string;
}): Promise<void> {
  const optBody = await requestStepUpOptions({
    purpose: "step_up",
    item_id: input.itemId,
  });

  const assertion = await startAuthentication({
    optionsJSON: optBody.options,
  });

  const body: Record<string, unknown> = {
    action: input.action,
    content_hash: input.contentHash,
    assertion,
    challenge_id: optBody.challenge_id,
  };
  if (input.optionKey) body.option_key = input.optionKey;
  if (input.replyText !== undefined) body.reply_text = input.replyText;

  const decideRes = await sessionFetch(`/api/items/${input.itemId}/decision`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (decideRes.status === 409) {
    throw new PasskeyError("conflict", 409);
  }
  if (!decideRes.ok) {
    throw new PasskeyError(await readError(decideRes), decideRes.status);
  }
}

async function assertWithBoundStepUp(optionsBody: Record<string, unknown>) {
  const optBody = await requestStepUpOptions(optionsBody);
  if (!optBody.binding) {
    throw new PasskeyError("missing binding", 500);
  }
  const assertion = await startAuthentication({
    optionsJSON: optBody.options,
  });
  return {
    challenge_id: optBody.challenge_id,
    assertion,
    binding: optBody.binding,
  };
}

export async function createAgentWithPasskey(input: {
  slug: string;
  name: string;
  area: string;
  botId?: string | null;
}): Promise<void> {
  const step = await assertWithBoundStepUp({
    purpose: "step_up",
    action: "create_agent",
  });
  const res = await sessionFetch("/api/owner/agents", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      slug: input.slug,
      name: input.name,
      area: input.area,
      bot_id: input.botId ?? null,
      assertion: step.assertion,
      challenge_id: step.challenge_id,
      binding: step.binding,
    }),
  });
  if (!res.ok) {
    throw new PasskeyError(await readError(res), res.status);
  }
}

/**
 * Issue (rotate) an agent token. New token inherits the agent's current
 * writers; always revokes any previous active token on the server side.
 */
export async function issueAgentTokenWithPasskey(input: {
  agentId: string;
}): Promise<{
  token: string;
  token_id: string;
  id_suffix: string;
  created_at: string;
  agent_slug: string;
  categories: string[];
}> {
  // Empty categories keep step-up hash stable; server inherits writers.
  const categories: string[] = [];
  const step = await assertWithBoundStepUp({
    purpose: "step_up",
    action: "issue_agent_token",
    agent_id: input.agentId,
    categories,
  });
  const res = await sessionFetch(`/api/owner/agents/${input.agentId}/tokens`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      assertion: step.assertion,
      challenge_id: step.challenge_id,
      binding: step.binding,
      revoke_previous: true,
      categories,
    }),
  });
  if (!res.ok) {
    throw new PasskeyError(await readError(res), res.status);
  }
  return (await res.json()) as {
    token: string;
    token_id: string;
    id_suffix: string;
    created_at: string;
    agent_slug: string;
    categories: string[];
  };
}

export async function revokeAgentTokenWithPasskey(input: {
  agentId: string;
  tokenId: string;
}): Promise<void> {
  const step = await assertWithBoundStepUp({
    purpose: "step_up",
    action: "revoke_agent_token",
    agent_id: input.agentId,
    token_id: input.tokenId,
  });
  const res = await sessionFetch(
    `/api/owner/agents/${input.agentId}/tokens/${input.tokenId}/revoke`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        assertion: step.assertion,
        challenge_id: step.challenge_id,
        binding: step.binding,
      }),
    },
  );
  if (!res.ok) {
    throw new PasskeyError(await readError(res), res.status);
  }
}

/** @deprecated UI uses setAgentDashboardAccessWithPasskey instead. */
export async function updateAgentTokenScopesWithPasskey(input: {
  agentId: string;
  tokenId: string;
  categories: string[];
}): Promise<{ categories: string[] }> {
  const step = await assertWithBoundStepUp({
    purpose: "step_up",
    action: "update_agent_token_scopes",
    agent_id: input.agentId,
    token_id: input.tokenId,
    categories: input.categories,
  });
  const res = await sessionFetch(
    `/api/owner/agents/${input.agentId}/tokens/${input.tokenId}/dashboards`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        assertion: step.assertion,
        challenge_id: step.challenge_id,
        binding: step.binding,
        categories: input.categories,
      }),
    },
  );
  if (!res.ok) {
    throw new PasskeyError(await readError(res), res.status);
  }
  return (await res.json()) as { categories: string[] };
}

/** Whole-replace agent writers + active token scopes (passkey step-up). */
export async function setAgentDashboardAccessWithPasskey(input: {
  agentId: string;
  categories: string[];
}): Promise<{
  categories: string[];
  token_ids: string[];
  added: string[];
  removed: string[];
}> {
  const step = await assertWithBoundStepUp({
    purpose: "step_up",
    action: "set_agent_dashboard_access",
    agent_id: input.agentId,
    categories: input.categories,
  });
  const res = await sessionFetch(
    `/api/owner/agents/${input.agentId}/dashboard-access`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        assertion: step.assertion,
        challenge_id: step.challenge_id,
        binding: step.binding,
        categories: input.categories,
      }),
    },
  );
  if (!res.ok) {
    throw new PasskeyError(await readError(res), res.status);
  }
  return (await res.json()) as {
    categories: string[];
    token_ids: string[];
    added: string[];
    removed: string[];
  };
}

export async function patchAgentTokenMeta(input: {
  agentId: string;
  tokenId: string;
  name?: string;
  alias?: string | null;
}): Promise<{
  token: {
    id: string;
    id_suffix: string;
    name: string;
    alias: string | null;
    created_at: string;
    revoked_at: string | null;
  };
}> {
  const body: Record<string, unknown> = {};
  if (input.name !== undefined) body.name = input.name;
  if (input.alias !== undefined) body.alias = input.alias;
  const res = await sessionFetch(
    `/api/owner/agents/${input.agentId}/tokens/${input.tokenId}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  if (!res.ok) {
    throw new PasskeyError(await readError(res), res.status);
  }
  return (await res.json()) as {
    token: {
      id: string;
      id_suffix: string;
      name: string;
      alias: string | null;
      created_at: string;
      revoked_at: string | null;
    };
  };
}

/** Session-only profile fields (name / area). */
export async function patchAgentProfileMeta(input: {
  agentId: string;
  name?: string;
  area?: string;
}): Promise<{
  agent: {
    id: string;
    slug: string;
    name: string;
    area: string;
    bot_id: string | null;
    archived_at: string | null;
    sort_order: number | null;
    created_at: string;
  };
}> {
  const body: Record<string, unknown> = {};
  if (input.name !== undefined) body.name = input.name;
  if (input.area !== undefined) body.area = input.area;
  const res = await sessionFetch(`/api/owner/agents/${input.agentId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new PasskeyError(await readError(res), res.status);
  }
  return (await res.json()) as {
    agent: {
      id: string;
      slug: string;
      name: string;
      area: string;
      bot_id: string | null;
      archived_at: string | null;
      sort_order: number | null;
      created_at: string;
    };
  };
}

export async function patchAgentBotIdWithPasskey(input: {
  agentId: string;
  botId: string | null;
}): Promise<{
  agent: {
    id: string;
    slug: string;
    name: string;
    area: string;
    bot_id: string | null;
    archived_at: string | null;
    sort_order: number | null;
    created_at: string;
  };
}> {
  const step = await assertWithBoundStepUp({
    purpose: "step_up",
    action: "update_agent_bot_id",
    agent_id: input.agentId,
    bot_id: input.botId,
  });
  const res = await sessionFetch(`/api/owner/agents/${input.agentId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      bot_id: input.botId,
      assertion: step.assertion,
      challenge_id: step.challenge_id,
      binding: step.binding,
    }),
  });
  if (!res.ok) {
    throw new PasskeyError(await readError(res), res.status);
  }
  return (await res.json()) as {
    agent: {
      id: string;
      slug: string;
      name: string;
      area: string;
      bot_id: string | null;
      archived_at: string | null;
      sort_order: number | null;
      created_at: string;
    };
  };
}

export async function setAgentArchivedWithPasskey(input: {
  agentId: string;
  archived: boolean;
}): Promise<{
  agent: {
    id: string;
    slug: string;
    name: string;
    area: string;
    bot_id: string | null;
    archived_at: string | null;
    sort_order: number | null;
    created_at: string;
  };
}> {
  const step = await assertWithBoundStepUp({
    purpose: "step_up",
    action: input.archived ? "archive_agent" : "unarchive_agent",
    agent_id: input.agentId,
  });
  const res = await sessionFetch(`/api/owner/agents/${input.agentId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      archived: input.archived,
      assertion: step.assertion,
      challenge_id: step.challenge_id,
      binding: step.binding,
    }),
  });
  if (!res.ok) {
    throw new PasskeyError(await readError(res), res.status);
  }
  return (await res.json()) as {
    agent: {
      id: string;
      slug: string;
      name: string;
      area: string;
      bot_id: string | null;
      archived_at: string | null;
      sort_order: number | null;
      created_at: string;
    };
  };
}
