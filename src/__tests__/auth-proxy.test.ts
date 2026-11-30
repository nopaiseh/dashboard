import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  SESSION_ABSOLUTE_MAX,
  SESSION_COOKIE_NAME,
  createSessionToken,
} from "@/lib/session";

const SECRET = "test-session-secret-at-least-32-chars!!";

describe("unauthenticated access / proxy hardening", () => {
  beforeAll(() => {
    process.env.SESSION_SECRET = SECRET;
  });

  afterAll(() => {
    delete process.env.SESSION_SECRET;
  });

  it("returns 401 for protected api without cookie", async () => {
    const { proxy } = await import("@/proxy");
    const nextRequest = {
      nextUrl: new URL("http://localhost/api/items"),
      cookies: { get: () => undefined },
      url: "http://localhost/api/items",
      headers: new Headers(),
    } as unknown as import("next/server").NextRequest;

    const res = await proxy(nextRequest);
    expect(res.status).toBe(401);
  });

  it("redirects pages to /login without cookie", async () => {
    const { proxy } = await import("@/proxy");
    const nextRequest = {
      nextUrl: new URL("http://localhost/"),
      cookies: { get: () => undefined },
      url: "http://localhost/",
      headers: new Headers(),
    } as unknown as import("next/server").NextRequest;

    const res = await proxy(nextRequest);
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("http://localhost/login");
  });

  it("returns 404 (not redirect) for removed /admin paths without session", async () => {
    const { proxy } = await import("@/proxy");
    const pageReq = {
      nextUrl: new URL("http://localhost/admin/migrate-goals"),
      cookies: { get: () => undefined },
      url: "http://localhost/admin/migrate-goals",
      headers: new Headers(),
    } as unknown as import("next/server").NextRequest;
    const pageRes = await proxy(pageReq);
    expect(pageRes.status).toBe(404);
    expect(pageRes.headers.get("Cache-Control")).toBe("no-store");

    const apiReq = {
      nextUrl: new URL("http://localhost/api/admin/migrate-goals"),
      cookies: { get: () => undefined },
      url: "http://localhost/api/admin/migrate-goals",
      headers: new Headers(),
    } as unknown as import("next/server").NextRequest;
    const apiRes = await proxy(apiReq);
    expect(apiRes.status).toBe(404);
    expect(apiRes.headers.get("Cache-Control")).toBe("no-store");
  });

  it("rejects when SESSION_SECRET is missing or too short", async () => {
    const token = await createSessionToken();
    delete process.env.SESSION_SECRET;
    const { proxy } = await import("@/proxy");
    const nextRequest = {
      nextUrl: new URL("http://localhost/api/dashboard"),
      cookies: {
        get: (name: string) =>
          name === SESSION_COOKIE_NAME ? { value: token } : undefined,
      },
      url: "http://localhost/api/dashboard",
      headers: new Headers(),
    } as unknown as import("next/server").NextRequest;

    expect((await proxy(nextRequest)).status).toBe(401);

    process.env.SESSION_SECRET = "too-short";
    expect((await proxy(nextRequest)).status).toBe(401);
    process.env.SESSION_SECRET = SECRET;
  });

  it("does not allow arbitrary extension paths", async () => {
    const { proxy } = await import("@/proxy");
    const nextRequest = {
      nextUrl: new URL("http://localhost/secret.json"),
      cookies: { get: () => undefined },
      url: "http://localhost/secret.json",
      headers: new Headers(),
    } as unknown as import("next/server").NextRequest;

    const res = await proxy(nextRequest);
    expect(res.status).toBe(307);
  });

  it("allows whitelisted public static assets", async () => {
    const { proxy } = await import("@/proxy");
    const nextRequest = {
      nextUrl: new URL("http://localhost/icon.png"),
      cookies: { get: () => undefined },
      url: "http://localhost/icon.png",
      headers: new Headers(),
    } as unknown as import("next/server").NextRequest;

    const res = await proxy(nextRequest);
    expect(res.status).toBe(200);
  });

  it("allows PWA / brand static paths without session", async () => {
    const { proxy } = await import("@/proxy");
    const allowed = [
      "/manifest.webmanifest",
      "/icon.png",
      "/apple-icon.png",
      "/brand/icon-192.png",
      "/brand/nopaiseh-full.svg",
      "/brand/nopaiseh-full-on-dark.svg",
    ];
    for (const pathname of allowed) {
      const nextRequest = {
        nextUrl: new URL(`http://localhost${pathname}`),
        cookies: { get: () => undefined },
        url: `http://localhost${pathname}`,
        headers: new Headers(),
      } as unknown as import("next/server").NextRequest;
      const res = await proxy(nextRequest);
      expect(res.status, pathname).toBe(200);
    }
  });

  it("still redirects protected pages and rejects non-file brand paths", async () => {
    const { proxy } = await import("@/proxy");
    const protectedPage = {
      nextUrl: new URL("http://localhost/pending"),
      cookies: { get: () => undefined },
      url: "http://localhost/pending",
      headers: new Headers(),
    } as unknown as import("next/server").NextRequest;
    const pageRes = await proxy(protectedPage);
    expect(pageRes.status).toBe(307);
    expect(pageRes.headers.get("location")).toBe("http://localhost/login");

    for (const pathname of [
      "/brand/secret",
      "/brand/",
      "/brand/nested/icon.png",
      "/brand/readme.txt",
    ]) {
      const nextRequest = {
        nextUrl: new URL(`http://localhost${pathname}`),
        cookies: { get: () => undefined },
        url: `http://localhost${pathname}`,
        headers: new Headers(),
      } as unknown as import("next/server").NextRequest;
      const res = await proxy(nextRequest);
      expect(res.status, pathname).toBe(307);
    }
  });

  it("allows /login and agent api without session", async () => {
    const { proxy } = await import("@/proxy");
    const loginReq = {
      nextUrl: new URL("http://localhost/login"),
      cookies: { get: () => undefined },
      url: "http://localhost/login",
      headers: new Headers(),
    } as unknown as import("next/server").NextRequest;
    expect((await proxy(loginReq)).status).toBe(200);

    const agentReq = {
      nextUrl: new URL("http://localhost/api/agent/items"),
      cookies: { get: () => undefined },
      url: "http://localhost/api/agent/items",
      headers: new Headers(),
    } as unknown as import("next/server").NextRequest;
    expect((await proxy(agentReq)).status).toBe(200);
  });

  it("returns 404 for removed first-time registration paths", async () => {
    const { proxy } = await import("@/proxy");
    const paths = [
      "/setup",
      "/setup/confirm",
      "/api/auth/setup/request",
      "/api/auth/setup/confirm",
    ];
    for (const pathname of paths) {
      const nextRequest = {
        nextUrl: new URL(`http://localhost${pathname}`),
        cookies: { get: () => undefined },
        url: `http://localhost${pathname}`,
        headers: new Headers(),
      } as unknown as import("next/server").NextRequest;
      const res = await proxy(nextRequest);
      expect(res.status, pathname).toBe(404);
    }
  });

  it("does not treat /setupX, /setup/foo or path-traversal variants as removed-or-public", async () => {
    const { proxy } = await import("@/proxy");
    const paths = [
      "/setupX",
      "/setup/x",
      "/setup/foo",
      "/setup/",
      "/setup/../todo",
      "/setup/%2e%2e/todo",
      "/./setup/secret",
    ];

    for (const pathname of paths) {
      const url = new URL(pathname, "http://localhost");
      expect(url.pathname).not.toBe("/setup");
      expect(url.pathname).not.toBe("/setup/confirm");
      const nextRequest = {
        nextUrl: url,
        cookies: { get: () => undefined },
        url: url.href,
        headers: new Headers(),
      } as unknown as import("next/server").NextRequest;
      const res = await proxy(nextRequest);
      expect(res.status, pathname).toBe(307);
      expect(res.headers.get("location"), pathname).toBe(
        "http://localhost/login",
      );
    }
  });

  it("does not treat /api/auth/setupX as removed setup API", async () => {
    const { proxy } = await import("@/proxy");
    const nextRequest = {
      nextUrl: new URL("http://localhost/api/auth/setupX"),
      cookies: { get: () => undefined },
      url: "http://localhost/api/auth/setupX",
      headers: new Headers(),
    } as unknown as import("next/server").NextRequest;
    const res = await proxy(nextRequest);
    expect(res.status).toBe(401);
  });

  it("does not treat /api/auth/registerX as public (trailing slash prefix)", async () => {
    const { proxy } = await import("@/proxy");
    const nextRequest = {
      nextUrl: new URL("http://localhost/api/auth/registerX"),
      cookies: { get: () => undefined },
      url: "http://localhost/api/auth/registerX",
      headers: new Headers(),
    } as unknown as import("next/server").NextRequest;
    const res = await proxy(nextRequest);
    expect(res.status).toBe(401);
  });

  it("allows /api/auth/register/options and login auth without session", async () => {
    const { proxy } = await import("@/proxy");
    const registerReq = {
      nextUrl: new URL("http://localhost/api/auth/register/options"),
      cookies: { get: () => undefined },
      url: "http://localhost/api/auth/register/options",
      headers: new Headers(),
    } as unknown as import("next/server").NextRequest;
    expect((await proxy(registerReq)).status).toBe(200);

    const optionsReq = {
      nextUrl: new URL("http://localhost/api/auth/options"),
      cookies: { get: () => undefined },
      url: "http://localhost/api/auth/options",
      headers: new Headers(),
    } as unknown as import("next/server").NextRequest;
    expect((await proxy(optionsReq)).status).toBe(200);

    const verifyReq = {
      nextUrl: new URL("http://localhost/api/auth/verify"),
      cookies: { get: () => undefined },
      url: "http://localhost/api/auth/verify",
      headers: new Headers(),
    } as unknown as import("next/server").NextRequest;
    expect((await proxy(verifyReq)).status).toBe(200);
  });

  it("allows authenticated session cookie and sets security headers", async () => {
    const token = await createSessionToken();
    const { proxy } = await import("@/proxy");
    const nextRequest = {
      nextUrl: new URL("http://localhost/api/dashboard"),
      cookies: {
        get: (name: string) =>
          name === SESSION_COOKIE_NAME ? { value: token } : undefined,
      },
      url: "http://localhost/api/dashboard",
      headers: new Headers(),
    } as unknown as import("next/server").NextRequest;

    const res = await proxy(nextRequest);
    expect(res.status).toBe(200);
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(res.headers.get("content-security-policy")).toContain(
      "frame-ancestors 'none'",
    );
    // 续期 cookie 由 proxy 写出
    const setCookie = res.headers.getSetCookie?.() ?? [];
    expect(
      setCookie.some((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`)) ||
        Boolean(res.headers.get("set-cookie")?.includes(SESSION_COOKIE_NAME)),
    ).toBe(true);
  });

  function hasSessionSetCookie(res: {
    headers: {
      getSetCookie?: () => string[];
      get: (name: string) => string | null;
    };
  }): boolean {
    const setCookie = res.headers.getSetCookie?.() ?? [];
    return (
      setCookie.some((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`)) ||
      Boolean(res.headers.get("set-cookie")?.includes(SESSION_COOKIE_NAME))
    );
  }

  it("renews session cookie on normal authenticated request", async () => {
    const token = await createSessionToken();
    const { proxy } = await import("@/proxy");
    const nextRequest = {
      nextUrl: new URL("http://localhost/pending"),
      cookies: {
        get: (name: string) =>
          name === SESSION_COOKIE_NAME ? { value: token } : undefined,
      },
      url: "http://localhost/pending",
      headers: new Headers(),
    } as unknown as import("next/server").NextRequest;

    const res = await proxy(nextRequest);
    expect(res.status).toBe(200);
    expect(hasSessionSetCookie(res)).toBe(true);
  });

  it("does not renew session on prefetch requests", async () => {
    const token = await createSessionToken();
    const { proxy } = await import("@/proxy");

    for (const headers of [
      new Headers({ "next-router-prefetch": "1" }),
      new Headers({ purpose: "prefetch" }),
      new Headers({ "sec-purpose": "prefetch" }),
    ]) {
      const nextRequest = {
        nextUrl: new URL("http://localhost/pending"),
        cookies: {
          get: (name: string) =>
            name === SESSION_COOKIE_NAME ? { value: token } : undefined,
        },
        url: "http://localhost/pending",
        headers,
      } as unknown as import("next/server").NextRequest;

      const res = await proxy(nextRequest);
      expect(res.status).toBe(200);
      expect(hasSessionSetCookie(res)).toBe(false);
    }
  });

  it("does not renew session on health-check paths", async () => {
    const token = await createSessionToken();
    const { proxy } = await import("@/proxy");
    const nextRequest = {
      nextUrl: new URL("http://localhost/api/health"),
      cookies: {
        get: (name: string) =>
          name === SESSION_COOKIE_NAME ? { value: token } : undefined,
      },
      url: "http://localhost/api/health",
      headers: new Headers(),
    } as unknown as import("next/server").NextRequest;

    const res = await proxy(nextRequest);
    expect(res.status).toBe(200);
    expect(hasSessionSetCookie(res)).toBe(false);
  });

  it("does not renew session via proxy for /api/auth/session", async () => {
    const token = await createSessionToken();
    const { proxy } = await import("@/proxy");
    const nextRequest = {
      nextUrl: new URL("http://localhost/api/auth/session"),
      cookies: {
        get: (name: string) =>
          name === SESSION_COOKIE_NAME ? { value: token } : undefined,
      },
      url: "http://localhost/api/auth/session",
      headers: new Headers(),
    } as unknown as import("next/server").NextRequest;

    const res = await proxy(nextRequest);
    expect(res.status).toBe(200);
    expect(hasSessionSetCookie(res)).toBe(false);
  });

  it("returns 401 for idle-expired API session and redirects idle-expired pages", async () => {
    const issuedAt = new Date(Date.now() - 31 * 60 * 1000);
    const token = await createSessionToken(issuedAt);
    const { proxy } = await import("@/proxy");

    const apiReq = {
      nextUrl: new URL("http://localhost/api/dashboard"),
      cookies: {
        get: (name: string) =>
          name === SESSION_COOKIE_NAME ? { value: token } : undefined,
      },
      url: "http://localhost/api/dashboard",
      headers: new Headers(),
    } as unknown as import("next/server").NextRequest;
    const apiRes = await proxy(apiReq);
    expect(apiRes.status).toBe(401);
    expect(hasSessionSetCookie(apiRes)).toBe(true);
    const apiCookie =
      (apiRes.headers.getSetCookie?.() ?? []).find((c) =>
        c.startsWith(`${SESSION_COOKIE_NAME}=`),
      ) ??
      apiRes.headers.get("set-cookie") ??
      "";
    expect(apiCookie.toLowerCase()).toMatch(/max-age=0/);

    const pageReq = {
      nextUrl: new URL("http://localhost/pending"),
      cookies: {
        get: (name: string) =>
          name === SESSION_COOKIE_NAME ? { value: token } : undefined,
      },
      url: "http://localhost/pending",
      headers: new Headers(),
    } as unknown as import("next/server").NextRequest;
    const pageRes = await proxy(pageReq);
    expect(pageRes.status).toBe(307);
    expect(pageRes.headers.get("location")).toBe("http://localhost/login");
    expect(hasSessionSetCookie(pageRes)).toBe(true);
    const pageCookie =
      (pageRes.headers.getSetCookie?.() ?? []).find((c) =>
        c.startsWith(`${SESSION_COOKIE_NAME}=`),
      ) ??
      pageRes.headers.get("set-cookie") ??
      "";
    expect(pageCookie.toLowerCase()).toMatch(/max-age=0/);
  });

  it("rejects session past absolute max (7d)", async () => {
    const issuedAt = new Date("2020-01-01T00:00:00.000Z");
    // 滑动续期后 lastActivity/exp 仍新，但 iat 已超绝对上限
    const token = await createSessionToken(
      new Date(),
      Math.floor(issuedAt.getTime() / 1000),
    );
    expect(Date.now()).toBeGreaterThan(
      issuedAt.getTime() + SESSION_ABSOLUTE_MAX,
    );

    const { proxy } = await import("@/proxy");
    const nextRequest = {
      nextUrl: new URL("http://localhost/api/dashboard"),
      cookies: {
        get: (name: string) =>
          name === SESSION_COOKIE_NAME ? { value: token } : undefined,
      },
      url: "http://localhost/api/dashboard",
      headers: new Headers(),
    } as unknown as import("next/server").NextRequest;

    expect((await proxy(nextRequest)).status).toBe(401);
  });
});
