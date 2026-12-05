/**
 * PUT /api/owner/agents/:id/dashboard-access — whitelist, step-up binding,
 * session gate, and mocked set_agent_dashboard_access RPC.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { computeCategoriesHash } from "@/lib/dashboard/categories-hash";
import { DASHBOARD_CATEGORIES } from "@/lib/dashboard/category";
import { resetRateLimits } from "@/lib/rate-limit";

const AGENT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const AGENT_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const TOKEN_A = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const CHALLENGE_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const CRED_ID = "cred-dash-access-1";

describe("PUT /api/owner/agents/:id/dashboard-access", () => {
  beforeEach(() => {
    vi.resetModules();
    resetRateLimits();
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role";
    process.env.SESSION_SECRET = "test-session-secret-at-least-32-chars!!";
    process.env.WEBAUTHN_ORIGINS = "https://nopaiseh.com";
  });

  async function putAccess(opts: {
    binding: string;
    categories: string[];
    agentId?: string;
    challengeId?: string;
    originOk?: boolean;
    sessionOk?: boolean;
    passkeyOk?: boolean;
    passkeyStatus?: number;
    passkeyError?: string;
    currentWriters?: string[];
    rpcResult?: Record<string, unknown> | null;
    rpcError?: { code?: string; message?: string } | null;
    headers?: Record<string, string>;
  }) {
    const originOk = opts.originOk ?? true;
    const sessionOk = opts.sessionOk ?? true;
    const passkeyOk = opts.passkeyOk ?? true;
    const writers = opts.currentWriters ?? [];
    const passkeyCapture = { called: false };

    vi.doMock("@/lib/origin", () => ({
      assertSameOrigin: () =>
        originOk ? { ok: true } : { ok: false, error: "origin mismatch" },
    }));
    vi.doMock("@/lib/auth-guard", () => ({
      requireSession: async () =>
        sessionOk
          ? { ok: true }
          : { ok: false, status: 401, error: "unauthorized" },
    }));
    vi.doMock("@/lib/passkey-step-up", () => ({
      consumePasskeyAssertion: async () => {
        passkeyCapture.called = true;
        return passkeyOk
          ? { ok: true, credentialId: CRED_ID }
          : {
              ok: false,
              status: opts.passkeyStatus ?? 400,
              error: opts.passkeyError ?? "invalid challenge",
            };
      },
    }));

    const rpcCapture: { args: Record<string, unknown> | null } = {
      args: null,
    };
    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () => ({
        from: (table: string) => {
          if (table === "agents") {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: opts.agentId ?? AGENT_A,
                      slug: "alpha",
                      archived_at: null,
                    },
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === "dashboard_writers") {
            return {
              select: () => ({
                eq: async () => ({
                  data: writers.map((category) => ({ category })),
                  error: null,
                }),
              }),
            };
          }
          throw new Error(`unexpected ${table}`);
        },
        rpc: async (name: string, args: Record<string, unknown>) => {
          expect(name).toBe("set_agent_dashboard_access");
          rpcCapture.args = args;
          if (opts.rpcError) {
            return { data: null, error: opts.rpcError };
          }
          return {
            data: opts.rpcResult ?? {
              categories: args.p_categories,
              token_ids: [TOKEN_A],
              added: args.p_categories,
              removed: [],
            },
            error: null,
          };
        },
      }),
    }));

    const { PUT } = await import(
      "@/app/api/owner/agents/[id]/dashboard-access/route"
    );
    const res = await PUT(
      new Request(
        `https://nopaiseh.com/api/owner/agents/${opts.agentId ?? AGENT_A}/dashboard-access`,
        {
          method: "PUT",
          headers: {
            "content-type": "application/json",
            origin: "https://nopaiseh.com",
            ...(opts.headers ?? {}),
          },
          body: JSON.stringify({
            challenge_id: opts.challengeId ?? CHALLENGE_ID,
            assertion: { id: CRED_ID },
            binding: opts.binding,
            categories: opts.categories,
          }),
        },
      ),
      { params: Promise.resolve({ id: opts.agentId ?? AGENT_A }) },
    );
    return {
      res,
      rpcArgs: rpcCapture.args,
      passkeyCalled: passkeyCapture.called,
    };
  }

  it("checks all known categories and calls mocked RPC", async () => {
    const cats = [...DASHBOARD_CATEGORIES];
    const { createAgentTokenStepUpBinding } = await import(
      "@/lib/agent-token-stepup"
    );
    const binding = await createAgentTokenStepUpBinding({
      challengeId: CHALLENGE_ID,
      action: "set_agent_dashboard_access",
      agentId: AGENT_A,
      categoriesHash: computeCategoriesHash(cats),
    });
    const { res, rpcArgs } = await putAccess({ binding, categories: cats });
    expect(res.status).toBe(200);
    expect(rpcArgs?.p_agent_id).toBe(AGENT_A);
    expect(rpcArgs?.p_categories).toEqual([...cats].sort());
    expect(rpcArgs?.p_credential_id).toBe(CRED_ID);
    const body = (await res.json()) as {
      categories: string[];
      token_ids: string[];
      added: string[];
    };
    expect(body.categories).toEqual([...cats].sort());
    expect(body.token_ids).toEqual([TOKEN_A]);
  });

  it("unchecking categories reports removed via RPC result", async () => {
    const cats: string[] = ["bank"];
    const { createAgentTokenStepUpBinding } = await import(
      "@/lib/agent-token-stepup"
    );
    const binding = await createAgentTokenStepUpBinding({
      challengeId: CHALLENGE_ID,
      action: "set_agent_dashboard_access",
      agentId: AGENT_A,
      categoriesHash: computeCategoriesHash(cats),
    });
    const { res } = await putAccess({
      binding,
      categories: cats,
      currentWriters: ["bank", "cpf"],
      rpcResult: {
        categories: ["bank"],
        token_ids: [TOKEN_A],
        added: [],
        removed: ["cpf"],
      },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { removed: string[] };
    expect(body.removed).toEqual(["cpf"]);
  });

  it("rejects unknown category with 400 before consuming passkey", async () => {
    const cats = ["not-a-real-board"];
    const { createAgentTokenStepUpBinding } = await import(
      "@/lib/agent-token-stepup"
    );
    const binding = await createAgentTokenStepUpBinding({
      challengeId: CHALLENGE_ID,
      action: "set_agent_dashboard_access",
      agentId: AGENT_A,
      categoriesHash: computeCategoriesHash(cats),
    });
    const { res, rpcArgs, passkeyCalled } = await putAccess({
      binding,
      categories: cats,
      currentWriters: ["cpf"],
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe(
      "unknown category",
    );
    expect(rpcArgs).toBeNull();
    expect(passkeyCalled).toBe(false);
  });

  it("allows keeping a legacy writer category not in DASHBOARD_CATEGORIES", async () => {
    const cats = ["cpf", "legacy-ops"];
    const { createAgentTokenStepUpBinding } = await import(
      "@/lib/agent-token-stepup"
    );
    const binding = await createAgentTokenStepUpBinding({
      challengeId: CHALLENGE_ID,
      action: "set_agent_dashboard_access",
      agentId: AGENT_A,
      categoriesHash: computeCategoriesHash(cats),
    });
    const { res, rpcArgs } = await putAccess({
      binding,
      categories: cats,
      currentWriters: ["cpf", "legacy-ops"],
    });
    expect(res.status).toBe(200);
    expect(rpcArgs?.p_categories).toEqual(["cpf", "legacy-ops"].sort());
  });

  it("rejects missing session with 401", async () => {
    const { createAgentTokenStepUpBinding } = await import(
      "@/lib/agent-token-stepup"
    );
    const binding = await createAgentTokenStepUpBinding({
      challengeId: CHALLENGE_ID,
      action: "set_agent_dashboard_access",
      agentId: AGENT_A,
      categoriesHash: computeCategoriesHash(["bank"]),
    });
    const { res } = await putAccess({
      binding,
      categories: ["bank"],
      sessionOk: false,
    });
    expect(res.status).toBe(401);
  });

  it("rejects agent bearer token without owner session (401)", async () => {
    const { createAgentTokenStepUpBinding } = await import(
      "@/lib/agent-token-stepup"
    );
    const binding = await createAgentTokenStepUpBinding({
      challengeId: CHALLENGE_ID,
      action: "set_agent_dashboard_access",
      agentId: AGENT_A,
      categoriesHash: computeCategoriesHash(["bank"]),
    });
    const { res } = await putAccess({
      binding,
      categories: ["bank"],
      sessionOk: false,
      headers: { authorization: "Bearer xjg_at_agent-token-value" },
    });
    expect(res.status).toBe(401);
  });

  it("rejects cross-origin with 403", async () => {
    const { createAgentTokenStepUpBinding } = await import(
      "@/lib/agent-token-stepup"
    );
    const binding = await createAgentTokenStepUpBinding({
      challengeId: CHALLENGE_ID,
      action: "set_agent_dashboard_access",
      agentId: AGENT_A,
      categoriesHash: computeCategoriesHash(["bank"]),
    });
    const { res } = await putAccess({
      binding,
      categories: ["bank"],
      originOk: false,
    });
    expect(res.status).toBe(403);
  });

  it("rejects missing/failed passkey", async () => {
    const { createAgentTokenStepUpBinding } = await import(
      "@/lib/agent-token-stepup"
    );
    const binding = await createAgentTokenStepUpBinding({
      challengeId: CHALLENGE_ID,
      action: "set_agent_dashboard_access",
      agentId: AGENT_A,
      categoriesHash: computeCategoriesHash(["bank"]),
    });
    const { res } = await putAccess({
      binding,
      categories: ["bank"],
      passkeyOk: false,
      passkeyStatus: 401,
      passkeyError: "passkey verification failed",
    });
    expect(res.status).toBe(401);
  });

  it("rejects categories_hash mismatch", async () => {
    const { createAgentTokenStepUpBinding } = await import(
      "@/lib/agent-token-stepup"
    );
    const binding = await createAgentTokenStepUpBinding({
      challengeId: CHALLENGE_ID,
      action: "set_agent_dashboard_access",
      agentId: AGENT_A,
      categoriesHash: computeCategoriesHash(["bank"]),
    });
    const { res } = await putAccess({
      binding,
      categories: ["cpf"],
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe(
      "invalid binding",
    );
  });

  it("rejects wrong action in binding", async () => {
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
    const { res } = await putAccess({
      binding,
      categories: ["bank"],
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe(
      "invalid binding",
    );
  });

  it("rejects agentId mismatch in binding", async () => {
    const { createAgentTokenStepUpBinding } = await import(
      "@/lib/agent-token-stepup"
    );
    const binding = await createAgentTokenStepUpBinding({
      challengeId: CHALLENGE_ID,
      action: "set_agent_dashboard_access",
      agentId: AGENT_B,
      categoriesHash: computeCategoriesHash(["bank"]),
    });
    const { res } = await putAccess({
      binding,
      categories: ["bank"],
      agentId: AGENT_A,
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe(
      "invalid binding",
    );
  });
});
