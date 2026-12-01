-- ONE-TIME production data migration for the agents roster.
-- Hardcodes known prod bot_ids (2026-12-01 snapshot). Do NOT extend this
-- file for future seeds — put those in a separate migration/script.
--
-- Also adds: agents.archived_at / sort_order, active bot_id uniqueness,
-- archive_agent / unarchive_agent RPCs, and defense-in-depth archived
-- checks (XJ410) on issue / item / replace / writer-gate helpers.
--
-- Merging to main applies this on prod automatically (Deploy to production).
-- Do NOT wrap in BEGIN/COMMIT (Supabase already wraps each migration).
-- Matching is guarded: ambiguous rows RAISE EXCEPTION rather than guessing.
-- Idempotent: upsert by bot_id (does NOT clear archived_at on UPDATE);
-- archive by bot_id 6d270898… via archive_agent (no-op if already archived).
--
-- Confirmed prod mapping (exactly 3 rows, all have bot_id):
--   e3960407-… zhirou / 谢织柔 / bot 2b44e818-… → 沈清辞 / 秘书 / shen-qingci
--   a0e18971-… jingyao / 沈晶瑶 / bot fdc11564-… → 纪安澜 / 财务 / ji-anlan
--   e1a4325e-… chengyi / 江澄漪 / bot 6d270898-… → ARCHIVE
-- Other 6 roster agents: INSERT when bot_id missing.

-- ---------------------------------------------------------------------------
-- 1) Schema
-- ---------------------------------------------------------------------------
ALTER TABLE public.agents
  ADD COLUMN IF NOT EXISTS archived_at timestamptz,
  ADD COLUMN IF NOT EXISTS sort_order integer;

COMMENT ON COLUMN public.agents.archived_at IS
  'Soft-archive timestamp; null = active. Archived agents stay for FK/history.';
COMMENT ON COLUMN public.agents.sort_order IS
  'Owner list sort key (lower first). Nulls sort last.';

