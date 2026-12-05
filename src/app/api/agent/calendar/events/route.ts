import { resolveAgentFromRequest } from "@/lib/agent-service";
import {
  decryptCalendarEvent,
  encryptCalendarNotes,
  encryptCalendarTitle,
} from "@/lib/calendar/crypto";
import type { CalendarEventRow } from "@/lib/calendar/types";
import { calendarWriteErrorResponse } from "@/lib/calendar/write-errors";
import { containsSingaporeNricOrFin } from "@/lib/dashboard/nric-guard";
import { jsonError, jsonOkNoStore } from "@/lib/http";
import { requireRequest } from "@/lib/require-request";
import { getServiceClient } from "@/lib/supabase/server";
import { createCalendarEventSchema } from "@/lib/validation";
import { randomUUID } from "node:crypto";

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

  if (containsSingaporeNricOrFin(body)) {
    return jsonError(400, "invalid body");
  }

  const parsed = createCalendarEventSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(400, "invalid body", {
      details: parsed.error.flatten(),
    });
  }

  const id = randomUUID();
  const title = encryptCalendarTitle(id, parsed.data.title);
  const notes = encryptCalendarNotes(id, parsed.data.notes ?? "");
  const category =
    parsed.data.category === undefined ? null : parsed.data.category;

  const { data, error } = await supabase
    .from("calendar_events")
    .insert({
      id,
      title,
      notes,
      starts_at: parsed.data.starts_at,
      ends_at: parsed.data.ends_at ?? null,
      all_day: parsed.data.all_day ?? false,
      agent_id: auth.agent.agentId,
      actor_type: "agent",
      category,
    })
    .select("*")
    .maybeSingle();

  if (error) {
    return calendarWriteErrorResponse(error, "failed to create event");
  }
  if (!data) {
    return jsonError(500, "failed to create event");
  }

  return jsonOkNoStore(
    { event: decryptCalendarEvent(data as CalendarEventRow) },
    { status: 201 },
  );
}
