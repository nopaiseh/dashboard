import { requireSession } from "@/lib/auth-guard";
import {
  auditOwnerAgentToken,
  patchAgentTokenMeta,
} from "@/lib/owner-agent-tokens";
import { clientIp, jsonError, jsonOk } from "@/lib/http";
import { assertSameOrigin } from "@/lib/origin";
import { checkRateLimit } from "@/lib/rate-limit";
import { isValidUuid } from "@/lib/read/ids";
import { requireRequest } from "@/lib/require-request";
import { getServiceClient } from "@/lib/supabase/server";
import { patchAgentTokenSchema } from "@/lib/validation";
import { agentTokenIdSuffix } from "@/lib/crypto/agent-token";

type RouteContext = { params: Promise<{ id: string; tokenId: string }> };

const OWNER_TOKEN_RATE_LIMIT = 20;
const OWNER_TOKEN_RATE_WINDOW_MS = 60_000;

/**
 * PATCH /api/owner/agents/:id/tokens/:tokenId
 * 改 name / alias；须登录 + 同源；无需通行密钥；写审计；限流；IDOR 检查。
 * 响应永不含 token_hash。
 */
export async function PATCH(request: Request, context: RouteContext) {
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

  const parsed = patchAgentTokenSchema.safeParse(body);
  if (!parsed.success) {
    const aliasIssue = parsed.error.issues.find((i) =>
      i.path.includes("alias"),
    );
    if (aliasIssue) {
      return jsonError(400, aliasIssue.message || "alias 格式不正确");
    }
    return jsonError(400, "invalid body", {
      details: parsed.error.flatten(),
    });
  }

  const supabase = getServiceClient();
  const updated = await patchAgentTokenMeta(supabase, {
    agentId,
    tokenId,
    name: parsed.data.name,
    alias: parsed.data.alias,
  });
  if (!updated.ok) {
    return jsonError(updated.status, updated.error);
  }

  auditOwnerAgentToken({
    action: "patch_token",
    agent_slug: updated.agentSlug,
    token_id: updated.token.id,
  });

  return jsonOk(
    {
      token: {
        id: updated.token.id,
        id_suffix: agentTokenIdSuffix(updated.token.id),
        name: updated.token.name,
        alias: updated.token.alias,
        created_at: updated.token.created_at,
        revoked_at: updated.token.revoked_at,
      },
      agent_slug: updated.agentSlug,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
