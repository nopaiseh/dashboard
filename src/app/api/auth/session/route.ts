import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { jsonError, jsonOkNoStore } from "@/lib/http";
import { assertSameOrigin, assertSameOriginGet } from "@/lib/origin";
import { requireRequest } from "@/lib/require-request";
import {
  SESSION_COOKIE_NAME,
  sessionCookieOptions,
  sessionExpiresAtMs,
  sessionTtlSeconds,
  touchSessionToken,
  verifySessionToken,
} from "@/lib/session";
import { isSessionSecretConfigured } from "@/lib/env";

const GET_NO_STORE = { "Cache-Control": "no-store" } as const;

function jsonGetError(status: number, error: string): NextResponse {
  return NextResponse.json({ error }, { status, headers: GET_NO_STORE });
}

async function readSessionToken(): Promise<string | null> {
  if (!isSessionSecretConfigured()) {
    return null;
  }
  const jar = await cookies();
  return jar.get(SESSION_COOKIE_NAME)?.value ?? null;
}

/**
 * GET /api/auth/session — 只读闲置截止时间，不续期。
 * 需登录 + 同域（同域 Origin，或无 Origin 且 Sec-Fetch-Site: same-origin）；
 * 响应仅 `{ expiresAt }`（ms epoch）；一律 Cache-Control: no-store。
 */
export async function GET(request: Request) {
  await requireRequest();
  const origin = assertSameOriginGet(request);
  if (!origin.ok) {
    return jsonGetError(403, origin.error);
  }

  const token = await readSessionToken();
  if (!token) {
    return jsonGetError(401, "unauthorized");
  }
  const session = await verifySessionToken(token);
  if (!session) {
    return jsonGetError(401, "unauthorized");
  }

  return jsonOkNoStore({ expiresAt: sessionExpiresAtMs(session) });
}

/**
 * POST /api/auth/session — 计为用户活动并滑动续期，返回新的 expiresAt。
 * 需登录 + same-origin；响应仅 `{ expiresAt }`，无会话内容或标识。
 */
export async function POST(request: Request) {
  await requireRequest();
  const origin = assertSameOrigin(request);
  if (!origin.ok) {
    return jsonError(403, origin.error);
  }

  const token = await readSessionToken();
  if (!token) {
    return jsonError(401, "unauthorized");
  }

  const refreshed = await touchSessionToken(token);
  if (!refreshed) {
    return jsonError(401, "unauthorized");
  }

  const session = await verifySessionToken(refreshed);
  if (!session) {
    return jsonError(401, "unauthorized");
  }

  const response = NextResponse.json(
    { expiresAt: sessionExpiresAtMs(session) },
    {
      headers: { "Cache-Control": "no-store" },
    },
  );
  response.cookies.set(
    SESSION_COOKIE_NAME,
    refreshed,
    sessionCookieOptions(sessionTtlSeconds(session.iat)),
  );
  return response;
}
