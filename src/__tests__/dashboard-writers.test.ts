/**
 * Owner dashboard writers API (many-to-many) + backfill + write gate.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { backfillDashboardWriters } from "@/lib/dashboard/writers";
import {
  mockAgentTokenDashboardsAllowAny,
  mockDashboardWritersFrom,
} from "./helpers/dashboard-writer-mock";

const AGENT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const AGENT_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const SECTION_ID = "11111111-1111-4111-8111-111111111111";
const KEY_V1 = Buffer.alloc(32, 1).toString("base64");

beforeEach(() => {
  vi.resetModules();
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role";
  process.env.SESSION_SECRET = "test-session-secret-at-least-32-chars!!";
  process.env.FIELD_ENCRYPTION_KEY = KEY_V1;
});

afterEach(() => {
  vi.resetModules();
  vi.restoreAllMocks();
});

describe("backfillDashboardWriters (many-to-many)", () => {
  it("ordinary cats: all owners; unique cpf owner → cpf+bank only; travel skipped", () => {
    expect(
      backfillDashboardWriters([
        { category: "CPF", agent_id: AGENT_A },
        { category: "travel", agent_id: AGENT_B },
        { category: "bank", agent_id: AGENT_B },
        { category: "ops", agent_id: AGENT_B },
      ]),
    ).toEqual([
      { category: "bank", agent_id: AGENT_A },
      { category: "cpf", agent_id: AGENT_A },
      { category: "ops", agent_id: AGENT_B },
    ]);
  });

  it("multi cpf owners → skip cpf/bank/travel entirely", () => {
    expect(
      backfillDashboardWriters([
        { category: "cpf", agent_id: AGENT_A },
        { category: "cpf", agent_id: AGENT_B },
        { category: "bank", agent_id: AGENT_A },
        { category: "travel", agent_id: AGENT_B },
      ]),
    ).toEqual([]);
  });
});

describe("two writers may both write; remove → 403", () => {
  it("both listed agents can POST sections; removed agent is denied", async () => {
    for (const [agentId, writers, expected] of [
      [AGENT_A, { bank: [AGENT_A, AGENT_B] }, 201],
      [AGENT_B, { bank: [AGENT_A, AGENT_B] }, 201],
      [AGENT_B, { bank: [AGENT_A] }, 403],
      [AGENT_A, {}, 403],
    ] as const) {
      vi.resetModules();
      process.env.FIELD_ENCRYPTION_KEY = KEY_V1;
      vi.doMock("@/lib/require-request", () => ({
        requireRequest: async () => undefined,
      }));
      vi.doMock("@/lib/agent-service", () => ({
        resolveAgentFromRequest: async () => ({
          ok: true,
          agent: {
            agentId,
            tokenId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
            tokenHash: "hash",
          },
        }),
      }));
      vi.doMock("@/lib/supabase/server", () => ({
        getServiceClient: () => ({
          from: (table: string) => {
            if (table === "dashboard_writers") {
              return mockDashboardWritersFrom(writers);
            }

          if (table === "agent_token_dashboards") {
            return mockAgentTokenDashboardsAllowAny();
          }
            if (table === "dashboard_sections") {
              return {
                insert: () => ({
                  select: () => ({
                    single: async () => ({
                      data: {
                        id: SECTION_ID,
                        category: "bank",
                        sort_order: 0,
                        agent_id: agentId,
                      },
                      error: null,
                    }),
                  }),
                }),
              };
            }
            throw new Error(table);
          },
        }),
      }));
      const { POST } = await import("@/app/api/agent/dashboard/sections/route");
      const res = await POST(
        new Request("http://localhost/api/agent/dashboard/sections", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ category: "bank" }),
        }),
      );
      expect(res.status, String(agentId)).toBe(expected);
    }
  });
});

describe("owner dashboard writers API", () => {
  it("GET requires session", async () => {
    vi.doMock("@/lib/origin", () => ({
      assertSameOrigin: () => ({ ok: true }),
      assertSameOriginGet: () => ({ ok: true }),
    }));
    vi.doMock("@/lib/auth-guard", () => ({
      requireSession: async () => ({
        ok: false,
        status: 401,
        error: "unauthorized",
      }),
    }));
    vi.doMock("@/lib/require-request", () => ({
      requireRequest: async () => undefined,
    }));

    const { GET } = await import("@/app/api/owner/dashboard/writers/route");
    const res = await GET(
      new Request("https://nopaiseh.com/api/owner/dashboard/writers", {
        headers: { origin: "https://nopaiseh.com" },
      }),
    );
    expect(res.status).toBe(401);
  });

  it("agent bearer cannot call owner writers GET", async () => {
    vi.doMock("@/lib/origin", () => ({
      assertSameOrigin: () => ({ ok: true }),
      assertSameOriginGet: () => ({ ok: true }),
    }));
    vi.doMock("@/lib/auth-guard", () => ({
      requireSession: async () => ({
        ok: false,
        status: 401,
        error: "unauthorized",
      }),
    }));
    vi.doMock("@/lib/require-request", () => ({
      requireRequest: async () => undefined,
    }));

    const { GET } = await import("@/app/api/owner/dashboard/writers/route");
    const res = await GET(
      new Request("https://nopaiseh.com/api/owner/dashboard/writers", {
        headers: {
          origin: "https://nopaiseh.com",
          authorization: "Bearer xjg_at_fake",
        },
      }),
    );
    expect(res.status).toBe(401);
  });
});
