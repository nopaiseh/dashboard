/**
 * Subscription dashboard backend: whitelist, strict payloads, privacy,
 * duplicate block_key → 409, PATCH requires block_key.
 * All amounts / keys are FAKE fixtures — never real data.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isBlockKeyAllowedForCategory } from "@/lib/dashboard/block-key-policy";
import {
  containsSingaporeNricOrFin,
  isForbiddenDashboardIdentifierKey,
  stringContainsLongDigitRun,
} from "@/lib/dashboard/nric-guard";
import { parseDashboardBlockPayload } from "@/lib/dashboard/parse-payload";
import {
  expectedSubscriptionBlockType,
  parseSubscriptionBlockPayload,
} from "@/lib/dashboard/subscription-validation";
import {
  DASHBOARD_BLOCK_KEY_CONFLICT_ERROR,
  DASHBOARD_INVALID_PAYLOAD_ERROR,
} from "@/lib/dashboard/write-errors";
import { encryptBlockPayload } from "@/lib/dashboard/crypto";
import { resetFieldKeyringCache } from "@/lib/crypto/fields-core";
import { backfillDashboardWriters } from "@/lib/dashboard/writers";
import {
  SUBSCRIPTION_BLOCK_KEYS,
  isSubscriptionBlockKey,
} from "@/lib/subscription-block-keys";
import {
  mockAgentTokenDashboardsAllowAny,
  mockAgentTokenDashboardsFrom,
  mockDashboardWritersFrom,
} from "./helpers/dashboard-writer-mock";

const KEY_V1 = Buffer.alloc(32, 1).toString("base64");
const SECTION_ID = "11111111-1111-4111-8111-111111111111";
const BLOCK_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const OTHER_BLOCK_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const AGENT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const AGENT_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const TOKEN_A = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

/** FAKE metric — not a real balance. */
const FAKE_MONTH_PAYLOAD = {
  block_key: "sub_total_month" as const,
  title: "月费合计",
  value: 86.4,
  label: "截至 2027-04-01",
  unit: "S$" as const,
};

const FAKE_CONCLUSION = {
  block_key: "sub_conclusion" as const,
  title: "在役 1 项（FAKE）",
  text: "示意摘要",
};

function setEnv() {
  for (const name of [
    "FIELD_ENCRYPTION_KEY",
    "FIELD_ENCRYPTION_KEY_V1",
    "FIELD_ENCRYPTION_KEY_V2",
    "FIELD_ENCRYPTION_KEY_CURRENT",
    "FIELD_ENCRYPTION_KEYS",
    "NODE_ENV",
  ]) {
    delete process.env[name];
  }
  process.env.FIELD_ENCRYPTION_KEY = KEY_V1;
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role";
  process.env.SESSION_SECRET = "test-session-secret-at-least-32-chars!!";
  resetFieldKeyringCache();
}

beforeEach(() => {
  setEnv();
});

afterEach(() => {
  vi.resetModules();
  vi.restoreAllMocks();
  resetFieldKeyringCache();
});

