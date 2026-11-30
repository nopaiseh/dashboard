-- Intersection writer check + token-scoped write RPC overloads + empty-whitelist backfill.
-- Merging to main applies this on prod automatically (Deploy to production).
-- Do NOT wrap in BEGIN/COMMIT (Supabase already wraps each migration).
--
-- 四步迁移之 ②a：新增 is_dashboard_token_category_writer 与三个写入 RPC 的
-- 必填 p_token_id 重载；旧签名与临时触发器不动（删除留给 ③）。
-- 应用代码切换在 ②b。

-- ---------------------------------------------------------------------------
-- 1) is_dashboard_token_category_writer: agent writers ∩ token whitelist
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_dashboard_token_category_writer(
  p_agent_id uuid,
  p_token_id uuid,
  p_category text
)
RETURNS boolean
LANGUAGE sql
STABLE
-- Not STRICT: NULL agent/token/category must yield false (not NULL), else
-- `IF NOT is_dashboard_token_category_writer(...)` skips the forbid branch.
SET search_path = ''
AS $$
  SELECT COALESCE(
    (
      SELECT EXISTS (
        SELECT 1
        FROM public.dashboard_writers w
        WHERE w.category = lower(trim(p_category))
          AND w.agent_id = p_agent_id
      )
      AND EXISTS (
        SELECT 1
        FROM public.agent_tokens t
        INNER JOIN public.agent_token_dashboards d
          ON d.token_id = t.id
        WHERE t.id = p_token_id
          AND t.agent_id = p_agent_id
          AND t.revoked_at IS NULL
          AND d.category = lower(trim(p_category))
      )
    ),
    false
  );
$$;

COMMENT ON FUNCTION public.is_dashboard_token_category_writer(uuid, uuid, text) IS
  'True iff agent is a dashboard_writers member for category AND token belongs to that agent, is active, and lists the category in agent_token_dashboards.';

REVOKE ALL ON FUNCTION public.is_dashboard_token_category_writer(uuid, uuid, text)
  FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_dashboard_token_category_writer(uuid, uuid, text)
  FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_dashboard_token_category_writer(uuid, uuid, text)
  TO service_role;

-- ---------------------------------------------------------------------------
-- 2) New overloads with required p_token_id (no DEFAULT — avoids ambiguity)
--    Old signatures are left untouched.
-- ---------------------------------------------------------------------------

