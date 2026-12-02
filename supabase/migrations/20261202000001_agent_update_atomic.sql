-- Atomic agent profile update + optional archive (rename/role + soft-archive).
-- Merging to main applies this on prod automatically (Deploy to production).
-- Do NOT wrap in BEGIN/COMMIT (Supabase already wraps each migration).
--
-- Keeps archive_agent(uuid) intact (signature and body unchanged).
-- Conventions match archive_agent: SECURITY INVOKER, search_path='',
-- EXECUTE only for service_role.

CREATE OR REPLACE FUNCTION public.update_agent(
  p_agent_id uuid,
  p_name text DEFAULT NULL,
  p_area text DEFAULT NULL,
  p_archive boolean DEFAULT false
)
RETURNS SETOF public.agents
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_archived_at timestamptz;
  v_name text;
  v_area text;
  v_do_archive boolean := COALESCE(p_archive, false);
BEGIN
  IF p_name IS NOT NULL THEN
    v_name := trim(p_name);
    IF v_name = '' THEN
      RAISE EXCEPTION 'name must not be empty'
        USING ERRCODE = 'XJ400';
    END IF;
  END IF;

  IF p_area IS NOT NULL THEN
    v_area := trim(p_area);
    IF v_area = '' THEN
      RAISE EXCEPTION 'area must not be empty'
        USING ERRCODE = 'XJ400';
    END IF;
  END IF;

  IF p_name IS NULL AND p_area IS NULL AND NOT v_do_archive THEN
    RAISE EXCEPTION 'nothing to update'
      USING ERRCODE = 'XJ400';
  END IF;

  SELECT a.archived_at INTO v_archived_at
  FROM public.agents a
  WHERE a.id = p_agent_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'agent not found'
      USING ERRCODE = 'XJ404';
  END IF;

  -- Strict: archiving an already-archived agent is an error (unlike
  -- archive_agent, which is idempotent when called alone).
  IF v_do_archive AND v_archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'agent already archived'
      USING ERRCODE = 'XJ410';
  END IF;

  IF v_name IS NOT NULL OR v_area IS NOT NULL THEN
    UPDATE public.agents
    SET
      name = COALESCE(v_name, name),
      area = COALESCE(v_area, area)
    WHERE id = p_agent_id;
  END IF;

  IF v_do_archive THEN
    -- Reuse archive_agent: set archived_at, revoke active tokens,
    -- delete dashboard_writers (same transaction).
    PERFORM public.archive_agent(p_agent_id);
  END IF;

  RETURN QUERY
  SELECT a.*
  FROM public.agents a
  WHERE a.id = p_agent_id;
END;
$$;

COMMENT ON FUNCTION public.update_agent(uuid, text, text, boolean) IS
  'Atomically update agents.name and/or agents.area (role) and optionally soft-archive via archive_agent. NULL fields are skipped; provided name/area must be trimmed non-empty. Fails if agent missing or already archived when p_archive.';

REVOKE ALL ON FUNCTION public.update_agent(uuid, text, text, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.update_agent(uuid, text, text, boolean)
  FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_agent(uuid, text, text, boolean)
  TO service_role;