describe("subscription block_key whitelist (10 keys)", () => {
  it("lists exactly 10 subscription keys", () => {
    expect(SUBSCRIPTION_BLOCK_KEYS).toHaveLength(10);
    for (const key of SUBSCRIPTION_BLOCK_KEYS) {
      expect(isSubscriptionBlockKey(key)).toBe(true);
      expect(isBlockKeyAllowedForCategory("subscription", key)).toBe(true);
    }
  });

  it("rejects cross-category keys", () => {
    expect(isBlockKeyAllowedForCategory("subscription", "bank_acc_hsbc")).toBe(
      false,
    );
    expect(isBlockKeyAllowedForCategory("subscription", "cpf_acc_oa")).toBe(
      false,
    );
    expect(isBlockKeyAllowedForCategory("bank", "sub_conclusion")).toBe(false);
    expect(isBlockKeyAllowedForCategory("cpf", "sub_total_month")).toBe(false);
  });

  it("parseDashboardBlockPayload accepts all 10 keys (FAKE)", () => {
    const samples: Array<{
      key: (typeof SUBSCRIPTION_BLOCK_KEYS)[number];
      type: ReturnType<typeof expectedSubscriptionBlockType>;
      payload: Record<string, unknown>;
    }> = [
      {
        key: "sub_conclusion",
        type: "text",
        payload: FAKE_CONCLUSION,
      },
      {
        key: "sub_total_month",
        type: "metric",
        payload: FAKE_MONTH_PAYLOAD,
      },
      {
        key: "sub_total_year",
        type: "metric",
        payload: {
          block_key: "sub_total_year",
          title: "年化合计",
          value: 1000,
          label: "截至 2027-04-01",
          unit: "S$",
        },
      },
      {
        key: "sub_next30",
        type: "list",
        payload: {
          block_key: "sub_next30",
          title: "未来 30 天",
          items: [
            JSON.stringify({
              service: "FAKE Cloud",
              amount: 12,
              currency: "SGD",
              date: "2027-04-08",
              remind_on: "2027-04-05",
              pay: "card_hsbc",
            }),
          ],
        },
      },
      {
        key: "sub_all",
        type: "list",
        payload: {
          block_key: "sub_all",
          title: "全部",
          items: [
            JSON.stringify({
              service: "FAKE Cloud",
              category: "cloud",
              amount: 12,
              currency: "SGD",
              cycle: "monthly",
              monthly_sgd: 12,
              next_renewal: "2027-04-08",
              pay: "card_hsbc",
              auto_renew: true,
              flag: "none",
            }),
          ],
        },
      },
      {
        key: "sub_by_category",
        type: "chart_series",
        payload: {
          block_key: "sub_by_category",
          title: "分布",
          series: [{ t: "cloud", v: 12 }],
        },
      },
      {
        key: "sub_by_card",
        type: "list",
        payload: {
          block_key: "sub_by_card",
          title: "支付",
          items: [
            JSON.stringify({
              pay: "card_hsbc",
              monthly_sgd: 12,
              count: 1,
            }),
          ],
        },
      },
      {
        key: "sub_review",
        type: "list",
        payload: {
          block_key: "sub_review",
          title: "复核",
          items: [
            JSON.stringify({
              service: "FAKE Cloud",
              reason: "unused",
              note: "示意",
            }),
          ],
        },
      },
      {
        key: "sub_todos",
        type: "list",
        payload: {
          block_key: "sub_todos",
          title: "待办",
          items: [
            JSON.stringify({
              title: "核对",
              sub: "示意",
              due: "2027-04-10",
            }),
          ],
        },
      },
      {
        key: "sub_assumptions",
        type: "text",
        payload: {
          block_key: "sub_assumptions",
          title: "估算说明",
          text: "示意口径",
        },
      },
    ];

    expect(samples).toHaveLength(10);
    for (const sample of samples) {
      const parsed = parseDashboardBlockPayload(
        sample.type,
        sample.payload,
        "subscription",
      );
      expect(parsed.ok, sample.key).toBe(true);
      expect(expectedSubscriptionBlockType(sample.key)).toBe(sample.type);
    }
  });

  it("rejects extra fields via .strict()", () => {
    expect(
      parseSubscriptionBlockPayload(
        "metric",
        { ...FAKE_MONTH_PAYLOAD, extra: 1 },
        "sub_total_month",
      ).ok,
    ).toBe(false);
    expect(
      parseDashboardBlockPayload(
        "metric",
        { ...FAKE_MONTH_PAYLOAD, headline: "nope" },
        "subscription",
      ).ok,
    ).toBe(false);
  });

  it("rejects list items above 50", () => {
    const items = Array.from({ length: 51 }, (_, i) =>
      JSON.stringify({
        service: `FAKE ${i}`,
        amount: 1,
        currency: "SGD",
        date: "2027-04-08",
        remind_on: "2027-04-05",
        pay: "unknown",
      }),
    );
    expect(
      parseSubscriptionBlockPayload(
        "list",
        { block_key: "sub_next30", title: "x", items },
        "sub_next30",
      ).ok,
    ).toBe(false);
  });

  it("rejects non-calendar dates such as 2026-02-30", () => {
    expect(
      parseSubscriptionBlockPayload(
        "list",
        {
          block_key: "sub_next30",
          title: "x",
          items: [
            JSON.stringify({
              service: "FAKE",
              amount: 1,
              currency: "SGD",
              date: "2026-02-30",
              remind_on: "2026-02-28",
              pay: "unknown",
            }),
          ],
        },
        "sub_next30",
      ).ok,
    ).toBe(false);
    expect(
      parseSubscriptionBlockPayload(
        "list",
        {
          block_key: "sub_todos",
          title: "x",
          items: [
            JSON.stringify({
              title: "FAKE",
              sub: "",
              due: "2026-02-30",
            }),
          ],
        },
        "sub_todos",
      ).ok,
    ).toBe(false);
    expect(
      parseSubscriptionBlockPayload(
        "list",
        {
          block_key: "sub_next30",
          title: "x",
          items: [
            JSON.stringify({
              service: "FAKE",
              amount: 1,
              currency: "SGD",
              date: "2026-02-28",
              remind_on: "2026-02-27",
              pay: "unknown",
            }),
          ],
        },
        "sub_next30",
      ).ok,
    ).toBe(true);
  });

  it("requires block_key on subscription partition (PATCH path)", () => {
    expect(
      parseDashboardBlockPayload(
        "metric",
        {
          title: "月费合计",
          value: 1,
          label: "截至 2027-04-01",
          unit: "S$",
        },
        "subscription",
      ).ok,
    ).toBe(false);
  });
});

