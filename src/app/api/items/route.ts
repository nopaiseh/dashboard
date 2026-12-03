import { requireSession } from "@/lib/auth-guard";
import { decryptItemsSensitiveFields } from "@/lib/crypto/fields";
import { jsonError, jsonOk } from "@/lib/http";
import { loadActiveAgentIds } from "@/lib/read";
import { getServiceClient } from "@/lib/supabase/server";
import type { ItemRow } from "@/lib/types";
import {
  itemsQuerySchema,
  kindValidationErrorMessage,
} from "@/lib/validation";
import { requireRequest } from "@/lib/require-request";

export async function GET(request: Request) {
  await requireRequest();
  const session = await requireSession();
  if (!session.ok) {
    return jsonError(session.status, session.error);
  }

  const url = new URL(request.url);
  const parsed = itemsQuerySchema.safeParse({
    kind: url.searchParams.get("kind") || undefined,
    agent: url.searchParams.get("agent") || undefined,
    status: url.searchParams.get("status") || undefined,
  });
  if (!parsed.success) {
    const kindError = kindValidationErrorMessage(parsed.error);
    return jsonError(400, kindError ?? "invalid query", {
      details: parsed.error.flatten(),
    });
  }
  const { kind, agent, status } = parsed.data;

  const activeAgentIds = await loadActiveAgentIds();
  if (activeAgentIds.length === 0) {
    return jsonOk({ items: [] });
  }

  // If a specific agent is requested, it must still be active.
  if (agent && !activeAgentIds.includes(agent)) {
    return jsonOk({ items: [] });
  }

  const supabase = getServiceClient();
  let query = supabase
    .from("items")
    .select("*")
    .in("agent_id", agent ? [agent] : activeAgentIds)
    .order("last_activity_at", { ascending: false });

  if (kind) query = query.eq("kind", kind);
  if (status) query = query.eq("status", status);

  const { data, error } = await query;
  if (error) {
    return jsonError(500, "failed to load items");
  }

  return jsonOk({
    items: decryptItemsSensitiveFields((data ?? []) as ItemRow[]),
  });
}
