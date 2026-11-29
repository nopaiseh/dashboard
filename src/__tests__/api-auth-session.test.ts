import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  SESSION_ABSOLUTE_MAX,
  SESSION_COOKIE_NAME,
  SESSION_IDLE_MS,
  createSessionToken,
  sessionExpiresAtMs,
  verifySessionToken,
} from "@/lib/session";

const SECRET = "test-session-secret-at-least-32-chars!!";
const ORIGIN = "https://nopaiseh.com";

describe("GET/POST /api/auth/session", () => {
  beforeEach(() => {
    vi.resetModules();
    process.env.SESSION_SECRET = SECRET;
    process.env.WEBAUTHN_ORIGINS = ORIGIN;
  });

  function mockCookies(token: string | undefined) {
    vi.doMock("next/headers", () => ({
      cookies: async () => ({
        get: (name: string) =>
          name === SESSION_COOKIE_NAME && token
            ? { value: token }
            : undefined,
      }),
    }));
  }

  it("sessionExpiresAtMs is idle deadline capped by absolute max", () => {
    const iat = Math.floor(Date.parse("2025-01-01T00:00:00.000Z") / 1000);
    const lastActivity = iat;
    expect(
      sessionExpiresAtMs({ sub: "owner", iat, lastActivity }),
    ).toBe(lastActivity * 1000 + SESSION_IDLE_MS);

    const nearAbsolute = {
      sub: "owner" as const,
      iat,
      lastActivity: iat + Math.floor(SESSION_ABSOLUTE_MAX / 1000) - 60,
    };
    expect(sessionExpiresAtMs(nearAbsolute)).toBe(
      iat * 1000 + SESSION_ABSOLUTE_MAX,
    );
  });

  it("GET returns only expiresAt without renewing cookie", async () => {
    const issuedAt = new Date(Date.now() - 5 * 60 * 1000);
    const token = await createSessionToken(issuedAt);
    mockCookies(token);
    vi.doMock("@/lib/require-request", () => ({
      requireRequest: async () => {},
    }));

    const { GET } = await import("@/app/api/auth/session/route");
    const res = await GET(
      new Request("https://nopaiseh.com/api/auth/session", {
        method: "GET",
        headers: { origin: ORIGIN },
      }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = (await res.json()) as Record<string, unknown>;
    expect(Object.keys(body)).toEqual(["expiresAt"]);
    expect(body.expiresAt).toBe(
      Math.floor(issuedAt.getTime() / 1000) * 1000 + SESSION_IDLE_MS,
    );

    const setCookie = res.headers.getSetCookie?.() ?? [];
    expect(
      setCookie.some((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`)) ||
        Boolean(res.headers.get("set-cookie")?.includes(SESSION_COOKIE_NAME)),
    ).toBe(false);
  });

  it("POST renews session and returns new expiresAt only", async () => {
    const issuedAt = new Date(Date.now() - 10 * 60 * 1000);
    const token = await createSessionToken(issuedAt);
    mockCookies(token);
    vi.doMock("@/lib/require-request", () => ({
      requireRequest: async () => {},
    }));

    const before = Date.now();
    const { POST } = await import("@/app/api/auth/session/route");
    const res = await POST(
      new Request("https://nopaiseh.com/api/auth/session", {
        method: "POST",
        headers: { origin: ORIGIN },
      }),
    );
    const after = Date.now();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = (await res.json()) as Record<string, unknown>;
    expect(Object.keys(body)).toEqual(["expiresAt"]);
    expect(typeof body.expiresAt).toBe("number");
    const expiresAt = body.expiresAt as number;
    expect(expiresAt).toBeGreaterThanOrEqual(before + SESSION_IDLE_MS - 2000);
    expect(expiresAt).toBeLessThanOrEqual(after + SESSION_IDLE_MS + 2000);

    const setCookie = res.headers.getSetCookie?.() ?? [];
    const cookieLine =
      setCookie.find((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`)) ??
      res.headers.get("set-cookie") ??
      "";
    expect(cookieLine).toContain(`${SESSION_COOKIE_NAME}=`);
    const match = cookieLine.match(new RegExp(`${SESSION_COOKIE_NAME}=([^;]+)`));
    expect(match).not.toBeNull();
    const renewed = decodeURIComponent(match![1]!);
    const session = await verifySessionToken(renewed);
    expect(session).not.toBeNull();
    expect(session!.iat).toBe(Math.floor(issuedAt.getTime() / 1000));
    expect(session!.lastActivity).toBeGreaterThanOrEqual(
      Math.floor(before / 1000) - 1,
    );
    expect(expiresAt).toBe(sessionExpiresAtMs(session!));
  });

  it("returns 401 when unauthenticated", async () => {
    mockCookies(undefined);
    vi.doMock("@/lib/require-request", () => ({
      requireRequest: async () => {},
    }));

    const mod = await import("@/app/api/auth/session/route");
    const getRes = await mod.GET(
      new Request("https://nopaiseh.com/api/auth/session", {
        headers: { origin: ORIGIN },
      }),
    );
    expect(getRes.status).toBe(401);
    expect(await getRes.json()).toEqual({ error: "unauthorized" });

    const postRes = await mod.POST(
      new Request("https://nopaiseh.com/api/auth/session", {
        method: "POST",
        headers: { origin: ORIGIN },
      }),
    );
    expect(postRes.status).toBe(401);
    expect(await postRes.json()).toEqual({ error: "unauthorized" });
  });

  it("returns 401 for idle-expired cookie", async () => {
    const issuedAt = new Date(Date.now() - 31 * 60 * 1000);
    const token = await createSessionToken(issuedAt);
    mockCookies(token);
    vi.doMock("@/lib/require-request", () => ({
      requireRequest: async () => {},
    }));

    const { GET, POST } = await import("@/app/api/auth/session/route");
    expect(
      (
        await GET(
          new Request("https://nopaiseh.com/api/auth/session", {
            headers: { origin: ORIGIN },
          }),
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await POST(
          new Request("https://nopaiseh.com/api/auth/session", {
            method: "POST",
            headers: { origin: ORIGIN },
          }),
        )
      ).status,
    ).toBe(401);
  });

  it("rejects cross-origin requests", async () => {
    const token = await createSessionToken();
    mockCookies(token);
    vi.doMock("@/lib/require-request", () => ({
      requireRequest: async () => {},
    }));

    const { GET, POST } = await import("@/app/api/auth/session/route");
    const getRes = await GET(
      new Request("https://nopaiseh.com/api/auth/session", {
        headers: { origin: "https://evil.example" },
      }),
    );
    expect(getRes.status).toBe(403);

    const postRes = await POST(
      new Request("https://nopaiseh.com/api/auth/session", {
        method: "POST",
        headers: { origin: "https://evil.example" },
      }),
    );
    expect(postRes.status).toBe(403);
  });
});
