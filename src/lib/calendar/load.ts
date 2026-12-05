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

function overlapsRange(
  row: Pick<CalendarEventRow, "starts_at" | "ends_at">,
  rangeStartIso: string,
  rangeEndIso: string,
): boolean {
  const start = row.starts_at;
  if (start >= rangeEndIso) return false;
  if (row.ends_at == null) {
    return start >= rangeStartIso;
  }
  return row.ends_at > rangeStartIso;
}

/**
 * Load alive calendar events overlapping [rangeStart, rangeEnd).
 * Cap ~300. Decrypts title/notes for the owner session.
 * Lookback 366d before rangeStart so long spans that started earlier are included.
 */
export async function loadCalendarEventsInRange(
  rangeStartIso: string,
  rangeEndIso: string,
  limit = CALENDAR_READ_CAP,
): Promise<CalendarEventPublic[]> {
  await ensureSession();
  const supabase = getServiceClient();
  const capped = Math.min(Math.max(1, limit), CALENDAR_READ_CAP);

  const lookback = new Date(
    new Date(rangeStartIso).getTime() - 366 * 24 * 60 * 60 * 1000,
  ).toISOString();

  const { data, error } = await supabase
    .from("calendar_events")
    .select(CALENDAR_EVENT_COLUMNS)
    .is("deleted_at", null)
    .gte("starts_at", lookback)
    .lt("starts_at", rangeEndIso)
    .order("starts_at", { ascending: true })
    .limit(capped);

  if (error) {
    throw new DataReadError("failed to load calendar events", {
      cause: error,
      table: "calendar_events",
    });
  }

  const rows = ((data ?? []) as CalendarEventRow[]).filter((row) =>
    overlapsRange(row, rangeStartIso, rangeEndIso),
  );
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
