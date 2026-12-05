/**
 * Agent token ∩ dashboard writers permission model, PATCH meta,
 * scopes step-up binding, and issue whitelist semantics.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { authenticateAgentToken } from "@/lib/agent-auth";
import {
  canonicalizeDashboardCategories,
  computeCategoriesHash,
} from "@/lib/dashboard/categories-hash";
import { hashAgentToken } from "@/lib/crypto";
import { resetRateLimits } from "@/lib/rate-limit";
import { patchAgentTokenSchema } from "@/lib/validation";
import {
  mockAgentTokenDashboardsFrom,
  mockDashboardWritersFrom,
} from "./helpers/dashboard-writer-mock";

const AGENT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const AGENT_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const TOKEN_A = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const TOKEN_B = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const CHALLENGE_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const SECTION_ID = "11111111-1111-4111-8111-111111111111";
const CRED_ID = "cred-scopes-1";
const KEY_V1 = Buffer.alloc(32, 1).toString("base64");

describe("computeCategoriesHash", () => {
  it("hashes empty list as SHA-256 of empty string", () => {
    const empty = createHash("sha256").update("", "utf8").digest("hex");
    expect(computeCategoriesHash([])).toBe(empty);
  });

  it("dedupes, normalizes, and sorts before hashing", () => {
    const a = computeCategoriesHash(["Bank", "cpf", " bank ", "CPF"]);
    const b = computeCategoriesHash(["bank", "cpf"]);
    expect(a).toBe(b);
    expect(a).toBe(
      createHash("sha256").update("bank\ncpf", "utf8").digest("hex"),
    );
  });

  it("sorts by default UTF-16 code-unit order (not localeCompare)", () => {
    const got = canonicalizeDashboardCategories(["travel", "bank", "cpf"]);
    expect(got).toEqual(["bank", "cpf", "travel"]);
    expect(got).toEqual(["travel", "bank", "cpf"].sort());
  });
});

describe("assertAgentTokenIsCategoryWriter intersection", () => {
  beforeEach(() => {
    vi.resetModules();
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role";
  });

  async function check(
    writers: Record<string, string | null>,
    tokenCats: Record<string, readonly string[]>,
    agentId: string,
    tokenId: string,
    category: string,
  ) {
    const supabase = {
      from: (table: string) => {
        if (table === "dashboard_writers") {
          return mockDashboardWritersFrom(writers);
        }
        if (table === "agent_token_dashboards") {
          return mockAgentTokenDashboardsFrom(tokenCats);
        }
        throw new Error(`unexpected ${table}`);
      },
    };
    const { assertAgentTokenIsCategoryWriter } = await import(
      "@/lib/dashboard/writers"
    );
    return assertAgentTokenIsCategoryWriter(
      supabase as never,
      agentId,
      tokenId,
      category,
    );
  }

  it("agent not writer, token allows → 403 without leaking categories", async () => {
    const result = await check(
      { bank: AGENT_A },
      { [TOKEN_B]: ["bank"] },
      AGENT_B,
      TOKEN_B,
      "bank",
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(403);
      expect(result.error).toBe("forbidden");
      expect(result.error).not.toMatch(/bank|cpf|writer/i);
    }
  });

  it("agent is writer, token disallows → 403", async () => {
    const result = await check(
      { bank: AGENT_A },
      { [TOKEN_A]: ["cpf"] },
      AGENT_A,
      TOKEN_A,
      "bank",
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(403);
      expect(result.error).toBe("forbidden");
    }
  });

  it("both allow → ok", async () => {
    const result = await check(
      { bank: AGENT_A },
      { [TOKEN_A]: ["bank"] },
      AGENT_A,
      TOKEN_A,
      "bank",
    );
    expect(result).toEqual({ ok: true });
  });
});

describe("revoked token → 401", () => {
  it("authenticateAgentToken skips revoked records", () => {
    const raw = "xjg_at_revoked-test-token-value-aaaaaaaa";
    expect(
      authenticateAgentToken(raw, [
        {
          id: TOKEN_A,
          agent_id: AGENT_A,
          token_hash: hashAgentToken(raw),
          revoked_at: "2026-01-01T00:00:00.000Z",
        },
      ]),
    ).toBeNull();
  });
});

describe("issue with dashboard whitelist", () => {
  beforeEach(() => {
    vi.resetModules();
    resetRateLimits();
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role";
    process.env.SESSION_SECRET = "test-session-secret-at-least-32-chars!!";
    process.env.WEBAUTHN_ORIGINS = "https://nopaiseh.com";
  });

  it("agent has 3 writers, issue checks only 1 → RPC gets exactly that category", async () => {
    const rpcArgs: Record<string, unknown>[] = [];
    const categories = ["bank"];
    const categoriesHash = computeCategoriesHash(categories);

    vi.doMock("@/lib/origin", () => ({
      assertSameOrigin: () => ({ ok: true }),
      assertSameOriginGet: () => ({ ok: true }),
    }));
    vi.doMock("@/lib/auth-guard", () => ({
      requireSession: async () => ({ ok: true }),
    }));
    vi.doMock("@/lib/passkey-step-up", () => ({
      consumePasskeyAssertion: async () => ({
        ok: true,
        credentialId: CRED_ID,
      }),
    }));

    const { createAgentTokenStepUpBinding } = await import(
      "@/lib/agent-token-stepup"
    );
    const binding = await createAgentTokenStepUpBinding({
      challengeId: CHALLENGE_ID,
      action: "issue_agent_token",
      agentId: AGENT_A,
      categoriesHash,
    });

    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => ({
        from: (table: string) => {
          if (table === "agents") {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: { id: AGENT_A, slug: "alpha", archived_at: null },
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === "agent_tokens") {
            return {
              select: () => ({
                eq: () => ({
                  is: async () => ({ data: [], error: null }),
                }),
              }),
            };
          }
          if (table === "agent_token_dashboards") {
            return {
              select: () => ({
                eq: async () => ({
                  data: categories.map((category) => ({ category })),
                  error: null,
                }),
              }),
            };
          }
          throw new Error(`unexpected ${table}`);
        },
        rpc: async (name: string, args: Record<string, unknown>) => {
          expect(name).toBe("issue_agent_token_with_dashboards");
          rpcArgs.push(args);
          return {
            data: {
              id: TOKEN_A,
              created_at: "2026-11-30T00:00:00.000Z",
              agent_slug: "alpha",
            },
            error: null,
          };
        },
      }),
    }));

    const { POST } = await import(
      "@/app/api/owner/agents/[id]/tokens/route"
    );
    const res = await POST(
      new Request(`https://nopaiseh.com/api/owner/agents/${AGENT_A}/tokens`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://nopaiseh.com",
        },
        body: JSON.stringify({
          challenge_id: CHALLENGE_ID,
          assertion: { id: CRED_ID },
          binding,
          revoke_previous: true,
          categories,
        }),
      }),
      { params: Promise.resolve({ id: AGENT_A }) },
    );
    expect(res.status).toBe(201);
    expect(rpcArgs[0]?.p_categories).toEqual(["bank"]);
    const body = (await res.json()) as { categories: string[] };
    expect(body.categories).toEqual(["bank"]);
  });

  it("empty request categories still returns inherited scopes + revoked ids", async () => {
    const OLD_TOKEN = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
    const inherited = ["bank", "cpf", "travel"];
    const categoriesHash = computeCategoriesHash([]);
    const auditLines: string[] = [];
    const infoSpy = vi
      .spyOn(console, "info")
      .mockImplementation((msg: unknown) => {
        if (typeof msg === "string") auditLines.push(msg);
      });

    vi.doMock("@/lib/origin", () => ({
      assertSameOrigin: () => ({ ok: true }),
      assertSameOriginGet: () => ({ ok: true }),
    }));
    vi.doMock("@/lib/auth-guard", () => ({
      requireSession: async () => ({ ok: true }),
    }));
    vi.doMock("@/lib/passkey-step-up", () => ({
      consumePasskeyAssertion: async () => ({
        ok: true,
        credentialId: CRED_ID,
      }),
    }));

    const { createAgentTokenStepUpBinding } = await import(
      "@/lib/agent-token-stepup"
    );
    const binding = await createAgentTokenStepUpBinding({
      challengeId: CHALLENGE_ID,
      action: "issue_agent_token",
      agentId: AGENT_A,
      categoriesHash,
    });

    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => ({
        from: (table: string) => {
          if (table === "agents") {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: { id: AGENT_A, slug: "alpha", archived_at: null },
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === "agent_tokens") {
            return {
              select: () => ({
                eq: () => ({
                  is: async () => ({
                    data: [{ id: OLD_TOKEN }],
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === "agent_token_dashboards") {
            return {
              select: () => ({
                eq: async () => ({
                  data: inherited.map((category) => ({ category })),
                  error: null,
                }),
              }),
            };
          }
          throw new Error(`unexpected ${table}`);
        },
        rpc: async (name: string, args: Record<string, unknown>) => {
          expect(name).toBe("issue_agent_token_with_dashboards");
          // Client sent []; rotation migration inherits writers server-side.
          expect(args.p_categories).toEqual([]);
          expect(args.p_revoke_previous).toBe(true);
          return {
            data: {
              id: TOKEN_A,
              created_at: "2026-11-30T00:00:00.000Z",
              agent_slug: "alpha",
            },
            error: null,
          };
        },
      }),
    }));

    const { POST } = await import(
      "@/app/api/owner/agents/[id]/tokens/route"
    );
    const res = await POST(
      new Request(`https://nopaiseh.com/api/owner/agents/${AGENT_A}/tokens`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://nopaiseh.com",
        },
        body: JSON.stringify({
          challenge_id: CHALLENGE_ID,
          assertion: { id: CRED_ID },
          binding,
          revoke_previous: true,
          categories: [],
        }),
      }),
      { params: Promise.resolve({ id: AGENT_A }) },
    );
    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      categories: string[];
      revoked_token_ids: string[];
    };
    expect(body.categories).toEqual(["bank", "cpf", "travel"]);
    expect(body.revoked_token_ids).toEqual([OLD_TOKEN]);

    const audit = auditLines
      .map((line) => {
        try {
          return JSON.parse(line) as {
            audit?: string;
            categories?: string[];
            revoked_token_ids?: string[];
          };
        } catch {
          return null;
        }
      })
      .find((row) => row?.audit === "owner_agent_token");
    expect(audit?.categories).toEqual(["bank", "cpf", "travel"]);
    expect(audit?.revoked_token_ids).toEqual([OLD_TOKEN]);
    infoSpy.mockRestore();
  });
});

describe("update scopes step-up binding", () => {
  beforeEach(() => {
    vi.resetModules();
    resetRateLimits();
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role";
    process.env.SESSION_SECRET = "test-session-secret-at-least-32-chars!!";
    process.env.WEBAUTHN_ORIGINS = "https://nopaiseh.com";
  });

  async function putScopes(opts: {
    binding: string;
    categories: string[];
    agentId?: string;
    tokenId?: string;
    challengeId?: string;
  }) {
    vi.doMock("@/lib/origin", () => ({
      assertSameOrigin: () => ({ ok: true }),
    }));
    vi.doMock("@/lib/auth-guard", () => ({
      requireSession: async () => ({ ok: true }),
    }));
    vi.doMock("@/lib/passkey-step-up", () => ({
      consumePasskeyAssertion: async () => ({
        ok: true,
        credentialId: CRED_ID,
      }),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => ({
        from: (table: string) => {
          if (table === "agents") {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: { id: AGENT_A, slug: "alpha", archived_at: null },
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === "agent_tokens") {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: opts.tokenId ?? TOKEN_A,
                      agent_id: opts.agentId ?? AGENT_A,
                      revoked_at: null,
                    },
                    error: null,
                  }),
                }),
              }),
            };
          }
          throw new Error(`unexpected ${table}`);
        },
        rpc: async () => ({ data: null, error: null }),
      }),
    }));

    const { PUT } = await import(
      "@/app/api/owner/agents/[id]/tokens/[tokenId]/dashboards/route"
    );
    return PUT(
      new Request(
        `https://nopaiseh.com/api/owner/agents/${opts.agentId ?? AGENT_A}/tokens/${opts.tokenId ?? TOKEN_A}/dashboards`,
        {
          method: "PUT",
          headers: {
            "content-type": "application/json",
            origin: "https://nopaiseh.com",
          },
          body: JSON.stringify({
            challenge_id: opts.challengeId ?? CHALLENGE_ID,
            assertion: { id: CRED_ID },
            binding: opts.binding,
            categories: opts.categories,
          }),
        },
      ),
      {
        params: Promise.resolve({
          id: opts.agentId ?? AGENT_A,
          tokenId: opts.tokenId ?? TOKEN_A,
        }),
      },
    );
  }

  it("rejects categories_hash mismatch", async () => {
    const { createAgentTokenStepUpBinding } = await import(
      "@/lib/agent-token-stepup"
    );
    const binding = await createAgentTokenStepUpBinding({
      challengeId: CHALLENGE_ID,
      action: "update_agent_token_scopes",
      agentId: AGENT_A,
      tokenId: TOKEN_A,
      categoriesHash: computeCategoriesHash(["bank"]),
    });
    const res = await putScopes({
      binding,
      categories: ["cpf"],
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe(
      "invalid binding",
    );
  });

  it("rejects swapped token_id", async () => {
    const { createAgentTokenStepUpBinding } = await import(
      "@/lib/agent-token-stepup"
    );
    const cats = ["bank"];
    const binding = await createAgentTokenStepUpBinding({
      challengeId: CHALLENGE_ID,
      action: "update_agent_token_scopes",
      agentId: AGENT_A,
      tokenId: TOKEN_B,
      categoriesHash: computeCategoriesHash(cats),
    });
    const res = await putScopes({
      binding,
      categories: cats,
      tokenId: TOKEN_A,
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe(
      "invalid binding",
    );
  });

  it("rejects different action", async () => {
    const { createAgentTokenStepUpBinding } = await import(
      "@/lib/agent-token-stepup"
    );
    const cats = ["bank"];
    const binding = await createAgentTokenStepUpBinding({
      challengeId: CHALLENGE_ID,
      action: "issue_agent_token",
      agentId: AGENT_A,
      categoriesHash: computeCategoriesHash(cats),
    });
    const res = await putScopes({ binding, categories: cats });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe(
      "invalid binding",
    );
  });

  it("whole-replace passes categories to RPC", async () => {
    const cats = ["bank", "cpf"];
    const { createAgentTokenStepUpBinding } = await import(
      "@/lib/agent-token-stepup"
    );
    const binding = await createAgentTokenStepUpBinding({
      challengeId: CHALLENGE_ID,
      action: "update_agent_token_scopes",
      agentId: AGENT_A,
      tokenId: TOKEN_A,
      categoriesHash: computeCategoriesHash(cats),
    });

    let rpcCats: unknown;
    vi.doMock("@/lib/origin", () => ({
      assertSameOrigin: () => ({ ok: true }),
    }));
    vi.doMock("@/lib/auth-guard", () => ({
      requireSession: async () => ({ ok: true }),
    }));
    vi.doMock("@/lib/passkey-step-up", () => ({
      consumePasskeyAssertion: async () => ({
        ok: true,
        credentialId: CRED_ID,
      }),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => ({
        from: (table: string) => {
          if (table === "agents") {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: { id: AGENT_A, slug: "alpha", archived_at: null },
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === "agent_tokens") {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: TOKEN_A,
                      agent_id: AGENT_A,
                      revoked_at: null,
                    },
                    error: null,
                  }),
                }),
              }),
            };
          }
          throw new Error(`unexpected ${table}`);
        },
        rpc: async (name: string, args: Record<string, unknown>) => {
          expect(name).toBe("replace_agent_token_dashboards");
          rpcCats = args.p_categories;
          return { data: null, error: null };
        },
      }),
    }));

    const { PUT } = await import(
      "@/app/api/owner/agents/[id]/tokens/[tokenId]/dashboards/route"
    );
    const res = await PUT(
      new Request(
        `https://nopaiseh.com/api/owner/agents/${AGENT_A}/tokens/${TOKEN_A}/dashboards`,
        {
          method: "PUT",
          headers: {
            "content-type": "application/json",
            origin: "https://nopaiseh.com",
          },
          body: JSON.stringify({
            challenge_id: CHALLENGE_ID,
            assertion: { id: CRED_ID },
            binding,
            categories: cats,
          }),
        },
      ),
      { params: Promise.resolve({ id: AGENT_A, tokenId: TOKEN_A }) },
    );
    expect(res.status).toBe(200);
    expect(rpcCats).toEqual(["bank", "cpf"]);
    const body = (await res.json()) as { categories: string[] };
    expect(body.categories).toEqual(["bank", "cpf"]);
  });
});

describe("PATCH token meta", () => {
  beforeEach(() => {
    vi.resetModules();
    resetRateLimits();
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role";
    process.env.SESSION_SECRET = "test-session-secret-at-least-32-chars!!";
    process.env.WEBAUTHN_ORIGINS = "https://nopaiseh.com";
  });

  it("rejects IDOR (other agent's token)", async () => {
    vi.doMock("@/lib/origin", () => ({
      assertSameOrigin: () => ({ ok: true }),
    }));
    vi.doMock("@/lib/auth-guard", () => ({
      requireSession: async () => ({ ok: true }),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => ({
        from: (table: string) => {
          if (table === "agents") {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: { id: AGENT_A, slug: "alpha", archived_at: null },
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === "agent_tokens") {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: TOKEN_A,
                      agent_id: AGENT_B,
                      name: "",
                      alias: null,
                      created_at: "2026-01-01T00:00:00.000Z",
                      revoked_at: null,
                    },
                    error: null,
                  }),
                }),
              }),
            };
          }
          throw new Error(`unexpected ${table}`);
        },
      }),
    }));

    const { PATCH } = await import(
      "@/app/api/owner/agents/[id]/tokens/[tokenId]/route"
    );
    const res = await PATCH(
      new Request(
        `https://nopaiseh.com/api/owner/agents/${AGENT_A}/tokens/${TOKEN_A}`,
        {
          method: "PATCH",
          headers: {
            "content-type": "application/json",
            origin: "https://nopaiseh.com",
          },
          body: JSON.stringify({ name: "x" }),
        },
      ),
      { params: Promise.resolve({ id: AGENT_A, tokenId: TOKEN_A }) },
    );
    expect(res.status).toBe(404);
  });

  it("PATCH response never includes token_hash", async () => {
    vi.doMock("@/lib/origin", () => ({
      assertSameOrigin: () => ({ ok: true }),
    }));
    vi.doMock("@/lib/auth-guard", () => ({
      requireSession: async () => ({ ok: true }),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => ({
        from: (table: string) => {
          if (table === "agents") {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: { id: AGENT_A, slug: "alpha", archived_at: null },
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === "agent_tokens") {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: TOKEN_A,
                      agent_id: AGENT_A,
                      name: "",
                      alias: null,
                      created_at: "2026-01-01T00:00:00.000Z",
                      revoked_at: null,
                      token_hash: "should-not-leak",
                    },
                    error: null,
                  }),
                }),
              }),
              update: () => ({
                eq: () => ({
                  eq: () => ({
                    select: () => ({
                      maybeSingle: async () => ({
                        data: {
                          id: TOKEN_A,
                          name: "银行写入",
                          alias: "bank-writer",
                          created_at: "2026-01-01T00:00:00.000Z",
                          revoked_at: null,
                          token_hash: "should-not-leak",
                        },
                        error: null,
                      }),
                    }),
                  }),
                }),
              }),
            };
          }
          throw new Error(`unexpected ${table}`);
        },
      }),
    }));

    const { PATCH } = await import(
      "@/app/api/owner/agents/[id]/tokens/[tokenId]/route"
    );
    const res = await PATCH(
      new Request(
        `https://nopaiseh.com/api/owner/agents/${AGENT_A}/tokens/${TOKEN_A}`,
        {
          method: "PATCH",
          headers: {
            "content-type": "application/json",
            origin: "https://nopaiseh.com",
          },
          body: JSON.stringify({ name: "银行写入", alias: "bank-writer" }),
        },
      ),
      { params: Promise.resolve({ id: AGENT_A, tokenId: TOKEN_A }) },
    );
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain("token_hash");
    expect(text).not.toContain("should-not-leak");
    const body = JSON.parse(text) as {
      token: { name: string; alias: string };
    };
    expect(body.token.name).toBe("银行写入");
    expect(body.token.alias).toBe("bank-writer");
  });

  it("alias format error is friendly", async () => {
    vi.doMock("@/lib/origin", () => ({
      assertSameOrigin: () => ({ ok: true }),
    }));
    vi.doMock("@/lib/auth-guard", () => ({
      requireSession: async () => ({ ok: true }),
    }));

    const { PATCH } = await import(
      "@/app/api/owner/agents/[id]/tokens/[tokenId]/route"
    );
    const res = await PATCH(
      new Request(
        `https://nopaiseh.com/api/owner/agents/${AGENT_A}/tokens/${TOKEN_A}`,
        {
          method: "PATCH",
          headers: {
            "content-type": "application/json",
            origin: "https://nopaiseh.com",
          },
          body: JSON.stringify({ alias: "BAD_ALIAS" }),
        },
      ),
      { params: Promise.resolve({ id: AGENT_A, tokenId: TOKEN_A }) },
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toMatch(/alias|小写|连字符/);
  });

  it("alias conflict returns friendly 409", async () => {
    vi.doMock("@/lib/origin", () => ({
      assertSameOrigin: () => ({ ok: true }),
    }));
    vi.doMock("@/lib/auth-guard", () => ({
      requireSession: async () => ({ ok: true }),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => ({
        from: (table: string) => {
          if (table === "agents") {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: { id: AGENT_A, slug: "alpha", archived_at: null },
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === "agent_tokens") {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: TOKEN_A,
                      agent_id: AGENT_A,
                      name: "",
                      alias: null,
                      created_at: "2026-01-01T00:00:00.000Z",
                      revoked_at: null,
                    },
                    error: null,
                  }),
                }),
              }),
              update: () => ({
                eq: () => ({
                  eq: () => ({
                    select: () => ({
                      maybeSingle: async () => ({
                        data: null,
                        error: { code: "23505", message: "duplicate" },
                      }),
                    }),
                  }),
                }),
              }),
            };
          }
          throw new Error(`unexpected ${table}`);
        },
      }),
    }));

    const { PATCH } = await import(
      "@/app/api/owner/agents/[id]/tokens/[tokenId]/route"
    );
    const res = await PATCH(
      new Request(
        `https://nopaiseh.com/api/owner/agents/${AGENT_A}/tokens/${TOKEN_A}`,
        {
          method: "PATCH",
          headers: {
            "content-type": "application/json",
            origin: "https://nopaiseh.com",
          },
          body: JSON.stringify({ alias: "taken-alias" }),
        },
      ),
      { params: Promise.resolve({ id: AGENT_A, tokenId: TOKEN_A }) },
    );
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toMatch(/alias/);
  });

  it("alias empty string becomes null (not 400)", () => {
    const parsed = patchAgentTokenSchema.safeParse({ alias: "" });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.alias).toBeNull();
    }
  });

  it("rejects PATCH name or alias on revoked token with 409", async () => {
    async function patchRevoked(body: Record<string, unknown>) {
      vi.resetModules();
      resetRateLimits();
      process.env.SUPABASE_URL = "https://example.supabase.co";
      process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role";
      process.env.SESSION_SECRET = "test-session-secret-at-least-32-chars!!";
      process.env.WEBAUTHN_ORIGINS = "https://nopaiseh.com";
      vi.doMock("@/lib/origin", () => ({
        assertSameOrigin: () => ({ ok: true }),
      }));
      vi.doMock("@/lib/auth-guard", () => ({
        requireSession: async () => ({ ok: true }),
      }));
      vi.doMock("@/lib/supabase/server", () => ({
        getServiceClient: () => ({
          from: (table: string) => {
            if (table === "agents") {
              return {
                select: () => ({
                  eq: () => ({
                    maybeSingle: async () => ({
                      data: { id: AGENT_A, slug: "alpha", archived_at: null },
                      error: null,
                    }),
                  }),
                }),
              };
            }
            if (table === "agent_tokens") {
              return {
                select: () => ({
                  eq: () => ({
                    maybeSingle: async () => ({
                      data: {
                        id: TOKEN_A,
                        agent_id: AGENT_A,
                        name: "old",
                        alias: "old-alias",
                        created_at: "2026-01-01T00:00:00.000Z",
                        revoked_at: "2026-01-02T00:00:00.000Z",
                      },
                      error: null,
                    }),
                  }),
                }),
                update: () => {
                  throw new Error("must not update revoked token");
                },
              };
            }
            throw new Error(`unexpected ${table}`);
          },
        }),
      }));
      const { PATCH } = await import(
        "@/app/api/owner/agents/[id]/tokens/[tokenId]/route"
      );
      return PATCH(
        new Request(
          `https://nopaiseh.com/api/owner/agents/${AGENT_A}/tokens/${TOKEN_A}`,
          {
            method: "PATCH",
            headers: {
              "content-type": "application/json",
              origin: "https://nopaiseh.com",
            },
            body: JSON.stringify(body),
          },
        ),
        { params: Promise.resolve({ id: AGENT_A, tokenId: TOKEN_A }) },
      );
    }

    for (const body of [{ name: "x" }, { alias: "new-alias" }]) {
      const res = await patchRevoked(body);
      expect(res.status).toBe(409);
      expect(((await res.json()) as { error: string }).error).toBe(
        "token already revoked",
      );
    }
  });

  it("rejects invalid UUID path params with 404", async () => {
    vi.doMock("@/lib/origin", () => ({
      assertSameOrigin: () => ({ ok: true }),
    }));
    vi.doMock("@/lib/auth-guard", () => ({
      requireSession: async () => ({ ok: true }),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => {
        throw new Error("must not hit db for invalid uuid");
      },
    }));

    const { PATCH } = await import(
      "@/app/api/owner/agents/[id]/tokens/[tokenId]/route"
    );
    const res = await PATCH(
      new Request(
        "https://nopaiseh.com/api/owner/agents/not-a-uuid/tokens/also-bad",
        {
          method: "PATCH",
          headers: {
            "content-type": "application/json",
            origin: "https://nopaiseh.com",
          },
          body: JSON.stringify({ name: "x" }),
        },
      ),
      { params: Promise.resolve({ id: "not-a-uuid", tokenId: "also-bad" }) },
    );
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: string }).error).toBe(
      "token not found",
    );
  });
});

describe("revoked token scopes + invalid UUID on dashboards/revoke", () => {
  beforeEach(() => {
    vi.resetModules();
    resetRateLimits();
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role";
    process.env.SESSION_SECRET = "test-session-secret-at-least-32-chars!!";
    process.env.WEBAUTHN_ORIGINS = "https://nopaiseh.com";
  });

  it("rejects dashboards update on revoked token with 409", async () => {
    const cats = ["bank"];
    const { createAgentTokenStepUpBinding } = await import(
      "@/lib/agent-token-stepup"
    );
    const binding = await createAgentTokenStepUpBinding({
      challengeId: CHALLENGE_ID,
      action: "update_agent_token_scopes",
      agentId: AGENT_A,
      tokenId: TOKEN_A,
      categoriesHash: computeCategoriesHash(cats),
    });

    vi.doMock("@/lib/origin", () => ({
      assertSameOrigin: () => ({ ok: true }),
    }));
    vi.doMock("@/lib/auth-guard", () => ({
      requireSession: async () => ({ ok: true }),
    }));
    vi.doMock("@/lib/passkey-step-up", () => ({
      consumePasskeyAssertion: async () => ({
        ok: true,
        credentialId: CRED_ID,
      }),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => ({
        from: (table: string) => {
          if (table === "agents") {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: { id: AGENT_A, slug: "alpha", archived_at: null },
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === "agent_tokens") {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: TOKEN_A,
                      agent_id: AGENT_A,
                      revoked_at: "2026-01-02T00:00:00.000Z",
                    },
                    error: null,
                  }),
                }),
              }),
            };
          }
          throw new Error(`unexpected ${table}`);
        },
        rpc: async () => {
          throw new Error("rpc must not run for revoked token");
        },
      }),
    }));

    const { PUT } = await import(
      "@/app/api/owner/agents/[id]/tokens/[tokenId]/dashboards/route"
    );
    const res = await PUT(
      new Request(
        `https://nopaiseh.com/api/owner/agents/${AGENT_A}/tokens/${TOKEN_A}/dashboards`,
        {
          method: "PUT",
          headers: {
            "content-type": "application/json",
            origin: "https://nopaiseh.com",
          },
          body: JSON.stringify({
            challenge_id: CHALLENGE_ID,
            assertion: { id: CRED_ID },
            binding,
            categories: cats,
          }),
        },
      ),
      { params: Promise.resolve({ id: AGENT_A, tokenId: TOKEN_A }) },
    );
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toBe(
      "token already revoked",
    );
  });

  it("rejects invalid UUID on dashboards and revoke with 404", async () => {
    vi.doMock("@/lib/origin", () => ({
      assertSameOrigin: () => ({ ok: true }),
    }));
    vi.doMock("@/lib/auth-guard", () => ({
      requireSession: async () => ({ ok: true }),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => {
        throw new Error("must not hit db for invalid uuid");
      },
    }));

    const { PUT } = await import(
      "@/app/api/owner/agents/[id]/tokens/[tokenId]/dashboards/route"
    );
    const dashRes = await PUT(
      new Request(
        "https://nopaiseh.com/api/owner/agents/bad/tokens/also-bad/dashboards",
        {
          method: "PUT",
          headers: {
            "content-type": "application/json",
            origin: "https://nopaiseh.com",
          },
          body: JSON.stringify({
            challenge_id: CHALLENGE_ID,
            assertion: { id: CRED_ID },
            binding: "x",
            categories: [],
          }),
        },
      ),
      { params: Promise.resolve({ id: "bad", tokenId: "also-bad" }) },
    );
    expect(dashRes.status).toBe(404);

    vi.resetModules();
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role";
    process.env.SESSION_SECRET = "test-session-secret-at-least-32-chars!!";
    process.env.WEBAUTHN_ORIGINS = "https://nopaiseh.com";
    vi.doMock("@/lib/origin", () => ({
      assertSameOrigin: () => ({ ok: true }),
    }));
    vi.doMock("@/lib/auth-guard", () => ({
      requireSession: async () => ({ ok: true }),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => {
        throw new Error("must not hit db for invalid uuid");
      },
    }));

    const { POST } = await import(
      "@/app/api/owner/agents/[id]/tokens/[tokenId]/revoke/route"
    );
    const revokeRes = await POST(
      new Request(
        "https://nopaiseh.com/api/owner/agents/bad/tokens/also-bad/revoke",
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin: "https://nopaiseh.com",
          },
          body: JSON.stringify({
            challenge_id: CHALLENGE_ID,
            assertion: { id: CRED_ID },
            binding: "x",
          }),
        },
      ),
      { params: Promise.resolve({ id: "bad", tokenId: "also-bad" }) },
    );
    expect(revokeRes.status).toBe(404);
  });
});

describe("dashboard write route uses p_token_id + intersection", () => {
  beforeEach(() => {
    vi.resetModules();
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role";
    process.env.SESSION_SECRET = "test-session-secret-at-least-32-chars!!";
    process.env.FIELD_ENCRYPTION_KEY = KEY_V1;
  });

  it("returns 403 when token whitelist misses category", async () => {
    vi.doMock("@/lib/require-request", () => ({
      requireRequest: async () => undefined,
    }));
    vi.doMock("@/lib/agent-service", () => ({
      resolveAgentFromRequest: async () => ({
        ok: true,
        agent: {
          agentId: AGENT_A,
          tokenId: TOKEN_A,
          tokenHash: "hash",
        },
      }),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => ({
        from: (table: string) => {
          if (table === "dashboard_writers") {
            return mockDashboardWritersFrom({ cpf: AGENT_A });
          }
          if (table === "agent_token_dashboards") {
            return mockAgentTokenDashboardsFrom({ [TOKEN_A]: ["bank"] });
          }
          if (table === "dashboard_sections") {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: SECTION_ID,
                      category: "cpf",
                      sort_order: 0,
                      agent_id: AGENT_A,
                      created_at: "2026-01-01T00:00:00.000Z",
                      updated_at: "2026-01-01T00:00:00.000Z",
                    },
                    error: null,
                  }),
                }),
              }),
            };
          }
          throw new Error(`unexpected ${table}`);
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
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          section_id: SECTION_ID,
          block_type: "text",
          payload: { text: "hi" },
        }),
      }),
    );
    expect(res.status).toBe(403);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe("forbidden");
    expect(JSON.stringify(body)).not.toMatch(/cpf|bank/);
  });
});
