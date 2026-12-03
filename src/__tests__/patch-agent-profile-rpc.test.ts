import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  AGENT_ARCHIVED_MESSAGE,
  PG_ARCHIVED,
  PG_BAD_REQUEST,
  PG_NOT_FOUND,
  PG_VALIDATION,
  xj422ToZodFlatten,
} from "@/lib/pg-errors";

const AGENT_ID = "11111111-1111-4111-8111-111111111111";

const BASE_AGENT = {
  id: AGENT_ID,
  slug: "alpha",
  name: "甲",
  area: "财务",
  bot_id: null as string | null,
  created_at: "2026-01-01T00:00:00.000Z",
  archived_at: null as string | null,
  sort_order: 1 as number | null,
};

describe("xj422ToZodFlatten", () => {
  it("maps name/area messages into zod-like fieldErrors", () => {
    expect(xj422ToZodFlatten("name must be at most 100 characters")).toEqual({
      formErrors: [],
      fieldErrors: { name: ["name must be at most 100 characters"] },
    });
    expect(xj422ToZodFlatten("area must be at most 100 characters")).toEqual({
      formErrors: [],
      fieldErrors: { area: ["area must be at most 100 characters"] },
    });
  });
});

describe("patchAgentProfile → update_agent RPC", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  function mockSupabase(opts: {
    existing?: typeof BASE_AGENT | null;
    rpc?: (fn: string, args: Record<string, unknown>) => Promise<{
      data: unknown;
      error: { code?: string; message?: string } | null;
    }>;
    updateError?: { code?: string; message?: string } | null;
  }) {
    const existing = opts.existing === undefined ? BASE_AGENT : opts.existing;
    const rpcCalls: Array<{ fn: string; args: Record<string, unknown> }> = [];
    const supabase = {
      from: (table: string) => {
        if (table !== "agents") throw new Error(`unexpected ${table}`);
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: existing,
                error: null,
              }),
            }),
          }),
          update: () => ({
            eq: async () => ({
              data: null,
              error: opts.updateError ?? null,
            }),
          }),
        };
      },
      rpc: async (fn: string, args: Record<string, unknown>) => {
        rpcCalls.push({ fn, args });
        if (opts.rpc) return opts.rpc(fn, args);
        return {
          data: [
            {
              ...BASE_AGENT,
              name:
                typeof args.p_name === "string" ? args.p_name : BASE_AGENT.name,
              area:
                typeof args.p_area === "string" ? args.p_area : BASE_AGENT.area,
              archived_at: args.p_archive
                ? "2026-12-02T00:00:00.000Z"
                : BASE_AGENT.archived_at,
            },
          ],
          error: null,
        };
      },
    };
    return { supabase, rpcCalls };
  }

  it("trims name/area and calls update_agent for rename + archive", async () => {
    const { patchAgentProfile } = await import("@/lib/owner-agent-tokens");
    const { supabase, rpcCalls } = mockSupabase({});
    const result = await patchAgentProfile(supabase as never, {
      agentId: AGENT_ID,
      name: "  新名\u3000",
      area: "\t秘书\n",
      archived: true,
    });
    expect(result.ok).toBe(true);
    expect(rpcCalls).toEqual([
      {
        fn: "update_agent",
        args: {
          p_agent_id: AGENT_ID,
          p_name: "新名",
          p_area: "秘书",
          p_archive: true,
        },
      },
    ]);
    if (result.ok) {
      expect(result.auditActions).toEqual(["patch_agent", "archive_agent"]);
    }
  });

  it("maps XJ422 to 400 invalid body with zod-like details", async () => {
    const { patchAgentProfile } = await import("@/lib/owner-agent-tokens");
    const { supabase } = mockSupabase({
      rpc: async () => ({
        data: null,
        error: {
          code: PG_VALIDATION,
          message: "name must be at most 100 characters",
        },
      }),
    });
    const result = await patchAgentProfile(supabase as never, {
      agentId: AGENT_ID,
      name: "x".repeat(50) + "y",
    });
    expect(result).toEqual({
      ok: false,
      status: 400,
      error: "invalid body",
      details: {
        formErrors: [],
        fieldErrors: { name: ["name must be at most 100 characters"] },
      },
    });
  });

  it("maps XJ400 to 400 and XJ410 to 409", async () => {
    const { patchAgentProfile } = await import("@/lib/owner-agent-tokens");
    const empty = mockSupabase({
      rpc: async () => ({
        data: null,
        error: { code: PG_BAD_REQUEST, message: "name must not be empty" },
      }),
    });
    const emptyResult = await patchAgentProfile(empty.supabase as never, {
      agentId: AGENT_ID,
      name: "anything",
    });
    expect(emptyResult).toEqual({
      ok: false,
      status: 400,
      error: "name must not be empty",
    });

    const archived = mockSupabase({
      existing: {
        ...BASE_AGENT,
        archived_at: "2026-12-01T00:00:00.000Z",
      },
      rpc: async () => ({
        data: null,
        error: { code: PG_ARCHIVED, message: "agent archived" },
      }),
    });
    const archivedResult = await patchAgentProfile(archived.supabase as never, {
      agentId: AGENT_ID,
      name: "新名",
    });
    expect(archivedResult).toEqual({
      ok: false,
      status: 409,
      error: AGENT_ARCHIVED_MESSAGE,
    });
  });

  it("maps XJ404 to 404", async () => {
    const { patchAgentProfile } = await import("@/lib/owner-agent-tokens");
    const { supabase } = mockSupabase({
      rpc: async () => ({
        data: null,
        error: { code: PG_NOT_FOUND, message: "agent not found" },
      }),
    });
    const result = await patchAgentProfile(supabase as never, {
      agentId: AGENT_ID,
      area: "新领域",
    });
    expect(result).toEqual({
      ok: false,
      status: 404,
      error: "agent not found",
    });
  });

  it("returns 404 on empty update_agent set without re-reading agents", async () => {
    const { patchAgentProfile } = await import("@/lib/owner-agent-tokens");
    // If we incorrectly re-read the table after an empty SETOF, the mock
    // would still return BASE_AGENT and this would become ok:true.
    const { supabase } = mockSupabase({
      rpc: async () => ({ data: [], error: null }),
    });
    const result = await patchAgentProfile(supabase as never, {
      agentId: AGENT_ID,
      name: "新名",
    });
    expect(result).toEqual({
      ok: false,
      status: 404,
      error: "agent not found",
    });
  });

  it("unarchives via unarchive_agent then renames via update_agent", async () => {
    const { patchAgentProfile } = await import("@/lib/owner-agent-tokens");
    const { supabase, rpcCalls } = mockSupabase({
      existing: {
        ...BASE_AGENT,
        archived_at: "2026-12-01T00:00:00.000Z",
      },
    });
    const result = await patchAgentProfile(supabase as never, {
      agentId: AGENT_ID,
      name: "恢复名",
      archived: false,
    });
    expect(result.ok).toBe(true);
    expect(rpcCalls.map((c) => c.fn)).toEqual([
      "unarchive_agent",
      "update_agent",
    ]);
  });
});

