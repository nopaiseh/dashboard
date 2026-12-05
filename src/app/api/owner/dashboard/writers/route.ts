import { requireSession } from "@/lib/auth-guard";
import { normalizeDashboardCategory } from "@/lib/dashboard/category";
import { listDashboardWriters } from "@/lib/dashboard/writers";
import { jsonError, jsonOk } from "@/lib/http";
import { assertSameOriginGet } from "@/lib/origin";
import { requireRequest } from "@/lib/require-request";
import { getServiceClient } from "@/lib/supabase/server";

/**
 * GET /api/owner/dashboard/writers?category=
 * List writer assignments (optionally filtered). Session required (no step-up).
 * Mutations use PUT /api/owner/agents/:id/dashboard-access instead.
 */
export async function GET(request: Request) {
  await requireRequest();
  const origin = assertSameOriginGet(request);
  if (!origin.ok) {
    return jsonError(403, origin.error);
  }

  const session = await requireSession();
  if (!session.ok) {
    return jsonError(session.status, session.error);
  }

  const url = new URL(request.url);
  const rawCategory = url.searchParams.get("category");
  const category =
    rawCategory !== null && rawCategory.length > 0
      ? normalizeDashboardCategory(rawCategory)
      : undefined;

  const supabase = getServiceClient();
  try {
    const writers = await listDashboardWriters(
      supabase,
      category ? { category } : undefined,
    );
    return jsonOk(
      { writers },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return jsonError(500, "failed to load writers");
  }
}
