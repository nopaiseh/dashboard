/**
 * @vitest-environment happy-dom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { filterItemsForActiveAgents, type AgentRow } from "@/lib/read/data";
import {
  applyOverlayBackgroundInert,
  resetOverlayInertForTest,
} from "@/lib/ui/overlay-inert";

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

/** Items query that records `.in("agent_id", …)` and returns only matching rows. */
function itemsQueryScoped(
  allItems: ReturnType<typeof baseItem>[],
  opts: {
    inCalls: unknown[][];
    terminal?: "order" | "limit";
  },
) {
  const q: Record<string, unknown> = {};
  let scoped = allItems;
  q.select = () => q;
  q.eq = () => q;
  q.lt = () => q;
  q.in = (...args: unknown[]) => {
    opts.inCalls.push(args);
    if (args[0] === "agent_id" && Array.isArray(args[1])) {
      const ids = new Set(args[1] as string[]);
      scoped = allItems.filter((row) => ids.has(row.agent_id));
    }
    return q;
  };
  const finish = async () => ({ data: scoped, error: null });
  q.order = opts.terminal === "limit" ? () => q : finish;
  q.limit = finish;
  return q;
}

function eventsQuery() {
  return {
    select: () => ({
      in: () => ({
        eq: async () => ({ data: [], error: null }),
      }),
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

describe("read paths scope items at query level", () => {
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

  it("loadAllItems uses .in(agent_id) so archived rows are never decrypted", async () => {
    mockAuth();
    const inCalls: unknown[][] = [];
    const all = [
      baseItem(ITEM_ACTIVE, ACTIVE_ID, "todo"),
      baseItem(ITEM_ARCHIVED, ARCHIVED_ID, "todo"),
    ];
    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => ({
        from: (table: string) => {
          if (table === "agents") return agentsQuery([ACTIVE_AGENT]);
          if (table === "items") {
            return itemsQueryScoped(all, { inCalls, terminal: "order" });
          }
          throw new Error(`unexpected ${table}`);
        },
      }),
    }));

    const { loadAllItems } = await import("@/lib/read/data");
    const rows = await loadAllItems();
    expect(inCalls).toContainEqual(["agent_id", [ACTIVE_ID]]);
    expect(rows.map((r) => r.id)).toEqual([ITEM_ACTIVE]);
  });

  it("loadItemsByKind scopes with .in before decrypt", async () => {
    mockAuth();
    const inCalls: unknown[][] = [];
    const all = [
      baseItem(ITEM_ACTIVE, ACTIVE_ID),
      baseItem(ITEM_ARCHIVED, ARCHIVED_ID),
    ];
    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => ({
        from: (table: string) => {
          if (table === "agents") return agentsQuery([ACTIVE_AGENT]);
          if (table === "items") {
            return itemsQueryScoped(all, { inCalls, terminal: "order" });
          }
          if (table === "item_events") return eventsQuery();
          throw new Error(`unexpected ${table}`);
        },
      }),
    }));

    const { loadItemsByKind } = await import("@/lib/read/data");
    const rows = await loadItemsByKind("approval", "open");
    expect(inCalls.some((c) => c[0] === "agent_id")).toBe(true);
    expect(rows.map((r) => r.id)).toEqual([ITEM_ACTIVE]);
  });

  it("loadHeldItems scopes with .in before decrypt", async () => {
    mockAuth();
    const inCalls: unknown[][] = [];
    const all = [
      baseItem(ITEM_ACTIVE, ACTIVE_ID, "todo"),
      baseItem(ITEM_ARCHIVED, ARCHIVED_ID, "todo"),
    ];
    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => ({
        from: (table: string) => {
          if (table === "agents") return agentsQuery([ACTIVE_AGENT]);
          if (table === "items") {
            return itemsQueryScoped(all, { inCalls, terminal: "order" });
          }
          if (table === "item_events") return eventsQuery();
          throw new Error(`unexpected ${table}`);
        },
      }),
    }));

    const { loadHeldItems } = await import("@/lib/read/data");
    const rows = await loadHeldItems();
    expect(inCalls.some((c) => c[0] === "agent_id")).toBe(true);
    expect(rows.map((r) => r.id)).toEqual([ITEM_ACTIVE]);
  });

  it("loadOpenApprovals applies .in before limit so archived rows cannot eat slots", async () => {
    mockAuth();
    const inCalls: unknown[][] = [];
    const limitCalls: number[] = [];
    // 25 archived + 3 active: post-filter would return ≤0 if limit=20 ate slots.
    const all = [
      ...Array.from({ length: 25 }, (_, i) =>
        baseItem(
          `cccccccc-cccc-4ccc-8ccc-${String(i).padStart(12, "0")}`,
          ARCHIVED_ID,
        ),
      ),
      baseItem("dddddddd-dddd-4ddd-8ddd-000000000001", ACTIVE_ID),
      baseItem("dddddddd-dddd-4ddd-8ddd-000000000002", ACTIVE_ID),
      baseItem("dddddddd-dddd-4ddd-8ddd-000000000003", ACTIVE_ID),
    ];

    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => ({
        from: (table: string) => {
          if (table === "agents") return agentsQuery([ACTIVE_AGENT]);
          if (table === "items") {
            const q: Record<string, unknown> = {};
            let scoped = all;
            let limited = false;
            q.select = () => q;
            q.eq = () => q;
            q.in = (...args: unknown[]) => {
              inCalls.push(args);
              if (args[0] === "agent_id" && Array.isArray(args[1])) {
                const ids = new Set(args[1] as string[]);
                scoped = all.filter((row) => ids.has(row.agent_id));
              }
              return q;
            };
            q.order = () => q;
            q.limit = (n: number) => {
              limitCalls.push(n);
              limited = true;
              return Promise.resolve({
                data: scoped.slice(0, n),
                error: null,
              });
            };
            // Guard: if someone terminates without limit, still return scoped.
            void limited;
            return q;
          }
          if (table === "item_events") return eventsQuery();
          throw new Error(`unexpected ${table}`);
        },
      }),
    }));

    const { loadOpenApprovals } = await import("@/lib/read/data");
    const rows = await loadOpenApprovals(20);
    expect(inCalls[0]?.[0]).toBe("agent_id");
    expect(inCalls[0]?.[1]).toEqual([ACTIVE_ID]);
    expect(limitCalls).toEqual([20]);
    expect(rows).toHaveLength(3);
    expect(rows.every((r) => r.agent_id === ACTIVE_ID)).toBe(true);
  });

  it("list loaders return archived-agent items again after restore", async () => {
    mockAuth();
    const restoredAgent: AgentRow = {
      ...ACTIVE_AGENT,
      id: ARCHIVED_ID,
      slug: "beta",
      name: "乙",
    };
    const all = [
      baseItem(ITEM_ACTIVE, ACTIVE_ID, "todo"),
      baseItem(ITEM_ARCHIVED, ARCHIVED_ID, "todo"),
    ];
    const inCalls: unknown[][] = [];
    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => ({
        from: (table: string) => {
          if (table === "agents") {
            return agentsQuery([ACTIVE_AGENT, restoredAgent]);
          }
          if (table === "items") {
            return itemsQueryScoped(all, { inCalls, terminal: "order" });
          }
          if (table === "item_events") return eventsQuery();
          throw new Error(`unexpected ${table}`);
        },
      }),
    }));

    const { loadAllItems, loadHeldItems, loadItemsByKind } = await import(
      "@/lib/read/data"
    );
    const allRows = await loadAllItems();
    expect(inCalls[0]?.[1]).toEqual(
      expect.arrayContaining([ACTIVE_ID, ARCHIVED_ID]),
    );
    expect(allRows.map((r) => r.id).sort()).toEqual(
      [ITEM_ACTIVE, ITEM_ARCHIVED].sort(),
    );

    inCalls.length = 0;
    const byKind = await loadItemsByKind("todo", "open");
    expect(inCalls.some((c) => c[0] === "agent_id")).toBe(true);
    expect(byKind.map((r) => r.id).sort()).toEqual(
      [ITEM_ACTIVE, ITEM_ARCHIVED].sort(),
    );

    inCalls.length = 0;
    const held = await loadHeldItems();
    expect(inCalls.some((c) => c[0] === "agent_id")).toBe(true);
    expect(held.map((r) => r.id).sort()).toEqual(
      [ITEM_ACTIVE, ITEM_ARCHIVED].sort(),
    );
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