/**
 * Route-level: real patchAgentProfile + mapUpdateAgentRpcError (not a mocked
 * mapped result). Supabase returns raw XJ* codes; HTTP status comes from the mapper.
 */
describe("PATCH route maps update_agent XJ* via real mapper", () => {
  beforeEach(() => {
    vi.resetModules();
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role";
    process.env.SESSION_SECRET = "test-session-secret-at-least-32-chars!!";
    process.env.WEBAUTHN_ORIGINS = "https://nopaiseh.com";
  });

  function mockServiceClient(opts: {
    existing?: typeof BASE_AGENT | null;
    rpcError: { code: string; message: string };
  }) {
    const existing = opts.existing === undefined ? BASE_AGENT : opts.existing;
    return {
      from: (table: string) => {
        if (table !== "agents") throw new Error(`unexpected ${table}`);
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: existing, error: null }),
            }),
          }),
        };
      },
      rpc: async () => ({ data: null, error: opts.rpcError }),
    };
  }

  async function patchName(body: Record<string, unknown> = { name: "新名" }) {
    const { PATCH } = await import("@/app/api/owner/agents/[id]/route");
    return PATCH(
      new Request(`https://nopaiseh.com/api/owner/agents/${AGENT_ID}`, {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          origin: "https://nopaiseh.com",
        },
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ id: AGENT_ID }) },
    );
  }

  it("XJ422 → 400 invalid body + fieldErrors", async () => {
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
        auditOwnerAgentToken: () => undefined,
      };
    });
    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () =>
        mockServiceClient({
          rpcError: {
            code: PG_VALIDATION,
            message: "name must be at most 100 characters",
          },
        }),
    }));

    const res = await patchName({ name: "短名" });
    expect(res.status).toBe(400);
    const body = (await res.json()) as {
      error: string;
      details: { fieldErrors: Record<string, string[]> };
    };
    expect(body.error).toBe("invalid body");
    expect(body.details.fieldErrors.name?.[0]).toContain("100");
  });

  it("XJ410 → 409 专员已归档", async () => {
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
        auditOwnerAgentToken: () => undefined,
      };
    });
    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () =>
        mockServiceClient({
          existing: {
            ...BASE_AGENT,
            archived_at: "2026-12-01T00:00:00.000Z",
          },
          rpcError: { code: PG_ARCHIVED, message: "agent archived" },
        }),
    }));

    const res = await patchName();
    expect(res.status).toBe(409);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe(AGENT_ARCHIVED_MESSAGE);
  });

  it("XJ400 → 400 with SQL message", async () => {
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
        auditOwnerAgentToken: () => undefined,
      };
    });
    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () =>
        mockServiceClient({
          rpcError: {
            code: PG_BAD_REQUEST,
            message: "name must not be empty",
          },
        }),
    }));

    const res = await patchName({ name: "占位" });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe("name must not be empty");
  });

  it("XJ404 → 404 agent not found", async () => {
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
        auditOwnerAgentToken: () => undefined,
      };
    });
    vi.doMock("@/lib/supabase/server", () => ({
      getServiceClient: () =>
        mockServiceClient({
          rpcError: { code: PG_NOT_FOUND, message: "agent not found" },
        }),
    }));

    const res = await patchName({ area: "秘书" });
    expect(res.status).toBe(404);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe("agent not found");
  });
});
