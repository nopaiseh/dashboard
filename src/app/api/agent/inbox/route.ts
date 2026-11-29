import { resolveAgentFromRequest } from "@/lib/agent-service";
import { annotateInvalidated } from "@/lib/content-hash";
import { decryptItemsSensitiveFields } from "@/lib/crypto/fields";
import { jsonError, jsonOkNoStore } from "@/lib/http";
import { itemHasFinalDecision } from "@/lib/items-logic";
import { getServiceClient } from "@/lib/supabase/server";
import {
  DECISION_STATUSES,
  type ItemEventRow,
  type ItemRow,
  type ItemStatus,
} from "@/lib/types";
import { inboxQuerySchema } from "@/lib/validation";
import { requireRequest } from "@/lib/require-request";

/** Explicit column projection — never expose owner's WebAuthn credential_id to agents. */
const AGENT_INBOX_EVENT_COLUMNS =
  "id, item_id, actor_type, agent_id, action, option_key, reply_text, verified_at, content_hash, created_at";

const DEFAULT_INBOX_LIMIT = 200;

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
  const afterIdRaw = url.searchParams.get("after_id") ?? undefined;
  const limitRaw = url.searchParams.get("limit") ?? undefined;
  const parsed = inboxQuerySchema.safeParse({
    since: sinceRaw,
    after_id: afterIdRaw,
    limit: limitRaw,
  });
  if (!parsed.success) {
    return jsonError(400, "invalid query");
  }

  const since = parsed.data.since ?? null;
  const afterId = parsed.data.after_id ?? null;
  const limit = parsed.data.limit ?? DEFAULT_INBOX_LIMIT;

  // Ascending order (updated_at ASC, id ASC) with keyset pagination so agents
  // advancing their cursor never skip older decisions when > limit rows exist.
  let query = supabase
    .from("items")
    .select("*")
    .eq("agent_id", auth.agent.agentId)
    .in("status", [...DECISION_STATUSES])
    .order("updated_at", { ascending: true })
    .order("id", { ascending: true })
    .limit(limit + 1);

  if (since && afterId) {
    query = query.or(
      `updated_at.gt.${since},and(updated_at.eq.${since},id.gt.${afterId})`,
    );
  } else if (since) {
    query = query.gte("updated_at", since);
  }

  const { data: items, error } = await query;
  if (error) {
    return jsonError(500, "failed to load inbox");
  }

  const rawRows = (items ?? []) as ItemRow[];
  const hasMore = rawRows.length > limit;
  const pageRows = hasMore ? rawRows.slice(0, limit) : rawRows;

  const decided = decryptItemsSensitiveFields(pageRows).filter((item) =>
    itemHasFinalDecision(item.status as ItemStatus),
  );

  const lastRow = pageRows[pageRows.length - 1];
  const nextCursor =
    hasMore && lastRow
      ? { since: lastRow.updated_at, after_id: lastRow.id }
      : null;

  if (decided.length === 0) {
    return jsonOkNoStore({
      since,
      items: [],
      has_more: hasMore,
      next_cursor: nextCursor,
    });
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

  return jsonOkNoStore({
    since,
    items: results,
    has_more: hasMore,
    next_cursor: nextCursor,
  });
}
