import { randomBytes } from "node:crypto";
import { verifyAgentTokenStepUpBinding } from "@/lib/agent-token-stepup";
import { requireSession } from "@/lib/auth-guard";
import { hashAgentToken } from "@/lib/crypto";
import { clientIp, jsonError, jsonOkNoStore } from "@/lib/http";
import { assertSameOrigin } from "@/lib/origin";
import { consumePasskeyAssertion } from "@/lib/passkey-step-up";
import { checkRateLimit } from "@/lib/rate-limit";
import { getServiceClient } from "@/lib/supabase/server";
import { inviteSchema } from "@/lib/validation";
import { requireRequest } from "@/lib/require-request";

const INVITE_TTL_MS = 15 * 60 * 1000;
const INVITE_RATE_LIMIT = 10;
const INVITE_RATE_WINDOW_MS = 60_000;

/**
 * POST /api/auth/register/invite
 * 需已登录 + 现场 passkey（register_invite 挑战抢占 + binding 绑定）；签发短时效一次性登记令牌。
 */
export async function POST(request: Request) {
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
    `owner:register_invite:${clientIp(request)}`,
    INVITE_RATE_LIMIT,
    INVITE_RATE_WINDOW_MS,
  );
  if (!rate.allowed) {
    return jsonError(429, "rate limit exceeded", {
      retryAfterSeconds: rate.retryAfterSeconds,
    });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(400, "invalid json");
  }

  const parsed = inviteSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(400, "invalid body");
  }

  const bound = await verifyAgentTokenStepUpBinding(parsed.data.binding, {
    challengeId: parsed.data.challenge_id,
    action: "register_invite",
  });
  if (!bound) {
    return jsonError(400, "invalid step-up binding");
  }

  const supabase = getServiceClient();
  const stepUp = await consumePasskeyAssertion({
    supabase,
    challengeId: parsed.data.challenge_id,
    purpose: "register_invite",
    assertion: parsed.data.assertion,
  });
  if (!stepUp.ok) {
    return jsonError(stepUp.status, stepUp.error);
  }

  const rawToken = randomBytes(32).toString("base64url");
  const tokenHash = hashAgentToken(rawToken);
  const expiresAt = new Date(Date.now() + INVITE_TTL_MS).toISOString();

  const { error } = await supabase.rpc("set_registration_one_time_token", {
    p_token_hash: tokenHash,
    p_expires_at: expiresAt,
  });

  if (error) {
    return jsonError(500, "failed to create invite");
  }

  return jsonOkNoStore({
    token: rawToken,
    expires_at: expiresAt,
  });
}
