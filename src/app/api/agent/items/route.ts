import { resolveAgentFromRequest } from "@/lib/agent-service";
import {
  decryptItemSensitiveFields,
  encryptItemSensitiveFields,
} from "@/lib/crypto/fields";
import { jsonError, jsonOkNoStore } from "@/lib/http";
import { buildNewItemFields } from "@/lib/items-logic";
import {
  AGENT_ARCHIVED_MESSAGE,
  isPgArchived,
  isPgNotFound,
} from "@/lib/pg-errors";
import { getServiceClient } from "@/lib/supabase/server";
import type { ItemRow } from "@/lib/types";
import {
  createItemSchema,
  kindValidationErrorMessage,
} from "@/lib/validation";
import { requireRequest } from "@/lib/require-request";

export async function POST(request: Request) {
  await requireRequest();
  const supabase = getServiceClient();
  const auth = await resolveAgentFromRequest(
    supabase,
    request.headers.get("authorization"),
  );
  if (!auth.ok) {
    return jsonError(auth.status, auth.error, {
      retryAfterSeconds: auth.retryAfterSeconds,
    });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(400, "invalid json");
  }

  const parsed = createItemSchema.safeParse(body);
  if (!parsed.success) {
    const kindError = kindValidationErrorMessage(parsed.error);
    return jsonError(400, kindError ?? "invalid body", {
      details: parsed.error.flatten(),
    });
  }

  const nowIso = new Date().toISOString();
  // Pre-generate id so AES-GCM AAD can bind items:{id}:{column}:vN before insert.
  const fields = buildNewItemFields(auth.agent.agentId, parsed.data, nowIso);
  const encrypted = encryptItemSensitiveFields(fields);

  const { data: item, error } = await supabase.rpc("create_agent_item_atomic", {
    p_id: encrypted.id,
    p_agent_id: encrypted.agent_id,
    p_kind: encrypted.kind,
    p_title: encrypted.title,
    p_body: encrypted.body,
    p_options: encrypted.options,
    p_source_url: encrypted.source_url,
    p_due_at: encrypted.due_at,
    p_project: encrypted.project,
    p_content_hash: encrypted.content_hash,
    p_last_activity_at: encrypted.last_activity_at,
  });

  if (error) {
    if (isPgArchived(error)) {
      return jsonError(409, AGENT_ARCHIVED_MESSAGE);
    }
    if (isPgNotFound(error)) {
      return jsonError(404, "agent not found");
    }
    console.error("create_agent_item_atomic failed", {
      code: (error as { code?: string } | null)?.code ?? "unknown",
    });
    return jsonError(500, "failed to create item");
  }
  if (!item) {
    return jsonError(500, "failed to create item");
  }

  return jsonOkNoStore(
    { item: decryptItemSensitiveFields(item as ItemRow) },
    { status: 201 },
  );
}
