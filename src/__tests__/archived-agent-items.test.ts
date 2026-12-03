import { beforeEach, describe, expect, it, vi } from "vitest";
import { filterItemsForActiveAgents, type AgentRow } from "@/lib/read/data";

const ACTIVE_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ARCHIVED_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ITEM_ACTIVE = "11111111-1111-4111-8111-111111111111";
const ITEM_ARCHIVED = "22222222-2222-4222-8222-222222222222";

const ACTIVE_AGENT: AgentRow = {
  id: ACTIVE_ID,
  slug: "alpha",
  name: "甲",
  area: "财务",
  bot_id: null,
  created_at: "2026-01-01T00:00:00.000Z",
  archived_at: null,
  sort_order: 1,
};

function baseItem(
  id: string,
  agentId: string,
  kind: "approval" | "todo" | "waiting" = "approval",
) {
  return {
    id,
    kind,
    agent_id: agentId,
    project: "",
    title: id,
    body: "",
    options: [],
    due_at: null,
    source_url: null,
    status: "open" as const,
    content_hash: "aaa",
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    last_activity_at: "2026-01-01T00:00:00.000Z",
    result_read_at: null,
  };
}

function agentsQuery(active: AgentRow[]) {
  return {
    select: () => ({
      is: (...args: unknown[]) => {
        expect(args[0]).toBe("archived_at");
        expect(args[1]).toBe(null);
        return Promise.resolve({ data: active, error: null });
      },
    }),
  };
}

describe("filterItemsForActiveAgents", () => {
  it("hides archived-agent items and restores them when the agent returns", () => {
    const items = [
      baseItem(ITEM_ACTIVE, ACTIVE_ID),
      baseItem(ITEM_ARCHIVED, ARCHIVED_ID),
    ];
    const withoutArchived = new Map([[ACTIVE_ID, ACTIVE_AGENT]]);
    expect(filterItemsForActiveAgents(items, withoutArchived)).toEqual([
      items[0],
    ]);

    const restored = new Map([
      [ACTIVE_ID, ACTIVE_AGENT],
      [
        ARCHIVED_ID,
        {
          ...ACTIVE_AGENT,
          id: ARCHIVED_ID,
          slug: "beta",
          name: "乙",
          archived_at: null,
        },
      ],
    ]);
    expect(filterItemsForActiveAgents(items, restored)).toEqual(items);
  });
});

