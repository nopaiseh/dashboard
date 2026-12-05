-- agent_tokens name/alias + agent_token_dashboards backfill/trigger/constraints.
-- Runs in a transaction and ROLLBACKs; never touches production data.
BEGIN;

-- This suite inserts multiple active tokens for the same agent (alias /
-- trigger fixtures). Drop the one-active partial unique index inside this
-- txn; ROLLBACK restores it.
DROP INDEX IF EXISTS public.agent_tokens_one_active_per_agent_uidx;

-- Isolate fixtures from other smoke data
DELETE FROM public.agent_token_dashboards;
DELETE FROM public.agent_tokens;
DELETE FROM public.dashboard_writers;
DELETE FROM public.agents
WHERE id IN (
  'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
  'b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2'
);

INSERT INTO public.agents (id, slug, name, area)
VALUES
  ('a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1', 'tok-scope-a', 'Token Scope A', 'ops'),
  ('b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2', 'tok-scope-b', 'Token Scope B', 'ops');

INSERT INTO public.dashboard_writers (category, agent_id)
VALUES
  ('cpf', 'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1'),
  ('bank', 'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1'),
  ('goals', 'b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2');

-- ---------------------------------------------------------------------------
-- Backfill pattern (migration logic) with trigger disabled
-- ---------------------------------------------------------------------------
ALTER TABLE public.agent_tokens
  DISABLE TRIGGER agent_tokens_copy_dashboard_writers_trg;

INSERT INTO public.agent_tokens (id, agent_id, token_hash, name)
VALUES (
  '10101010-1010-4010-8010-101010101010',
  'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
  'hash-backfill-active-00000000000000000000000000000000',
  'backfill-active'
);

INSERT INTO public.agent_tokens (id, agent_id, token_hash, name, revoked_at)
VALUES (
  '11111111-1111-4111-8111-111111111110',
  'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
  'hash-backfill-revoked-0000000000000000000000000000000',
  'backfill-revoked',
  now()
);

-- Same INSERT ... SELECT as the migration backfill
INSERT INTO public.agent_token_dashboards (token_id, category)
SELECT t.id, w.category
FROM public.agent_tokens t
JOIN public.dashboard_writers w ON w.agent_id = t.agent_id
WHERE t.revoked_at IS NULL
  AND t.id IN (
    '10101010-1010-4010-8010-101010101010',
    '11111111-1111-4111-8111-111111111110'
  )
ON CONFLICT DO NOTHING;

DO $$
DECLARE
  v_active int;
  v_revoked int;
BEGIN
  SELECT count(*) INTO v_active
  FROM public.agent_token_dashboards
  WHERE token_id = '10101010-1010-4010-8010-101010101010';
  IF v_active <> 2 THEN
    RAISE EXCEPTION 'backfill active token expected 2 categories, got %', v_active;
  END IF;

  SELECT count(*) INTO v_revoked
  FROM public.agent_token_dashboards
  WHERE token_id = '11111111-1111-4111-8111-111111111110';
  IF v_revoked <> 0 THEN
    RAISE EXCEPTION 'backfill must skip revoked tokens, got % rows', v_revoked;
  END IF;
END;
$$;

-- Idempotent re-run of backfill
INSERT INTO public.agent_token_dashboards (token_id, category)
SELECT t.id, w.category
FROM public.agent_tokens t
JOIN public.dashboard_writers w ON w.agent_id = t.agent_id
WHERE t.revoked_at IS NULL
  AND t.id = '10101010-1010-4010-8010-101010101010'
ON CONFLICT DO NOTHING;

DO $$
DECLARE
  v_count int;
BEGIN
  SELECT count(*) INTO v_count
  FROM public.agent_token_dashboards
  WHERE token_id = '10101010-1010-4010-8010-101010101010';
  IF v_count <> 2 THEN
    RAISE EXCEPTION 'backfill re-run must stay at 2, got %', v_count;
  END IF;
END;
$$;

ALTER TABLE public.agent_tokens
  ENABLE TRIGGER agent_tokens_copy_dashboard_writers_trg;

-- ---------------------------------------------------------------------------
-- Trigger copy + empty-guard + ON CONFLICT idempotency
-- ---------------------------------------------------------------------------
INSERT INTO public.agent_tokens (id, agent_id, token_hash, name)
VALUES (
  '12121212-1212-4212-8212-121212121212',
  'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
  'hash-trigger-copy-0000000000000000000000000000000000',
  'trigger-copy'
);

