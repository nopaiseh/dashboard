import { NextResponse, type NextRequest } from "next/server";
import { isPublicStaticAsset } from "@/lib/public-assets";
import {
  STATIC_SECURITY_HEADERS,
  buildCspHeader,
  generateCspNonce,
} from "@/lib/security-headers";
import {
  SESSION_COOKIE_NAME,
  isSessionActivityRequest,
  sessionCookieOptions,
  sessionTtlSeconds,
  touchSessionToken,
  verifySessionToken,
} from "@/lib/session";
import { isSessionSecretConfigured } from "@/lib/env";

function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    ...sessionCookieOptions(0),
    maxAge: 0,
  });
}

const PUBLIC_PATHS = new Set([
  "/login",
  "/robots.txt",
  "/favicon.ico",
]);

/**
 * 校验可走，但不由 proxy 滑动续期：
 * - 健康检查等后台探测
 * - `/api/auth/session`：GET 只读 expiresAt；POST 在路由内显式续期
 */
const NON_ACTIVITY_PATHS = new Set([
  "/health",
  "/healthz",
  "/api/health",
  "/api/healthz",
  "/api/auth/session",
]);

/** 已移除路径：一律 404（勿重定向到 /login）。 */
const REMOVED_PATHS = new Set(["/setup", "/setup/confirm"]);

const PUBLIC_API_PREFIXES = [
  "/api/auth/options",
  "/api/auth/verify",
  // 尾斜杠：避免 /api/auth/registerX 被 startsWith 误放行
  "/api/auth/register/",
  "/api/agent/",
];

function isRemovedPath(pathname: string): boolean {
  if (REMOVED_PATHS.has(pathname)) {
    return true;
  }
  if (
    pathname === "/api/auth/setup" ||
    pathname.startsWith("/api/auth/setup/")
  ) {
    return true;
  }
  // One-time admin migrate-goals UI removed; keep unauthenticated → 404.
  return (
    pathname === "/admin" ||
    pathname.startsWith("/admin/") ||
    pathname === "/api/admin" ||
    pathname.startsWith("/api/admin/")
  );
}

function isPublic(pathname: string): boolean {
  if (PUBLIC_PATHS.has(pathname)) {
    return true;
  }
  if (isPublicStaticAsset(pathname)) {
    return true;
  }
  return PUBLIC_API_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(prefix),
  );
}

function withSecurity(
  request: NextRequest,
  res: NextResponse,
  nonce: string,
): NextResponse {
  for (const [k, v] of Object.entries(STATIC_SECURITY_HEADERS)) {
    res.headers.set(k, v);
  }
  const csp = buildCspHeader(nonce);
  res.headers.set("Content-Security-Policy", csp);
  void request;
  return res;
}

function nextWithNonce(request: NextRequest, nonce: string): NextResponse {
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", buildCspHeader(nonce));
  return NextResponse.next({
    request: { headers: requestHeaders },
  });
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const nonce = generateCspNonce();

  if (pathname.startsWith("/_next/static") || pathname.startsWith("/_next/image")) {
    return withSecurity(request, nextWithNonce(request, nonce), nonce);
  }

  if (isPublicStaticAsset(pathname)) {
    return withSecurity(request, nextWithNonce(request, nonce), nonce);
  }

  if (isRemovedPath(pathname)) {
    return withSecurity(
      request,
      new NextResponse(null, {
        status: 404,
        headers: { "Cache-Control": "no-store" },
      }),
      nonce,
    );
  }

  if (isPublic(pathname)) {
    return withSecurity(request, nextWithNonce(request, nonce), nonce);
  }

  // 缺 SESSION_SECRET 或长度不足一律拒绝
  if (!isSessionSecretConfigured()) {
    if (pathname.startsWith("/api/")) {
      return withSecurity(
        request,
        NextResponse.json({ error: "unauthorized" }, { status: 401 }),
        nonce,
      );
    }
    return withSecurity(
      request,
      NextResponse.redirect(new URL("/login", request.url)),
      nonce,
    );
  }

  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  let authed = false;
  if (token) {
    try {
      authed = (await verifySessionToken(token)) !== null;
    } catch {
      authed = false;
    }
  }

  if (!authed) {
    const unauthorized = pathname.startsWith("/api/")
      ? NextResponse.json({ error: "unauthorized" }, { status: 401 })
      : NextResponse.redirect(new URL("/login", request.url));
    // 过期/无效会话：清掉 cookie，避免浏览器一直带着死 token
    if (token) {
      clearSessionCookie(unauthorized);
    }
    return withSecurity(request, unauthorized, nonce);
  }

  const response = withSecurity(request, nextWithNonce(request, nonce), nonce);

  // 滑动续期仅在「用户活动」请求写 cookie（预取/静态/健康检查不延长闲置窗口）。
  // 页面内 jar.set 会被 Next 拒绝，故续期只在 proxy 完成。
  const mayRenew =
    Boolean(token) &&
    isSessionActivityRequest(request.headers) &&
    !NON_ACTIVITY_PATHS.has(pathname);
  if (mayRenew && token) {
    try {
      const refreshed = await touchSessionToken(token);
      if (refreshed) {
        const session = await verifySessionToken(refreshed);
        if (session) {
          response.cookies.set(
            SESSION_COOKIE_NAME,
            refreshed,
            sessionCookieOptions(sessionTtlSeconds(session.iat)),
          );
        }
      }
    } catch {
      // 续期失败不影响放行；下次请求再试
    }
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image).*)"],
};
