-- Atomic agent profile update + optional archive (rename/role + soft-archive).
-- Merging to main applies this on prod automatically (Deploy to production).
-- Do NOT wrap in BEGIN/COMMIT (Supabase already wraps each migration).
--
-- Keeps archive_agent(uuid) intact (signature and body unchanged).
-- Conventions match archive_agent: SECURITY INVOKER, search_path='',
-- EXECUTE only for service_role.
--
-- Semantics aligned with PATCH /api/owner/agents/:id validation:
--   name: trim, non-empty, max 100
--   area (role): trim, empty allowed (stores ''), max 100
-- Archived agents are read-only for name/area; archive-only is idempotent.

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
  v_touch_profile boolean := false;
BEGIN
  IF p_name IS NOT NULL THEN
    v_name := trim(p_name);
    IF v_name = '' THEN
      RAISE EXCEPTION 'name must not be empty'
        USING ERRCODE = 'XJ400';
    END IF;
    IF char_length(v_name) > 100 THEN
      RAISE EXCEPTION 'name must be at most 100 characters'
        USING ERRCODE = 'XJ422';
    END IF;
    v_touch_profile := true;
  END IF;

  IF p_area IS NOT NULL THEN
    -- Match PATCH: trim; empty/whitespace clears role to '' (NOT NULL).
    v_area := trim(p_area);
    IF char_length(v_area) > 100 THEN
      RAISE EXCEPTION 'area must be at most 100 characters'
        USING ERRCODE = 'XJ422';
    END IF;
    v_touch_profile := true;
  END IF;

  IF NOT v_touch_profile AND NOT v_do_archive THEN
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

  -- Archived agents are read-only for name/area. Archive-only remains
  -- idempotent via archive_agent (same as calling archive_agent alone).
  IF v_archived_at IS NOT NULL AND v_touch_profile THEN
    RAISE EXCEPTION 'agent archived'
      USING ERRCODE = 'XJ410';
  END IF;

  IF v_touch_profile THEN
    UPDATE public.agents
    SET
      name = COALESCE(v_name, name),
      -- v_area may be '' (clear role); only skip when p_area was NULL.
      area = CASE WHEN p_area IS NOT NULL THEN v_area ELSE area END
    WHERE id = p_agent_id;
  END IF;

  IF v_do_archive THEN
    -- Reuse archive_agent: set archived_at, revoke active tokens,
    -- delete dashboard_writers (idempotent if already archived).
    PERFORM public.archive_agent(p_agent_id);
  END IF;

  RETURN QUERY
  SELECT a.*
  FROM public.agents a
  WHERE a.id = p_agent_id;
END;
$$;

COMMENT ON FUNCTION public.update_agent(uuid, text, text, boolean) IS
  'Atomically update agents.name and/or agents.area (role) and optionally soft-archive via archive_agent. NULL skips a field; empty p_area clears role to ''''. Name non-empty max 100; area max 100. Archived agents reject name/area (XJ410); archive-only is idempotent.';

REVOKE ALL ON FUNCTION public.update_agent(uuid, text, text, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.update_agent(uuid, text, text, boolean)
  FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_agent(uuid, text, text, boolean)
  TO service_role;
