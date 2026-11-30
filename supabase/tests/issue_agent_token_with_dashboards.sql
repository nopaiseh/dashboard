-- issue_agent_token_with_dashboards + replace_agent_token_dashboards.
-- Runs in a transaction and ROLLBACKs; never touches production data.
BEGIN;

DELETE FROM public.agent_token_dashboards;
DELETE FROM public.agent_tokens;
DELETE FROM public.dashboard_writers;
DELETE FROM public.agents
WHERE id IN (
  'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3'
);

INSERT INTO public.agents (id, slug, name, area)
VALUES (
  'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3',
  'issue-scope-a',
  'Issue Scope A',
  'ops'
);

INSERT INTO public.dashboard_writers (category, agent_id)
VALUES
  ('cpf', 'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3'),
  ('bank', 'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3'),
  ('travel', 'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3');

-- Issue with only 1 of 3 writers selected → whitelist exactly 1 row
DO $$
DECLARE
  v_id uuid;
  v_count int;
  v_cat text;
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

  SELECT count(*), min(category) INTO v_count, v_cat
  FROM public.agent_token_dashboards
  WHERE token_id = v_id;

  IF v_count <> 1 OR v_cat <> 'bank' THEN
    RAISE EXCEPTION 'expected exactly bank whitelist, got count=% cat=%', v_count, v_cat;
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
END;
$$;

-- Empty issue → zero whitelist rows (even though trigger would seed writers)
DO $$
DECLARE
  v_id uuid;
  v_count int;
BEGIN
  SELECT id INTO v_id
  FROM public.issue_agent_token_with_dashboards(
    'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3',
    'hash-issue-empty-0000000000000000000000000000000000',
    false,
    ARRAY[]::text[]
  );

  SELECT count(*) INTO v_count
  FROM public.agent_token_dashboards
  WHERE token_id = v_id;

  IF v_count <> 0 THEN
    RAISE EXCEPTION 'empty categories should clear trigger seed, got %', v_count;
  END IF;
END;
$$;

SELECT 'OK issue_agent_token_with_dashboards' AS status;

ROLLBACK;
