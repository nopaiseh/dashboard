import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { jsonError } from "@/lib/http";
import { assertSameOrigin } from "@/lib/origin";
import {
  SESSION_ABSOLUTE_MAX,
  SESSION_COOKIE_NAME,
  sessionCookieOptions,
  verifySessionToken,
} from "@/lib/session";
import { getServiceClient } from "@/lib/supabase/server";
import { requireRequest } from "@/lib/require-request";

export async function POST(request: Request) {
  await requireRequest();
  const origin = assertSameOrigin(request);
  if (!origin.ok) {
    return jsonError(403, origin.error);
  }

  // Record jti in revoked_sessions so a copied cookie cannot be reused or slid.
  try {
    const jar = await cookies();
    const token = jar.get(SESSION_COOKIE_NAME)?.value;
    if (token && process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
      const session = await verifySessionToken(token);
      if (session?.jti) {
        const expiresAt = new Date(
          session.iat * 1000 + SESSION_ABSOLUTE_MAX,
        ).toISOString();
        const supabase = getServiceClient();
        const { error: revokeError } = await supabase.rpc(
          "revoke_session_jti",
          {
            p_jti: session.jti,
            p_expires_at: expiresAt,
          },
        );
        if (revokeError) {
          console.error("[auth] failed to revoke session jti", {
            code: (revokeError as { code?: string }).code ?? "unknown",
          });
        }
      }
    }
  } catch (err) {
    // Always clear the cookie even if revocation storage is unavailable.
    console.error("[auth] unexpected error revoking session jti", {
      name: err instanceof Error ? err.name : "unknown",
    });
  }

  const response = NextResponse.json({ ok: true });
  response.headers.set("Cache-Control", "no-store");
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    ...sessionCookieOptions(0),
    maxAge: 0,
  });
  return response;
}
