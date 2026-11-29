import { getWebAuthnOrigins } from "@/lib/env";

/** Cookie 认证的写操作必须带匹配的 Origin（允许列表内任一）。 */
export function assertSameOrigin(
  request: Request,
): { ok: true } | { ok: false; error: string } {
  const allowed = getWebAuthnOrigins();
  const origin = request.headers.get("origin");
  if (!origin || !allowed.includes(origin)) {
    return { ok: false, error: "invalid origin" };
  }
  return { ok: true };
}