describe("GET /api/items excludes archived agents", () => {
  beforeEach(() => {
    vi.resetModules();
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role";
    process.env.SESSION_SECRET = "test-session-secret-at-least-32-chars!!";
  });

  it("scopes select with .in(agent_id, activeIds)", async () => {
    const inCalls: unknown[][] = [];
    vi.doMock("@/lib/auth-guard", () => ({
      requireSession: async () => ({ ok: true }),
    }));
    vi.doMock("@/lib/require-request", () => ({
      requireRequest: async () => undefined,
    }));
    vi.doMock("@/lib/read", async () => {
      const actual = await vi.importActual<typeof import("@/lib/read")>(
        "@/lib/read",
      );
      return {
        ...actual,
        loadActiveAgentIds: async () => [ACTIVE_ID],
      };
    });
    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => ({
        from: (table: string) => {
          if (table !== "items") throw new Error(`unexpected ${table}`);
          const q: Record<string, unknown> = {};
          q.select = () => q;
          q.in = (...args: unknown[]) => {
            inCalls.push(args);
            return q;
          };
          q.eq = () => q;
          q.order = async () => ({
            data: [baseItem(ITEM_ACTIVE, ACTIVE_ID, "todo")],
            error: null,
          });
          return q;
        },
      }),
    }));

    const { GET } = await import("@/app/api/items/route");
    const res = await GET(new Request("https://nopaiseh.com/api/items"));
    expect(res.status).toBe(200);
    expect(inCalls).toEqual([["agent_id", [ACTIVE_ID]]]);
    const body = (await res.json()) as { items: Array<{ id: string }> };
    expect(body.items.map((i) => i.id)).toEqual([ITEM_ACTIVE]);
  });
});

