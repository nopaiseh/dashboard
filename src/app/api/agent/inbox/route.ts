import { resolveAgentFromRequest } from "@/lib/agent-service";
import { annotateInvalidated } from "@/lib/content-hash";
import { decryptItemsSensitiveFields } from "@/lib/crypto/fields";
import { jsonError, jsonOkNoStore } from "@/lib/http";
import { itemHasFinalDecision } from "@/lib/items-logic";
import { getServiceClient } from "@/lib/supabase/server";
import type { ItemEventRow, ItemRow, ItemStatus } from "@/lib/types";
import { inboxQuerySchema } from "@/lib/validation";
import { requireRequest } from "@/lib/require-request";

/** Explicit column projection — never expose owner's WebAuthn credential_id to agents. */
const AGENT_INBOX_EVENT_COLUMNS =
  "id, item_id, actor_type, agent_id, action, option_key, reply_text, verified_at, content_hash, created_at";

const INBOX_ITEMS_LIMIT = 200;

export async function GET(request: Request) {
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

  const url = new URL(request.url);
  const sinceRaw = url.searchParams.get("since") ?? undefined;
  const parsed = inboxQuerySchema.safeParse({ since: sinceRaw });
  if (!parsed.success) {
    return jsonError(400, "invalid query");
  }

  const since = parsed.data.since ?? null;

  let query = supabase
    .from("items")
    .select("*")
    .eq("agent_id", auth.agent.agentId)
    .neq("status", "open")
    .order("updated_at", { ascending: false })
    .limit(INBOX_ITEMS_LIMIT);

  if (since) {
    query = query.gte("updated_at", since);
  }

  const { data: items, error } = await query;
  if (error) {
    return jsonError(500, "failed to load inbox");
  }

  const decided = decryptItemsSensitiveFields((items ?? []) as ItemRow[]).filter(
    (item) => itemHasFinalDecision(item.status as ItemStatus),
  );

  if (decided.length === 0) {
    return jsonOkNoStore({ since, items: [] });
  }

  const itemIds = decided.map((item) => item.id);
  const { data: allEvents, error: eventsError } = await supabase
    .from("item_events")
    .select(AGENT_INBOX_EVENT_COLUMNS)
    .in("item_id", itemIds)
    .in("action", ["approve", "reject", "reply", "withdraw"])
    .order("created_at", { ascending: true });

  if (eventsError) {
    return jsonError(500, "failed to load inbox decisions");
  }

  const eventsByItem = new Map<string, ItemEventRow[]>();
  for (const ev of (allEvents ?? []) as ItemEventRow[]) {
    const bucket = eventsByItem.get(ev.item_id) ?? [];
    bucket.push(ev);
    eventsByItem.set(ev.item_id, bucket);
  }

  const results = decided.map((item) => {
    const events = eventsByItem.get(item.id) ?? [];
    return {
      item,
      decisions: events.map((event) =>
        annotateInvalidated(event, item.content_hash),
      ),
    };
  });

  return jsonOkNoStore({ since, items: results });
}
