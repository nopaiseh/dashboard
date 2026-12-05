import { beforeEach, describe, expect, it, vi } from "vitest";

const EVENT_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

describe("owner calendar events API", () => {
  beforeEach(() => {
    vi.resetModules();
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role";
    process.env.SESSION_SECRET = "test-session-secret-at-least-32-chars!!";
    process.env.WEBAUTHN_ORIGINS = "https://nopaiseh.com";
    process.env.FIELD_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
  });

  it("rejects cross-origin POST", async () => {
    vi.doMock("@/lib/auth-guard", () => ({
      requireSession: async () => ({ ok: true }),
    }));
    const { POST } = await import("@/app/api/owner/calendar/events/route");
    const res = await POST(
      new Request("https://nopaiseh.com/api/owner/calendar/events", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          origin: "https://evil.example",
        },
        body: JSON.stringify({
          title: "x",
          starts_at: "2026-12-10T10:00:00.000Z",
        }),
      }),
    );
    expect(res.status).toBe(403);
  });

  it("rejects unauthenticated POST", async () => {
    vi.doMock("@/lib/origin", () => ({
      assertSameOrigin: () => ({ ok: true }),
    }));
    vi.doMock("@/lib/auth-guard", () => ({
      requireSession: async () => ({
        ok: false,
        status: 401,
        error: "unauthorized",
      }),
    }));
    const { POST } = await import("@/app/api/owner/calendar/events/route");
    const res = await POST(
      new Request("https://nopaiseh.com/api/owner/calendar/events", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          origin: "https://nopaiseh.com",
        },
        body: JSON.stringify({
          title: "x",
          starts_at: "2026-12-10T10:00:00.000Z",
        }),
      }),
    );
    expect(res.status).toBe(401);
  });

  it("rate-limits owner writes", async () => {
    vi.doMock("@/lib/origin", () => ({
      assertSameOrigin: () => ({ ok: true }),
    }));
    vi.doMock("@/lib/auth-guard", () => ({
      requireSession: async () => ({ ok: true }),
    }));
    vi.doMock("@/lib/rate-limit", () => ({
      checkRateLimit: () => ({
        allowed: false,
        remaining: 0,
        retryAfterSeconds: 12,
      }),
    }));
    const { POST } = await import("@/app/api/owner/calendar/events/route");
    const res = await POST(
      new Request("https://nopaiseh.com/api/owner/calendar/events", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          origin: "https://nopaiseh.com",
        },
        body: JSON.stringify({
          title: "x",
          starts_at: "2026-12-10T10:00:00.000Z",
        }),
      }),
    );
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("12");
  });

  it("maps CHECK violation 23514 to 400 on PATCH", async () => {
    vi.doMock("@/lib/origin", () => ({
      assertSameOrigin: () => ({ ok: true }),
    }));
    vi.doMock("@/lib/auth-guard", () => ({
      requireSession: async () => ({ ok: true }),
    }));
    vi.doMock("@/lib/rate-limit", () => ({
      checkRateLimit: () => ({
        allowed: true,
        remaining: 10,
        retryAfterSeconds: 0,
      }),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => ({
        from: () => ({
          update: () => ({
            eq: () => ({
              is: () => ({
                select: () => ({
                  maybeSingle: async () => ({
                    data: null,
                    error: { code: "23514", message: "check_violation" },
                  }),
                }),
              }),
            }),
          }),
        }),
      }),
    }));

    const { PATCH } = await import(
      "@/app/api/owner/calendar/events/[id]/route"
    );
    const res = await PATCH(
      new Request(
        `https://nopaiseh.com/api/owner/calendar/events/${EVENT_ID}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            origin: "https://nopaiseh.com",
          },
          body: JSON.stringify({ starts_at: "2026-12-20T10:00:00.000Z" }),
        },
      ),
      { params: Promise.resolve({ id: EVENT_ID }) },
    );
    expect(res.status).toBe(400);
  });
});
