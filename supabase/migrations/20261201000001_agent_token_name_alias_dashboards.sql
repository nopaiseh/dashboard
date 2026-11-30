-- Agent token name/alias + per-token dashboard category whitelist.
-- Merging to main applies this on prod automatically (Deploy to production).
-- Do NOT wrap in BEGIN/COMMIT (Supabase already wraps each migration).
--
-- 四步迁移之 ①：仅 schema / 回填 / 临时触发器；不改写入 RPC、不改签发语义。
-- 临时：将在签发接口自行写入白名单的代码上线并核实后，由单独的迁移 PR 删除
-- （步骤 ③：删旧 RPC 与临时触发器）。

-- ---------------------------------------------------------------------------
-- 1) agent_tokens: name + alias
-- ---------------------------------------------------------------------------
ALTER TABLE public.agent_tokens
  ADD COLUMN IF NOT EXISTS name text NOT NULL DEFAULT '';

ALTER TABLE public.agent_tokens
  DROP CONSTRAINT IF EXISTS agent_tokens_name_len;

ALTER TABLE public.agent_tokens
  ADD CONSTRAINT agent_tokens_name_len CHECK (char_length(name) <= 64);

ALTER TABLE public.agent_tokens
  ADD COLUMN IF NOT EXISTS alias text;

ALTER TABLE public.agent_tokens
  DROP CONSTRAINT IF EXISTS agent_tokens_alias_format;

ALTER TABLE public.agent_tokens
  ADD CONSTRAINT agent_tokens_alias_format CHECK (
    alias IS NULL
    OR (
      char_length(alias) BETWEEN 2 AND 32
      AND alias ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'
    )
  );

COMMENT ON COLUMN public.agent_tokens.name IS
  'Optional display name for the token (empty string allowed; max 64 chars).';

COMMENT ON COLUMN public.agent_tokens.alias IS
  'Optional stable alias for active tokens; kebab-case [a-z0-9-] length 2–32.';

-- Partial unique: active (non-revoked) aliases must be unique; revoked aliases
-- may be reused by a later active token.
CREATE UNIQUE INDEX IF NOT EXISTS agent_tokens_active_alias_uidx
  ON public.agent_tokens (alias)
  WHERE revoked_at IS NULL AND alias IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 2) agent_token_dashboards: per-token category whitelist
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.agent_token_dashboards (
  token_id uuid NOT NULL REFERENCES public.agent_tokens (id) ON DELETE CASCADE,
  category text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (token_id, category),
  CONSTRAINT agent_token_dashboards_category_normalized CHECK (
    char_length(category) BETWEEN 1 AND 64
    AND category = lower(category)
    AND category = trim(category)
  )
);

COMMENT ON TABLE public.agent_token_dashboards IS
  'Per-token dashboard category whitelist. Empty → no dashboard write scope for that token.';

COMMENT ON COLUMN public.agent_token_dashboards.category IS
  'Normalized lowercase dashboard section category (same rules as dashboard_writers).';

ALTER TABLE public.agent_token_dashboards ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.agent_token_dashboards FROM PUBLIC;
REVOKE ALL ON TABLE public.agent_token_dashboards FROM anon, authenticated;
-- Explicit service_role grant (parity with dashboard_writers / vanilla Postgres).
GRANT SELECT, INSERT, UPDATE, DELETE ON public.agent_token_dashboards TO service_role;

-- ---------------------------------------------------------------------------
-- 3) Backfill: active tokens inherit their agent's current dashboard_writers
-- ---------------------------------------------------------------------------
INSERT INTO public.agent_token_dashboards (token_id, category)
SELECT t.id, w.category
FROM public.agent_tokens t
JOIN public.dashboard_writers w ON w.agent_id = t.agent_id
WHERE t.revoked_at IS NULL
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- 4) Temporary AFTER INSERT trigger
-- 临时：将在签发接口自行写入白名单的代码上线并核实后，由单独的迁移 PR 删除。
--
-- Permission note (SECURITY INVOKER):
--   issue_agent_token_atomic is SECURITY INVOKER and EXECUTE is granted only to
--   service_role. The INSERT into agent_tokens therefore runs as service_role,
--   and this AFTER INSERT trigger function also runs as service_role.
--   service_role already has SELECT on dashboard_writers (20261130000002) and
--   receives SELECT/INSERT/UPDATE/DELETE on agent_token_dashboards above, so
--   token issuance will not fail for missing table privileges.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.agent_tokens_copy_dashboard_writers()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  -- Only seed when the new token has no whitelist rows yet.
  IF EXISTS (
    SELECT 1
    FROM public.agent_token_dashboards d
    WHERE d.token_id = NEW.id
  ) THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.agent_token_dashboards (token_id, category)
  SELECT NEW.id, w.category
  FROM public.dashboard_writers w
  WHERE w.agent_id = NEW.agent_id
  ON CONFLICT DO NOTHING;

  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.agent_tokens_copy_dashboard_writers() IS
  '临时：将在签发接口自行写入白名单的代码上线并核实后，由单独的迁移 PR 删除。AFTER INSERT seed of agent_token_dashboards from dashboard_writers when empty.';

DROP TRIGGER IF EXISTS agent_tokens_copy_dashboard_writers_trg
  ON public.agent_tokens;

CREATE TRIGGER agent_tokens_copy_dashboard_writers_trg
  AFTER INSERT ON public.agent_tokens
  FOR EACH ROW
  EXECUTE FUNCTION public.agent_tokens_copy_dashboard_writers();

COMMENT ON TRIGGER agent_tokens_copy_dashboard_writers_trg ON public.agent_tokens IS
  '临时：将在签发接口自行写入白名单的代码上线并核实后，由单独的迁移 PR 删除。';

REVOKE EXECUTE ON FUNCTION public.agent_tokens_copy_dashboard_writers()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agent_tokens_copy_dashboard_writers()
  TO service_role;
