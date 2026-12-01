-- agents archived_at / sort_order / bot_id seed + archive_agent + XJ410.
-- Relies on CI having applied 20261201000004; also re-\i that migration to
-- prove re-run safety (does not clear archived_at). ROLLBACK at end.
BEGIN;

-- Re-apply the migration (idempotent) so this test exercises the real file,
-- not a copied archive block.
\i supabase/migrations/20261201000004_agents_archive_sort_seed.sql

-- Schema / index / migration seed checks.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'agents'
      AND column_name = 'archived_at'
  ) THEN
    RAISE EXCEPTION 'agents.archived_at missing';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'agents'
      AND column_name = 'sort_order'
  ) THEN
    RAISE EXCEPTION 'agents.sort_order missing';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public'
      AND indexname = 'agents_active_bot_id_uidx'
  ) THEN
    RAISE EXCEPTION 'agents_active_bot_id_uidx missing';
  END IF;
  IF to_regprocedure('public.archive_agent(uuid)') IS NULL THEN
    RAISE EXCEPTION 'archive_agent missing';
  END IF;
  IF to_regprocedure('public.unarchive_agent(uuid)') IS NULL THEN
    RAISE EXCEPTION 'unarchive_agent missing';
  END IF;
END;
$$;

-- Migration seed created the eight roster rows by bot_id.
DO $$
DECLARE
  v_cnt int;
BEGIN
  SELECT count(*) INTO v_cnt
  FROM public.agents
  WHERE bot_id IN (
    '2b44e818-e3b8-4594-9ae9-64958041186f',
    '7bfd0918-6041-4166-aad0-cfa8b491fab1',
    '66c244fc-7031-4d9e-bf8c-3dc82601c061',
    '7b0ef2d1-25dd-46e0-9df7-8308155378a3',
    '69b1ed39-98f5-4b56-86ed-a797ea9bbb99',
    '88aefe29-b8f0-4f2f-992e-80f5466309e6',
    '4a044207-c499-42dc-b2d9-8b0b639ae83a',
    'fdc11564-2b71-453b-80eb-4ca4214b1b02'
  )
  AND archived_at IS NULL;
  IF v_cnt IS DISTINCT FROM 8 THEN
    RAISE EXCEPTION 'expected 8 active roster agents by bot_id, got %', v_cnt;
  END IF;
END;
$$;

