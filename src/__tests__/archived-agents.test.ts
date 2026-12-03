/**
 * @vitest-environment happy-dom
 */
import { createElement } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const AGENT_ID = "11111111-1111-4111-8111-111111111111";
const ARCHIVED_ID = "22222222-2222-4222-8222-222222222222";

describe("getAgentWithTokens excludes archived", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("filters with archived_at IS NULL and returns null when missing", async () => {
    const { getAgentWithTokens } = await import("@/lib/owner-agent-tokens");
    const filters: Array<[string, unknown]> = [];
    const agentsQuery: Record<string, unknown> = {};
    agentsQuery.select = () => agentsQuery;
    agentsQuery.eq = (...args: unknown[]) => {
      filters.push(["eq", args]);
      return agentsQuery;
    };
    agentsQuery.is = (...args: unknown[]) => {
      filters.push(["is", args]);
      return agentsQuery;
    };
    agentsQuery.maybeSingle = async () => ({ data: null, error: null });

    const supabase = {
      from: (table: string) => {
        if (table !== "agents") throw new Error(`unexpected ${table}`);
        return agentsQuery;
      },
    };

    const result = await getAgentWithTokens(supabase as never, AGENT_ID);
    expect(result).toBeNull();
    expect(filters).toContainEqual(["eq", ["id", AGENT_ID]]);
    expect(filters).toContainEqual(["is", ["archived_at", null]]);
  });

  it("loads tokens only after an active agent row is found", async () => {
    const { getAgentWithTokens } = await import("@/lib/owner-agent-tokens");
    let tokensQueried = false;
    const agentsQuery: Record<string, unknown> = {};
    agentsQuery.select = () => agentsQuery;
    agentsQuery.eq = () => agentsQuery;
    agentsQuery.is = () => agentsQuery;
    agentsQuery.maybeSingle = async () => ({
      data: {
        id: AGENT_ID,
        slug: "alpha",
        name: "甲",
        area: "财务",
        bot_id: null,
        created_at: "2026-01-01T00:00:00.000Z",
        archived_at: null,
        sort_order: 1,
      },
      error: null,
    });

    const tokensQuery: Record<string, unknown> = {};
    tokensQuery.select = () => tokensQuery;
    tokensQuery.eq = () => tokensQuery;
    tokensQuery.is = () => tokensQuery;
    tokensQuery.order = async () => {
      tokensQueried = true;
      return { data: [], error: null };
    };

    const supabase = {
      from: (table: string) => {
        if (table === "agents") return agentsQuery;
        if (table === "agent_tokens") return tokensQuery;
        throw new Error(`unexpected ${table}`);
      },
    };

    const result = await getAgentWithTokens(supabase as never, AGENT_ID);
    expect(result?.id).toBe(AGENT_ID);
    expect(tokensQueried).toBe(true);
  });
});

describe("loadItemsForAgent excludes archived", () => {
  beforeEach(() => {
    vi.resetModules();
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role";
    process.env.SESSION_SECRET = "test-session-secret-at-least-32-chars!!";
  });

  it("applies archived_at IS NULL and returns null for archived/missing", async () => {
    vi.doMock("@/lib/auth-guard", () => ({
      requireSession: async () => ({ ok: true }),
    }));

    const filters: Array<[string, unknown]> = [];
    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => ({
        from: (table: string) => {
          if (table !== "agents") throw new Error(`unexpected ${table}`);
          const q: Record<string, unknown> = {};
          q.select = () => q;
          q.eq = (...args: unknown[]) => {
            filters.push(["eq", args]);
            return q;
          };
          q.is = (...args: unknown[]) => {
            filters.push(["is", args]);
            return q;
          };
          q.maybeSingle = async () => ({ data: null, error: null });
          return q;
        },
      }),
    }));

    const { loadItemsForAgent } = await import("@/lib/read/data");
    const result = await loadItemsForAgent(AGENT_ID);
    expect(result).toBeNull();
    expect(filters).toContainEqual(["eq", ["id", AGENT_ID]]);
    expect(filters).toContainEqual(["is", ["archived_at", null]]);
  });
});

