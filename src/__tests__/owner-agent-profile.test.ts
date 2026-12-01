import { beforeEach, describe, expect, it, vi } from "vitest";
import { createAgentTokenStepUpBinding } from "@/lib/agent-token-stepup";
import { resetRateLimits } from "@/lib/rate-limit";

const AGENT_ID = "11111111-1111-4111-8111-111111111111";
const CHALLENGE_ID = "22222222-2222-4222-8222-222222222222";
const CRED_ID = "cred-owner-profile";

function chainable(result: { data: unknown; error: unknown }) {
  const api: Record<string, unknown> = {};
  const self = () => api;
  api.select = self;
  api.insert = self;
  api.update = self;
  api.eq = self;
  api.is = self;
  api.not = self;
  api.order = self;
  api.limit = self;
  api.single = async () => result;
  api.maybeSingle = async () => result;
  return api;
}

describe("PATCH /api/owner/agents/:id", () => {
  beforeEach(() => {
    vi.resetModules();
    resetRateLimits();
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role";
    process.env.SESSION_SECRET = "test-session-secret-at-least-32-chars!!";
    process.env.WEBAUTHN_ORIGINS = "https://nopaiseh.com";
  });

  it("404 on bad uuid", async () => {
    vi.doMock("@/lib/origin", () => ({
      assertSameOrigin: () => ({ ok: true }),
    }));
    vi.doMock("@/lib/auth-guard", () => ({
      requireSession: async () => ({ ok: true }),
    }));
    const { PATCH } = await import("@/app/api/owner/agents/[id]/route");
    const res = await PATCH(
      new Request("https://nopaiseh.com/api/owner/agents/not-a-uuid", {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          origin: "https://nopaiseh.com",
        },
        body: JSON.stringify({ name: "新名" }),
      }),
      { params: Promise.resolve({ id: "not-a-uuid" }) },
    );
    expect(res.status).toBe(404);
  });

  it("rejects slug changes", async () => {
    vi.doMock("@/lib/origin", () => ({
      assertSameOrigin: () => ({ ok: true }),
    }));
    vi.doMock("@/lib/auth-guard", () => ({
      requireSession: async () => ({ ok: true }),
    }));
    const { PATCH } = await import("@/app/api/owner/agents/[id]/route");
    const res = await PATCH(
      new Request(`https://nopaiseh.com/api/owner/agents/${AGENT_ID}`, {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          origin: "https://nopaiseh.com",
        },
        body: JSON.stringify({ slug: "new-slug", name: "新名" }),
      }),
      { params: Promise.resolve({ id: AGENT_ID }) },
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toContain("slug");
  });

  it("patches name/area without passkey", async () => {
    const audits: string[] = [];
    vi.doMock("@/lib/origin", () => ({
      assertSameOrigin: () => ({ ok: true }),
    }));
    vi.doMock("@/lib/auth-guard", () => ({
      requireSession: async () => ({ ok: true }),
    }));
    vi.doMock("@/lib/owner-agent-tokens", async () => {
      const actual = await vi.importActual<
        typeof import("@/lib/owner-agent-tokens")
      >("@/lib/owner-agent-tokens");
      return {
        ...actual,
        auditOwnerAgentToken: (e: { action: string }) => {
          audits.push(e.action);
        },
        patchAgentProfile: async () => ({
          ok: true as const,
          agent: {
            id: AGENT_ID,
            slug: "alpha",
            name: "新名",
            area: "秘书",
            bot_id: null,
            created_at: "2026-01-01T00:00:00.000Z",
            archived_at: null,
            sort_order: 1,
          },
          auditActions: ["patch_agent" as const],
        }),
      };
    });

    const { PATCH } = await import("@/app/api/owner/agents/[id]/route");
    const res = await PATCH(
      new Request(`https://nopaiseh.com/api/owner/agents/${AGENT_ID}`, {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          origin: "https://nopaiseh.com",
        },
        body: JSON.stringify({ name: "新名", area: "秘书" }),
      }),
      { params: Promise.resolve({ id: AGENT_ID }) },
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { agent: { name: string } };
    expect(body.agent.name).toBe("新名");
    expect(audits).toEqual(["patch_agent"]);
  });

  it("requires passkey for bot_id and returns 409 on conflict", async () => {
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
      getServiceClient: () => ({}),
    }));
    vi.doMock("@/lib/owner-agent-tokens", async () => {
      const actual = await vi.importActual<
        typeof import("@/lib/owner-agent-tokens")
      >("@/lib/owner-agent-tokens");
      return {
        ...actual,
        auditOwnerAgentToken: () => undefined,
        patchAgentProfile: async () => ({
          ok: false as const,
          status: 409,
          error: "bot_id already in use",
        }),
      };
    });

    const binding = await createAgentTokenStepUpBinding({
      challengeId: CHALLENGE_ID,
      action: "update_agent_bot_id",
      agentId: AGENT_ID,
      botId: "new-bot",
    });

    const { PATCH } = await import("@/app/api/owner/agents/[id]/route");
    const res = await PATCH(
      new Request(`https://nopaiseh.com/api/owner/agents/${AGENT_ID}`, {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          origin: "https://nopaiseh.com",
        },
        body: JSON.stringify({
          bot_id: "new-bot",
          assertion: { id: CRED_ID },
          challenge_id: CHALLENGE_ID,
          binding,
        }),
      }),
      { params: Promise.resolve({ id: AGENT_ID }) },
    );
    expect(res.status).toBe(409);
    const body = (await res.json()) as { error: string };
    expect(body.error).toContain("bot_id");
  });

  it("archives with passkey", async () => {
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
      getServiceClient: () => ({}),
    }));
    vi.doMock("@/lib/owner-agent-tokens", async () => {
      const actual = await vi.importActual<
        typeof import("@/lib/owner-agent-tokens")
      >("@/lib/owner-agent-tokens");
      return {
        ...actual,
        auditOwnerAgentToken: () => undefined,
        patchAgentProfile: async (
          _sb: unknown,
          input: { archived?: boolean },
        ) => ({
          ok: true as const,
          agent: {
            id: AGENT_ID,
            slug: "alpha",
            name: "甲",
            area: "财务",
            bot_id: null,
            created_at: "2026-01-01T00:00:00.000Z",
            archived_at: input.archived
              ? "2026-12-01T00:00:00.000Z"
              : null,
            sort_order: 1,
          },
          auditActions: ["archive_agent" as const],
        }),
      };
    });

    const binding = await createAgentTokenStepUpBinding({
      challengeId: CHALLENGE_ID,
      action: "archive_agent",
      agentId: AGENT_ID,
    });

    const { PATCH } = await import("@/app/api/owner/agents/[id]/route");
    const res = await PATCH(
      new Request(`https://nopaiseh.com/api/owner/agents/${AGENT_ID}`, {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          origin: "https://nopaiseh.com",
        },
        body: JSON.stringify({
          archived: true,
          assertion: { id: CRED_ID },
          challenge_id: CHALLENGE_ID,
          binding,
        }),
      }),
      { params: Promise.resolve({ id: AGENT_ID }) },
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      agent: { archived_at: string | null };
    };
    expect(body.agent.archived_at).toBeTruthy();
  });
});