describe("subscription writers backfill (travel-like)", () => {
  it("never auto-backfills subscription (owner assigns like travel)", () => {
    expect(
      backfillDashboardWriters([
        { category: "subscription", agent_id: AGENT_A },
        { category: "subscription", agent_id: AGENT_B },
        { category: "travel", agent_id: AGENT_A },
        { category: "cpf", agent_id: AGENT_A },
      ]),
    ).toEqual([
      { category: "bank", agent_id: AGENT_A },
      { category: "cpf", agent_id: AGENT_A },
    ]);
  });
});

describe("subscription privacy (forbidden keys + 9+ digits)", () => {
  it("blocks forbidden key names including last4-style and contact keys", () => {
    for (const key of [
      "last4",
      "cardNo",
      "card_number",
      "password",
      "account_number",
      "email",
      "mobile",
      "token",
      "username",
      "account",
    ]) {
      expect(isForbiddenDashboardIdentifierKey(key)).toBe(true);
      expect(containsSingaporeNricOrFin({ [key]: "x" })).toBe(true);
    }
    // travel emergency[].phone remains a legitimate key — not forbidden.
    expect(isForbiddenDashboardIdentifierKey("phone")).toBe(false);
  });

  it("blocks 9+ consecutive digits without echoing", () => {
    expect(stringContainsLongDigitRun("12345678")).toBe(false);
    expect(stringContainsLongDigitRun("123456789")).toBe(true);
    expect(
      containsSingaporeNricOrFin({
        text: "ref 123456789",
      }),
    ).toBe(true);
  });

  it("does not false-positive FAKE amounts / dates", () => {
    expect(
      containsSingaporeNricOrFin({
        title: "月费",
        value: 86.4,
        unit: "S$",
        label: "截至 2027-04-01",
        text: "每月折合 S$86.40",
      }),
    ).toBe(false);
  });
});

