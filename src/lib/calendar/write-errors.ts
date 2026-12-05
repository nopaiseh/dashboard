import { jsonError } from "@/lib/http";
import {
  AGENT_ARCHIVED_MESSAGE,
  isPgArchived,
  isPgCheckViolation,
  isPgNotFound,
  type RpcLikeError,
} from "@/lib/pg-errors";
import type { NextResponse } from "next/server";

/** Map calendar INSERT/UPDATE DB errors to HTTP responses. */
export function calendarWriteErrorResponse(
  error: RpcLikeError | null | undefined,
  fallbackMessage: string,
): NextResponse {
  if (isPgCheckViolation(error)) {
    return jsonError(400, "invalid body");
  }
  if (isPgArchived(error)) {
    return jsonError(409, AGENT_ARCHIVED_MESSAGE);
  }
  if (isPgNotFound(error)) {
    return jsonError(404, "agent not found");
  }
  console.error(fallbackMessage, {
    code: error?.code ?? "unknown",
  });
  return jsonError(500, fallbackMessage);
}