describe("listAgentsWithTokens filters", () => {
  it("hides archived agents and revoked tokens", async () => {
    const { listAgentsWithTokens } = await import("@/lib/owner-agent-tokens");

    const agentsQuery: Record<string, unknown> = {};
    agentsQuery.select = () => agentsQuery;
    agentsQuery.is = (...args: unknown[]) => {
      expect(args[0]).toBe("archived_at");
      expect(args[1]).toBe(null);
      return agentsQuery;
    };
    agentsQuery.order = () => agentsQuery;
    // Final thenable: resolve after second order
    let orderCount = 0;
    agentsQuery.order = () => {
      orderCount += 1;
      if (orderCount >= 2) {
        return Promise.resolve({
          data: [
            {
              id: AGENT_ID,
              slug: "alpha",
              name: "甲",
              area: "财务",
              bot_id: null,
              created_at: "2026-01-01T00:00:00.000Z",
              archived_at: null,
              sort_order: 1,
            },
          ],
          error: null,
        });
      }
      return agentsQuery;
    };

    const tokensQuery: Record<string, unknown> = {};
    tokensQuery.select = () => tokensQuery;
    tokensQuery.is = (...args: unknown[]) => {
      expect(args[0]).toBe("revoked_at");
      expect(args[1]).toBe(null);
      return tokensQuery;
    };
    tokensQuery.order = () =>
      Promise.resolve({
        data: [
          {
            id: "tok-1",
            agent_id: AGENT_ID,
            name: "live",
            alias: null,
            created_at: "2026-01-02T00:00:00.000Z",
            revoked_at: null,
          },
        ],
        error: null,
      });

    const supabase = {
      from: (table: string) => {
        if (table === "agents") return agentsQuery;
        if (table === "agent_tokens") return tokensQuery;
        if (table === "agent_token_dashboards") {
          return {
            select: () => ({
              in: () => Promise.resolve({ data: [], error: null }),
            }),
          };
        }
        throw new Error(`unexpected ${table}`);
      },
    };

    const agents = await listAgentsWithTokens(supabase as never);
    expect(agents).toHaveLength(1);
    expect(agents[0]?.tokens).toHaveLength(1);
    expect(agents[0]?.tokens[0]?.name).toBe("live");
  });
});

void chainable;
