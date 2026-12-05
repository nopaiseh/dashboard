import { verifyAgentTokenStepUpBinding } from "@/lib/agent-token-stepup";
import { requireSession } from "@/lib/auth-guard";
import { computeCategoriesHash } from "@/lib/dashboard/categories-hash";
import {
  auditOwnerAgentToken,
  replaceAgentTokenDashboards,
} from "@/lib/owner-agent-tokens";
import { clientIp, jsonError, jsonOk } from "@/lib/http";
import { assertSameOrigin } from "@/lib/origin";
import { consumePasskeyAssertion } from "@/lib/passkey-step-up";
import { checkRateLimit } from "@/lib/rate-limit";
import { isValidUuid } from "@/lib/read/ids";
import { requireRequest } from "@/lib/require-request";
import { getServiceClient } from "@/lib/supabase/server";
import { updateAgentTokenScopesSchema } from "@/lib/validation";

type RouteContext = { params: Promise<{ id: string; tokenId: string }> };

const OWNER_TOKEN_RATE_LIMIT = 20;
const OWNER_TOKEN_RATE_WINDOW_MS = 60_000;

/**
 * PUT /api/owner/agents/:id/tokens/:tokenId/dashboards
 * 整体替换看板白名单；须通行密钥 step-up（action=update_agent_token_scopes），
 * binding 绑定 categories_hash + token_id + action。
 *
 * @deprecated UI 已改用 PUT /api/owner/agents/:id/dashboard-access（专员级整组替换）；
 * 本接口暂保留以兼容旧客户端，后续删除。
 */
export async function PUT(request: Request, context: RouteContext) {
  await requireRequest();
  const origin = assertSameOrigin(request);
  if (!origin.ok) {
    return jsonError(403, origin.error);
  }

  const session = await requireSession();
  if (!session.ok) {
    return jsonError(session.status, session.error);
  }

  const rate = checkRateLimit(
    `owner-agent:${clientIp(request)}`,
    OWNER_TOKEN_RATE_LIMIT,
    OWNER_TOKEN_RATE_WINDOW_MS,
  );
  if (!rate.allowed) {
    return jsonError(429, "rate limit exceeded", {
      retryAfterSeconds: rate.retryAfterSeconds,
    });
  }

  const { id: agentId, tokenId } = await context.params;
  if (!isValidUuid(agentId) || !isValidUuid(tokenId)) {
    return jsonError(404, "token not found");
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(400, "invalid json");
  }

  const parsed = updateAgentTokenScopesSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(400, "invalid body", { details: parsed.error.flatten() });
  }

  const categoriesHash = computeCategoriesHash(parsed.data.categories);
  const bindingOk = await verifyAgentTokenStepUpBinding(parsed.data.binding, {
    challengeId: parsed.data.challenge_id,
    action: "update_agent_token_scopes",
    agentId,
    tokenId,
    categoriesHash,
  });
  if (!bindingOk) {
    return jsonError(400, "invalid binding");
  }

  const supabase = getServiceClient();
  const passkey = await consumePasskeyAssertion({
    supabase,
    challengeId: parsed.data.challenge_id,
    purpose: "owner_step_up",
    assertion: parsed.data.assertion,
  });
  if (!passkey.ok) {
    return jsonError(passkey.status, passkey.error);
  }

  const replaced = await replaceAgentTokenDashboards(supabase, {
    agentId,
    tokenId,
    categories: parsed.data.categories,
  });
  if (!replaced.ok) {
    return jsonError(replaced.status, replaced.error);
  }

  auditOwnerAgentToken({
    action: "update_token_scopes",
    agent_slug: replaced.agentSlug,
    token_id: tokenId,
    credential_id: passkey.credentialId,
    categories: replaced.categories,
  });

  return jsonOk(
    {
      token_id: tokenId,
      categories: replaced.categories,
      agent_slug: replaced.agentSlug,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
