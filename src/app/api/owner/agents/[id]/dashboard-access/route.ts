import { verifyAgentTokenStepUpBinding } from "@/lib/agent-token-stepup";
import { requireSession } from "@/lib/auth-guard";
import { computeCategoriesHash } from "@/lib/dashboard/categories-hash";
import {
  setAgentDashboardAccess,
  validateAgentDashboardAccessCategories,
} from "@/lib/owner-agent-tokens";
import { clientIp, jsonError, jsonOk } from "@/lib/http";
import { assertSameOrigin } from "@/lib/origin";
import { consumePasskeyAssertion } from "@/lib/passkey-step-up";
import { checkRateLimit } from "@/lib/rate-limit";
import { isValidUuid } from "@/lib/read/ids";
import { requireRequest } from "@/lib/require-request";
import { getServiceClient } from "@/lib/supabase/server";
import { setAgentDashboardAccessSchema } from "@/lib/validation";

type RouteContext = { params: Promise<{ id: string }> };

const OWNER_ACCESS_RATE_LIMIT = 20;
const OWNER_ACCESS_RATE_WINDOW_MS = 60_000;

/**
 * PUT /api/owner/agents/:id/dashboard-access
 * 整组替换专员看板写入权（dashboard_writers + 全部未吊销令牌白名单）。
 * 仅已登录所有者 + 通行密钥 step-up（action=set_agent_dashboard_access）；
 * agent Bearer 令牌不可调用（本路由只认会话 cookie）。
 *
 * Order: same-origin → session → rate limit → zod → binding → whitelist
 * (before consuming the challenge) → passkey → RPC → audit.
 */
export async function PUT(request: Request, context: RouteContext) {
  await requireRequest();
  const origin = assertSameOrigin(request);
  if (!origin.ok) {
    return jsonError(403, origin.error);
  }

  // Owner session only — agent tokens authenticate via Authorization header
  // and never satisfy requireSession (write-only agent tokens cannot read/call this).
  const session = await requireSession();
  if (!session.ok) {
    return jsonError(session.status, session.error);
  }

  const rate = checkRateLimit(
    `owner-agent-dashboard-access:${clientIp(request)}`,
    OWNER_ACCESS_RATE_LIMIT,
    OWNER_ACCESS_RATE_WINDOW_MS,
  );
  if (!rate.allowed) {
    return jsonError(429, "rate limit exceeded", {
      retryAfterSeconds: rate.retryAfterSeconds,
    });
  }

  const { id: agentId } = await context.params;
  if (!isValidUuid(agentId)) {
    return jsonError(404, "agent not found");
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(400, "invalid json");
  }

  const parsed = setAgentDashboardAccessSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(400, "invalid body", { details: parsed.error.flatten() });
  }

  const categoriesHash = computeCategoriesHash(parsed.data.categories);
  const bindingOk = await verifyAgentTokenStepUpBinding(parsed.data.binding, {
    challengeId: parsed.data.challenge_id,
    action: "set_agent_dashboard_access",
    agentId,
    categoriesHash,
  });
  if (!bindingOk) {
    return jsonError(400, "invalid binding");
  }

  const supabase = getServiceClient();

  // Whitelist + agent checks MUST run before consuming the passkey challenge.
  const validated = await validateAgentDashboardAccessCategories(supabase, {
    agentId,
    categories: parsed.data.categories,
  });
  if (!validated.ok) {
    return jsonError(validated.status, validated.error);
  }

  const passkey = await consumePasskeyAssertion({
    supabase,
    challengeId: parsed.data.challenge_id,
    purpose: "owner_step_up",
    assertion: parsed.data.assertion,
  });
  if (!passkey.ok) {
    return jsonError(passkey.status, passkey.error);
  }

  const updated = await setAgentDashboardAccess(supabase, {
    agentId,
    categories: validated.categories,
    credentialId: passkey.credentialId,
    agentSlug: validated.agentSlug,
  });
  if (!updated.ok) {
    return jsonError(updated.status, updated.error);
  }

  console.info(
    JSON.stringify({
      audit: "owner_agent_dashboard_access",
      action: "set_agent_dashboard_access",
      agent_id: agentId,
      agent_slug: updated.result.agentSlug,
      added: updated.result.added,
      removed: updated.result.removed,
      token_ids: updated.result.tokenIds,
      categories: updated.result.categories,
      credential_id: passkey.credentialId,
      at: new Date().toISOString(),
    }),
  );

  return jsonOk(
    {
      categories: updated.result.categories,
      token_ids: updated.result.tokenIds,
      added: updated.result.added,
      removed: updated.result.removed,
      agent_slug: updated.result.agentSlug,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
