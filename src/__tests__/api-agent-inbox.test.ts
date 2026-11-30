import { beforeEach, describe, expect, it, vi } from "vitest";

const AGENT_ID = "11111111-1111-4111-8111-111111111111";
const ITEM_1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ITEM_2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

describe("GET /api/agent/inbox pagination & offset cursor", () => {
  beforeEach(() => {
    vi.resetModules();
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role";
    process.env.SESSION_SECRET = "test-session-secret-at-least-32-chars!!";
    delete process.env.FIELD_ENCRYPTION_KEY;
    delete process.env.FIELD_ENCRYPTION_KEY_V1;
    delete process.env.FIELD_ENCRYPTION_KEYS;
    delete process.env.FIELD_ENCRYPTION_STRICT;
  });

  it("paginates ascending and accepts +00:00 next_cursor.since on the next page", async () => {
    vi.doMock("@/lib/require-request", () => ({
      requireRequest: async () => undefined,
    }));
    vi.doMock("@/lib/agent-service", () => ({
      resolveAgentFromRequest: async () => ({
        ok: true,
        agent: { agentId: AGENT_ID,
          tokenId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", tokenHash: "hash" },
      }),
    }));

    const rows = [
      {
        id: ITEM_1,
        kind: "approval",
        agent_id: AGENT_ID,
        project: "",
        title: "first",
        body: "",
        options: [],
        due_at: null,
        source_url: null,
        status: "approved",
        content_hash: "a".repeat(64),
        created_at: "2026-11-29T15:00:00+00:00",
        updated_at: "2026-11-29T16:00:00+00:00",
        last_activity_at: "2026-11-29T16:00:00+00:00",
        result_read_at: null,
      },
      {
        id: ITEM_2,
        kind: "approval",
        agent_id: AGENT_ID,
        project: "",
        title: "second",
        body: "",
        options: [],
        due_at: null,
        source_url: null,
        status: "rejected",
        content_hash: "b".repeat(64),
        created_at: "2026-11-29T15:05:00+00:00",
        updated_at: "2026-11-29T16:00:00+00:00",
        last_activity_at: "2026-11-29T16:00:00+00:00",
        result_read_at: null,
      },
    ];

    let capturedOrFilter: string | null = null;
    let capturedEventsSelect: string | null = null;

    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => ({
        from: (table: string) => {
          if (table === "items") {
            let orFilter: string | null = null;
            const chain = {
              select: () => chain,
              eq: () => chain,
              in: () => chain,
              order: () => chain,
              limit: () => chain,
              gte: () => chain,
              or: (expr: string) => {
                orFilter = expr;
                capturedOrFilter = expr;
                return chain;
              },
              then: (
                resolve: (value: { data: typeof rows; error: null }) => void,
              ) => {
                // Page 1 (no orFilter): returns both rows (limit + 1 = 2)
                // Page 2 (with orFilter after ITEM_1): returns only ITEM_2
                const data = orFilter ? [rows[1]!] : rows;
                resolve({ data, error: null });
              },
            };
            return chain;
          }
          if (table === "item_events") {
            const chain = {
              select: (cols: string) => {
                capturedEventsSelect = cols;
                return chain;
              },
              in: () => chain,
              order: () =>
                Promise.resolve({
                  data: [
                    {
                      id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
                      item_id: ITEM_1,
                      actor_type: "user",
                      agent_id: null,
                      action: "approve",
                      option_key: null,
                      reply_text: null,
                      verified_at: "2026-11-29T16:00:00+00:00",
                      content_hash: "a".repeat(64),
                      created_at: "2026-11-29T16:00:00+00:00",
                    },
                  ],
                  error: null,
                }),
            };
            return chain;
          }
          throw new Error(`unexpected table ${table}`);
        },
      }),
    }));

    const { GET } = await import("@/app/api/agent/inbox/route");

    // Page 1: limit=1
    const res1 = await GET(
      new Request("https://nopaiseh.com/api/agent/inbox?limit=1", {
        headers: { authorization: "Bearer test-token" },
      }),
    );
    expect(res1.status).toBe(200);
    expect(res1.headers.get("cache-control")).toBe("no-store");
    expect(capturedEventsSelect).not.toContain("credential_id");

    const body1 = (await res1.json()) as {
      items: Array<{ item: { id: string } }>;
      has_more: boolean;
      next_cursor: { since: string; after_id: string } | null;
    };
    expect(body1.items.map((x) => x.item.id)).toEqual([ITEM_1]);
    expect(body1.has_more).toBe(true);
    expect(body1.next_cursor).toEqual({
      since: "2026-11-29T16:00:00+00:00",
      after_id: ITEM_1,
    });

    // Page 2: feed next_cursor (+00:00 offset) back into GET /api/agent/inbox
    const nextParams = new URLSearchParams({
      since: body1.next_cursor!.since,
      after_id: body1.next_cursor!.after_id,
      limit: "1",
    });
    const res2 = await GET(
      new Request(
        `https://nopaiseh.com/api/agent/inbox?${nextParams.toString()}`,
        {
          headers: { authorization: "Bearer test-token" },
        },
      ),
    );
    expect(res2.status).toBe(200);
    expect(capturedOrFilter).toContain(ITEM_1);

    const body2 = (await res2.json()) as {
      items: Array<{ item: { id: string } }>;
      has_more: boolean;
      next_cursor: { since: string; after_id: string } | null;
    };
    expect(body2.items.map((x) => x.item.id)).toEqual([ITEM_2]);
    expect(body2.has_more).toBe(false);
    expect(body2.next_cursor).toBeNull();
  });
});
