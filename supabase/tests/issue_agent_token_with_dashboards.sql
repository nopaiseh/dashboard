-- issue_agent_token_with_dashboards + replace_agent_token_dashboards.
-- Runs in a transaction and ROLLBACKs; never touches production data.
BEGIN;

DELETE FROM public.agent_token_dashboards;
DELETE FROM public.agent_tokens;
DELETE FROM public.dashboard_writers;
DELETE FROM public.agents
WHERE id IN (
  'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3',
  'd4d4d4d4-d4d4-4d4d-8d4d-d4d4d4d4d4d4'
);

INSERT INTO public.agents (id, slug, name, area)
VALUES
  (
    'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3',
    'issue-scope-a',
    'Issue Scope A',
    'ops'
  ),
  (
    'd4d4d4d4-d4d4-4d4d-8d4d-d4d4d4d4d4d4',
    'issue-scope-b',
    'Issue Scope B',
    'ops'
  );

INSERT INTO public.dashboard_writers (category, agent_id)
VALUES
  ('cpf', 'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3'),
  ('bank', 'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3'),
  ('travel', 'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3'),
  ('goals', 'd4d4d4d4-d4d4-4d4d-8d4d-d4d4d4d4d4d4');

-- EXECUTE grants: anon/authenticated denied; service_role allowed
-- (old atomic + new with-dashboards + replace)
DO $$
BEGIN
  IF has_function_privilege(
    'anon',
    'public.issue_agent_token_atomic(uuid, text, boolean)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'anon must not EXECUTE issue_agent_token_atomic';
  END IF;
  IF has_function_privilege(
    'authenticated',
    'public.issue_agent_token_atomic(uuid, text, boolean)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'authenticated must not EXECUTE issue_agent_token_atomic';
  END IF;
  IF NOT has_function_privilege(
    'service_role',
    'public.issue_agent_token_atomic(uuid, text, boolean)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'service_role must EXECUTE issue_agent_token_atomic';
  END IF;

  IF has_function_privilege(
    'anon',
    'public.issue_agent_token_with_dashboards(uuid, text, boolean, text[])',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'anon must not EXECUTE issue_agent_token_with_dashboards';
  END IF;
  IF has_function_privilege(
    'authenticated',
    'public.issue_agent_token_with_dashboards(uuid, text, boolean, text[])',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'authenticated must not EXECUTE issue_agent_token_with_dashboards';
  END IF;
  IF NOT has_function_privilege(
    'service_role',
    'public.issue_agent_token_with_dashboards(uuid, text, boolean, text[])',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'service_role must EXECUTE issue_agent_token_with_dashboards';
  END IF;

  IF has_function_privilege(
    'anon',
    'public.replace_agent_token_dashboards(uuid, uuid, text[])',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'anon must not EXECUTE replace_agent_token_dashboards';
  END IF;
  IF has_function_privilege(
    'authenticated',
    'public.replace_agent_token_dashboards(uuid, uuid, text[])',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'authenticated must not EXECUTE replace_agent_token_dashboards';
  END IF;
  IF NOT has_function_privilege(
    'service_role',
    'public.replace_agent_token_dashboards(uuid, uuid, text[])',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'service_role must EXECUTE replace_agent_token_dashboards';
  END IF;
END;
$$;

-- Issue ignores p_categories and inherits all writers; rotate keeps one active.
-- replace_agent_token_dashboards still does exact whitelist replace.
DO $$
DECLARE
  v_id uuid;
  v_count int;
  v_cats text[];
  v_active int;
BEGIN
  SELECT id INTO v_id
  FROM public.issue_agent_token_with_dashboards(
    'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3',
    'hash-issue-one-cat-000000000000000000000000000000000',
    false,
    ARRAY['bank']
  );

  IF v_id IS NULL THEN
    RAISE EXCEPTION 'issue_agent_token_with_dashboards returned no id';
  END IF;

  SELECT COALESCE(array_agg(category ORDER BY category), ARRAY[]::text[])
  INTO v_cats
  FROM public.agent_token_dashboards
  WHERE token_id = v_id;

  -- Agent A writers = cpf, bank, travel (p_categories ignored)
  IF v_cats IS DISTINCT FROM ARRAY['bank', 'cpf', 'travel']::text[] THEN
    RAISE EXCEPTION 'issue should inherit all writers, got %', v_cats;
  END IF;

  -- Whole replace with empty → deny all
  PERFORM public.replace_agent_token_dashboards(
    'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3',
    v_id,
    ARRAY[]::text[]
  );

  SELECT count(*) INTO v_count
  FROM public.agent_token_dashboards
  WHERE token_id = v_id;

  IF v_count <> 0 THEN
    RAISE EXCEPTION 'replace empty expected 0 rows, got %', v_count;
  END IF;

  -- Replace with two categories
  PERFORM public.replace_agent_token_dashboards(
    'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3',
    v_id,
    ARRAY['travel', 'cpf']
  );

  SELECT count(*) INTO v_count
  FROM public.agent_token_dashboards
  WHERE token_id = v_id;

  IF v_count <> 2 THEN
    RAISE EXCEPTION 'replace expected 2 rows, got %', v_count;
  END IF;

  -- Reject category outside writers
  BEGIN
    PERFORM public.replace_agent_token_dashboards(
      'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3',
      v_id,
      ARRAY['goals']
    );
    RAISE EXCEPTION 'expected invalid categories';
  EXCEPTION
    WHEN SQLSTATE 'XJ400' THEN
      NULL; -- ok
  END;

  SELECT count(*) INTO v_active
  FROM public.agent_tokens
  WHERE agent_id = 'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3'
    AND revoked_at IS NULL;
  IF v_active <> 1 THEN
    RAISE EXCEPTION 'expected 1 active token after first issue, got %', v_active;
  END IF;
END;
$$;

-- p_categories ignored: even normalized subset still inherits full writers
DO $$
DECLARE
  v_id uuid;
  v_prev uuid;
  v_cats text[];
BEGIN
  SELECT id INTO v_prev
  FROM public.agent_tokens
  WHERE agent_id = 'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3'
    AND revoked_at IS NULL;

  SELECT id INTO v_id
  FROM public.issue_agent_token_with_dashboards(
    'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3',
    'hash-issue-norm-cat-00000000000000000000000000000000',
    false,
    ARRAY[' Bank ', 'BANK', 'travel', ' TRAVEL ']
  );

  IF EXISTS (
    SELECT 1 FROM public.agent_tokens
    WHERE id = v_prev AND revoked_at IS NULL
  ) THEN
    RAISE EXCEPTION 'rotate must revoke previous active token';
  END IF;

  SELECT COALESCE(array_agg(category ORDER BY category), ARRAY[]::text[])
  INTO v_cats
  FROM public.agent_token_dashboards
  WHERE token_id = v_id;

  IF v_cats IS DISTINCT FROM ARRAY['bank', 'cpf', 'travel']::text[] THEN
    RAISE EXCEPTION 'issue inherit expected {bank,cpf,travel}, got %', v_cats;
  END IF;
END;
$$;

-- Empty p_categories still inherits writers (compat: call succeeds)
DO $$
DECLARE
  v_id uuid;
  v_cats text[];
BEGIN
  SELECT id INTO v_id
  FROM public.issue_agent_token_with_dashboards(
    'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3',
    'hash-issue-empty-0000000000000000000000000000000000',
    false,
    ARRAY[]::text[]
  );

  SELECT COALESCE(array_agg(category ORDER BY category), ARRAY[]::text[])
  INTO v_cats
  FROM public.agent_token_dashboards
  WHERE token_id = v_id;

  IF v_cats IS DISTINCT FROM ARRAY['bank', 'cpf', 'travel']::text[] THEN
    RAISE EXCEPTION 'empty p_categories should still inherit writers, got %', v_cats;
  END IF;
END;
$$;

-- XJ409: replace on revoked token
DO $$
DECLARE
  v_id uuid;
BEGIN
  SELECT id INTO v_id
  FROM public.issue_agent_token_with_dashboards(
    'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3',
    'hash-issue-revoked-000000000000000000000000000000000',
    false,
    ARRAY['bank']
  );

  UPDATE public.agent_tokens
  SET revoked_at = now()
  WHERE id = v_id;

  BEGIN
    PERFORM public.replace_agent_token_dashboards(
      'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3',
      v_id,
      ARRAY['cpf']
    );
    RAISE EXCEPTION 'expected XJ409 on revoked token';
  EXCEPTION
    WHEN SQLSTATE 'XJ409' THEN
      NULL; -- ok
  END;
END;
$$;

-- Cross-agent XJ404: token belongs to agent A, call with agent B
DO $$
DECLARE
  v_id uuid;
BEGIN
  SELECT id INTO v_id
  FROM public.issue_agent_token_with_dashboards(
    'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3',
    'hash-issue-cross-agent-00000000000000000000000000000',
    false,
    ARRAY['bank']
  );

  BEGIN
    PERFORM public.replace_agent_token_dashboards(
      'd4d4d4d4-d4d4-4d4d-8d4d-d4d4d4d4d4d4',
      v_id,
      ARRAY['goals']
    );
    RAISE EXCEPTION 'expected XJ404 on cross-agent replace';
  EXCEPTION
    WHEN SQLSTATE 'XJ404' THEN
      NULL; -- ok
  END;
END;
$$;

SELECT 'OK issue_agent_token_with_dashboards' AS status;

ROLLBACK;
