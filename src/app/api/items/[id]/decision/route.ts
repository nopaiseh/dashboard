import { requireSession } from "@/lib/auth-guard";
import { decryptItemSensitiveFields } from "@/lib/crypto/fields";
import { jsonError, jsonOkNoStore } from "@/lib/http";
import {
  assertDecisionAllowed,
  decisionToStatus,
} from "@/lib/items-logic";
import { assertSameOrigin } from "@/lib/origin";
import { consumePasskeyAssertion } from "@/lib/passkey-step-up";
import { getServiceClient } from "@/lib/supabase/server";
import type { ItemRow } from "@/lib/types";
import { decisionSchema } from "@/lib/validation";
import { requireRequest } from "@/lib/require-request";

type RouteContext = { params: Promise<{ id: string }> };

function stripCredentialId(event: unknown): unknown {
  if (!event || typeof event !== "object" || Array.isArray(event)) {
    return event;
  }
  const rest = { ...(event as Record<string, unknown>) };
  delete rest.credential_id;
  return rest;
}

export async function POST(request: Request, context: RouteContext) {
  await requireRequest();
  const origin = assertSameOrigin(request);
  if (!origin.ok) {
    return jsonError(403, origin.error);
  }

  const session = await requireSession();
  if (!session.ok) {
    return jsonError(session.status, session.error);
  }

  const { id } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(400, "invalid json");
  }

  const parsed = decisionSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(400, "invalid body", { details: parsed.error.flatten() });
  }

  const supabase = getServiceClient();

  const stepUp = await consumePasskeyAssertion({
    supabase,
    challengeId: parsed.data.challenge_id,
    purpose: "step_up",
    itemId: id,
    assertion: parsed.data.assertion,
  });
  if (!stepUp.ok) {
    return jsonError(stepUp.status, stepUp.error);
  }
  const credentialId = stepUp.credentialId;
  const verifiedAt = new Date().toISOString();

  // Inner-join active agents so archived agents' items 404 like GET /items/:id.
  const { data: item, error: itemError } = await supabase
    .from("items")
    .select("*, agents!inner(archived_at)")
    .eq("id", id)
    .is("agents.archived_at", null)
    .maybeSingle();

  if (itemError || !item) {
    return jsonError(404, "item not found");
  }

  const { agents: _agentsJoin, ...itemRow } = item as ItemRow & {
    agents?: unknown;
  };
  void _agentsJoin;

  const typed = decryptItemSensitiveFields(itemRow as ItemRow);
  if (typed.decrypt_failed) {
    return jsonError(422, "item fields could not be decrypted");
  }
  const allowed = assertDecisionAllowed(
    typed.kind,
    parsed.data.action,
    typed.status,
    parsed.data.option_key,
    typed.options ?? [],
    parsed.data.content_hash,
    typed.content_hash,
  );
  if (!allowed.ok) {
    return jsonError(409, allowed.error);
  }

  const nextStatus = decisionToStatus(parsed.data.action);
  const { data, error } = await supabase.rpc("apply_item_decision", {
    p_item_id: id,
    p_action: parsed.data.action,
    p_expected_content_hash: parsed.data.content_hash,
    p_option_key: parsed.data.option_key ?? null,
    p_reply_text: parsed.data.reply_text ?? null,
    p_credential_id: credentialId,
    p_verified_at: verifiedAt,
    p_next_status: nextStatus,
  });

  if (error || !data) {
    const code = (error as { code?: string } | null)?.code;
    console.error("apply_item_decision failed", {
      itemId: id,
      code: code ?? "unknown",
    });
    if (code === "XJ409") {
      return jsonError(409, "decision failed");
    }
    if (code === "XJ404") {
      return jsonError(404, "item not found");
    }
    return jsonError(code ? 500 : 409, "decision failed");
  }

  const payload = data as { item?: ItemRow; event?: unknown };
  const safeEvent =
    "event" in payload ? stripCredentialId(payload.event) : undefined;
  if (payload.item) {
    return jsonOkNoStore({
      ...payload,
      ...(safeEvent !== undefined ? { event: safeEvent } : {}),
      item: decryptItemSensitiveFields(payload.item),
    });
  }
  return jsonOkNoStore(
    safeEvent !== undefined ? { ...payload, event: safeEvent } : data,
  );
}