describe("POST /api/items/:id/decision archived agent", () => {
  beforeEach(() => {
    vi.resetModules();
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role";
    process.env.SESSION_SECRET = "test-session-secret-at-least-32-chars!!";
    process.env.WEBAUTHN_ORIGINS = "https://nopaiseh.com";
  });

  it("returns 404 when the item's agent is archived", async () => {
    const { computeContentHash } = await import("@/lib/content-hash");
    const hash = computeContentHash({
      kind: "approval",
      title: "t",
      body: "b",
      options: [{ key: "yes", label: "Yes" }],
      source_url: null,
      due_at: null,
    });

    vi.doMock("@/lib/origin", () => ({
      assertSameOrigin: () => ({ ok: true }),
    }));
    vi.doMock("@/lib/auth-guard", () => ({
      requireSession: async () => ({ ok: true }),
    }));
    vi.doMock("@/lib/require-request", () => ({
      requireRequest: async () => undefined,
    }));
    vi.doMock("@/lib/passkey-step-up", () => ({
      consumePasskeyAssertion: async () => ({
        ok: true,
        credentialId: "cred",
      }),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => ({
        from: (table: string) => {
          if (table !== "items") throw new Error(`unexpected ${table}`);
          const q: Record<string, unknown> = {};
          q.select = () => q;
          q.eq = () => q;
          q.is = (...args: unknown[]) => {
            expect(args[0]).toBe("agents.archived_at");
            expect(args[1]).toBe(null);
            return q;
          };
          q.maybeSingle = async () => ({ data: null, error: null });
          return q;
        },
        rpc: vi.fn(),
      }),
    }));

    const { POST } = await import("@/app/api/items/[id]/decision/route");
    const res = await POST(
      new Request(
        `https://nopaiseh.com/api/items/${ITEM_ARCHIVED}/decision`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin: "https://nopaiseh.com",
          },
          body: JSON.stringify({
            action: "approve",
            content_hash: hash,
            option_key: "yes",
            challenge_id: "11111111-1111-4111-8111-111111111111",
            assertion: { id: "cred" },
          }),
        },
      ),
      { params: Promise.resolve({ id: ITEM_ARCHIVED }) },
    );
    expect(res.status).toBe(404);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe("item not found");
  });
});

describe("overlay inert ref-count", () => {
  beforeEach(() => {
    resetOverlayInertForTest();
    document.body.innerHTML = "";
  });

  afterEach(() => {
    resetOverlayInertForTest();
    document.body.innerHTML = "";
  });

  it("keeps background inert until the last stacked overlay closes", () => {
    const bg = document.createElement("div");
    bg.className = "qj-app";
    document.body.appendChild(bg);
    const overlay1 = document.createElement("div");
    overlay1.className = "qj-overlay";
    document.body.appendChild(overlay1);
    const overlay2 = document.createElement("div");
    overlay2.className = "qj-overlay";
    document.body.appendChild(overlay2);

    const clear1 = applyOverlayBackgroundInert(true, overlay1);
    expect(bg.inert).toBe(true);
    const clear2 = applyOverlayBackgroundInert(true, overlay2);
    expect(bg.inert).toBe(true);

    clear1();
    expect(bg.inert).toBe(true);
    clear2();
    expect(bg.inert).toBe(false);
  });
});
