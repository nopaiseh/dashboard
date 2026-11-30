-- Atomic token issue + per-token dashboard whitelist replace (app switch ②b).
-- Merging to main applies this on prod automatically (Deploy to production).
-- Do NOT wrap in BEGIN/COMMIT (Supabase already wraps each migration).
--
-- 四步迁移之 ②b 配套：签发时同事务覆盖临时触发器抄入的 writers；
-- 以及修改白名单的整体替换 RPC。不删旧 RPC / 临时触发器（留给 ③）。

-- ---------------------------------------------------------------------------
-- 1) issue_agent_token_with_dashboards
--    INSERT token（触发器可能先抄 writers）→ DELETE 白名单 → INSERT 所选分类。
--    空数组 = 无看板写入权。所选分类必须 ⊆ 该 agent 的 dashboard_writers。
-- ---------------------------------------------------------------------------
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
  v_row public.agent_tokens%ROWTYPE;
  v_cats text[];
  v_cat text;
  v_missing text;
BEGIN
  SELECT a.slug INTO v_slug
  FROM public.agents a
  WHERE a.id = p_agent_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'agent not found'
      USING ERRCODE = 'XJ404';
  END IF;

  -- Normalize: trim + lower, drop empties, dedupe, sort.
  SELECT COALESCE(array_agg(x ORDER BY x), ARRAY[]::text[])
  INTO v_cats
  FROM (
    SELECT DISTINCT lower(trim(c)) AS x
    FROM unnest(COALESCE(p_categories, ARRAY[]::text[])) AS c
    WHERE length(trim(c)) > 0
  ) s;

  -- Every selected category must be an agent writer.
  SELECT s.x INTO v_missing
  FROM unnest(v_cats) AS s(x)
  WHERE NOT EXISTS (
    SELECT 1
    FROM public.dashboard_writers w
    WHERE w.agent_id = p_agent_id
      AND w.category = s.x
  )
  LIMIT 1;

  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'invalid categories'
      USING ERRCODE = 'XJ400';
  END IF;

  IF p_revoke_previous THEN
    UPDATE public.agent_tokens t
    SET revoked_at = now()
    WHERE t.agent_id = p_agent_id
      AND t.revoked_at IS NULL;
  END IF;

  INSERT INTO public.agent_tokens (agent_id, token_hash)
  VALUES (p_agent_id, p_token_hash)
  RETURNING * INTO v_row;

  -- Trigger may have seeded writers; replace with the exact selection
  -- (empty → deny all dashboard writes for this token).
  DELETE FROM public.agent_token_dashboards d
  WHERE d.token_id = v_row.id;

  FOREACH v_cat IN ARRAY v_cats
  LOOP
    INSERT INTO public.agent_token_dashboards (token_id, category)
    VALUES (v_row.id, v_cat);
  END LOOP;

  RETURN QUERY SELECT v_row.id, v_row.created_at, v_slug;
END;
$$;

COMMENT ON FUNCTION public.issue_agent_token_with_dashboards(uuid, text, boolean, text[]) IS
  'Atomically issue an agent token and set its dashboard category whitelist (replacing any trigger seed). Empty p_categories → no dashboard write scope.';

REVOKE ALL ON FUNCTION public.issue_agent_token_with_dashboards(uuid, text, boolean, text[])
  FROM PUBLIC;
REVOKE ALL ON FUNCTION public.issue_agent_token_with_dashboards(uuid, text, boolean, text[])
  FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.issue_agent_token_with_dashboards(uuid, text, boolean, text[])
  TO service_role;

-- ---------------------------------------------------------------------------
-- 2) replace_agent_token_dashboards — whole-whitelist replace for an active token
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.replace_agent_token_dashboards(
  p_agent_id uuid,
  p_token_id uuid,
  p_categories text[]
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_token public.agent_tokens%ROWTYPE;
  v_cats text[];
  v_cat text;
  v_missing text;
BEGIN
  SELECT t.* INTO v_token
  FROM public.agent_tokens t
  WHERE t.id = p_token_id
  FOR UPDATE;

  IF NOT FOUND OR v_token.agent_id IS DISTINCT FROM p_agent_id THEN
    RAISE EXCEPTION 'token not found'
      USING ERRCODE = 'XJ404';
  END IF;

  IF v_token.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'token already revoked'
      USING ERRCODE = 'XJ409';
  END IF;

  SELECT COALESCE(array_agg(x ORDER BY x), ARRAY[]::text[])
  INTO v_cats
  FROM (
    SELECT DISTINCT lower(trim(c)) AS x
    FROM unnest(COALESCE(p_categories, ARRAY[]::text[])) AS c
    WHERE length(trim(c)) > 0
  ) s;

  SELECT s.x INTO v_missing
  FROM unnest(v_cats) AS s(x)
  WHERE NOT EXISTS (
    SELECT 1
    FROM public.dashboard_writers w
    WHERE w.agent_id = p_agent_id
      AND w.category = s.x
  )
  LIMIT 1;

  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'invalid categories'
      USING ERRCODE = 'XJ400';
  END IF;

  DELETE FROM public.agent_token_dashboards d
  WHERE d.token_id = p_token_id;

  FOREACH v_cat IN ARRAY v_cats
  LOOP
    INSERT INTO public.agent_token_dashboards (token_id, category)
    VALUES (p_token_id, v_cat);
  END LOOP;
END;
$$;

COMMENT ON FUNCTION public.replace_agent_token_dashboards(uuid, uuid, text[]) IS
  'Replace the full dashboard category whitelist for an active agent token. Empty → deny all.';

REVOKE ALL ON FUNCTION public.replace_agent_token_dashboards(uuid, uuid, text[])
  FROM PUBLIC;
REVOKE ALL ON FUNCTION public.replace_agent_token_dashboards(uuid, uuid, text[])
  FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.replace_agent_token_dashboards(uuid, uuid, text[])
  TO service_role;