describe("read paths hide archived agents' items", () => {
  beforeEach(() => {
    vi.resetModules();
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role";
    process.env.SESSION_SECRET = "test-session-secret-at-least-32-chars!!";
  });

  function mockAuth() {
    vi.doMock("@/lib/auth-guard", () => ({
      requireSession: async () => ({ ok: true }),
    }));
  }

  it("loadAllItems drops archived-agent rows", async () => {
    mockAuth();
    const items = [
      baseItem(ITEM_ACTIVE, ACTIVE_ID, "todo"),
      baseItem(ITEM_ARCHIVED, ARCHIVED_ID, "todo"),
    ];
    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => ({
        from: (table: string) => {
          if (table === "agents") return agentsQuery([ACTIVE_AGENT]);
          if (table === "items") {
            return {
              select: () => ({
                order: async () => ({ data: items, error: null }),
              }),
            };
          }
          throw new Error(`unexpected ${table}`);
        },
      }),
    }));

    const { loadAllItems } = await import("@/lib/read/data");
    const rows = await loadAllItems();
    expect(rows.map((r) => r.id)).toEqual([ITEM_ACTIVE]);
  });

  it("loadItemsByKind drops archived-agent rows", async () => {
    mockAuth();
    const items = [
      baseItem(ITEM_ACTIVE, ACTIVE_ID),
      baseItem(ITEM_ARCHIVED, ARCHIVED_ID),
    ];
    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => ({
        from: (table: string) => {
          if (table === "agents") return agentsQuery([ACTIVE_AGENT]);
          if (table === "items") {
            const q: Record<string, unknown> = {};
            q.select = () => q;
            q.eq = () => q;
            q.order = async () => ({ data: items, error: null });
            return q;
          }
          if (table === "item_events") {
            return {
              select: () => ({
                in: () => ({
                  eq: async () => ({ data: [], error: null }),
                }),
              }),
            };
          }
          throw new Error(`unexpected ${table}`);
        },
      }),
    }));

    const { loadItemsByKind } = await import("@/lib/read/data");
    const rows = await loadItemsByKind("approval", "open");
    expect(rows.map((r) => r.id)).toEqual([ITEM_ACTIVE]);
  });

  it("loadHeldItems drops archived-agent rows", async () => {
    mockAuth();
    const items = [
      baseItem(ITEM_ACTIVE, ACTIVE_ID, "todo"),
      baseItem(ITEM_ARCHIVED, ARCHIVED_ID, "todo"),
    ];
    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => ({
        from: (table: string) => {
          if (table === "agents") return agentsQuery([ACTIVE_AGENT]);
          if (table === "items") {
            const q: Record<string, unknown> = {};
            q.select = () => q;
            q.eq = () => q;
            q.lt = () => q;
            q.order = async () => ({ data: items, error: null });
            return q;
          }
          if (table === "item_events") {
            return {
              select: () => ({
                in: () => ({
                  eq: async () => ({ data: [], error: null }),
                }),
              }),
            };
          }
          throw new Error(`unexpected ${table}`);
        },
      }),
    }));

    const { loadHeldItems } = await import("@/lib/read/data");
    const rows = await loadHeldItems();
    expect(rows.map((r) => r.id)).toEqual([ITEM_ACTIVE]);
  });

  it("loadOpenApprovals drops archived-agent rows", async () => {
    mockAuth();
    const items = [
      baseItem(ITEM_ACTIVE, ACTIVE_ID),
      baseItem(ITEM_ARCHIVED, ARCHIVED_ID),
    ];
    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => ({
        from: (table: string) => {
          if (table === "agents") return agentsQuery([ACTIVE_AGENT]);
          if (table === "items") {
            const q: Record<string, unknown> = {};
            q.select = () => q;
            q.eq = () => q;
            q.order = () => q;
            q.limit = async () => ({ data: items, error: null });
            return q;
          }
          if (table === "item_events") {
            return {
              select: () => ({
                in: () => ({
                  eq: async () => ({ data: [], error: null }),
                }),
              }),
            };
          }
          throw new Error(`unexpected ${table}`);
        },
      }),
    }));

    const { loadOpenApprovals } = await import("@/lib/read/data");
    const rows = await loadOpenApprovals();
    expect(rows.map((r) => r.id)).toEqual([ITEM_ACTIVE]);
  });

  it("loadCounts scopes open/held counts to active agent ids", async () => {
    mockAuth();
    const inCalls: unknown[][] = [];
    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => ({
        from: (table: string) => {
          if (table === "agents") return agentsQuery([ACTIVE_AGENT]);
          if (table === "items") {
            const q: Record<string, unknown> = {};
            q.select = () => q;
            q.eq = () => q;
            q.lt = () => q;
            q.in = (...args: unknown[]) => {
              inCalls.push(args);
              return Promise.resolve({ count: 2, error: null });
            };
            return q;
          }
          throw new Error(`unexpected ${table}`);
        },
      }),
    }));

    const { loadCounts } = await import("@/lib/read/data");
    const counts = await loadCounts(new Date("2026-12-01T00:00:00.000Z"));
    expect(counts).toEqual({
      approval: 2,
      todo: 2,
      waiting: 2,
      held: 2,
    });
    expect(inCalls.length).toBe(4);
    for (const args of inCalls) {
      expect(args[0]).toBe("agent_id");
      expect(args[1]).toEqual([ACTIVE_ID]);
    }
  });

  it("loadItemDetail returns null for archived-agent items", async () => {
    mockAuth();
    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => ({
        from: (table: string) => {
          if (table === "items") {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: baseItem(ITEM_ARCHIVED, ARCHIVED_ID),
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === "agents") return agentsQuery([ACTIVE_AGENT]);
          throw new Error(`unexpected ${table}`);
        },
      }),
    }));

    const { loadItemDetail } = await import("@/lib/read/data");
    await expect(loadItemDetail(ITEM_ARCHIVED)).resolves.toBeNull();
  });

  it("loadItemDetail returns the item after the agent is active again", async () => {
    mockAuth();
    const restoredAgent: AgentRow = {
      ...ACTIVE_AGENT,
      id: ARCHIVED_ID,
      slug: "beta",
      name: "乙",
    };
    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => ({
        from: (table: string) => {
          if (table === "items") {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: baseItem(ITEM_ARCHIVED, ARCHIVED_ID, "todo"),
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === "agents") {
            return agentsQuery([ACTIVE_AGENT, restoredAgent]);
          }
          if (table === "item_events") {
            return {
              select: () => ({
                eq: () => ({
                  order: async () => ({ data: [], error: null }),
                }),
              }),
            };
          }
          throw new Error(`unexpected ${table}`);
        },
      }),
    }));

    const { loadItemDetail } = await import("@/lib/read/data");
    const detail = await loadItemDetail(ITEM_ARCHIVED);
    expect(detail?.item.id).toBe(ITEM_ARCHIVED);
    expect(detail?.item.agent_name).toBe("乙");
  });
});
