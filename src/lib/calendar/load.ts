import "server-only";

import { requireSession } from "@/lib/auth-guard";
import { DataReadError, SessionRequiredError } from "@/lib/read/errors";
import { getServiceClient } from "@/lib/supabase/server";
import { decryptCalendarEvent } from "./crypto";
import {
  CALENDAR_EVENT_COLUMNS,
  CALENDAR_READ_CAP,
  type CalendarEventPublic,
  type CalendarEventRow,
} from "./types";

async function ensureSession(): Promise<void> {
  const session = await requireSession();
  if (!session.ok) {
    throw new SessionRequiredError(session.error);
  }
}

/**
 * Pure overlap predicate for [rangeStart, rangeEnd):
 * starts_at < rangeEnd AND (ends_at > rangeStart OR (ends_at IS NULL AND starts_at >= rangeStart))
 */
export function eventOverlapsRange(
  row: Pick<CalendarEventRow, "starts_at" | "ends_at">,
  rangeStartIso: string,
  rangeEndIso: string,
): boolean {
  if (!(row.starts_at < rangeEndIso)) return false;
  if (row.ends_at == null) {
    return row.starts_at >= rangeStartIso;
  }
  return row.ends_at > rangeStartIso;
}

/**
 * PostgREST `or` filter for the ends_at / null-starts half of overlap
 * (pair with `.lt("starts_at", rangeEndIso)`).
 */
export function calendarOverlapOrFilter(rangeStartIso: string): string {
  return `ends_at.gt."${rangeStartIso}",and(ends_at.is.null,starts_at.gte."${rangeStartIso}")`;
}

/**
 * Load alive calendar events overlapping [rangeStart, rangeEnd).
 * Overlap is evaluated in the DB query (not post-filtered), ordered by
 * starts_at, capped at ~300.
 */
export async function loadCalendarEventsInRange(
  rangeStartIso: string,
  rangeEndIso: string,
  limit = CALENDAR_READ_CAP,
): Promise<CalendarEventPublic[]> {
  await ensureSession();
  const supabase = getServiceClient();
  const capped = Math.min(Math.max(1, limit), CALENDAR_READ_CAP);

  const { data, error } = await supabase
    .from("calendar_events")
    .select(CALENDAR_EVENT_COLUMNS)
    .is("deleted_at", null)
    .lt("starts_at", rangeEndIso)
    .or(calendarOverlapOrFilter(rangeStartIso))
    .order("starts_at", { ascending: true })
    .limit(capped);

  if (error) {
    throw new DataReadError("failed to load calendar events", {
      cause: error,
      table: "calendar_events",
    });
  }

  const rows = (data ?? []) as CalendarEventRow[];
  const events = rows.map(decryptCalendarEvent);

  const agentIds = [
    ...new Set(
      events
        .map((e) => e.agent_id)
        .filter((id): id is string => typeof id === "string" && id.length > 0),
    ),
  ];
  if (agentIds.length === 0) return events;

  const { data: agents, error: agentsError } = await supabase
    .from("agents")
    .select("id, name, slug")
    .in("id", agentIds);
  if (agentsError) {
    throw new DataReadError("failed to load calendar event agents", {
      cause: agentsError,
      table: "agents",
    });
  }
  const byId = new Map(
    ((agents ?? []) as Array<{ id: string; name: string; slug: string }>).map(
      (a) => [a.id, a],
    ),
  );
  return events.map((e) => {
    if (!e.agent_id) return e;
    const a = byId.get(e.agent_id);
    return {
      ...e,
      agent_name: a?.name ?? null,
      agent_slug: a?.slug ?? null,
    };
  });
}
