-- Whole-replace agent dashboard access + one active token per agent (rotate on issue).
-- Merging to main applies this on prod automatically (Deploy to production).
-- Do NOT wrap in BEGIN/COMMIT (Supabase already wraps each migration).
--
-- Additive / backward compatible:
--   - Keeps issue_agent_token_with_dashboards(uuid, text, boolean, text[]) signature
--     so old app code can still call it (p_revoke_previous / p_categories ignored;
--     new token always inherits the agent's full dashboard_writers set).
--   - Does NOT drop agent_tokens_copy_dashboard_writers (temp trigger; separate PR).
--   - Does NOT drop replace_agent_token_dashboards.
--
-- Side effect on apply: older active tokens (not the newest per agent) are revoked
-- immediately. Those bearer strings stop working as soon as this migration lands.

-- ---------------------------------------------------------------------------
-- 1) Data: keep only the newest active token per agent; revoke the rest
-- ---------------------------------------------------------------------------
WITH ranked AS (
  SELECT
    t.id,
    row_number() OVER (
      PARTITION BY t.agent_id
      ORDER BY t.created_at DESC, t.id DESC
    ) AS rn
  FROM public.agent_tokens t
  WHERE t.revoked_at IS NULL
)
UPDATE public.agent_tokens t
SET revoked_at = now()
FROM ranked r
WHERE t.id = r.id
  AND r.rn > 1
  AND t.revoked_at IS NULL;

-- ---------------------------------------------------------------------------
-- 2) Enforce: at most one active (non-revoked) token per agent
-- ---------------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS agent_tokens_one_active_per_agent_uidx
  ON public.agent_tokens (agent_id)
  WHERE revoked_at IS NULL;

COMMENT ON INDEX public.agent_tokens_one_active_per_agent_uidx IS
  'At most one non-revoked agent_tokens row per agent. Issue RPCs always rotate.';