-- EXECUTE grants on archive RPCs
DO $$
BEGIN
  IF has_function_privilege('anon', 'public.archive_agent(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon must not EXECUTE archive_agent';
  END IF;
  IF has_function_privilege('authenticated', 'public.archive_agent(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated must not EXECUTE archive_agent';
  END IF;
  IF NOT has_function_privilege('service_role', 'public.archive_agent(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'service_role must EXECUTE archive_agent';
  END IF;
  IF has_function_privilege('anon', 'public.unarchive_agent(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon must not EXECUTE unarchive_agent';
  END IF;
  IF NOT has_function_privilege('service_role', 'public.unarchive_agent(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'service_role must EXECUTE unarchive_agent';
  END IF;
END;
$$;

-- Fixture cleanup (test ids only).
DELETE FROM public.item_events
WHERE item_id IN (
  'b1b1b1b1-b1b1-4b1b-8b1b-b1b1b1b1b1b1',
  'b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2'
);
DELETE FROM public.items
WHERE id IN (
  'b1b1b1b1-b1b1-4b1b-8b1b-b1b1b1b1b1b1',
  'b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2'
)
OR agent_id IN (
  'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
  'a2a2a2a2-a2a2-4a2a-8a2a-a2a2a2a2a2a2',
  'a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3'
);
DELETE FROM public.dashboard_block_events
WHERE block_id IN (
  SELECT id FROM public.dashboard_blocks
  WHERE section_id = 'c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1'
);
DELETE FROM public.dashboard_blocks
WHERE section_id = 'c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1';
DELETE FROM public.dashboard_sections
WHERE id = 'c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1';
DELETE FROM public.agent_token_dashboards
WHERE token_id IN (
  SELECT id FROM public.agent_tokens
  WHERE agent_id IN (
    'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
    'a2a2a2a2-a2a2-4a2a-8a2a-a2a2a2a2a2a2',
    'a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3'
  )
  OR id IN (
    'a4a4a4a4-a4a4-4a4a-8a4a-a4a4a4a4a4a4',
    'a5a5a5a5-a5a5-4a5a-8a5a-a5a5a5a5a5a5'
  )
);
DELETE FROM public.agent_tokens
WHERE agent_id IN (
  'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
  'a2a2a2a2-a2a2-4a2a-8a2a-a2a2a2a2a2a2',
  'a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3'
)
OR id IN (
  'a4a4a4a4-a4a4-4a4a-8a4a-a4a4a4a4a4a4',
  'a5a5a5a5-a5a5-4a5a-8a5a-a5a5a5a5a5a5'
);
DELETE FROM public.dashboard_writers
WHERE agent_id IN (
  'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
  'a2a2a2a2-a2a2-4a2a-8a2a-a2a2a2a2a2a2',
  'a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3'
);
DELETE FROM public.agents
WHERE id IN (
  'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
  'a2a2a2a2-a2a2-4a2a-8a2a-a2a2a2a2a2a2',
  'a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3'
)
OR slug LIKE 'archive-test-%'
OR bot_id IN (
  'bot-shared-active',
  '6d270898-40f7-444a-a8dc-68e8da667f2f'
);

-- Partial unique: two active rows cannot share bot_id
INSERT INTO public.agents (id, slug, name, area, bot_id, sort_order)
VALUES (
  'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
  'archive-test-a',
  'Active A',
  'ops',
  'bot-shared-active',
  1
);

DO $$
BEGIN
  BEGIN
    INSERT INTO public.agents (id, slug, name, area, bot_id, sort_order)
    VALUES (
      'a2a2a2a2-a2a2-4a2a-8a2a-a2a2a2a2a2a2',
      'archive-test-b',
      'Active B',
      'ops',
      'bot-shared-active',
      2
    );
    RAISE EXCEPTION 'expected unique violation on active bot_id';
  EXCEPTION
    WHEN unique_violation THEN
      NULL;
  END;
END;
$$;

-- Archived row may reuse bot_id (via archive_agent)
INSERT INTO public.dashboard_writers (category, agent_id)
VALUES ('bank', 'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1');

INSERT INTO public.agent_tokens (id, agent_id, token_hash)
VALUES (
  'a4a4a4a4-a4a4-4a4a-8a4a-a4a4a4a4a4a4',
  'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
  'hash-before-archive'
);

SELECT public.archive_agent('a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1');

DO $$
DECLARE
  v_archived timestamptz;
  v_revoked timestamptz;
  v_writers int;
BEGIN
  SELECT archived_at INTO v_archived
  FROM public.agents WHERE id = 'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1';
  IF v_archived IS NULL THEN
    RAISE EXCEPTION 'archive_agent did not set archived_at';
  END IF;
  SELECT revoked_at INTO v_revoked
  FROM public.agent_tokens WHERE id = 'a4a4a4a4-a4a4-4a4a-8a4a-a4a4a4a4a4a4';
  IF v_revoked IS NULL THEN
    RAISE EXCEPTION 'archive_agent did not revoke tokens';
  END IF;
  SELECT count(*) INTO v_writers
  FROM public.dashboard_writers
  WHERE agent_id = 'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1';
  IF v_writers IS DISTINCT FROM 0 THEN
    RAISE EXCEPTION 'archive_agent did not delete writers';
  END IF;
END;
$$;

-- Idempotent second archive_agent call
SELECT public.archive_agent('a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1');

-- Active agent with same bot_id now allowed
INSERT INTO public.agents (id, slug, name, area, bot_id, sort_order)
VALUES (
  'a2a2a2a2-a2a2-4a2a-8a2a-a2a2a2a2a2a2',
  'archive-test-b',
  'Active B',
  'ops',
  'bot-shared-active',
  2
);

-- Re-run migration must NOT clear archived_at on roster UPDATE path.
-- Archive 沈清辞 (roster bot), re-\i migration, assert still archived.
DO $$
DECLARE
  v_id uuid;
  v_before timestamptz;
  v_after timestamptz;
BEGIN
  SELECT id, archived_at INTO v_id, v_before
  FROM public.agents
  WHERE bot_id = '2b44e818-e3b8-4594-9ae9-64958041186f';
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'roster 沈清辞 missing';
  END IF;
  PERFORM public.archive_agent(v_id);
  SELECT archived_at INTO v_before FROM public.agents WHERE id = v_id;
  IF v_before IS NULL THEN
    RAISE EXCEPTION '沈清辞 should be archived before re-run';
  END IF;
END;
$$;

\i supabase/migrations/20261201000004_agents_archive_sort_seed.sql

DO $$
DECLARE
  v_archived timestamptz;
BEGIN
  SELECT archived_at INTO v_archived
  FROM public.agents
  WHERE bot_id = '2b44e818-e3b8-4594-9ae9-64958041186f';
  IF v_archived IS NULL THEN
    RAISE EXCEPTION 're-run cleared archived_at on UPDATE (must preserve)';
  END IF;
  -- Restore for other tests / clean slate of roster
  PERFORM public.unarchive_agent(
    (SELECT id FROM public.agents WHERE bot_id = '2b44e818-e3b8-4594-9ae9-64958041186f')
  );
END;
$$;

-- 江澄漪 bot path via migration: insert then re-\i archive block
INSERT INTO public.agents (id, slug, name, area, bot_id, sort_order)
VALUES (
  'a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3',
  'archive-test-chengyi',
  '江澄漪',
  '行程',
  '6d270898-40f7-444a-a8dc-68e8da667f2f',
  99
);
INSERT INTO public.dashboard_writers (category, agent_id)
VALUES ('travel', 'a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3');
INSERT INTO public.agent_tokens (id, agent_id, token_hash)
VALUES (
  'a5a5a5a5-a5a5-4a5a-8a5a-a5a5a5a5a5a5',
  'a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3',
  'hash-jiang-token'
);

\i supabase/migrations/20261201000004_agents_archive_sort_seed.sql

DO $$
DECLARE
  v_archived timestamptz;
  v_revoked timestamptz;
  v_writers int;
BEGIN
  SELECT archived_at INTO v_archived
  FROM public.agents WHERE id = 'a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3';
  IF v_archived IS NULL THEN
    RAISE EXCEPTION 'migration archive of 江澄漪 bot failed';
  END IF;
  SELECT revoked_at INTO v_revoked
  FROM public.agent_tokens WHERE id = 'a5a5a5a5-a5a5-4a5a-8a5a-a5a5a5a5a5a5';
  IF v_revoked IS NULL THEN
    RAISE EXCEPTION 'migration archive did not revoke 江澄漪 token';
  END IF;
  SELECT count(*) INTO v_writers
  FROM public.dashboard_writers
  WHERE agent_id = 'a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3';
  IF v_writers IS DISTINCT FROM 0 THEN
    RAISE EXCEPTION 'migration archive did not delete 江澄漪 writers';
  END IF;
END;
$$;

-- Defense in depth fixture: unrevoked token + restored writer on archived agent
UPDATE public.agent_tokens
SET revoked_at = NULL
WHERE id = 'a5a5a5a5-a5a5-4a5a-8a5a-a5a5a5a5a5a5';
INSERT INTO public.dashboard_writers (category, agent_id)
VALUES ('travel', 'a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3');
INSERT INTO public.agent_token_dashboards (token_id, category)
VALUES ('a5a5a5a5-a5a5-4a5a-8a5a-a5a5a5a5a5a5', 'travel')
ON CONFLICT (token_id, category) DO NOTHING;

INSERT INTO public.dashboard_sections (id, category, sort_order, agent_id)
VALUES (
  'c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1',
  'travel',
  0,
  'a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3'
);

-- Create an item while temporarily unarchived, then re-archive for patch test.
SELECT public.unarchive_agent('a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3');
INSERT INTO public.dashboard_writers (category, agent_id)
VALUES ('travel', 'a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3')
ON CONFLICT (category, agent_id) DO NOTHING;

DO $$
BEGIN
  PERFORM public.create_agent_item_atomic(
    'b1b1b1b1-b1b1-4b1b-8b1b-b1b1b1b1b1b1',
    'a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3',
    'todo',
    'pre-archive item',
    'body',
    '[]'::jsonb,
    NULL,
    NULL,
    'p',
    'hash-pre',
    now()
  );
END;
$$;

SELECT public.archive_agent('a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3');
-- Restore writer + unrevoke token again after archive_agent cleaned them
UPDATE public.agent_tokens
SET revoked_at = NULL
WHERE id = 'a5a5a5a5-a5a5-4a5a-8a5a-a5a5a5a5a5a5';
INSERT INTO public.dashboard_writers (category, agent_id)
VALUES ('travel', 'a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3')
ON CONFLICT (category, agent_id) DO NOTHING;
INSERT INTO public.agent_token_dashboards (token_id, category)
VALUES ('a5a5a5a5-a5a5-4a5a-8a5a-a5a5a5a5a5a5', 'travel')
ON CONFLICT (token_id, category) DO NOTHING;

-- Writer helpers reject archived
DO $$
BEGIN
  IF public.is_dashboard_token_category_writer(
    'a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3',
    'a5a5a5a5-a5a5-4a5a-8a5a-a5a5a5a5a5a5',
    'travel'
  ) THEN
    RAISE EXCEPTION 'archived agent must fail is_dashboard_token_category_writer';
  END IF;
  IF public.is_dashboard_category_writer(
    'a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3',
    'travel'
  ) THEN
    RAISE EXCEPTION 'archived agent must fail is_dashboard_category_writer';
  END IF;
END;
$$;

-- Helper: expect XJ410
CREATE FUNCTION pg_temp.expect_xj410(p_label text, p_sql text) RETURNS void
LANGUAGE plpgsql AS $fn$
DECLARE
  v_sqlstate text;
BEGIN
  BEGIN
    EXECUTE p_sql;
    RAISE EXCEPTION '%: expected XJ410, but call succeeded', p_label;
  EXCEPTION
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
      IF v_sqlstate IS DISTINCT FROM 'XJ410' THEN
        RAISE EXCEPTION '%: expected XJ410, got % (%)',
          p_label, v_sqlstate, SQLERRM;
      END IF;
  END;
END;
$fn$;

-- Helper: expect exactly XJ403 (writer-gated dashboard RPCs reject archived
-- agents via is_dashboard_*_writer → XJ403, not XJ410).
CREATE FUNCTION pg_temp.expect_xj403(p_label text, p_sql text) RETURNS void
LANGUAGE plpgsql AS $fn$
DECLARE
  v_sqlstate text;
BEGIN
  BEGIN
    EXECUTE p_sql;
    RAISE EXCEPTION '%: expected XJ403, but call succeeded', p_label;
  EXCEPTION
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
      IF v_sqlstate IS DISTINCT FROM 'XJ403' THEN
        RAISE EXCEPTION '%: expected XJ403, got % (%)',
          p_label, v_sqlstate, SQLERRM;
      END IF;
  END;
END;
$fn$;

SELECT pg_temp.expect_xj410(
  'issue_agent_token_atomic',
  $sql$SELECT * FROM public.issue_agent_token_atomic(
    'a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3', 'hash-x', false)$sql$
);

SELECT pg_temp.expect_xj410(
  'issue_agent_token_with_dashboards',
  $sql$SELECT * FROM public.issue_agent_token_with_dashboards(
    'a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3', 'hash-y', false, ARRAY['travel']::text[])$sql$
);

SELECT pg_temp.expect_xj410(
  'replace_agent_token_dashboards',
  $sql$SELECT public.replace_agent_token_dashboards(
    'a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3',
    'a5a5a5a5-a5a5-4a5a-8a5a-a5a5a5a5a5a5',
    ARRAY['travel']::text[])$sql$
);

SELECT pg_temp.expect_xj410(
  'create_agent_item_atomic',
  $sql$SELECT public.create_agent_item_atomic(
    'b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2',
    'a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3',
    'todo', 'should fail', 'body', '[]'::jsonb, NULL, NULL, 'p', 'hash', now())$sql$
);

SELECT pg_temp.expect_xj410(
  'apply_agent_item_patch',
  $sql$SELECT public.apply_agent_item_patch(
    'b1b1b1b1-b1b1-4b1b-8b1b-b1b1b1b1b1b1',
    'a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3',
    'open'::public.item_status,
    'hash-pre',
    'hash-new',
    false,
    NULL::public.item_status,
    't',
    'b',
    NULL::jsonb,
    NULL,
    NULL::timestamptz,
    false,
    NULL,
    false,
    NULL::public.item_kind,
    'update'::public.item_action)$sql$
);

-- Writer-gated dashboard RPCs: success on unarchived, then XJ403 when archived.
SELECT public.unarchive_agent('a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3');
INSERT INTO public.dashboard_writers (category, agent_id)
VALUES ('travel', 'a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3')
ON CONFLICT (category, agent_id) DO NOTHING;
UPDATE public.agent_tokens SET revoked_at = NULL
WHERE id = 'a5a5a5a5-a5a5-4a5a-8a5a-a5a5a5a5a5a5';
INSERT INTO public.agent_token_dashboards (token_id, category)
VALUES ('a5a5a5a5-a5a5-4a5a-8a5a-a5a5a5a5a5a5', 'travel')
ON CONFLICT (token_id, category) DO NOTHING;

-- Success (unarchived): old create_dashboard_block overload
SELECT public.create_dashboard_block(
  'd1d1d1d1-d1d1-4d1d-8d1d-d1d1d1d1d1d1',
  'c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1',
  'text'::public.dashboard_block_type,
  0,
  'a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3',
  'v1:tok:tag:cipher-payload-old',
  NULL
);

-- Success (unarchived): new create_dashboard_block overload
SELECT public.create_dashboard_block(
  'd2d2d2d2-d2d2-4d2d-8d2d-d2d2d2d2d2d2',
  'c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1',
  'text'::public.dashboard_block_type,
  0,
  'a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3',
  'a5a5a5a5-a5a5-4a5a-8a5a-a5a5a5a5a5a5'::uuid,
  'v1:tok:tag:cipher-payload-new',
  NULL
);

-- Seed block for apply/upsert success + archived rejection
SELECT public.create_dashboard_block(
  'd3d3d3d3-d3d3-4d3d-8d3d-d3d3d3d3d3d3',
  'c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1',
  'text'::public.dashboard_block_type,
  0,
  'a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3',
  'a5a5a5a5-a5a5-4a5a-8a5a-a5a5a5a5a5a5'::uuid,
  'v1:tok:tag:cipher-seed-block',
  'k1'
);

-- Success (unarchived): old apply overload
SELECT public.apply_agent_dashboard_block_patch(
  'd3d3d3d3-d3d3-4d3d-8d3d-d3d3d3d3d3d3',
  'a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3',
  false,
  'text'::public.dashboard_block_type,
  false,
  0,
  true,
  'v1:tok:tag:cipher-patched-old-ok',
  false,
  NULL
);

-- Success (unarchived): new apply overload
SELECT public.apply_agent_dashboard_block_patch(
  'd3d3d3d3-d3d3-4d3d-8d3d-d3d3d3d3d3d3',
  'a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3',
  'a5a5a5a5-a5a5-4a5a-8a5a-a5a5a5a5a5a5'::uuid,
  false,
  'text'::public.dashboard_block_type,
  false,
  0,
  true,
  'v1:tok:tag:cipher-patched-new-ok',
  false,
  NULL
);

-- Success (unarchived): old upsert
SELECT public.upsert_dashboard_block_by_key(
  'd4d4d4d4-d4d4-4d4d-8d4d-d4d4d4d4d4d4',
  'c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1',
  'k-old',
  'text'::public.dashboard_block_type,
  1,
  'a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3',
  'v1:tok:tag:cipher-upsert-old-ok'
);

-- Success (unarchived): new upsert
SELECT public.upsert_dashboard_block_by_key(
  'd5d5d5d5-d5d5-4d5d-8d5d-d5d5d5d5d5d5',
  'c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1',
  'k-new',
  'text'::public.dashboard_block_type,
  1,
  'a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3',
  'a5a5a5a5-a5a5-4a5a-8a5a-a5a5a5a5a5a5'::uuid,
  'v1:tok:tag:cipher-upsert-new-ok'
);

-- Re-archive + restore writer/token so denial is purely archive-gated.
SELECT public.archive_agent('a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3');
UPDATE public.agent_tokens SET revoked_at = NULL
WHERE id = 'a5a5a5a5-a5a5-4a5a-8a5a-a5a5a5a5a5a5';
INSERT INTO public.dashboard_writers (category, agent_id)
VALUES ('travel', 'a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3')
ON CONFLICT (category, agent_id) DO NOTHING;
INSERT INTO public.agent_token_dashboards (token_id, category)
VALUES ('a5a5a5a5-a5a5-4a5a-8a5a-a5a5a5a5a5a5', 'travel')
ON CONFLICT (token_id, category) DO NOTHING;

SELECT pg_temp.expect_xj403(
  'create_dashboard_block_old_archived',
  $sql$SELECT public.create_dashboard_block(
    'd6d6d6d6-d6d6-4d6d-8d6d-d6d6d6d6d6d6',
    'c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1',
    'text'::public.dashboard_block_type,
    0,
    'a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3',
    'v1:tok:tag:cipher-payload-old-arch',
    NULL)$sql$
);

SELECT pg_temp.expect_xj403(
  'create_dashboard_block_new_archived',
  $sql$SELECT public.create_dashboard_block(
    'd7d7d7d7-d7d7-4d7d-8d7d-d7d7d7d7d7d7',
    'c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1',
    'text'::public.dashboard_block_type,
    0,
    'a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3',
    'a5a5a5a5-a5a5-4a5a-8a5a-a5a5a5a5a5a5'::uuid,
    'v1:tok:tag:cipher-payload-new-arch',
    NULL)$sql$
);

SELECT pg_temp.expect_xj403(
  'apply_agent_dashboard_block_patch_old_archived',
  $sql$SELECT public.apply_agent_dashboard_block_patch(
    'd3d3d3d3-d3d3-4d3d-8d3d-d3d3d3d3d3d3',
    'a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3',
    false,
    'text'::public.dashboard_block_type,
    false,
    0,
    true,
    'v1:tok:tag:cipher-patched-old',
    false,
    NULL)$sql$
);

SELECT pg_temp.expect_xj403(
  'apply_agent_dashboard_block_patch_new_archived',
  $sql$SELECT public.apply_agent_dashboard_block_patch(
    'd3d3d3d3-d3d3-4d3d-8d3d-d3d3d3d3d3d3',
    'a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3',
    'a5a5a5a5-a5a5-4a5a-8a5a-a5a5a5a5a5a5'::uuid,
    false,
    'text'::public.dashboard_block_type,
    false,
    0,
    true,
    'v1:tok:tag:cipher-patched-new',
    false,
    NULL)$sql$
);

SELECT pg_temp.expect_xj403(
  'upsert_dashboard_block_by_key_old_archived',
  $sql$SELECT public.upsert_dashboard_block_by_key(
    'd8d8d8d8-d8d8-4d8d-8d8d-d8d8d8d8d8d8',
    'c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1',
    'k-old-arch',
    'text'::public.dashboard_block_type,
    1,
    'a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3',
    'v1:tok:tag:cipher-upsert-old')$sql$
);

SELECT pg_temp.expect_xj403(
  'upsert_dashboard_block_by_key_new_archived',
  $sql$SELECT public.upsert_dashboard_block_by_key(
    'd9d9d9d9-d9d9-4d9d-8d9d-d9d9d9d9d9d9',
    'c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1',
    'k-new-arch',
    'text'::public.dashboard_block_type,
    1,
    'a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3',
    'a5a5a5a5-a5a5-4a5a-8a5a-a5a5a5a5a5a5'::uuid,
    'v1:tok:tag:cipher-upsert-new')$sql$
);

-- unarchive clears archived_at but does not restore writers/tokens.
-- Archive a2 first so the active bot_id unique index allows a1 to return.
SELECT public.archive_agent('a2a2a2a2-a2a2-4a2a-8a2a-a2a2a2a2a2a2');
SELECT public.unarchive_agent('a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1');
DO $$
DECLARE
  v_archived timestamptz;
  v_revoked timestamptz;
  v_writers int;
BEGIN
  SELECT archived_at INTO v_archived
  FROM public.agents WHERE id = 'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1';
  IF v_archived IS NOT NULL THEN
    RAISE EXCEPTION 'unarchive_agent did not clear archived_at';
  END IF;
  SELECT revoked_at INTO v_revoked
  FROM public.agent_tokens WHERE id = 'a4a4a4a4-a4a4-4a4a-8a4a-a4a4a4a4a4a4';
  IF v_revoked IS NULL THEN
    RAISE EXCEPTION 'unarchive must not restore revoked tokens';
  END IF;
  SELECT count(*) INTO v_writers
  FROM public.dashboard_writers
  WHERE agent_id = 'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1';
  IF v_writers IS DISTINCT FROM 0 THEN
    RAISE EXCEPTION 'unarchive must not restore writers';
  END IF;
END;
$$;

SELECT 'OK agents_archive_sort_seed' AS ok;

ROLLBACK;