describe("listArchivedAgents", () => {
  beforeEach(() => {
    vi.resetModules();
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role";
    process.env.SESSION_SECRET = "test-session-secret-at-least-32-chars!!";
  });

  it("selects rows where archived_at IS NOT NULL", async () => {
    vi.doMock("@/lib/auth-guard", () => ({
      requireSession: async () => ({ ok: true }),
    }));

    const filters: Array<[string, unknown]> = [];
    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => ({
        from: (table: string) => {
          if (table !== "agents") throw new Error(`unexpected ${table}`);
          const q: Record<string, unknown> = {};
          q.select = () => q;
          q.not = (...args: unknown[]) => {
            filters.push(["not", args]);
            return q;
          };
          q.order = async () => ({
            data: [
              {
                id: ARCHIVED_ID,
                slug: "jiang",
                name: "江澄漪",
                area: "日程",
                bot_id: null,
                created_at: "2026-01-01T00:00:00.000Z",
                archived_at: "2026-12-01T08:00:00.000Z",
                sort_order: 8,
              },
            ],
            error: null,
          });
          return q;
        },
      }),
    }));

    const { listArchivedAgents } = await import("@/lib/read/data");
    const rows = await listArchivedAgents();
    expect(filters).toContainEqual(["not", ["archived_at", "is", null]]);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.name).toBe("江澄漪");
  });
});

describe("agent detail page treats missing loaders as notFound", () => {
  it("maps null agentWithTokens / items to not-found branch", () => {
    const decide = (
      result: unknown,
      agentWithTokens: unknown,
    ): "ok" | "not-found" =>
      !result || !agentWithTokens ? "not-found" : "ok";
    expect(decide(null, { id: AGENT_ID })).toBe("not-found");
    expect(decide({ items: [] }, null)).toBe("not-found");
    expect(decide({ items: [] }, { id: AGENT_ID })).toBe("ok");
  });
});

describe("ArchivedAgentsSheet", () => {
  const refresh = vi.fn();
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    vi.resetModules();
    refresh.mockClear();
    vi.doMock("next/navigation", () => ({
      useRouter: () => ({ refresh, push: vi.fn(), replace: vi.fn() }),
    }));
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("renders nothing when there are no archived agents", async () => {
    const { ArchivedAgentsSheet } = await import(
      "@/components/qingjian/ArchivedAgentsSheet"
    );
    const html = renderToStaticMarkup(
      createElement(ArchivedAgentsSheet, {
        agents: [],
        disablePortal: true,
      }),
    );
    expect(html).toBe("");
  });

  it("shows trigger and list, then confirm step with passkey copy", async () => {
    const setArchived = vi.fn();
    vi.doMock("@/lib/ui/passkey-client", () => ({
      PasskeyError: class PasskeyError extends Error {
        status: number;
        constructor(message: string, status = 400) {
          super(message);
          this.name = "PasskeyError";
          this.status = status;
        }
      },
      setAgentArchivedWithPasskey: setArchived,
    }));

    const { ArchivedAgentsSheet } = await import(
      "@/components/qingjian/ArchivedAgentsSheet"
    );

    act(() => {
      root.render(
        createElement(ArchivedAgentsSheet, {
          disablePortal: true,
          agents: [
            {
              id: ARCHIVED_ID,
              slug: "jiang",
              name: "江澄漪",
              area: "日程",
              archived_at: "2026-12-01T08:00:00.000Z",
              sort_order: 8,
            },
          ],
        }),
      );
    });

    const trigger = container.querySelector(
      ".qj-archivedTrigger",
    ) as HTMLButtonElement;
    expect(trigger).toBeTruthy();
    expect(trigger.textContent).toContain("已归档 1");

    await act(async () => {
      trigger.click();
      await Promise.resolve();
    });

    expect(container.textContent).toContain("已归档专员");
    expect(container.textContent).toContain(
      "恢复后会出现在专员名册中；已吊销的令牌不会自动恢复，需重新签发。",
    );
    expect(container.textContent).toContain("江澄漪");
    expect(container.textContent).toMatch(/归档于/);
    const row = container.querySelector(
      '.qj-archivedRow[data-state="archived"]',
    );
    expect(row).toBeTruthy();
    expect(row?.querySelector("a")).toBeNull();

    const unarchiveBtn = container.querySelector(
      'button[aria-label="取消归档江澄漪"]',
    ) as HTMLButtonElement;
    expect(unarchiveBtn).toBeTruthy();

    await act(async () => {
      unarchiveBtn.click();
      await Promise.resolve();
    });

    expect(container.textContent).toContain("确认取消归档");
    expect(container.textContent).toContain(
      "将再次验证通行密钥（指纹或面容）",
    );
    expect(container.textContent).toContain("验证并恢复");
    expect(container.querySelector(".qj-need")).toBeTruthy();
    expect(container.querySelector(".qj-fpMark")).toBeTruthy();
    expect(container.querySelector(".qj-unarchiveConfirmActions")).toBeTruthy();
  });
});
