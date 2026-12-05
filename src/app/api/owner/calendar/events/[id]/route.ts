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
import { isValidUuid } from "@/lib/read/ids";
import { requireRequest } from "@/lib/require-request";
import { getServiceClient } from "@/lib/supabase/server";
import { patchCalendarEventSchema } from "@/lib/validation";

type RouteContext = { params: Promise<{ id: string }> };

const OWNER_CAL_RATE = 60;
const OWNER_CAL_WINDOW_MS = 60_000;

function normalizeCategory(
  raw: string | null | undefined,
): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw == null) return null;
  const v = raw.trim().toLowerCase();
  return v.length === 0 ? null : v.slice(0, 64);
}

async function guard(request: Request) {
  const origin = assertSameOrigin(request);
  if (!origin.ok) {
    return { ok: false as const, response: jsonError(403, origin.error) };
  }
  const session = await requireSession();
  if (!session.ok) {
    return {
      ok: false as const,
      response: jsonError(session.status, session.error),
    };
  }
  const rate = checkRateLimit(
    `owner-cal:${clientIp(request)}`,
    OWNER_CAL_RATE,
    OWNER_CAL_WINDOW_MS,
  );
  if (!rate.allowed) {
    return {
      ok: false as const,
      response: jsonError(429, "rate limit exceeded", {
        retryAfterSeconds: rate.retryAfterSeconds,
      }),
    };
  }
  return { ok: true as const };
}

/** PATCH — owner may edit any alive event (no passkey step-up). */
export async function PATCH(request: Request, context: RouteContext) {
  await requireRequest();
  const gated = await guard(request);
  if (!gated.ok) return gated.response;

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return jsonError(404, "event not found");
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

  const parsed = patchCalendarEventSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(400, "invalid body", {
      details: parsed.error.flatten(),
    });
  }

  const patch: Record<string, unknown> = {};
  if (parsed.data.title !== undefined) {
    patch.title = encryptCalendarTitle(id, parsed.data.title);
  }
  if (parsed.data.notes !== undefined) {
    patch.notes = encryptCalendarNotes(id, parsed.data.notes ?? "");
  }
  if (parsed.data.starts_at !== undefined) {
    patch.starts_at = parsed.data.starts_at;
  }
  if (parsed.data.ends_at !== undefined) {
    patch.ends_at = parsed.data.ends_at;
  }
  if (parsed.data.all_day !== undefined) {
    patch.all_day = parsed.data.all_day;
  }
  if (parsed.data.category !== undefined) {
    patch.category = normalizeCategory(parsed.data.category);
  }

  const supabase = getServiceClient();
  const { data, error } = await supabase
    .from("calendar_events")
    .update(patch)
    .eq("id", id)
    .is("deleted_at", null)
    .select("*")
    .maybeSingle();

  if (error) {
    console.error("owner patch calendar event failed", {
      code: (error as { code?: string } | null)?.code ?? "unknown",
    });
    return jsonError(500, "failed to update event");
  }
  if (!data) {
    return jsonError(404, "event not found");
  }

  return jsonOkNoStore({
    event: decryptCalendarEvent(data as CalendarEventRow),
  });
}

/** DELETE — soft-delete any event. */
export async function DELETE(request: Request, context: RouteContext) {
  await requireRequest();
  const gated = await guard(request);
  if (!gated.ok) return gated.response;

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return jsonError(404, "event not found");
  }

  const supabase = getServiceClient();
  const { data, error } = await supabase
    .from("calendar_events")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", id)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle();

  if (error) {
    console.error("owner delete calendar event failed", {
      code: (error as { code?: string } | null)?.code ?? "unknown",
    });
    return jsonError(500, "failed to delete event");
  }
  if (!data) {
    return jsonError(404, "event not found");
  }

  return jsonOkNoStore({ ok: true });
}
