import {
  decryptCalendarEvent,
  encryptCalendarNotes,
  encryptCalendarTitle,
} from "@/lib/calendar/crypto";
import type { CalendarEventRow } from "@/lib/calendar/types";
import { requireSession } from "@/lib/auth-guard";
import { containsSingaporeNricOrFin } from "@/lib/dashboard/nric-guard";
import { clientIp, jsonError, jsonOkNoStore } from "@/lib/http";
import { assertSameOrigin } from "@/lib/origin";
import { checkRateLimit } from "@/lib/rate-limit";
import { requireRequest } from "@/lib/require-request";
import { getServiceClient } from "@/lib/supabase/server";
import { createCalendarEventSchema } from "@/lib/validation";
import { randomUUID } from "node:crypto";

const OWNER_CAL_RATE = 60;
const OWNER_CAL_WINDOW_MS = 60_000;

function normalizeCategory(
  raw: string | null | undefined,
): string | null {
  if (raw == null) return null;
  const v = raw.trim().toLowerCase();
  return v.length === 0 ? null : v.slice(0, 64);
}

/** POST /api/owner/calendar/events — session only, no passkey step-up. */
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
    `owner-cal:${clientIp(request)}`,
    OWNER_CAL_RATE,
    OWNER_CAL_WINDOW_MS,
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
  const category = normalizeCategory(parsed.data.category);
  const supabase = getServiceClient();

  const { data, error } = await supabase
    .from("calendar_events")
    .insert({
      id,
      title,
      notes,
      starts_at: parsed.data.starts_at,
      ends_at: parsed.data.ends_at ?? null,
      all_day: parsed.data.all_day ?? false,
      agent_id: null,
      actor_type: "user",
      category,
    })
    .select("*")
    .maybeSingle();

  if (error || !data) {
    console.error("owner create calendar event failed", {
      code: (error as { code?: string } | null)?.code ?? "unknown",
    });
    return jsonError(500, "failed to create event");
  }

  return jsonOkNoStore(
    { event: decryptCalendarEvent(data as CalendarEventRow) },
    { status: 201 },
  );
}
