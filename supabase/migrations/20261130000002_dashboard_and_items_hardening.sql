-- Dashboard & items backend hardening:
-- 1) Explicit service_role grant on dashboard_writers (parity with vanilla Postgres).
-- 2) Consistent parent->child lock ordering in apply_agent_dashboard_block_patch
--    (locks dashboard_sections BEFORE dashboard_blocks to prevent 40P01 deadlocks).
-- 3) Atomic create_agent_item_atomic RPC (items + create audit event in one txn).
-- 4) Normalized category check constraint on dashboard_sections.

GRANT SELECT, INSERT, UPDATE, DELETE ON public.dashboard_writers TO service_role;

-- Normalize any existing dashboard_sections.category before adding the constraint.
UPDATE public.dashboard_sections
SET category = lower(trim(category))
WHERE category <> lower(trim(category));

ALTER TABLE public.dashboard_sections
  DROP CONSTRAINT IF EXISTS dashboard_sections_category_normalized_check;

ALTER TABLE public.dashboard_sections
  ADD CONSTRAINT dashboard_sections_category_normalized_check
  CHECK (category = lower(trim(category)));

CREATE OR REPLACE FUNCTION public.apply_agent_dashboard_block_patch(
  p_block_id uuid,
  p_agent_id uuid,
  p_touch_block_type boolean,
  p_block_type public.dashboard_block_type,
  p_touch_sort_order boolean,
  p_sort_order integer,
  p_touch_payload boolean,
  p_payload text,
  p_touch_block_key boolean DEFAULT false,
  p_block_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_section_id uuid;
  v_block public.dashboard_blocks%ROWTYPE;
  v_section public.dashboard_sections%ROWTYPE;
  v_event public.dashboard_block_events%ROWTYPE;
BEGIN
  -- Read section_id without locking first so we always acquire locks in
  -- parent (dashboard_sections) -> child (dashboard_blocks) order,
  -- matching create_dashboard_block and upsert_dashboard_block_by_key.
  SELECT section_id INTO v_section_id
  FROM public.dashboard_blocks
  WHERE id = p_block_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'block not found'
      USING ERRCODE = 'XJ404';
  END IF;

  SELECT * INTO v_section
  FROM public.dashboard_sections
  WHERE id = v_section_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'section not found'
      USING ERRCODE = 'XJ404';
  END IF;

  SELECT * INTO v_block
  FROM public.dashboard_blocks
  WHERE id = p_block_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'block not found'
      USING ERRCODE = 'XJ404';
  END IF;

  IF NOT public.is_dashboard_category_writer(p_agent_id, v_section.category) THEN
    RAISE EXCEPTION 'forbidden: not category writer'
      USING ERRCODE = 'XJ403';
  END IF;

  UPDATE public.dashboard_blocks
  SET
    block_type = CASE
      WHEN p_touch_block_type THEN p_block_type
      ELSE block_type
    END,
    sort_order = CASE
      WHEN p_touch_sort_order THEN p_sort_order
      ELSE sort_order
    END,
    payload = CASE
      WHEN p_touch_payload THEN p_payload
      ELSE payload
    END,
    block_key = CASE
      WHEN p_touch_block_key THEN p_block_key
      ELSE block_key
    END,
    agent_id = p_agent_id,
    updated_at = now()
  WHERE id = p_block_id
  RETURNING * INTO v_block;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'conflict: conditional update failed'
      USING ERRCODE = 'XJ409';
  END IF;

  INSERT INTO public.dashboard_block_events (
    block_id, actor_type, agent_id, action
  )
  VALUES (
    p_block_id, 'agent', p_agent_id, 'update'
  )
  RETURNING * INTO v_event;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'failed to write dashboard_block_events'
      USING ERRCODE = 'XJ409';
  END IF;

  RETURN jsonb_build_object(
    'block', to_jsonb(v_block),
    'event', to_jsonb(v_event)
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.apply_agent_dashboard_block_patch(
  uuid, uuid, boolean, public.dashboard_block_type, boolean, integer, boolean, text, boolean, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_agent_dashboard_block_patch(
  uuid, uuid, boolean, public.dashboard_block_type, boolean, integer, boolean, text, boolean, text
) TO service_role;

CREATE OR REPLACE FUNCTION public.create_agent_item_atomic(
  p_id uuid,
  p_agent_id uuid,
  p_kind public.item_kind,
  p_title text,
  p_body text,
  p_options jsonb,
  p_source_url text,
  p_due_at timestamptz,
  p_project text,
  p_content_hash text,
  p_last_activity_at timestamptz
)
RETURNS public.items
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_item public.items%ROWTYPE;
BEGIN
  INSERT INTO public.items (
    id,
    agent_id,
    kind,
    title,
    body,
    options,
    source_url,
    due_at,
    project,
    content_hash,
    last_activity_at
  )
  VALUES (
    p_id,
    p_agent_id,
    p_kind,
    p_title,
    p_body,
    p_options,
    p_source_url,
    p_due_at,
    p_project,
    p_content_hash,
    p_last_activity_at
  )
  RETURNING * INTO v_item;

  INSERT INTO public.item_events (
    item_id,
    actor_type,
    agent_id,
    action,
    content_hash
  )
  VALUES (
    v_item.id,
    'agent',
    p_agent_id,
    'create',
    v_item.content_hash
  );

  RETURN v_item;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.create_agent_item_atomic(
  uuid, uuid, public.item_kind, text, text, jsonb, text, timestamptz, text, text, timestamptz
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_agent_item_atomic(
  uuid, uuid, public.item_kind, text, text, jsonb, text, timestamptz, text, text, timestamptz
) TO service_role;