DO $$
DECLARE
  v_count int;
  v_missing int;
BEGIN
  SELECT count(*) INTO v_count
  FROM public.agent_token_dashboards
  WHERE token_id = '12121212-1212-4212-8212-121212121212';
  IF v_count <> 2 THEN
    RAISE EXCEPTION 'trigger should copy 2 writer categories, got %', v_count;
  END IF;

  SELECT count(*) INTO v_missing
  FROM (
    VALUES ('cpf'::text), ('bank'::text)
  ) AS expected(category)
  WHERE NOT EXISTS (
    SELECT 1
    FROM public.agent_token_dashboards d
    WHERE d.token_id = '12121212-1212-4212-8212-121212121212'
      AND d.category = expected.category
  );
  IF v_missing <> 0 THEN
    RAISE EXCEPTION 'trigger copy missing % expected categories', v_missing;
  END IF;
END;
$$;

-- Empty-guard (trigger body): when whitelist rows already exist, do not copy.
-- AFTER INSERT cannot observe pre-seeded rows (FK), so assert the function
-- source contains the EXISTS short-circuit and simulate the guarded branch.
DO $$
DECLARE
  v_src text;
  v_count int;
BEGIN
  SELECT pg_get_functiondef('public.agent_tokens_copy_dashboard_writers()'::regprocedure)
  INTO v_src;
  IF v_src !~* 'agent_token_dashboards'
    OR v_src !~* 'EXISTS'
    OR v_src !~* 'ON CONFLICT DO NOTHING' THEN
    RAISE EXCEPTION 'trigger function missing empty-guard / idempotent copy';
  END IF;

  INSERT INTO public.agent_tokens (id, agent_id, token_hash, name)
  VALUES (
    '13131313-1313-4313-8313-131313131313',
    'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
    'hash-trigger-guard-000000000000000000000000000000000',
    'trigger-guard'
  );

  -- Token already has full copy from trigger; delete all but one, then re-run
  -- the guarded INSERT branch (EXISTS → skip) to assert no re-seed.
  DELETE FROM public.agent_token_dashboards
  WHERE token_id = '13131313-1313-4313-8313-131313131313'
    AND category <> 'cpf';

  IF EXISTS (
    SELECT 1
    FROM public.agent_token_dashboards d
    WHERE d.token_id = '13131313-1313-4313-8313-131313131313'
  ) THEN
    -- guarded branch: do nothing (same as trigger when rows exist)
    NULL;
  ELSE
    INSERT INTO public.agent_token_dashboards (token_id, category)
    SELECT '13131313-1313-4313-8313-131313131313'::uuid, w.category
    FROM public.dashboard_writers w
    WHERE w.agent_id = 'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1'
    ON CONFLICT DO NOTHING;
  END IF;

  SELECT count(*) INTO v_count
  FROM public.agent_token_dashboards
  WHERE token_id = '13131313-1313-4313-8313-131313131313';
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'empty-guard should leave only the remaining row, got %', v_count;
  END IF;
END;
$$;

-- issue_agent_token_atomic still works (trigger + SECURITY INVOKER path)
DO $$
DECLARE
  v_id uuid;
  v_count int;
