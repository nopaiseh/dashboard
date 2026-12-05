import { beforeEach, describe, expect, it, vi } from "vitest";
import { encryptField } from "@/lib/crypto/fields";

const AGENT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const EVENT_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function mockAuthOk() {
  return {
    ok: true as const,
    agent: { agentId: AGENT_ID, tokenId: "tok", slug: "ji-anlan" },
  };
}

describe("agent calendar events API", () => {
  beforeEach(() => {
    vi.resetModules();
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role";
    process.env.SESSION_SECRET = "test-session-secret-at-least-32-chars!!";
    process.env.FIELD_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
  });

  it("POST creates encrypted event for the authenticated agent", async () => {
    const insert = vi.fn().mockReturnValue({
      select: () => ({
        maybeSingle: async () => ({
          data: {
            id: EVENT_ID,
            title: encryptField("对账", {
              itemId: EVENT_ID,
              column: "title",
              entity: "calendar_events",
            }),
            notes: "",
            starts_at: "2026-12-10T10:00:00.000Z",
            ends_at: null,
            all_day: false,
            agent_id: AGENT_ID,
            actor_type: "agent",
            category: "bank",
            created_at: "2026-12-05T00:00:00.000Z",
            updated_at: "2026-12-05T00:00:00.000Z",
            deleted_at: null,
          },
          error: null,
        }),
      }),
    });

    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => ({
        from: (table: string) => {
          expect(table).toBe("calendar_events");
          return { insert };
        },
      }),
    }));
    vi.doMock("@/lib/agent-service", () => ({
      resolveAgentFromRequest: async () => mockAuthOk(),
    }));

    const { POST } = await import("@/app/api/agent/calendar/events/route");
    const res = await POST(
      new Request("https://nopaiseh.com/api/agent/calendar/events", {
        method: "POST",
        headers: {
          Authorization: "Bearer xjg_at_test",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: "对账",
          starts_at: "2026-12-10T10:00:00.000Z",
          category: "Bank",
        }),
      }),
    );
    expect(res.status).toBe(201);
    const body = (await res.json()) as { event: { title: string; agent_id: string } };
    expect(body.event.title).toBe("对账");
    expect(body.event.agent_id).toBe(AGENT_ID);
    expect(insert).toHaveBeenCalled();
    const arg = insert.mock.calls[0]![0] as { title: string; actor_type: string };
    expect(arg.title.startsWith("v")).toBe(true);
    expect(arg.actor_type).toBe("agent");
  });

  it("POST rejects NRIC-like payload", async () => {
    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => ({ from: () => ({}) }),
    }));
    vi.doMock("@/lib/agent-service", () => ({
      resolveAgentFromRequest: async () => mockAuthOk(),
    }));
    const { POST } = await import("@/app/api/agent/calendar/events/route");
    const res = await POST(
      new Request("https://nopaiseh.com/api/agent/calendar/events", {
        method: "POST",
        headers: {
          Authorization: "Bearer xjg_at_test",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: "S1234567A check",
          starts_at: "2026-12-10T10:00:00.000Z",
        }),
      }),
    );
    expect(res.status).toBe(400);
  });

  it("PATCH/DELETE scope to own alive events (other agent → 404)", async () => {
    const update = vi.fn().mockReturnValue({
      eq: () => ({
        eq: () => ({
          is: () => ({
            select: () => ({
              maybeSingle: async () => ({ data: null, error: null }),
            }),
          }),
        }),
      }),
    });

    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => ({
        from: () => ({ update }),
      }),
    }));
    vi.doMock("@/lib/agent-service", () => ({
      resolveAgentFromRequest: async () => mockAuthOk(),
    }));

    const mod = await import("@/app/api/agent/calendar/events/[id]/route");
    const patchRes = await mod.PATCH(
      new Request(
        `https://nopaiseh.com/api/agent/calendar/events/${EVENT_ID}`,
        {
          method: "PATCH",
          headers: {
            Authorization: "Bearer xjg_at_test",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ title: "新标题" }),
        },
      ),
      { params: Promise.resolve({ id: EVENT_ID }) },
    );
    expect(patchRes.status).toBe(404);

    const delRes = await mod.DELETE(
      new Request(
        `https://nopaiseh.com/api/agent/calendar/events/${EVENT_ID}`,
        {
          method: "DELETE",
          headers: { Authorization: "Bearer xjg_at_test" },
        },
      ),
      { params: Promise.resolve({ id: EVENT_ID }) },
    );
    expect(delRes.status).toBe(404);
    expect(update).toHaveBeenCalled();
  });

  it("POST maps archived-agent XJ410 to 409", async () => {
    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => ({
        from: () => ({
          insert: () => ({
            select: () => ({
              maybeSingle: async () => ({
                data: null,
                error: { code: "XJ410", message: "agent archived" },
              }),
            }),
          }),
        }),
      }),
    }));
    vi.doMock("@/lib/agent-service", () => ({
      resolveAgentFromRequest: async () => mockAuthOk(),
    }));
    const { POST } = await import("@/app/api/agent/calendar/events/route");
    const res = await POST(
      new Request("https://nopaiseh.com/api/agent/calendar/events", {
        method: "POST",
        headers: {
          Authorization: "Bearer xjg_at_test",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: "归档后写入",
          starts_at: "2026-12-10T10:00:00.000Z",
        }),
      }),
    );
    expect(res.status).toBe(409);
    const body = (await res.json()) as { error: string };
    expect(body.error).toContain("归档");
  });

  it("PATCH maps CHECK 23514 to 400", async () => {
    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => ({
        from: () => ({
          update: () => ({
            eq: () => ({
              eq: () => ({
                is: () => ({
                  select: () => ({
                    maybeSingle: async () => ({
                      data: null,
                      error: { code: "23514", message: "check" },
                    }),
                  }),
                }),
              }),
            }),
          }),
        }),
      }),
    }));
    vi.doMock("@/lib/agent-service", () => ({
      resolveAgentFromRequest: async () => mockAuthOk(),
    }));
    const { PATCH } = await import(
      "@/app/api/agent/calendar/events/[id]/route"
    );
    const res = await PATCH(
      new Request(
        `https://nopaiseh.com/api/agent/calendar/events/${EVENT_ID}`,
        {
          method: "PATCH",
          headers: {
            Authorization: "Bearer xjg_at_test",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ starts_at: "2027-01-01T00:00:00.000Z" }),
        },
      ),
      { params: Promise.resolve({ id: EVENT_ID }) },
    );
    expect(res.status).toBe(400);
  });
});
