import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  calendarOverlapOrFilter,
  eventOverlapsRange,
} from "@/lib/calendar/load";

describe("calendar overlap helpers", () => {
  it("matches starts_at < end AND (ends_at > start OR null point-in-range)", () => {
    const rangeStart = "2026-12-07T16:00:00.000Z"; // Mon 00:00 SGT
    const rangeEnd = "2026-12-14T16:00:00.000Z";

    // Started before week, ends mid-week → include
    expect(
      eventOverlapsRange(
        {
          starts_at: "2026-11-01T00:00:00.000Z",
          ends_at: "2026-12-10T00:00:00.000Z",
        },
        rangeStart,
        rangeEnd,
      ),
    ).toBe(true);

    // Point event before range → exclude
    expect(
      eventOverlapsRange(
        { starts_at: "2026-11-01T00:00:00.000Z", ends_at: null },
        rangeStart,
        rangeEnd,
      ),
    ).toBe(false);

    // Point event inside range → include
    expect(
      eventOverlapsRange(
        { starts_at: "2026-12-09T02:00:00.000Z", ends_at: null },
        rangeStart,
        rangeEnd,
      ),
    ).toBe(true);

    // Starts at/after rangeEnd → exclude
    expect(
      eventOverlapsRange(
        {
          starts_at: "2026-12-14T16:00:00.000Z",
          ends_at: "2026-12-15T00:00:00.000Z",
        },
        rangeStart,
        rangeEnd,
      ),
    ).toBe(false);

    // Ends exactly at rangeStart → exclude (half-open)
    expect(
      eventOverlapsRange(
        {
          starts_at: "2026-12-01T00:00:00.000Z",
          ends_at: rangeStart,
        },
        rangeStart,
        rangeEnd,
      ),
    ).toBe(false);
  });

  it("builds PostgREST or-filter with quoted timestamps", () => {
    const start = "2026-12-07T16:00:00.000Z";
    expect(calendarOverlapOrFilter(start)).toBe(
      `ends_at.gt."${start}",and(ends_at.is.null,starts_at.gte."${start}")`,
    );
  });
});

describe("loadCalendarEventsInRange query", () => {
  beforeEach(() => {
    vi.resetModules();
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role";
    process.env.SESSION_SECRET = "test-session-secret-at-least-32-chars!!";
    process.env.FIELD_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
  });

  it("pushes overlap into the DB filter (no lookback+post-filter)", async () => {
    const calls: string[] = [];
    const chain: Record<string, unknown> = {};
    const method =
      (name: string) =>
      (...args: unknown[]) => {
        calls.push(`${name}:${JSON.stringify(args)}`);
        return chain;
      };
    Object.assign(chain, {
      select: method("select"),
      is: method("is"),
      lt: method("lt"),
      or: method("or"),
      order: method("order"),
      limit: async (n: number) => {
        calls.push(`limit:${n}`);
        return { data: [], error: null };
      },
    });

    vi.doMock("@/lib/auth-guard", () => ({
      requireSession: async () => ({ ok: true }),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => ({
        from: (table: string) => {
          expect(table).toBe("calendar_events");
          return chain;
        },
      }),
    }));

    const { loadCalendarEventsInRange, calendarOverlapOrFilter } = await import(
      "@/lib/calendar/load"
    );
    const rangeStart = "2026-12-07T16:00:00.000Z";
    const rangeEnd = "2026-12-14T16:00:00.000Z";
    await loadCalendarEventsInRange(rangeStart, rangeEnd, 50);

    expect(calls.some((c) => c.startsWith("gte:"))).toBe(false);
    expect(calls).toContainEqual(
      expect.stringContaining(`lt:["starts_at","${rangeEnd}"]`),
    );
    expect(calls).toContain(
      `or:${JSON.stringify([calendarOverlapOrFilter(rangeStart)])}`,
    );
    expect(calls).toContain("limit:50");
  });

  it("returns long-span events that started before the window", async () => {
    const longSpan = {
      id: "11111111-1111-4111-8111-111111111111",
      title: "v1:dGVzdA==:dGFn:Y3Q=",
      notes: "",
      starts_at: "2026-01-01T00:00:00.000Z",
      ends_at: "2026-12-20T00:00:00.000Z",
      all_day: false,
      agent_id: null,
      actor_type: "user" as const,
      category: null,
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
      deleted_at: null,
    };

    vi.doMock("@/lib/auth-guard", () => ({
      requireSession: async () => ({ ok: true }),
    }));
    vi.doMock("@/lib/calendar/crypto", () => ({
      decryptCalendarEvent: (row: typeof longSpan) => ({
        ...row,
        title: "跨月行程",
        notes: "",
      }),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => ({
        from: () => ({
          select: () => ({
            is: () => ({
              lt: () => ({
                or: () => ({
                  order: () => ({
                    limit: async () => ({ data: [longSpan], error: null }),
                  }),
                }),
              }),
            }),
          }),
        }),
      }),
    }));

    const { loadCalendarEventsInRange } = await import("@/lib/calendar/load");
    const events = await loadCalendarEventsInRange(
      "2026-12-07T16:00:00.000Z",
      "2026-12-14T16:00:00.000Z",
    );
    expect(events).toHaveLength(1);
    expect(events[0]!.title).toBe("跨月行程");
  });
});
