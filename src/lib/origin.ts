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

/**
 * 只读 GET 的同域校验：允许带同域 Origin，或（Firefox 等）无 Origin 但
 * `Sec-Fetch-Site: same-origin`。跨域 / `Origin: null` / 无 Origin 且无同域
 * Sec-Fetch-Site 一律拒绝。
 */
export function assertSameOriginGet(
  request: Request,
): { ok: true } | { ok: false; error: string } {
  const origin = request.headers.get("origin");
  if (origin !== null) {
    return assertSameOrigin(request);
  }
  const secFetchSite = request.headers.get("sec-fetch-site");
  if (secFetchSite === "same-origin") {
    return { ok: true };
  }
  return { ok: false, error: "invalid origin" };
}
