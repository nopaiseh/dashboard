import { requireSession } from "@/lib/auth-guard";
import {
  auditOwnerAgentToken,
  patchAgentProfile,
} from "@/lib/owner-agent-tokens";
import { verifyAgentTokenStepUpBinding } from "@/lib/agent-token-stepup";
import { clientIp, jsonError, jsonOk } from "@/lib/http";
import { assertSameOrigin } from "@/lib/origin";
import { consumePasskeyAssertion } from "@/lib/passkey-step-up";
import { checkRateLimit } from "@/lib/rate-limit";
import { isValidUuid } from "@/lib/read/ids";
import { requireRequest } from "@/lib/require-request";
import { getServiceClient } from "@/lib/supabase/server";
import { patchAgentProfileSchema } from "@/lib/validation";

type RouteContext = { params: Promise<{ id: string }> };

const OWNER_TOKEN_RATE_LIMIT = 20;
const OWNER_TOKEN_RATE_WINDOW_MS = 60_000;

/**
 * PATCH /api/owner/agents/:id
 * - name / area：登录 + 同源 + 限流 + 审计（无需通行密钥）
 * - bot_id / archived：另需通行密钥 step-up
 * - slug 创建后只读（schema 不含 slug）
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

  if (
    body &&
    typeof body === "object" &&
    !Array.isArray(body) &&
    "slug" in body
  ) {
    return jsonError(400, "slug is read-only");
  }

  const parsed = patchAgentProfileSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(400, "invalid body", {
      details: parsed.error.flatten(),
    });
  }

  const supabase = getServiceClient();
  const gated =
    parsed.data.bot_id !== undefined || parsed.data.archived !== undefined;

  let credentialId: string | undefined;
  if (gated) {
    const action =
      parsed.data.archived === true
        ? ("archive_agent" as const)
        : parsed.data.archived === false
          ? ("unarchive_agent" as const)
          : ("update_agent_bot_id" as const);

    const bindingOk = await verifyAgentTokenStepUpBinding(
      parsed.data.binding!,
      {
        challengeId: parsed.data.challenge_id!,
        action,
        agentId,
        botId:
          action === "update_agent_bot_id"
            ? (parsed.data.bot_id ?? null)
            : undefined,
      },
    );
    if (!bindingOk) {
      return jsonError(400, "invalid binding");
    }

    const passkey = await consumePasskeyAssertion({
      supabase,
      challengeId: parsed.data.challenge_id!,
      purpose: "owner_step_up",
      assertion: parsed.data.assertion!,
    });
    if (!passkey.ok) {
      return jsonError(passkey.status, passkey.error);
    }
    credentialId = passkey.credentialId;
  }

  const updated = await patchAgentProfile(supabase, {
    agentId,
    name: parsed.data.name,
    area: parsed.data.area,
    bot_id: parsed.data.bot_id,
    archived: parsed.data.archived,
  });
  if (!updated.ok) {
    return jsonError(
      updated.status,
      updated.error,
      updated.details ? { details: updated.details } : undefined,
    );
  }

  for (const action of updated.auditActions) {
    auditOwnerAgentToken({
      action,
      agent_slug: updated.agent.slug,
      credential_id: credentialId,
    });
  }

  return jsonOk(
    { agent: updated.agent },
    { headers: { "Cache-Control": "no-store" } },
  );
}