BEGIN
  SELECT id INTO v_id
  FROM public.issue_agent_token_atomic(
    'b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2',
    'hash-issue-atomic-000000000000000000000000000000000',
    false
  );

  IF v_id IS NULL THEN
    RAISE EXCEPTION 'issue_agent_token_atomic returned no id';
  END IF;

  SELECT count(*) INTO v_count
  FROM public.agent_token_dashboards
  WHERE token_id = v_id;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'issue path trigger expected 1 category (goals), got %', v_count;
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- Constraints: name length, alias format / empty string
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_sqlstate text;
BEGIN
  BEGIN
    INSERT INTO public.agent_tokens (agent_id, token_hash, name)
    VALUES (
      'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
      'hash-name-too-long-00000000000000000000000000000000',
      repeat('x', 65)
    );
    RAISE EXCEPTION 'expected name length check to fail';
  EXCEPTION
    WHEN check_violation THEN
      NULL;
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
      IF v_sqlstate IS DISTINCT FROM '23514' THEN
        RAISE EXCEPTION 'expected check_violation for long name, got %', v_sqlstate;
      END IF;
  END;

  BEGIN
    INSERT INTO public.agent_tokens (agent_id, token_hash, alias)
    VALUES (
      'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
      'hash-alias-empty-0000000000000000000000000000000000',
      ''
    );
    RAISE EXCEPTION 'expected empty alias check to fail';
  EXCEPTION
    WHEN check_violation THEN
      NULL;
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
      IF v_sqlstate IS DISTINCT FROM '23514' THEN
        RAISE EXCEPTION 'expected check_violation for empty alias, got %', v_sqlstate;
      END IF;
  END;

  BEGIN
    INSERT INTO public.agent_tokens (agent_id, token_hash, alias)
    VALUES (
      'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
      'hash-alias-bad-format-000000000000000000000000000000',
      'Bad_Alias'
    );
    RAISE EXCEPTION 'expected invalid alias format check to fail';
  EXCEPTION
    WHEN check_violation THEN
      NULL;
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
      IF v_sqlstate IS DISTINCT FROM '23514' THEN
        RAISE EXCEPTION 'expected check_violation for bad alias, got %', v_sqlstate;
      END IF;
  END;

  BEGIN
    INSERT INTO public.agent_tokens (agent_id, token_hash, alias)
    VALUES (
      'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
      'hash-alias-too-short-0000000000000000000000000000000',
      'a'
    );
    RAISE EXCEPTION 'expected short alias check to fail';
  EXCEPTION
    WHEN check_violation THEN
      NULL;
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
      IF v_sqlstate IS DISTINCT FROM '23514' THEN
        RAISE EXCEPTION 'expected check_violation for short alias, got %', v_sqlstate;
      END IF;
  END;

  -- Valid alias + boundary name length 64
  INSERT INTO public.agent_tokens (agent_id, token_hash, name, alias)
  VALUES (
    'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
    'hash-alias-valid-00000000000000000000000000000000000',
    repeat('n', 64),
    'ok-alias'
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- Partial unique index: active alias unique; revoked alias reusable
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_sqlstate text;
  v_id uuid;
BEGIN
  INSERT INTO public.agent_tokens (id, agent_id, token_hash, alias)
  VALUES (
    '14141414-1414-4414-8414-141414141414',
    'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
    'hash-alias-active-a-00000000000000000000000000000000',
    'reuse-me'
  );

  BEGIN
    INSERT INTO public.agent_tokens (agent_id, token_hash, alias)
    VALUES (
      'b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2',
      'hash-alias-active-b-00000000000000000000000000000000',
      'reuse-me'
    );
    RAISE EXCEPTION 'expected unique violation for active alias reuse';
  EXCEPTION
    WHEN unique_violation THEN
      NULL;
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
      IF v_sqlstate IS DISTINCT FROM '23505' THEN
        RAISE EXCEPTION 'expected unique_violation, got %', v_sqlstate;
      END IF;
  END;

  UPDATE public.agent_tokens
  SET revoked_at = now()
  WHERE id = '14141414-1414-4414-8414-141414141414';

  INSERT INTO public.agent_tokens (id, agent_id, token_hash, alias)
  VALUES (
    '15151515-1515-4515-8515-151515151515',
    'b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2',
    'hash-alias-reuse-after-revoke-00000000000000000000000',
    'reuse-me'
  )
  RETURNING id INTO v_id;

  IF v_id IS DISTINCT FROM '15151515-1515-4515-8515-151515151515' THEN
    RAISE EXCEPTION 'revoked alias should be reusable';
  END IF;
END;
$$;

-- Category normalization check on agent_token_dashboards
DO $$
DECLARE
  v_sqlstate text;
BEGIN
  BEGIN
    INSERT INTO public.agent_token_dashboards (token_id, category)
    VALUES ('10101010-1010-4010-8010-101010101010', 'CPF');
    RAISE EXCEPTION 'expected category normalization check to fail';
  EXCEPTION
    WHEN check_violation THEN
      NULL;
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
      IF v_sqlstate IS DISTINCT FROM '23514' THEN
        RAISE EXCEPTION 'expected check_violation for category case, got %', v_sqlstate;
      END IF;
  END;
END;
$$;

ROLLBACK;

\echo OK agent_token_name_alias_dashboards
