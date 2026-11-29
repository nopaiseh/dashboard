import { beforeEach, describe, expect, it, vi } from "vitest";
import { SESSION_COOKIE_NAME } from "@/lib/session";

describe("POST /api/auth/logout", () => {
  beforeEach(() => {
    vi.resetModules();
    process.env.SESSION_SECRET = "test-session-secret-at-least-32-chars!!";
    process.env.WEBAUTHN_ORIGINS = "https://nopaiseh.com";
  });

  it("clears the session cookie on same-origin POST", async () => {
    vi.doMock("@/lib/origin", () => ({
      assertSameOrigin: () => ({ ok: true }),
    }));
    vi.doMock("@/lib/require-request", () => ({
      requireRequest: async () => {},
    }));

    const { POST } = await import("@/app/api/auth/logout/route");
    const res = await POST(
      new Request("https://nopaiseh.com/api/auth/logout", {
        method: "POST",
        headers: { origin: "https://nopaiseh.com" },
      }),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean };
    expect(body.ok).toBe(true);

    const setCookie = res.headers.getSetCookie?.() ?? [];
    const cookieLine =
      setCookie.find((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`)) ??
      res.headers.get("set-cookie") ??
      "";
    expect(cookieLine).toContain(`${SESSION_COOKIE_NAME}=`);
    expect(cookieLine.toLowerCase()).toMatch(/max-age=0/);
  });
});