-- ---------------------------------------------------------------------------
-- 3) set_agent_dashboard_access — whole-replace writers + sync active token
--    whitelists. Audit is application-logged (p_credential_id not persisted).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_agent_dashboard_access(
  p_agent_id uuid,
  p_categories text[],
  p_credential_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_archived_at timestamptz;
  v_cats text[];
  v_cat text;
  v_bad text;
  v_prev text[];
  v_added text[];
  v_removed text[];
  v_token_ids uuid[];
  v_token_id uuid;
BEGIN
  -- p_credential_id: accepted for app-layer audit correlation only; not
  -- persisted (no DB audit table by design — see migration PR notes).
  PERFORM coalesce(p_credential_id, '');

  -- Lock order matches issue / replace paths: agents row first.
  SELECT a.archived_at INTO v_archived_at
  FROM public.agents a
  WHERE a.id = p_agent_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'agent not found'
      USING ERRCODE = 'XJ404';
  END IF;

  IF v_archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'agent archived'
      USING ERRCODE = 'XJ410';
  END IF;

  -- Normalize: trim + lower, drop empties, dedupe, sort.
  SELECT COALESCE(array_agg(x ORDER BY x), ARRAY[]::text[])
  INTO v_cats
  FROM (
    SELECT DISTINCT lower(trim(c)) AS x
    FROM unnest(COALESCE(p_categories, ARRAY[]::text[])) AS c
    WHERE length(trim(c)) > 0
  ) s;

  -- Same format rules as dashboard_writers / agent_token_dashboards CHECKs.
  SELECT s.x INTO v_bad
  FROM unnest(v_cats) AS s(x)
  WHERE char_length(s.x) > 64
  LIMIT 1;

  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION 'invalid categories'
      USING ERRCODE = 'XJ400';
  END IF;

  SELECT COALESCE(array_agg(w.category ORDER BY w.category), ARRAY[]::text[])
  INTO v_prev
  FROM public.dashboard_writers w
  WHERE w.agent_id = p_agent_id;

  SELECT COALESCE(array_agg(x ORDER BY x), ARRAY[]::text[])
  INTO v_added
  FROM unnest(v_cats) AS t(x)
  WHERE NOT (x = ANY (v_prev));

  SELECT COALESCE(array_agg(x ORDER BY x), ARRAY[]::text[])
  INTO v_removed
  FROM unnest(v_prev) AS t(x)
  WHERE NOT (x = ANY (v_cats));

  DELETE FROM public.dashboard_writers w
  WHERE w.agent_id = p_agent_id
    AND NOT (w.category = ANY (v_cats));

  FOREACH v_cat IN ARRAY v_cats
  LOOP
    INSERT INTO public.dashboard_writers (category, agent_id)
    VALUES (v_cat, p_agent_id)
    ON CONFLICT DO NOTHING;
  END LOOP;

  -- Lock every active token for this agent, then sync whitelists.
  PERFORM 1
  FROM public.agent_tokens t
  WHERE t.agent_id = p_agent_id
    AND t.revoked_at IS NULL
  FOR UPDATE;

  SELECT COALESCE(array_agg(t.id ORDER BY t.created_at, t.id), ARRAY[]::uuid[])
  INTO v_token_ids
  FROM public.agent_tokens t
  WHERE t.agent_id = p_agent_id
    AND t.revoked_at IS NULL;

  FOREACH v_token_id IN ARRAY v_token_ids
  LOOP
    DELETE FROM public.agent_token_dashboards d
    WHERE d.token_id = v_token_id
      AND NOT (d.category = ANY (v_cats));

    FOREACH v_cat IN ARRAY v_cats
    LOOP
      INSERT INTO public.agent_token_dashboards (token_id, category)
      VALUES (v_token_id, v_cat)
      ON CONFLICT DO NOTHING;
    END LOOP;
  END LOOP;

  RETURN jsonb_build_object(
    'categories', to_jsonb(v_cats),
    'token_ids', to_jsonb(v_token_ids),
    'added', to_jsonb(v_added),
    'removed', to_jsonb(v_removed)
  );
END;
$$;

COMMENT ON FUNCTION public.set_agent_dashboard_access(uuid, text[], text) IS
  'Whole-replace dashboard_writers for an agent and sync all active token whitelists to the same set. Returns {categories, token_ids, added, removed}. Rejects missing/archived agents. p_credential_id is for app audit only (not persisted). SECURITY INVOKER + service_role only.';

REVOKE ALL ON FUNCTION public.set_agent_dashboard_access(uuid, text[], text)
  FROM PUBLIC;
REVOKE ALL ON FUNCTION public.set_agent_dashboard_access(uuid, text[], text)
  FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_agent_dashboard_access(uuid, text[], text)
  TO service_role;

-- ---------------------------------------------------------------------------
-- 4) Issue RPCs: always rotate; new token inherits full dashboard_writers
--    (p_categories / p_revoke_previous kept for signature compatibility).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.issue_agent_token_atomic(
  p_agent_id uuid,
  p_token_hash text,
  p_revoke_previous boolean
)
RETURNS TABLE (
  id uuid,
  created_at timestamptz,
  agent_slug text
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_slug text;
  v_archived_at timestamptz;
  v_row public.agent_tokens%ROWTYPE;
BEGIN
  SELECT slug, archived_at INTO v_slug, v_archived_at
  FROM public.agents
  WHERE public.agents.id = p_agent_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'agent not found' USING ERRCODE = 'XJ404';
  END IF;

  IF v_archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'agent archived' USING ERRCODE = 'XJ410';
  END IF;

  -- Always rotate (one active token). p_revoke_previous retained for signature
  -- compatibility with older callers; value is ignored.
  UPDATE public.agent_tokens
  SET revoked_at = now()
  WHERE agent_id = p_agent_id AND revoked_at IS NULL;

  INSERT INTO public.agent_tokens (agent_id, token_hash)
  VALUES (p_agent_id, p_token_hash)
  RETURNING * INTO v_row;

  RETURN QUERY SELECT v_row.id, v_row.created_at, v_slug;
END;
$$;

COMMENT ON FUNCTION public.issue_agent_token_atomic(uuid, text, boolean) IS
  'Issue an agent token, always rotating any prior active token. Rejects archived agents (XJ410). p_revoke_previous is ignored (compat).';

REVOKE EXECUTE ON FUNCTION public.issue_agent_token_atomic(uuid, text, boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.issue_agent_token_atomic(uuid, text, boolean)
  TO service_role;

CREATE OR REPLACE FUNCTION public.issue_agent_token_with_dashboards(
  p_agent_id uuid,
  p_token_hash text,
  p_revoke_previous boolean,
  p_categories text[]
)
RETURNS TABLE (
  id uuid,
  created_at timestamptz,
  agent_slug text
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_slug text;
  v_archived_at timestamptz;
  v_row public.agent_tokens%ROWTYPE;
BEGIN
  SELECT a.slug, a.archived_at INTO v_slug, v_archived_at
  FROM public.agents a
  WHERE a.id = p_agent_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'agent not found'
      USING ERRCODE = 'XJ404';
  END IF;

  IF v_archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'agent archived'
      USING ERRCODE = 'XJ410';
  END IF;

  -- Always rotate. p_revoke_previous ignored (signature compat).
  UPDATE public.agent_tokens t
  SET revoked_at = now()
  WHERE t.agent_id = p_agent_id
    AND t.revoked_at IS NULL;

  INSERT INTO public.agent_tokens (agent_id, token_hash)
  VALUES (p_agent_id, p_token_hash)
  RETURNING * INTO v_row;

  -- Inherit agent's current writers. Trigger may have seeded the same set;
  -- replace so the whitelist matches writers exactly.
  -- p_categories is ignored (signature compat for old callers during rollout).
  DELETE FROM public.agent_token_dashboards d
  WHERE d.token_id = v_row.id;

  INSERT INTO public.agent_token_dashboards (token_id, category)
  SELECT v_row.id, w.category
  FROM public.dashboard_writers w
  WHERE w.agent_id = p_agent_id;

  RETURN QUERY SELECT v_row.id, v_row.created_at, v_slug;
END;
$$;

COMMENT ON FUNCTION public.issue_agent_token_with_dashboards(uuid, text, boolean, text[]) IS
  'Atomically rotate-issue an agent token and set its whitelist to the agent''s full dashboard_writers. p_revoke_previous and p_categories are ignored (compat). Rejects archived agents (XJ410).';

REVOKE ALL ON FUNCTION public.issue_agent_token_with_dashboards(uuid, text, boolean, text[])
  FROM PUBLIC;
REVOKE ALL ON FUNCTION public.issue_agent_token_with_dashboards(uuid, text, boolean, text[])
  FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.issue_agent_token_with_dashboards(uuid, text, boolean, text[])
  TO service_role;