-- create_dashboard_block(..., p_agent_id, p_token_id, p_payload, p_block_key)
-- p_token_id is required (no DEFAULT). p_block_key is also required here (pass
-- NULL when unused) so this overload is always 8 args — avoiding uuid→text
-- cast ambiguity with the old 7-arg (payload, block_key) signature.
CREATE OR REPLACE FUNCTION public.create_dashboard_block(
  p_id uuid,
  p_section_id uuid,
  p_block_type public.dashboard_block_type,
  p_sort_order integer,
  p_agent_id uuid,
  p_token_id uuid,
  p_payload text,
  p_block_key text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_section public.dashboard_sections%ROWTYPE;
  v_block public.dashboard_blocks%ROWTYPE;
  v_event public.dashboard_block_events%ROWTYPE;
BEGIN
  IF p_token_id IS NULL THEN
    RAISE EXCEPTION 'forbidden: not category writer'
      USING ERRCODE = 'XJ403';
  END IF;

  SELECT * INTO v_section
  FROM public.dashboard_sections
  WHERE id = p_section_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'section not found'
      USING ERRCODE = 'XJ404';
  END IF;

  IF NOT public.is_dashboard_token_category_writer(
    p_agent_id, p_token_id, v_section.category
  ) THEN
    RAISE EXCEPTION 'forbidden: not category writer'
      USING ERRCODE = 'XJ403';
  END IF;

  INSERT INTO public.dashboard_blocks (
    id, section_id, block_type, sort_order, agent_id, payload, block_key
  )
  VALUES (
    p_id, p_section_id, p_block_type, p_sort_order, p_agent_id, p_payload, p_block_key
  )
  RETURNING * INTO v_block;

  INSERT INTO public.dashboard_block_events (
    block_id, actor_type, agent_id, action
  )
  VALUES (
    v_block.id, 'agent', p_agent_id, 'create'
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

REVOKE ALL ON FUNCTION public.create_dashboard_block(
  uuid, uuid, public.dashboard_block_type, integer, uuid, uuid, text, text
) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_dashboard_block(
  uuid, uuid, public.dashboard_block_type, integer, uuid, uuid, text, text
) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_dashboard_block(
  uuid, uuid, public.dashboard_block_type, integer, uuid, uuid, text, text
) TO service_role;

-- apply_agent_dashboard_block_patch(..., p_agent_id, p_token_id, ...)
CREATE OR REPLACE FUNCTION public.apply_agent_dashboard_block_patch(
  p_block_id uuid,
  p_agent_id uuid,
  p_token_id uuid,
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
  IF p_token_id IS NULL THEN
    RAISE EXCEPTION 'forbidden: not category writer'
      USING ERRCODE = 'XJ403';
  END IF;

  -- Parent (dashboard_sections) -> child (dashboard_blocks) lock order
  -- matching the existing overload / create / upsert.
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

  IF NOT public.is_dashboard_token_category_writer(
    p_agent_id, p_token_id, v_section.category
  ) THEN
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

REVOKE ALL ON FUNCTION public.apply_agent_dashboard_block_patch(
  uuid, uuid, uuid, boolean, public.dashboard_block_type, boolean, integer, boolean, text, boolean, text
) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.apply_agent_dashboard_block_patch(
  uuid, uuid, uuid, boolean, public.dashboard_block_type, boolean, integer, boolean, text, boolean, text
) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_agent_dashboard_block_patch(
  uuid, uuid, uuid, boolean, public.dashboard_block_type, boolean, integer, boolean, text, boolean, text
) TO service_role;

-- upsert_dashboard_block_by_key(..., p_agent_id, p_token_id, p_payload)
CREATE OR REPLACE FUNCTION public.upsert_dashboard_block_by_key(
  p_id uuid,
  p_section_id uuid,
  p_block_key text,
  p_block_type public.dashboard_block_type,
  p_sort_order integer,
  p_agent_id uuid,
  p_token_id uuid,
  p_payload text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_section public.dashboard_sections%ROWTYPE;
  v_block public.dashboard_blocks%ROWTYPE;
  v_event public.dashboard_block_events%ROWTYPE;
  v_action public.dashboard_block_action;
  v_existing_id uuid;
  v_inserted boolean := false;
BEGIN
  IF p_token_id IS NULL THEN
    RAISE EXCEPTION 'forbidden: not category writer'
      USING ERRCODE = 'XJ403';
  END IF;

  IF p_block_key IS NULL OR char_length(p_block_key) = 0 THEN
    RAISE EXCEPTION 'block_key required'
      USING ERRCODE = 'XJ409';
  END IF;

  SELECT * INTO v_section
  FROM public.dashboard_sections
  WHERE id = p_section_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'section not found'
      USING ERRCODE = 'XJ404';
  END IF;

  IF NOT public.is_dashboard_token_category_writer(
    p_agent_id, p_token_id, v_section.category
  ) THEN
    RAISE EXCEPTION 'forbidden: not category writer'
      USING ERRCODE = 'XJ403';
  END IF;

  SELECT id INTO v_existing_id
  FROM public.dashboard_blocks
  WHERE section_id = p_section_id
    AND block_key = p_block_key;

  INSERT INTO public.dashboard_blocks (
    id, section_id, block_type, sort_order, agent_id, payload, block_key
  )
  VALUES (
    p_id,
    p_section_id,
    p_block_type,
    COALESCE(p_sort_order, 0),
    p_agent_id,
    p_payload,
    p_block_key
  )
  ON CONFLICT (section_id, block_key) WHERE block_key IS NOT NULL
  DO UPDATE SET
    block_type = EXCLUDED.block_type,
    -- NULL p_sort_order preserves the existing row's sort_order.
    sort_order = COALESCE(p_sort_order, public.dashboard_blocks.sort_order),
    payload = EXCLUDED.payload,
    agent_id = p_agent_id,
    updated_at = now()
  RETURNING * INTO v_block;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'forbidden: upsert failed'
      USING ERRCODE = 'XJ403';
  END IF;

  -- Ciphertext AAD is bound to block id. Concurrent first-writes of the same
  -- key can race: loser hits ON CONFLICT and would otherwise overwrite the
  -- winner's row with payload encrypted under the loser's id. Abort so the
  -- agent can retry against the surviving id.
  IF v_block.id IS DISTINCT FROM p_id THEN
    RAISE EXCEPTION 'conflict: upsert block id mismatch'
      USING ERRCODE = 'XJ409';
  END IF;

  IF v_existing_id IS NULL THEN
    v_action := 'create';
    v_inserted := true;
  ELSE
    v_action := 'update';
    v_inserted := false;
  END IF;

  INSERT INTO public.dashboard_block_events (
    block_id, actor_type, agent_id, action
  )
  VALUES (
    v_block.id, 'agent', p_agent_id, v_action
  )
  RETURNING * INTO v_event;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'failed to write dashboard_block_events'
      USING ERRCODE = 'XJ409';
  END IF;

  RETURN jsonb_build_object(
    'block', to_jsonb(v_block),
    'event', to_jsonb(v_event),
    'inserted', v_inserted
  );
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_dashboard_block_by_key(
  uuid, uuid, text, public.dashboard_block_type, integer, uuid, uuid, text
) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.upsert_dashboard_block_by_key(
  uuid, uuid, text, public.dashboard_block_type, integer, uuid, uuid, text
) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_dashboard_block_by_key(
  uuid, uuid, text, public.dashboard_block_type, integer, uuid, uuid, text
) TO service_role;

-- ---------------------------------------------------------------------------
-- 3) Idempotent backfill: active tokens with empty whitelist only
--    Do not overwrite / expand existing whitelist rows.
-- ---------------------------------------------------------------------------
INSERT INTO public.agent_token_dashboards (token_id, category)
SELECT t.id, w.category
FROM public.agent_tokens t
JOIN public.dashboard_writers w ON w.agent_id = t.agent_id
WHERE t.revoked_at IS NULL
  AND NOT EXISTS (
    SELECT 1
    FROM public.agent_token_dashboards d
    WHERE d.token_id = t.id
  )
ON CONFLICT DO NOTHING;