describe("subscription write routes (POST / PATCH)", () => {
  function mockAuth(agentId = AGENT_A) {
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
  }

  it("token without subscription category → 403 even when agent is writer", async () => {
    mockAuth();
    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => ({
        from: (table: string) => {
          if (table === "dashboard_writers") {
            return mockDashboardWritersFrom({ subscription: AGENT_A });
          }
          if (table === "agent_token_dashboards") {
            // Token allows travel/bank only — not subscription.
            return mockAgentTokenDashboardsFrom({
              [TOKEN_A]: ["travel", "bank"],
            });
          }
          if (table === "dashboard_sections") {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: SECTION_ID,
                      category: "subscription",
                      sort_order: 0,
                      agent_id: AGENT_A,
                      created_at: "2027-01-01T00:00:00.000Z",
                      updated_at: "2027-01-01T00:00:00.000Z",
                    },
                    error: null,
                  }),
                }),
              }),
            };
          }
          throw new Error(`unexpected table ${table}`);
        },
        rpc: async () => {
          throw new Error("rpc should not run");
        },
      }),
    }));

    const { POST } = await import("@/app/api/agent/dashboard/blocks/route");
    const res = await POST(
      new Request("http://localhost/api/agent/dashboard/blocks", {
        method: "POST",
        headers: {
          authorization: "Bearer xjg_at_test",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          section_id: SECTION_ID,
          block_type: "metric",
          payload: FAKE_MONTH_PAYLOAD,
        }),
      }),
    );
    expect(res.status).toBe(403);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe("forbidden");
    expect(JSON.stringify(body)).not.toMatch(/subscription|travel|bank/);
  });

  it("token of an archived agent is rejected", async () => {
    vi.doMock("@/lib/require-request", () => ({
      requireRequest: async () => undefined,
    }));
    // Production auth treats archived-agent tokens as invalid (401).
    vi.doMock("@/lib/agent-service", () => ({
      resolveAgentFromRequest: async () => ({
        ok: false,
        status: 401,
        error: "invalid token",
      }),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => ({
        from: () => {
          throw new Error("should not reach db after archived auth reject");
        },
      }),
    }));

    const { POST } = await import(
      "@/app/api/agent/dashboard/sections/route"
    );
    const res = await POST(
      new Request("http://localhost/api/agent/dashboard/sections", {
        method: "POST",
        headers: {
          authorization: "Bearer xjg_at_archived",
          "content-type": "application/json",
        },
        body: JSON.stringify({ category: "subscription" }),
      }),
    );
    expect(res.status).toBe(401);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe("invalid token");
  });

  it("writer may create subscription section; non-writer → 403", async () => {
    for (const [agentId, writers, expected] of [
      [AGENT_A, { subscription: AGENT_A }, 201],
      [AGENT_B, { subscription: AGENT_A }, 403],
      [AGENT_A, {}, 403],
    ] as const) {
      vi.resetModules();
      setEnv();
      mockAuth(agentId);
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
                        category: "subscription",
                        sort_order: 0,
                        agent_id: agentId,
                        created_at: "2027-01-01T00:00:00.000Z",
                        updated_at: "2027-01-01T00:00:00.000Z",
                      },
                      error: null,
                    }),
                  }),
                }),
              };
            }
            throw new Error(`unexpected table ${table}`);
          },
        }),
      }));

      const { POST } = await import(
        "@/app/api/agent/dashboard/sections/route"
      );
      const res = await POST(
        new Request("http://localhost/api/agent/dashboard/sections", {
          method: "POST",
          headers: {
            authorization: "Bearer xjg_at_test",
            "content-type": "application/json",
          },
          body: JSON.stringify({ category: "subscription" }),
        }),
      );
      expect(res.status).toBe(expected);
    }
  });

  it("POST duplicate block_key in same section → 409", async () => {
    mockAuth();
    const siblingEnc = encryptBlockPayload(OTHER_BLOCK_ID, FAKE_MONTH_PAYLOAD);

    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => ({
        from: (table: string) => {
          if (table === "dashboard_writers") {
            return mockDashboardWritersFrom({ subscription: AGENT_A });
          }
          if (table === "agent_token_dashboards") {
            return mockAgentTokenDashboardsAllowAny();
          }
          if (table === "dashboard_sections") {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: SECTION_ID,
                      category: "subscription",
                      sort_order: 0,
                      agent_id: AGENT_A,
                      created_at: "2027-01-01T00:00:00.000Z",
                      updated_at: "2027-01-01T00:00:00.000Z",
                    },
                    error: null,
                  }),
                }),
              }),
            };
          }
          return {
            select: () => ({
              eq: () =>
                Promise.resolve({
                  data: [
                    {
                      id: OTHER_BLOCK_ID,
                      payload: siblingEnc,
                      block_key: "sub_total_month",
                    },
                  ],
                  error: null,
                }),
            }),
          };
        },
        rpc: async () => {
          throw new Error("rpc should not be called on conflict");
        },
      }),
    }));

    const { POST } = await import("@/app/api/agent/dashboard/blocks/route");
    const res = await POST(
      new Request("http://localhost/api/agent/dashboard/blocks", {
        method: "POST",
        headers: {
          authorization: "Bearer xjg_at_test",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          section_id: SECTION_ID,
          block_type: "metric",
          payload: FAKE_MONTH_PAYLOAD,
        }),
      }),
    );
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toBe(DASHBOARD_BLOCK_KEY_CONFLICT_ERROR);
    expect(JSON.stringify(body)).not.toContain("sub_total_month");
  });

  it("PATCH without block_key → 400; with block_key replaces payload", async () => {
    function mockPatchClient(opts: {
      rpc?: (name: string, args: Record<string, unknown>) => Promise<unknown>;
    }) {
      const selfEnc = encryptBlockPayload(BLOCK_ID, FAKE_MONTH_PAYLOAD);
      vi.doMock("@/lib/supabase/server", () => ({
        getServiceClient: () => ({
          from: (table: string) => {
            if (table === "dashboard_writers") {
              return mockDashboardWritersFrom({ subscription: AGENT_A });
            }
            if (table === "agent_token_dashboards") {
              return mockAgentTokenDashboardsAllowAny();
            }
            if (table === "dashboard_sections") {
              return {
                select: () => ({
                  eq: () => ({
                    maybeSingle: async () => ({
                      data: {
                        id: SECTION_ID,
                        category: "subscription",
                        sort_order: 0,
                        agent_id: AGENT_A,
                        created_at: "2027-01-01T00:00:00.000Z",
                        updated_at: "2027-01-01T00:00:00.000Z",
                      },
                      error: null,
                    }),
                  }),
                }),
              };
            }
            return {
              select: () => ({
                eq: (col: string) => {
                  if (col === "id") {
                    return {
                      maybeSingle: async () => ({
                        data: {
                          id: BLOCK_ID,
                          section_id: SECTION_ID,
                          block_type: "metric",
                          sort_order: 0,
                          agent_id: AGENT_A,
                          block_key: "sub_total_month",
                          payload: selfEnc,
                          created_at: "2027-01-01T00:00:00.000Z",
                          updated_at: "2027-01-01T00:00:00.000Z",
                        },
                        error: null,
                      }),
                    };
                  }
                  return Promise.resolve({
                    data: [
                      {
                        id: BLOCK_ID,
                        payload: selfEnc,
                        block_key: "sub_total_month",
                      },
                    ],
                    error: null,
                  });
                },
              }),
            };
          },
          rpc: opts.rpc ?? (async () => ({ data: null, error: null })),
        }),
      }));
    }

    mockAuth();
    mockPatchClient({});
    const { PATCH } = await import(
      "@/app/api/agent/dashboard/blocks/[id]/route"
    );
    const missing = await PATCH(
      new Request(`http://localhost/api/agent/dashboard/blocks/${BLOCK_ID}`, {
        method: "PATCH",
        headers: {
          authorization: "Bearer xjg_at_test",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          payload: {
            title: "月费合计",
            value: 1,
            label: "截至 2027-04-01",
            unit: "S$",
          },
        }),
      }),
      { params: Promise.resolve({ id: BLOCK_ID }) },
    );
    expect(missing.status).toBe(400);
    const missingBody = await missing.json();
    expect(missingBody.error).toBe(DASHBOARD_INVALID_PAYLOAD_ERROR);

    vi.resetModules();
    setEnv();
    mockAuth();
    let rpcCalled = false;
    const updated = {
      ...FAKE_MONTH_PAYLOAD,
      value: 90,
      delta_mom: 3.6,
    };
    const updatedEnc = encryptBlockPayload(BLOCK_ID, updated);
    mockPatchClient({
      rpc: async () => {
        rpcCalled = true;
        return {
          data: {
            block: {
              id: BLOCK_ID,
              section_id: SECTION_ID,
              block_type: "metric",
              sort_order: 0,
              agent_id: AGENT_A,
              block_key: "sub_total_month",
              payload: updatedEnc,
              created_at: "2027-01-01T00:00:00.000Z",
              updated_at: "2027-01-02T00:00:00.000Z",
            },
          },
          error: null,
        };
      },
    });

    const { PATCH: PATCH2 } = await import(
      "@/app/api/agent/dashboard/blocks/[id]/route"
    );
    const ok = await PATCH2(
      new Request(`http://localhost/api/agent/dashboard/blocks/${BLOCK_ID}`, {
        method: "PATCH",
        headers: {
          authorization: "Bearer xjg_at_test",
          "content-type": "application/json",
        },
        body: JSON.stringify({ payload: updated }),
      }),
      { params: Promise.resolve({ id: BLOCK_ID }) },
    );
    expect(rpcCalled).toBe(true);
    expect(ok.status).toBe(200);
  });

  it("POST rejects forbidden key names and 9+ digit runs with 400", async () => {
    mockAuth();
    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => ({
        from: () => {
          throw new Error("should not reach db");
        },
      }),
    }));

    const { POST } = await import("@/app/api/agent/dashboard/blocks/route");

    const forbidden = await POST(
      new Request("http://localhost/api/agent/dashboard/blocks", {
        method: "POST",
        headers: {
          authorization: "Bearer xjg_at_test",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          section_id: SECTION_ID,
          block_type: "text",
          payload: {
            block_key: "sub_conclusion",
            title: "x",
            text: "y",
            last4: "1234",
          },
        }),
      }),
    );
    expect(forbidden.status).toBe(400);
    const forbiddenBody = await forbidden.json();
    expect(forbiddenBody.error).toBe(DASHBOARD_INVALID_PAYLOAD_ERROR);
    expect(JSON.stringify(forbiddenBody)).not.toContain("last4");
    expect(JSON.stringify(forbiddenBody)).not.toContain("1234");

    const digits = await POST(
      new Request("http://localhost/api/agent/dashboard/blocks", {
        method: "POST",
        headers: {
          authorization: "Bearer xjg_at_test",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          section_id: SECTION_ID,
          block_type: "text",
          payload: {
            block_key: "sub_conclusion",
            title: "x",
            text: "card 411111111",
          },
        }),
      }),
    );
    expect(digits.status).toBe(400);
    const digitsBody = await digits.json();
    expect(digitsBody.error).toBe(DASHBOARD_INVALID_PAYLOAD_ERROR);
    expect(JSON.stringify(digitsBody)).not.toContain("411111111");
  });
});

describe("subscription owner-only visibility (no public/share path)", () => {
  it("owner dashboard GET is session-gated; no public share route module", async () => {
    // Protected read API exists; there is no public/share dashboard route.
    const fs = await import("node:fs");
    const path = await import("node:path");
    const apiRoot = path.join(process.cwd(), "src/app/api");
    const publicShareCandidates = [
      "public/dashboard",
      "share/dashboard",
      "dashboard/public",
      "dashboard/share",
      "dashboard/screenshot",
    ];
    for (const rel of publicShareCandidates) {
      expect(fs.existsSync(path.join(apiRoot, rel))).toBe(false);
    }

    vi.doMock("@/lib/require-request", () => ({
      requireRequest: async () => undefined,
    }));
    vi.doMock("@/lib/auth-guard", () => ({
      requireSession: async () => ({
        ok: false,
        status: 401,
        error: "unauthorized",
      }),
    }));
    const { GET } = await import("@/app/api/dashboard/route");
    const res = await GET();
    expect(res.status).toBe(401);
  });
});
