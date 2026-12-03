import { beforeEach, describe, expect, it, vi } from "vitest";

describe("loadAgents vs loadAgentsIncludingArchived", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("loadAgents filters archived_at IS NULL (pickers)", async () => {
    const isCalls: unknown[][] = [];
    vi.doMock("@/lib/auth-guard", () => ({
      requireSession: async () => ({ ok: true }),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => ({
        from: () => ({
          select: () => ({
            is: (...args: unknown[]) => {
              isCalls.push(args);
              return {
                order: () => ({
                  order: async () => ({
                    data: [
                      {
                        id: "active",
                        slug: "a",
                        name: "活跃",
                        area: "",
                        bot_id: null,
                        created_at: "2026-01-01T00:00:00.000Z",
                        archived_at: null,
                        sort_order: 1,
                      },
                    ],
                    error: null,
                  }),
                }),
              };
            },
          }),
        }),
      }),
    }));

    const { loadAgents } = await import("@/lib/read/data");
    const agents = await loadAgents();
    expect(isCalls[0]).toEqual(["archived_at", null]);
    expect(agents).toHaveLength(1);
    expect(agents[0]?.id).toBe("active");
  });

  it("loadAgentsIncludingArchived does not filter archived", async () => {
    let usedIs = false;
    vi.doMock("@/lib/auth-guard", () => ({
      requireSession: async () => ({ ok: true }),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => ({
        from: () => ({
          select: () => ({
            is: () => {
              usedIs = true;
              return {
                order: () => ({
                  order: async () => ({ data: [], error: null }),
                }),
              };
            },
            order: () => ({
              order: async () => ({
                data: [
                  {
                    id: "active",
                    slug: "a",
                    name: "活跃",
                    area: "",
                    bot_id: null,
                    created_at: "2026-01-01T00:00:00.000Z",
                    archived_at: null,
                    sort_order: 1,
                  },
                  {
                    id: "arch",
                    slug: "b",
                    name: "归档",
                    area: "",
                    bot_id: null,
                    created_at: "2026-01-01T00:00:00.000Z",
                    archived_at: "2026-12-01T00:00:00.000Z",
                    sort_order: 2,
                  },
                ],
                error: null,
              }),
            }),
          }),
        }),
      }),
    }));

    const { loadAgentsIncludingArchived } = await import("@/lib/read/data");
    const agents = await loadAgentsIncludingArchived();
    expect(usedIs).toBe(false);
    expect(agents.map((a) => a.id)).toEqual(["active", "arch"]);
  });
});