-- ---------------------------------------------------------------------------
-- 2) archive_agent / unarchive_agent (needed before seed archive call)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.archive_agent(p_agent_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_archived_at timestamptz;
BEGIN
  SELECT a.archived_at INTO v_archived_at
  FROM public.agents a
  WHERE a.id = p_agent_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'agent not found'
      USING ERRCODE = 'XJ404';
  END IF;

  -- Idempotent: already archived → keep timestamp, still ensure tokens /
  -- writers are cleaned (in case a prior partial run).
  IF v_archived_at IS NULL THEN
    UPDATE public.agents
    SET archived_at = now()
    WHERE id = p_agent_id;
  END IF;

  UPDATE public.agent_tokens
  SET revoked_at = COALESCE(revoked_at, now())
  WHERE agent_id = p_agent_id
    AND revoked_at IS NULL;

  DELETE FROM public.dashboard_writers
  WHERE agent_id = p_agent_id;
END;
$$;

COMMENT ON FUNCTION public.archive_agent(uuid) IS
  'Atomically soft-archive an agent: set archived_at, revoke active tokens, delete dashboard_writers. Idempotent.';

REVOKE ALL ON FUNCTION public.archive_agent(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.archive_agent(uuid) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.archive_agent(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.unarchive_agent(p_agent_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_archived_at timestamptz;
BEGIN
  SELECT a.archived_at INTO v_archived_at
  FROM public.agents a
  WHERE a.id = p_agent_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'agent not found'
      USING ERRCODE = 'XJ404';
  END IF;

  IF v_archived_at IS NULL THEN
    RETURN;
  END IF;

  -- Clears archived_at only. Does NOT restore revoked tokens or writers.
  UPDATE public.agents
  SET archived_at = NULL
  WHERE id = p_agent_id;
END;
$$;

COMMENT ON FUNCTION public.unarchive_agent(uuid) IS
  'Clear agents.archived_at. Does not restore tokens or dashboard_writers.';

REVOKE ALL ON FUNCTION public.unarchive_agent(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.unarchive_agent(uuid) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.unarchive_agent(uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 3) Seed / remap the eight roster agents (bot_id only; keep archived_at)
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  r record;
  v_id uuid;
  v_cnt int;
  v_conflict_id uuid;
  v_tmp_slug text;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      (1, '沈清辞', '秘书', 'shen-qingci', '2b44e818-e3b8-4594-9ae9-64958041186f'),
      (2, '林星遥', '全栈', 'lin-xingyao', '7bfd0918-6041-4166-aad0-cfa8b491fab1'),
      (3, '顾明昭', '审查', 'gu-mingzhao', '66c244fc-7031-4d9e-bf8c-3dc82601c061'),
      (4, '苏知微', '情报', 'su-zhiwei', '7b0ef2d1-25dd-46e0-9df7-8308155378a3'),
      (5, '叶疏影', '写作', 'ye-shuying', '69b1ed39-98f5-4b56-86ed-a797ea9bbb99'),
      (6, '陆云舒', '媒体', 'lu-yunshu', '88aefe29-b8f0-4f2f-992e-80f5466309e6'),
      (7, '白芷宁', '健康', 'bai-zhining', '4a044207-c499-42dc-b2d9-8b0b639ae83a'),
      (8, '纪安澜', '财务', 'ji-anlan', 'fdc11564-2b71-453b-80eb-4ca4214b1b02')
    ) AS t(sort_order, name, area, slug, bot_id)
  LOOP
    v_id := NULL;

    SELECT count(*) INTO v_cnt
    FROM public.agents a
    WHERE a.bot_id = r.bot_id;

    IF v_cnt > 1 THEN
      RAISE EXCEPTION
        'agents seed ambiguous: bot_id % matches % rows',
        r.bot_id, v_cnt;
    ELSIF v_cnt = 1 THEN
      SELECT a.id INTO v_id
      FROM public.agents a
      WHERE a.bot_id = r.bot_id;
    END IF;

    IF v_id IS NOT NULL THEN
      -- Free target slug if held by a different row that is archived or is
      -- the 江澄漪 bot being archived in this migration.
      SELECT a.id INTO v_conflict_id
      FROM public.agents a
      WHERE a.slug = r.slug
        AND a.id IS DISTINCT FROM v_id
      LIMIT 1;

      IF v_conflict_id IS NOT NULL THEN
        IF EXISTS (
          SELECT 1 FROM public.agents a
          WHERE a.id = v_conflict_id
            AND (
              a.archived_at IS NOT NULL
              OR a.bot_id = '6d270898-40f7-444a-a8dc-68e8da667f2f'
            )
        ) THEN
          v_tmp_slug := r.slug || '-was-' || replace(v_conflict_id::text, '-', '');
          IF char_length(v_tmp_slug) > 64 THEN
            v_tmp_slug := left(v_tmp_slug, 64);
          END IF;
          IF EXISTS (SELECT 1 FROM public.agents a WHERE a.slug = v_tmp_slug) THEN
            v_tmp_slug := left('x-' || replace(gen_random_uuid()::text, '-', ''), 64);
          END IF;
          UPDATE public.agents
          SET slug = v_tmp_slug
          WHERE id = v_conflict_id;
        ELSE
          RAISE EXCEPTION
            'agents seed slug conflict: slug % owned by id % while updating bot_id % (%)',
            r.slug, v_conflict_id, r.bot_id, r.name;
        END IF;
      END IF;

      -- Re-run safe: never clear archived_at on UPDATE.
      UPDATE public.agents
      SET
        name = r.name,
        area = r.area,
        slug = r.slug,
        bot_id = r.bot_id,
        sort_order = r.sort_order
      WHERE id = v_id;
    ELSE
      IF EXISTS (SELECT 1 FROM public.agents a WHERE a.slug = r.slug) THEN
        RAISE EXCEPTION
          'agents seed insert blocked: slug % already exists and no bot_id match for %',
          r.slug, r.name;
      END IF;

      IF EXISTS (
        SELECT 1 FROM public.agents a
        WHERE a.bot_id = r.bot_id
          AND a.archived_at IS NULL
      ) THEN
        RAISE EXCEPTION
          'agents seed insert blocked: active bot_id % already present for %',
          r.bot_id, r.name;
      END IF;

      INSERT INTO public.agents (slug, name, area, bot_id, sort_order, archived_at)
      VALUES (r.slug, r.name, r.area, r.bot_id, r.sort_order, NULL);
    END IF;
  END LOOP;
END;
$$;

-- ---------------------------------------------------------------------------
-- 4) Archive 江澄漪 by bot_id via archive_agent (idempotent)
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_id uuid;
  v_cnt int;
BEGIN
  SELECT count(*) INTO v_cnt
  FROM public.agents a
  WHERE a.bot_id = '6d270898-40f7-444a-a8dc-68e8da667f2f';

  IF v_cnt > 1 THEN
    RAISE EXCEPTION
      'agents archive ambiguous: bot_id 6d270898-… matches % rows (need exactly 1)',
      v_cnt;
  ELSIF v_cnt = 0 THEN
    RAISE NOTICE 'agents archive: bot_id 6d270898-… not found; skipping';
  ELSE
    SELECT a.id INTO v_id
    FROM public.agents a
    WHERE a.bot_id = '6d270898-40f7-444a-a8dc-68e8da667f2f';

    PERFORM public.archive_agent(v_id);
  END IF;
END;
$$;

-- Partial unique after data remap/archive.
CREATE UNIQUE INDEX IF NOT EXISTS agents_active_bot_id_uidx
  ON public.agents (bot_id)
  WHERE bot_id IS NOT NULL AND archived_at IS NULL;

-- ---------------------------------------------------------------------------
-- 5) Writer gates: archived agents never count as writers
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_dashboard_category_writer(
  p_agent_id uuid,
  p_category text
)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(
    (
      SELECT EXISTS (
        SELECT 1
        FROM public.dashboard_writers w
        INNER JOIN public.agents a ON a.id = w.agent_id
        WHERE w.category = lower(trim(p_category))
          AND w.agent_id = p_agent_id
          AND a.archived_at IS NULL
      )
    ),
    false
  );
$$;

REVOKE ALL ON FUNCTION public.is_dashboard_category_writer(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_dashboard_category_writer(uuid, text)
  FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_dashboard_category_writer(uuid, text)
  TO service_role;

CREATE OR REPLACE FUNCTION public.is_dashboard_token_category_writer(
  p_agent_id uuid,
  p_token_id uuid,
  p_category text
)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT COALESCE(
    (
      SELECT EXISTS (
        SELECT 1
        FROM public.dashboard_writers w
        INNER JOIN public.agents a ON a.id = w.agent_id
        WHERE w.category = lower(trim(p_category))
          AND w.agent_id = p_agent_id
          AND a.archived_at IS NULL
      )
      AND EXISTS (
        SELECT 1
        FROM public.agent_tokens t
        INNER JOIN public.agent_token_dashboards d
          ON d.token_id = t.id
        INNER JOIN public.agents a2 ON a2.id = t.agent_id
        WHERE t.id = p_token_id
          AND t.agent_id = p_agent_id
          AND t.revoked_at IS NULL
          AND a2.archived_at IS NULL
          AND d.category = lower(trim(p_category))
      )
    ),
    false
  );
$$;

COMMENT ON FUNCTION public.is_dashboard_token_category_writer(uuid, uuid, text) IS
  'True iff active (non-archived) agent is a dashboard_writers member for category AND token belongs to that agent, is active, and lists the category in agent_token_dashboards.';

REVOKE ALL ON FUNCTION public.is_dashboard_token_category_writer(uuid, uuid, text)
  FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_dashboard_token_category_writer(uuid, uuid, text)
  FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_dashboard_token_category_writer(uuid, uuid, text)
  TO service_role;

-- ---------------------------------------------------------------------------
-- 6) Issue RPCs: reject archived agents with XJ410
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

  IF p_revoke_previous THEN
    UPDATE public.agent_tokens
    SET revoked_at = now()
    WHERE agent_id = p_agent_id AND revoked_at IS NULL;
  END IF;

  INSERT INTO public.agent_tokens (agent_id, token_hash)
  VALUES (p_agent_id, p_token_hash)
  RETURNING * INTO v_row;

  RETURN QUERY SELECT v_row.id, v_row.created_at, v_slug;
END;
$$;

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
  v_cats text[];
  v_cat text;
  v_missing text;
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

  IF p_revoke_previous THEN
    UPDATE public.agent_tokens t
    SET revoked_at = now()
    WHERE t.agent_id = p_agent_id
      AND t.revoked_at IS NULL;
  END IF;

  INSERT INTO public.agent_tokens (agent_id, token_hash)
  VALUES (p_agent_id, p_token_hash)
  RETURNING * INTO v_row;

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
  'Atomically issue an agent token and set its dashboard category whitelist. Rejects archived agents (XJ410).';

REVOKE ALL ON FUNCTION public.issue_agent_token_with_dashboards(uuid, text, boolean, text[])
  FROM PUBLIC;
REVOKE ALL ON FUNCTION public.issue_agent_token_with_dashboards(uuid, text, boolean, text[])
  FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.issue_agent_token_with_dashboards(uuid, text, boolean, text[])
  TO service_role;

-- ---------------------------------------------------------------------------
-- 7) Item write RPCs: FOR SHARE + XJ410 for archived
-- ---------------------------------------------------------------------------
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
  v_archived_at timestamptz;
BEGIN
  SELECT archived_at INTO v_archived_at
  FROM public.agents
  WHERE id = p_agent_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'agent not found' USING ERRCODE = 'XJ404';
  END IF;
  IF v_archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'agent archived' USING ERRCODE = 'XJ410';
  END IF;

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

CREATE OR REPLACE FUNCTION public.apply_agent_item_patch(
  p_item_id uuid,
  p_agent_id uuid,
  p_expected_status public.item_status,
  p_expected_content_hash text,
  p_new_content_hash text,
  p_set_status boolean,
  p_new_status public.item_status,
  p_title text,
  p_body text,
  p_options jsonb,
  p_project text,
  p_due_at timestamptz,
  p_touch_due_at boolean,
  p_source_url text,
  p_touch_source_url boolean,
  p_kind public.item_kind,
  p_event_action public.item_action
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_item public.items%ROWTYPE;
  v_event public.item_events%ROWTYPE;
  v_now timestamptz := now();
  v_next_status public.item_status;
  v_archived_at timestamptz;
BEGIN
  SELECT archived_at INTO v_archived_at
  FROM public.agents
  WHERE id = p_agent_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'agent not found' USING ERRCODE = 'XJ404';
  END IF;
  IF v_archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'agent archived' USING ERRCODE = 'XJ410';
  END IF;

  SELECT * INTO v_item
  FROM public.items
  WHERE id = p_item_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'item not found'
      USING ERRCODE = 'XJ404';
  END IF;

  IF v_item.agent_id IS DISTINCT FROM p_agent_id THEN
    RAISE EXCEPTION 'forbidden: item belongs to another agent'
      USING ERRCODE = 'XJ403';
  END IF;

  IF v_item.status IS DISTINCT FROM p_expected_status
     OR v_item.content_hash IS DISTINCT FROM p_expected_content_hash THEN
    RAISE EXCEPTION 'conflict: status or content changed'
      USING ERRCODE = 'XJ409';
  END IF;

  IF p_set_status
     AND p_new_status = 'done'
     AND v_item.kind = 'approval'
     AND v_item.status = 'open' THEN
    RAISE EXCEPTION 'not allowed: open approval may only be withdrawn'
      USING ERRCODE = 'XJ403';
  END IF;

  IF p_set_status
     AND p_new_status IS NOT NULL
     AND p_new_status NOT IN ('done', 'withdrawn', 'open') THEN
    RAISE EXCEPTION 'not allowed status'
      USING ERRCODE = 'XJ403';
  END IF;

  v_next_status := CASE
    WHEN p_set_status AND p_new_status IS NOT NULL THEN p_new_status
    ELSE v_item.status
  END;

  UPDATE public.items
  SET
    title = COALESCE(p_title, title),
    body = COALESCE(p_body, body),
    options = COALESCE(p_options, options),
    project = COALESCE(p_project, project),
    due_at = CASE WHEN p_touch_due_at THEN p_due_at ELSE due_at END,
    source_url = CASE WHEN p_touch_source_url THEN p_source_url ELSE source_url END,
    kind = COALESCE(p_kind, kind),
    content_hash = p_new_content_hash,
    status = v_next_status,
    updated_at = v_now,
    last_activity_at = v_now,
    result_read_at = CASE
      WHEN v_next_status = 'open' THEN NULL
      ELSE result_read_at
    END
  WHERE id = p_item_id
    AND agent_id = p_agent_id
    AND status = p_expected_status
    AND content_hash = p_expected_content_hash
  RETURNING * INTO v_item;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'conflict: conditional update failed'
      USING ERRCODE = 'XJ409';
  END IF;

  INSERT INTO public.item_events (
    item_id, actor_type, agent_id, action, content_hash
  )
  VALUES (
    p_item_id, 'agent', p_agent_id, p_event_action, p_new_content_hash
  )
  RETURNING * INTO v_event;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'failed to write event'
      USING ERRCODE = 'XJ409';
  END IF;

  RETURN jsonb_build_object(
    'item', to_jsonb(v_item),
    'event', to_jsonb(v_event)
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.apply_agent_item_patch(
  uuid, uuid, public.item_status, text, text, boolean, public.item_status,
  text, text, jsonb, text, timestamptz, boolean, text, boolean,
  public.item_kind, public.item_action
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_agent_item_patch(
  uuid, uuid, public.item_status, text, text, boolean, public.item_status,
  text, text, jsonb, text, timestamptz, boolean, text, boolean,
  public.item_kind, public.item_action
) TO service_role;

-- ---------------------------------------------------------------------------
-- 8) replace_agent_token_dashboards: FOR SHARE + XJ410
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
  v_archived_at timestamptz;
  v_cats text[];
  v_cat text;
  v_missing text;
BEGIN
  SELECT a.archived_at INTO v_archived_at
  FROM public.agents a
  WHERE a.id = p_agent_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'agent not found'
      USING ERRCODE = 'XJ404';
  END IF;
  IF v_archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'agent archived'
      USING ERRCODE = 'XJ410';
  END IF;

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
  'Replace the full dashboard category whitelist for an active agent token. Rejects archived agents (XJ410).';

REVOKE ALL ON FUNCTION public.replace_agent_token_dashboards(uuid, uuid, text[])
  FROM PUBLIC;
REVOKE ALL ON FUNCTION public.replace_agent_token_dashboards(uuid, uuid, text[])
  FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.replace_agent_token_dashboards(uuid, uuid, text[])
  TO service_role;
