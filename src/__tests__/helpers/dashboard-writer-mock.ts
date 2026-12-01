/** Shared supabase `from` fragment for dashboard_writers lookups in route tests. */

/**
 * @param writerByCategory map of category → agent id or list of agent ids.
 *   null / missing → no writers (assert → 403).
 */
function maybeSingleForWriter(
  writerByCategory: Record<string, string | readonly string[] | null>,
  category: string,
  agentId: string,
) {
  return async () => {
    const key = String(category).trim().toLowerCase();
    const writers = writerByCategory[key];
    if (writers === undefined || writers === null) {
      return { data: null, error: null };
    }
    const list = Array.isArray(writers) ? writers : [writers];
    if (!list.includes(agentId)) {
      return { data: null, error: null };
    }
    return {
      data: { agent_id: agentId, category: key },
      error: null,
    };
  };
}

export function mockDashboardWritersFrom(
  writerByCategory: Record<string, string | readonly string[] | null>,
) {
  return {
    select: () => ({
      eq: (_col: string, category: string) => ({
        eq: (_col2: string, agentId: string) => {
          const maybeSingle = maybeSingleForWriter(
            writerByCategory,
            category,
            agentId,
          );
          // Support optional `.is("agents.archived_at", null)` before maybeSingle.
          return {
            is: () => ({ maybeSingle }),
            maybeSingle,
          };
        },
      }),
    }),
  };
}

/** Inline dual-eq writer mock that allows a fixed set of agent ids for any category. */
export function mockWritersAllowing(...agentIds: string[]) {
  return {
    select: () => ({
      eq: () => ({
        eq: (_col: string, agentId: string) => {
          const maybeSingle = async () => {
            if (!agentIds.includes(agentId)) {
              return { data: null, error: null };
            }
            return { data: { agent_id: agentId }, error: null };
          };
          return {
            is: () => ({ maybeSingle }),
            maybeSingle,
          };
        },
      }),
    }),
  };
}

/**
 * Per-token dashboard whitelist mock.
 * @param tokenCategories tokenId → allowed categories; omit / empty → deny.
 */
export function mockAgentTokenDashboardsFrom(
  tokenCategories: Record<string, readonly string[]>,
) {
  return {
    select: () => ({
      eq: (_col: string, tokenId: string) => ({
        eq: (_col2: string, category: string) => ({
          maybeSingle: async () => {
            const key = String(category).trim().toLowerCase();
            const cats = tokenCategories[tokenId] ?? [];
            const normalized = cats.map((c) => String(c).trim().toLowerCase());
            if (normalized.includes(key)) {
              return {
                data: { token_id: tokenId, category: key },
                error: null,
              };
            }
            return { data: null, error: null };
          },
        }),
      }),
    }),
  };
}

/** Allow any category for any token (legacy tests that only assert writers). */
export function mockAgentTokenDashboardsAllowAny() {
  return {
    select: () => ({
      eq: (_col: string, tokenId: string) => ({
        eq: (_col2: string, category: string) => ({
          maybeSingle: async () => ({
            data: {
              token_id: tokenId,
              category: String(category).trim().toLowerCase(),
            },
            error: null,
          }),
        }),
      }),
    }),
  };
}
