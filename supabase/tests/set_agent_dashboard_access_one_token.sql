-- set_agent_dashboard_access + one-active-token invariant / rotate-on-issue.
-- Runs in a transaction and ROLLBACKs; never touches production data.
BEGIN;

\i supabase/migrations/20261205000001_set_agent_dashboard_access_one_token.sql

-- ---------------------------------------------------------------------------
-- Grants / INVOKER / search_path
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_prosecdef boolean;
  v_config text[];
BEGIN
  IF to_regprocedure(
    'public.set_agent_dashboard_access(uuid, text[], text)'
  ) IS NULL THEN
    RAISE EXCEPTION 'set_agent_dashboard_access missing';
  END IF;

  SELECT p.prosecdef, p.proconfig
  INTO v_prosecdef, v_config
  FROM pg_proc p
  WHERE p.oid = 'public.set_agent_dashboard_access(uuid, text[], text)'::regprocedure;

  IF NOT FOUND OR v_prosecdef IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'set_agent_dashboard_access must be SECURITY INVOKER';
  END IF;
  IF v_config IS NULL OR NOT ('search_path=""' = ANY (v_config)) THEN
    RAISE EXCEPTION 'set_agent_dashboard_access search_path must be empty, got %',
      v_config;
  END IF;

  IF has_function_privilege(
    'anon',
    'public.set_agent_dashboard_access(uuid, text[], text)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'anon must not EXECUTE set_agent_dashboard_access';
  END IF;
  IF has_function_privilege(
    'authenticated',
    'public.set_agent_dashboard_access(uuid, text[], text)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'authenticated must not EXECUTE set_agent_dashboard_access';
  END IF;
  IF NOT has_function_privilege(
    'service_role',
    'public.set_agent_dashboard_access(uuid, text[], text)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'service_role must EXECUTE set_agent_dashboard_access';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public'
      AND indexname = 'agent_tokens_one_active_per_agent_uidx'
  ) THEN
    RAISE EXCEPTION 'agent_tokens_one_active_per_agent_uidx missing';
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- Fixtures
-- ---------------------------------------------------------------------------
DELETE FROM public.agent_token_dashboards
WHERE token_id IN (
  SELECT id FROM public.agent_tokens
  WHERE agent_id IN (
    'a0a0a0a0-a0a0-4a0a-8a0a-a0a0a0a0a0a0',
    'b0b0b0b0-b0b0-4b0b-8b0b-b0b0b0b0b0b0',
    'c0c0c0c0-c0c0-4c0c-8c0c-c0c0c0c0c0c0',
    'd0d0d0d0-d0d0-4d0d-8d0d-d0d0d0d0d0d0',
    'e0e0e0e0-e0e0-4e0e-8e0e-e0e0e0e0e0e0'
  )
);
DELETE FROM public.agent_tokens
WHERE agent_id IN (
  'a0a0a0a0-a0a0-4a0a-8a0a-a0a0a0a0a0a0',
  'b0b0b0b0-b0b0-4b0b-8b0b-b0b0b0b0b0b0',
  'c0c0c0c0-c0c0-4c0c-8c0c-c0c0c0c0c0c0',
  'd0d0d0d0-d0d0-4d0d-8d0d-d0d0d0d0d0d0',
  'e0e0e0e0-e0e0-4e0e-8e0e-e0e0e0e0e0e0'
);
DELETE FROM public.dashboard_writers
WHERE agent_id IN (
  'a0a0a0a0-a0a0-4a0a-8a0a-a0a0a0a0a0a0',
  'b0b0b0b0-b0b0-4b0b-8b0b-b0b0b0b0b0b0',
  'c0c0c0c0-c0c0-4c0c-8c0c-c0c0c0c0c0c0',
  'd0d0d0d0-d0d0-4d0d-8d0d-d0d0d0d0d0d0',
  'e0e0e0e0-e0e0-4e0e-8e0e-e0e0e0e0e0e0'
);
DELETE FROM public.agents
WHERE id IN (
  'a0a0a0a0-a0a0-4a0a-8a0a-a0a0a0a0a0a0',
  'b0b0b0b0-b0b0-4b0b-8b0b-b0b0b0b0b0b0',
  'c0c0c0c0-c0c0-4c0c-8c0c-c0c0c0c0c0c0',
  'd0d0d0d0-d0d0-4d0d-8d0d-d0d0d0d0d0d0',
  'e0e0e0e0-e0e0-4e0e-8e0e-e0e0e0e0e0e0'
);

INSERT INTO public.agents (id, slug, name, area)
VALUES
  (
    'a0a0a0a0-a0a0-4a0a-8a0a-a0a0a0a0a0a0',
    'access-agent-a',
    'Access Agent A',
    'ops'
  ),
  (
    'b0b0b0b0-b0b0-4b0b-8b0b-b0b0b0b0b0b0',
    'access-agent-b-notoken',
    'Access Agent B No Token',
    'ops'
  ),
  (
    'c0c0c0c0-c0c0-4c0c-8c0c-c0c0c0c0c0c0',
    'access-agent-c-archived',
    'Access Agent C Archived',
    'ops'
  ),
  (
    'd0d0d0d0-d0d0-4d0d-8d0d-d0d0d0d0d0d0',
    'access-agent-d-rotate',
    'Access Agent D Rotate',
    'ops'
  ),
  (
    'e0e0e0e0-e0e0-4e0e-8e0e-e0e0e0e0e0e0',
    'access-agent-e-migrate',
    'Access Agent E Migrate',
    'ops'
  );

UPDATE public.agents
SET archived_at = now()
WHERE id = 'c0c0c0c0-c0c0-4c0c-8c0c-c0c0c0c0c0c0';

-- Seed writers + one active token for A (trigger disabled for precise whitelist)
ALTER TABLE public.agent_tokens
  DISABLE TRIGGER agent_tokens_copy_dashboard_writers_trg;

INSERT INTO public.dashboard_writers (category, agent_id)
VALUES
  ('cpf', 'a0a0a0a0-a0a0-4a0a-8a0a-a0a0a0a0a0a0'),
  ('bank', 'a0a0a0a0-a0a0-4a0a-8a0a-a0a0a0a0a0a0'),
  ('travel', 'a0a0a0a0-a0a0-4a0a-8a0a-a0a0a0a0a0a0');

INSERT INTO public.agent_tokens (id, agent_id, token_hash, name, created_at)
VALUES (
  '10101010-a0a0-4a0a-8a0a-a0a0a0a0a001',
  'a0a0a0a0-a0a0-4a0a-8a0a-a0a0a0a0a0a0',
  'hash-access-a-active-0000000000000000000000000000000',
  'a-active',
  '2026-01-01 00:00:00+00'
);

INSERT INTO public.agent_token_dashboards (token_id, category)
VALUES
  ('10101010-a0a0-4a0a-8a0a-a0a0a0a0a001', 'cpf'),
  ('10101010-a0a0-4a0a-8a0a-a0a0a0a0a001', 'bank'),
  ('10101010-a0a0-4a0a-8a0a-a0a0a0a0a001', 'travel');

ALTER TABLE public.agent_tokens
  ENABLE TRIGGER agent_tokens_copy_dashboard_writers_trg;

-- ---------------------------------------------------------------------------
-- Check + uncheck (whole replace) + whitelist sync
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_result jsonb;
  v_cats text[];
  v_token_cats text[];
  v_added text[];
  v_removed text[];
  v_token_ids uuid[];
BEGIN
  v_result := public.set_agent_dashboard_access(
    'a0a0a0a0-a0a0-4a0a-8a0a-a0a0a0a0a0a0',
    ARRAY[' Bank ', 'TRAVEL', 'bank'],
    'cred-check-1'
  );

  SELECT COALESCE(array_agg(x ORDER BY x), ARRAY[]::text[])
  INTO v_cats
  FROM jsonb_array_elements_text(v_result->'categories') AS t(x);

  IF v_cats IS DISTINCT FROM ARRAY['bank', 'travel']::text[] THEN
    RAISE EXCEPTION 'check expected {bank,travel}, got %', v_cats;
  END IF;

  SELECT COALESCE(array_agg(x ORDER BY x), ARRAY[]::text[])
  INTO v_added
  FROM jsonb_array_elements_text(v_result->'added') AS t(x);
  SELECT COALESCE(array_agg(x ORDER BY x), ARRAY[]::text[])
  INTO v_removed
  FROM jsonb_array_elements_text(v_result->'removed') AS t(x);

  IF v_added IS DISTINCT FROM ARRAY[]::text[] THEN
    RAISE EXCEPTION 'check added expected {}, got %', v_added;
  END IF;
  IF v_removed IS DISTINCT FROM ARRAY['cpf']::text[] THEN
    RAISE EXCEPTION 'check removed expected {cpf}, got %', v_removed;
  END IF;

  SELECT COALESCE(array_agg(w.category ORDER BY w.category), ARRAY[]::text[])
  INTO v_cats
  FROM public.dashboard_writers w
  WHERE w.agent_id = 'a0a0a0a0-a0a0-4a0a-8a0a-a0a0a0a0a0a0';
  IF v_cats IS DISTINCT FROM ARRAY['bank', 'travel']::text[] THEN
    RAISE EXCEPTION 'writers after check expected {bank,travel}, got %', v_cats;
  END IF;

  SELECT COALESCE(array_agg(d.category ORDER BY d.category), ARRAY[]::text[])
  INTO v_token_cats
  FROM public.agent_token_dashboards d
  WHERE d.token_id = '10101010-a0a0-4a0a-8a0a-a0a0a0a0a001';
  IF v_token_cats IS DISTINCT FROM ARRAY['bank', 'travel']::text[] THEN
    RAISE EXCEPTION 'token whitelist after check expected {bank,travel}, got %',
      v_token_cats;
  END IF;

  SELECT COALESCE(array_agg(x::uuid ORDER BY x::text), ARRAY[]::uuid[])
  INTO v_token_ids
  FROM jsonb_array_elements_text(v_result->'token_ids') AS t(x);
  IF v_token_ids IS DISTINCT FROM ARRAY['10101010-a0a0-4a0a-8a0a-a0a0a0a0a001']::uuid[] THEN
    RAISE EXCEPTION 'token_ids expected single active, got %', v_token_ids;
  END IF;
END;
$$;

DO $$
DECLARE
  v_writers int;
  v_token_rows int;
  v_result jsonb;
  v_removed text[];
BEGIN
  -- Uncheck all
  v_result := public.set_agent_dashboard_access(
    'a0a0a0a0-a0a0-4a0a-8a0a-a0a0a0a0a0a0',
    ARRAY[]::text[],
    'cred-uncheck-all'
  );

  SELECT count(*) INTO v_writers
  FROM public.dashboard_writers
  WHERE agent_id = 'a0a0a0a0-a0a0-4a0a-8a0a-a0a0a0a0a0a0';
  IF v_writers <> 0 THEN
    RAISE EXCEPTION 'uncheck-all expected 0 writers, got %', v_writers;
  END IF;

  SELECT count(*) INTO v_token_rows
  FROM public.agent_token_dashboards
  WHERE token_id = '10101010-a0a0-4a0a-8a0a-a0a0a0a0a001';
  IF v_token_rows <> 0 THEN
    RAISE EXCEPTION 'uncheck-all expected empty token whitelist, got %',
      v_token_rows;
  END IF;

  -- Re-check two categories (add path)
  v_result := public.set_agent_dashboard_access(
    'a0a0a0a0-a0a0-4a0a-8a0a-a0a0a0a0a0a0',
    ARRAY['cpf', 'goals'],
    'cred-recheck'
  );

  SELECT COALESCE(array_agg(x ORDER BY x), ARRAY[]::text[])
  INTO v_removed
  FROM jsonb_array_elements_text(v_result->'added') AS t(x);
  IF v_removed IS DISTINCT FROM ARRAY['cpf', 'goals']::text[] THEN
    RAISE EXCEPTION 'recheck added expected {cpf,goals}, got %', v_removed;
  END IF;

  SELECT count(*) INTO v_writers
  FROM public.dashboard_writers
  WHERE agent_id = 'a0a0a0a0-a0a0-4a0a-8a0a-a0a0a0a0a0a0';
  IF v_writers <> 2 THEN
    RAISE EXCEPTION 'recheck expected 2 writers, got %', v_writers;
  END IF;

  SELECT count(*) INTO v_token_rows
  FROM public.agent_token_dashboards
  WHERE token_id = '10101010-a0a0-4a0a-8a0a-a0a0a0a0a001';
  IF v_token_rows <> 2 THEN
    RAISE EXCEPTION 'recheck token whitelist expected 2, got %', v_token_rows;
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- No-token agent: only writers change
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_result jsonb;
  v_token_ids uuid[];
  v_writers int;
BEGIN
  v_result := public.set_agent_dashboard_access(
    'b0b0b0b0-b0b0-4b0b-8b0b-b0b0b0b0b0b0',
    ARRAY['subscription', 'travel'],
    'cred-no-token'
  );

  SELECT COALESCE(array_agg(x::uuid ORDER BY x::text), ARRAY[]::uuid[])
  INTO v_token_ids
  FROM jsonb_array_elements_text(v_result->'token_ids') AS t(x);
  IF cardinality(v_token_ids) <> 0 THEN
    RAISE EXCEPTION 'no-token agent expected empty token_ids, got %', v_token_ids;
  END IF;

  SELECT count(*) INTO v_writers
  FROM public.dashboard_writers
  WHERE agent_id = 'b0b0b0b0-b0b0-4b0b-8b0b-b0b0b0b0b0b0';
  IF v_writers <> 2 THEN
    RAISE EXCEPTION 'no-token agent expected 2 writers, got %', v_writers;
  END IF;

  IF EXISTS (SELECT 1 FROM public.agent_tokens WHERE agent_id = 'b0b0b0b0-b0b0-4b0b-8b0b-b0b0b0b0b0b0') THEN
    RAISE EXCEPTION 'no-token agent must not create tokens';
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- Archived agent rejected (XJ410); unknown format rejected (XJ400)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  BEGIN
    PERFORM public.set_agent_dashboard_access(
      'c0c0c0c0-c0c0-4c0c-8c0c-c0c0c0c0c0c0',
      ARRAY['cpf'],
      'cred-archived'
    );
    RAISE EXCEPTION 'expected XJ410 for archived agent';
  EXCEPTION
    WHEN SQLSTATE 'XJ410' THEN
      NULL;
  END;

  BEGIN
    PERFORM public.set_agent_dashboard_access(
      'a0a0a0a0-a0a0-4a0a-8a0a-a0a0a0a0a0a0',
      ARRAY[repeat('z', 65)],
      'cred-bad-format'
    );
    RAISE EXCEPTION 'expected XJ400 for overlong category';
  EXCEPTION
    WHEN SQLSTATE 'XJ400' THEN
      NULL;
  END;

  BEGIN
    PERFORM public.set_agent_dashboard_access(
      'ffffffff-ffff-4fff-8fff-ffffffffffff',
      ARRAY['cpf'],
      'cred-missing'
    );
    RAISE EXCEPTION 'expected XJ404 for missing agent';
  EXCEPTION
    WHEN SQLSTATE 'XJ404' THEN
      NULL;
  END;
END;
$$;

-- ---------------------------------------------------------------------------
-- Idempotent re-call
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v1 jsonb;
  v2 jsonb;
  v_writers1 text[];
  v_writers2 text[];
  v_token1 text[];
  v_token2 text[];
BEGIN
  v1 := public.set_agent_dashboard_access(
    'a0a0a0a0-a0a0-4a0a-8a0a-a0a0a0a0a0a0',
    ARRAY['cpf', 'bank'],
    'cred-idem-1'
  );
  v2 := public.set_agent_dashboard_access(
    'a0a0a0a0-a0a0-4a0a-8a0a-a0a0a0a0a0a0',
    ARRAY['cpf', 'bank'],
    'cred-idem-2'
  );

  IF (v2->'added') IS DISTINCT FROM '[]'::jsonb THEN
    RAISE EXCEPTION 'idempotent added expected [], got %', v2->'added';
  END IF;
  IF (v2->'removed') IS DISTINCT FROM '[]'::jsonb THEN
    RAISE EXCEPTION 'idempotent removed expected [], got %', v2->'removed';
  END IF;
  IF (v1->'categories') IS DISTINCT FROM (v2->'categories') THEN
    RAISE EXCEPTION 'idempotent categories drifted';
  END IF;

  SELECT COALESCE(array_agg(w.category ORDER BY w.category), ARRAY[]::text[])
  INTO v_writers1
  FROM public.dashboard_writers w
  WHERE w.agent_id = 'a0a0a0a0-a0a0-4a0a-8a0a-a0a0a0a0a0a0';

  SELECT COALESCE(array_agg(d.category ORDER BY d.category), ARRAY[]::text[])
  INTO v_token1
  FROM public.agent_token_dashboards d
  WHERE d.token_id = '10101010-a0a0-4a0a-8a0a-a0a0a0a0a001';

  -- third call
  PERFORM public.set_agent_dashboard_access(
    'a0a0a0a0-a0a0-4a0a-8a0a-a0a0a0a0a0a0',
    ARRAY['BANK', ' Cpf '],
    'cred-idem-3'
  );

  SELECT COALESCE(array_agg(w.category ORDER BY w.category), ARRAY[]::text[])
  INTO v_writers2
  FROM public.dashboard_writers w
  WHERE w.agent_id = 'a0a0a0a0-a0a0-4a0a-8a0a-a0a0a0a0a0a0';
  SELECT COALESCE(array_agg(d.category ORDER BY d.category), ARRAY[]::text[])
  INTO v_token2
  FROM public.agent_token_dashboards d
  WHERE d.token_id = '10101010-a0a0-4a0a-8a0a-a0a0a0a0a001';

  IF v_writers1 IS DISTINCT FROM v_writers2 OR v_token1 IS DISTINCT FROM v_token2 THEN
    RAISE EXCEPTION 'idempotent third call changed state';
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- Atomicity: failing trigger on agent_token_dashboards rolls back writers
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION pg_temp.boom_on_goals_dashboard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.category = 'goals' THEN
    RAISE EXCEPTION 'boom goals whitelist'
      USING ERRCODE = 'XX000';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER boom_on_goals_dashboard_trg
  BEFORE INSERT ON public.agent_token_dashboards
  FOR EACH ROW
  EXECUTE FUNCTION pg_temp.boom_on_goals_dashboard();

DO $$
DECLARE
  v_before text[];
  v_after text[];
  v_token_before text[];
  v_token_after text[];
BEGIN
  SELECT COALESCE(array_agg(w.category ORDER BY w.category), ARRAY[]::text[])
  INTO v_before
  FROM public.dashboard_writers w
  WHERE w.agent_id = 'a0a0a0a0-a0a0-4a0a-8a0a-a0a0a0a0a0a0';

  SELECT COALESCE(array_agg(d.category ORDER BY d.category), ARRAY[]::text[])
  INTO v_token_before
  FROM public.agent_token_dashboards d
  WHERE d.token_id = '10101010-a0a0-4a0a-8a0a-a0a0a0a0a001';

  BEGIN
    PERFORM public.set_agent_dashboard_access(
      'a0a0a0a0-a0a0-4a0a-8a0a-a0a0a0a0a0a0',
      ARRAY['cpf', 'goals'],
      'cred-atomic'
    );
    RAISE EXCEPTION 'expected boom on goals insert';
  EXCEPTION
    WHEN SQLSTATE 'XX000' THEN
      NULL;
  END;

  SELECT COALESCE(array_agg(w.category ORDER BY w.category), ARRAY[]::text[])
  INTO v_after
  FROM public.dashboard_writers w
  WHERE w.agent_id = 'a0a0a0a0-a0a0-4a0a-8a0a-a0a0a0a0a0a0';
  SELECT COALESCE(array_agg(d.category ORDER BY d.category), ARRAY[]::text[])
  INTO v_token_after
  FROM public.agent_token_dashboards d
  WHERE d.token_id = '10101010-a0a0-4a0a-8a0a-a0a0a0a0a001';

  IF v_before IS DISTINCT FROM v_after THEN
    RAISE EXCEPTION 'atomicity: writers changed after failed call (% → %)',
      v_before, v_after;
  END IF;
  IF v_token_before IS DISTINCT FROM v_token_after THEN
    RAISE EXCEPTION 'atomicity: token whitelist changed after failed call';
  END IF;
END;
$$;

DROP TRIGGER boom_on_goals_dashboard_trg ON public.agent_token_dashboards;

-- ---------------------------------------------------------------------------
-- Issue = rotate; new token inherits writers; old token revoked
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_old uuid := '10101010-a0a0-4a0a-8a0a-a0a0a0a0a001';
  v_new uuid;
  v_revoked timestamptz;
  v_active_count int;
  v_cats text[];
  v_writers text[];
BEGIN
  -- Ensure known writers on A
  PERFORM public.set_agent_dashboard_access(
    'a0a0a0a0-a0a0-4a0a-8a0a-a0a0a0a0a0a0',
    ARRAY['cpf', 'bank'],
    'cred-before-issue'
  );

  SELECT id INTO v_new
  FROM public.issue_agent_token_with_dashboards(
    'a0a0a0a0-a0a0-4a0a-8a0a-a0a0a0a0a0a0',
    'hash-access-a-rotated-00000000000000000000000000000',
    false, -- ignored; still rotates
    ARRAY['travel']::text[] -- ignored; inherits writers
  );

  IF v_new IS NULL OR v_new = v_old THEN
    RAISE EXCEPTION 'rotate issue did not create a new token id';
  END IF;

  SELECT revoked_at INTO v_revoked
  FROM public.agent_tokens WHERE id = v_old;
  IF v_revoked IS NULL THEN
    RAISE EXCEPTION 'old token must be revoked after rotate issue';
  END IF;

  SELECT count(*) INTO v_active_count
  FROM public.agent_tokens
  WHERE agent_id = 'a0a0a0a0-a0a0-4a0a-8a0a-a0a0a0a0a0a0'
    AND revoked_at IS NULL;
  IF v_active_count <> 1 THEN
    RAISE EXCEPTION 'expected exactly 1 active token after rotate, got %',
      v_active_count;
  END IF;

  SELECT COALESCE(array_agg(w.category ORDER BY w.category), ARRAY[]::text[])
  INTO v_writers
  FROM public.dashboard_writers w
  WHERE w.agent_id = 'a0a0a0a0-a0a0-4a0a-8a0a-a0a0a0a0a0a0';

  SELECT COALESCE(array_agg(d.category ORDER BY d.category), ARRAY[]::text[])
  INTO v_cats
  FROM public.agent_token_dashboards d
  WHERE d.token_id = v_new;

  IF v_cats IS DISTINCT FROM v_writers THEN
    RAISE EXCEPTION 'new token whitelist % must equal writers %', v_cats, v_writers;
  END IF;
  IF v_cats IS DISTINCT FROM ARRAY['bank', 'cpf']::text[] THEN
    RAISE EXCEPTION 'inherited writers expected {bank,cpf}, got %', v_cats;
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- Unique index blocks two active tokens
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_sqlstate text;
BEGIN
  BEGIN
    INSERT INTO public.agent_tokens (agent_id, token_hash, name)
    VALUES (
      'd0d0d0d0-d0d0-4d0d-8d0d-d0d0d0d0d0d0',
      'hash-unique-first-000000000000000000000000000000000',
      'first'
    );
    INSERT INTO public.agent_tokens (agent_id, token_hash, name)
    VALUES (
      'd0d0d0d0-d0d0-4d0d-8d0d-d0d0d0d0d0d0',
      'hash-unique-second-00000000000000000000000000000000',
      'second'
    );
    RAISE EXCEPTION 'expected unique_violation for second active token';
  EXCEPTION
    WHEN unique_violation THEN
      NULL;
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
      IF v_sqlstate IS DISTINCT FROM '23505' THEN
        RAISE EXCEPTION 'expected unique_violation, got %', v_sqlstate;
      END IF;
  END;
END;
$$;

-- ---------------------------------------------------------------------------
-- Data-migration logic: keep newest active token (rehearse CTE)
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_keep uuid := '30303030-e0e0-4e0e-8e0e-e0e0e0e0e003';
  v_old1 uuid := '30303030-e0e0-4e0e-8e0e-e0e0e0e0e001';
  v_old2 uuid := '30303030-e0e0-4e0e-8e0e-e0e0e0e0e002';
  v_active uuid;
  v_revoked_old1 timestamptz;
  v_revoked_old2 timestamptz;
BEGIN
  -- Temporarily drop unique index so we can plant multiple actives.
  DROP INDEX public.agent_tokens_one_active_per_agent_uidx;

  ALTER TABLE public.agent_tokens
    DISABLE TRIGGER agent_tokens_copy_dashboard_writers_trg;

  INSERT INTO public.agent_tokens (id, agent_id, token_hash, name, created_at)
  VALUES
    (
      v_old1,
      'e0e0e0e0-e0e0-4e0e-8e0e-e0e0e0e0e0e0',
      'hash-migrate-old1-000000000000000000000000000000000',
      'old1',
      '2026-01-01 00:00:00+00'
    ),
    (
      v_old2,
      'e0e0e0e0-e0e0-4e0e-8e0e-e0e0e0e0e0e0',
      'hash-migrate-old2-000000000000000000000000000000000',
      'old2',
      '2026-02-01 00:00:00+00'
    ),
    (
      v_keep,
      'e0e0e0e0-e0e0-4e0e-8e0e-e0e0e0e0e0e0',
      'hash-migrate-keep-000000000000000000000000000000000',
      'keep',
      '2026-03-01 00:00:00+00'
    );

  ALTER TABLE public.agent_tokens
    ENABLE TRIGGER agent_tokens_copy_dashboard_writers_trg;

  -- Same CTE as the migration
  WITH ranked AS (
    SELECT
      t.id,
      row_number() OVER (
        PARTITION BY t.agent_id
        ORDER BY t.created_at DESC, t.id DESC
      ) AS rn
    FROM public.agent_tokens t
    WHERE t.revoked_at IS NULL
      AND t.agent_id = 'e0e0e0e0-e0e0-4e0e-8e0e-e0e0e0e0e0e0'
  )
  UPDATE public.agent_tokens t
  SET revoked_at = now()
  FROM ranked r
  WHERE t.id = r.id
    AND r.rn > 1
    AND t.revoked_at IS NULL;

  SELECT id INTO v_active
  FROM public.agent_tokens
  WHERE agent_id = 'e0e0e0e0-e0e0-4e0e-8e0e-e0e0e0e0e0e0'
    AND revoked_at IS NULL;
  IF v_active IS DISTINCT FROM v_keep THEN
    RAISE EXCEPTION 'migration keep newest expected %, got %', v_keep, v_active;
  END IF;

  SELECT revoked_at INTO v_revoked_old1 FROM public.agent_tokens WHERE id = v_old1;
  SELECT revoked_at INTO v_revoked_old2 FROM public.agent_tokens WHERE id = v_old2;
  IF v_revoked_old1 IS NULL OR v_revoked_old2 IS NULL THEN
    RAISE EXCEPTION 'migration must revoke older tokens';
  END IF;

  CREATE UNIQUE INDEX agent_tokens_one_active_per_agent_uidx
    ON public.agent_tokens (agent_id)
    WHERE revoked_at IS NULL;
END;
$$;

SELECT 'OK set_agent_dashboard_access_one_token' AS status;

ROLLBACK;
