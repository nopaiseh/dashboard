import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";

const DATABASE_URL = process.env.DATABASE_URL;
const SQL_FILES = [
  { file: "supabase/tests/rpc_smoke.sql", ok: "OK rpc_smoke" },
  {
    file: "supabase/tests/desk_passkey_cleanup.sql",
    ok: "OK desk_passkey_cleanup",
  },
  {
    file: "supabase/tests/agent_token_name_alias_dashboards.sql",
    ok: "OK agent_token_name_alias_dashboards",
  },
  {
    file: "supabase/tests/dashboard_token_category_writer_rpcs.sql",
    ok: "OK dashboard_token_category_writer_rpcs",
  },
  {
    file: "supabase/tests/issue_agent_token_with_dashboards.sql",
    ok: "OK issue_agent_token_with_dashboards",
  },
  {
    file: "supabase/tests/agents_archive_sort_seed.sql",
    ok: "OK agents_archive_sort_seed",
  },
  {
    file: "supabase/tests/agent_update_atomic.sql",
    ok: "OK agent_update_atomic",
  },
  {
    file: "supabase/tests/set_agent_dashboard_access_one_token.sql",
    ok: "OK set_agent_dashboard_access_one_token",
  },
] as const;

function canReachPostgres(url: string): boolean {
  try {
    execFileSync(
      "psql",
      [url, "-v", "ON_ERROR_STOP=1", "-c", "SELECT 1"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 5000 },
    );
    return true;
  } catch {
    return false;
  }
}

describe("SQL RPC smoke (local Postgres)", () => {
  for (const { file, ok } of SQL_FILES) {
    it.skipIf(!DATABASE_URL)(
      `runs ${file} against migrated schema`,
      () => {
        if (!existsSync(file)) {
          throw new Error(`missing ${file}`);
        }
        if (!canReachPostgres(DATABASE_URL!)) {
          throw new Error(
            `Postgres unreachable at ${DATABASE_URL}; start local PG or fix DATABASE_URL`,
          );
        }

        const out = execFileSync(
          "psql",
          [DATABASE_URL!, "-v", "ON_ERROR_STOP=1", "-f", file],
          {
            encoding: "utf8",
            stdio: ["ignore", "pipe", "pipe"],
            timeout: 30_000,
          },
        );
        expect(out).toContain(ok);
      },
    );
  }
});
