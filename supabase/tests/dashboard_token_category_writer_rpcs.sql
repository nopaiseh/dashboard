-- Token ∩ agent dashboard writer gate + new RPC overloads + empty backfill.
-- Runs in a transaction and ROLLBACKs; never touches production data.
BEGIN;

-- Multiple active tokens per agent are required for the intersection truth
-- table below; drop the one-active partial unique index inside this txn
-- (ROLLBACK restores it).
DROP INDEX IF EXISTS public.agent_tokens_one_active_per_agent_uidx;

-- Isolate fixtures
DELETE FROM public.dashboard_block_events
WHERE block_id IN (
  SELECT id FROM public.dashboard_blocks
  WHERE section_id IN (
    'c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1',
    'c2c2c2c2-c2c2-4c2c-8c2c-c2c2c2c2c2c2'
  )
);
DELETE FROM public.dashboard_blocks
WHERE section_id IN (
  'c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1',
  'c2c2c2c2-c2c2-4c2c-8c2c-c2c2c2c2c2c2'
);
DELETE FROM public.dashboard_sections
WHERE id IN (
  'c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1',
  'c2c2c2c2-c2c2-4c2c-8c2c-c2c2c2c2c2c2'
);
DELETE FROM public.agent_token_dashboards
WHERE token_id IN (
  SELECT id FROM public.agent_tokens
  WHERE agent_id IN (
    'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
    'b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2'
  )
);
DELETE FROM public.agent_tokens
WHERE agent_id IN (
  'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
  'b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2'
);
DELETE FROM public.dashboard_writers
WHERE agent_id IN (
  'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
  'b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2'
);
DELETE FROM public.agents
WHERE id IN (
  'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
  'b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2'
);

INSERT INTO public.agents (id, slug, name, area)
VALUES
  ('a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1', 'tok-rpc-a', 'Token RPC A', 'ops'),
  ('b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2', 'tok-rpc-b', 'Token RPC B', 'ops');

-- Agent A is writer for cpf only (not goals).
INSERT INTO public.dashboard_writers (category, agent_id)
VALUES ('cpf', 'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1');

INSERT INTO public.dashboard_sections (id, category, sort_order, agent_id)
VALUES
  (
    'c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1',
    'cpf',
    0,
    'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1'
  ),
  (
    'c2c2c2c2-c2c2-4c2c-8c2c-c2c2c2c2c2c2',
    'goals',
    1,
    'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1'
  );

-- Disable temporary seed trigger while planting precise whitelist rows.
ALTER TABLE public.agent_tokens
  DISABLE TRIGGER agent_tokens_copy_dashboard_writers_trg;

-- Token A1: agent A, active, whitelist = cpf (intersection passes for cpf)
INSERT INTO public.agent_tokens (id, agent_id, token_hash, name)
VALUES (
  '11111111-1111-4111-8111-111111111101',
  'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
  'hash-tok-rpc-a1-000000000000000000000000000000000000',
  'a1-cpf'
);
INSERT INTO public.agent_token_dashboards (token_id, category)
VALUES ('11111111-1111-4111-8111-111111111101', 'cpf');

-- Token A2: agent A, active, whitelist = goals only (agent lacks goals writer)
INSERT INTO public.agent_tokens (id, agent_id, token_hash, name)
VALUES (
  '22222222-2222-4222-8222-222222222202',
  'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
  'hash-tok-rpc-a2-000000000000000000000000000000000000',
  'a2-goals-only'
);
INSERT INTO public.agent_token_dashboards (token_id, category)
VALUES ('22222222-2222-4222-8222-222222222202', 'goals');

-- Token A3: agent A, active, whitelist empty / missing cpf (agent has cpf)
INSERT INTO public.agent_tokens (id, agent_id, token_hash, name)
VALUES (
  '33333333-3333-4333-8333-333333333303',
  'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
  'hash-tok-rpc-a3-000000000000000000000000000000000000',
  'a3-no-cpf'
);
INSERT INTO public.agent_token_dashboards (token_id, category)
VALUES ('33333333-3333-4333-8333-333333333303', 'bank');

-- Token A4: agent A, revoked, whitelist = cpf
INSERT INTO public.agent_tokens (id, agent_id, token_hash, name, revoked_at)
VALUES (
  '44444444-4444-4444-8444-444444444404',
  'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
  'hash-tok-rpc-a4-000000000000000000000000000000000000',
  'a4-revoked',
  now()
);
INSERT INTO public.agent_token_dashboards (token_id, category)
VALUES ('44444444-4444-4444-8444-444444444404', 'cpf');

-- Token B1: agent B, active, whitelist = cpf (wrong agent)
INSERT INTO public.agent_tokens (id, agent_id, token_hash, name)
VALUES (
  '55555555-5555-4555-8555-555555555505',
  'b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2',
  'hash-tok-rpc-b1-000000000000000000000000000000000000',
  'b1-other-agent'
);
INSERT INTO public.agent_token_dashboards (token_id, category)
VALUES ('55555555-5555-4555-8555-555555555505', 'cpf');

-- Token A5: agent A, active, empty whitelist (for backfill test)
INSERT INTO public.agent_tokens (id, agent_id, token_hash, name)
VALUES (
  '66666666-6666-4666-8666-666666666606',
  'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
  'hash-tok-rpc-a5-000000000000000000000000000000000000',
  'a5-empty-wl'
);

ALTER TABLE public.agent_tokens
  ENABLE TRIGGER agent_tokens_copy_dashboard_writers_trg;

-- ---------------------------------------------------------------------------
-- Helper: intersection truth table
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF public.is_dashboard_token_category_writer(
    'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
    '11111111-1111-4111-8111-111111111101',
    'cpf'
  ) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'both allow should be true';
  END IF;

  -- agent not assigned (goals) but token allows goals
  IF public.is_dashboard_token_category_writer(
    'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
    '22222222-2222-4222-8222-222222222202',
    'goals'
  ) IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'agent missing writer must be false even if token allows';
  END IF;

  -- agent assigned (cpf) but token does not allow cpf
  IF public.is_dashboard_token_category_writer(
    'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
    '33333333-3333-4333-8333-333333333303',
    'cpf'
  ) IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'token missing category must be false even if agent is writer';
  END IF;

  IF public.is_dashboard_token_category_writer(
    'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
    '44444444-4444-4444-8444-444444444404',
    'cpf'
  ) IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'revoked token must be false';
  END IF;

  IF public.is_dashboard_token_category_writer(
    'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
    '55555555-5555-4555-8555-555555555505',
    'cpf'
  ) IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'token of another agent must be false';
  END IF;

  IF public.is_dashboard_token_category_writer(
    'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
    NULL,
    'cpf'
  ) IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'NULL token_id helper must be false';
  END IF;

  IF public.is_dashboard_token_category_writer(
    NULL,
    '11111111-1111-4111-8111-111111111101',
    'cpf'
  ) IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'NULL agent_id helper must be false';
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- New RPCs: create / patch / upsert — pass + deny cases
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_result jsonb;
  v_sqlstate text;
  v_msg text;
BEGIN
  -- Both allow → create passes
  v_result := public.create_dashboard_block(
    'b1b1b1b1-b1b1-4b1b-8b1b-b1b1b1b1b1b1',
    'c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1',
    'progress'::public.dashboard_block_type,
    0,
    'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
    '11111111-1111-4111-8111-111111111101',
    'v1:tok:tag:cipher-create-ok',
    NULL
  );
  IF v_result->'block'->>'id' IS DISTINCT FROM 'b1b1b1b1-b1b1-4b1b-8b1b-b1b1b1b1b1b1' THEN
    RAISE EXCEPTION 'create with token should succeed';
  END IF;

  -- Agent missing writer (goals section) but token allows goals → reject
  BEGIN
    PERFORM public.create_dashboard_block(
      'b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b0',
      'c2c2c2c2-c2c2-4c2c-8c2c-c2c2c2c2c2c2',
      'text'::public.dashboard_block_type,
      0,
      'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
      '22222222-2222-4222-8222-222222222202',
      'v1:tok:tag:cipher-agent-deny',
      NULL
    );
    RAISE EXCEPTION 'expected XJ403 when agent lacks writer';
  EXCEPTION
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
      IF v_sqlstate IS DISTINCT FROM 'XJ403' THEN
        RAISE EXCEPTION 'agent-deny expected XJ403, got %', v_sqlstate;
      END IF;
      IF v_msg ~* '(goals|cpf|bank|categories|whitelist)' THEN
        RAISE EXCEPTION 'deny message must not leak categories: %', v_msg;
      END IF;
  END;

  -- Agent has writer but token lacks category → reject
  BEGIN
    PERFORM public.create_dashboard_block(
      'b3b3b3b3-b3b3-4b3b-8b3b-b3b3b3b3b3b3',
      'c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1',
      'text'::public.dashboard_block_type,
      1,
      'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
      '33333333-3333-4333-8333-333333333303',
      'v1:tok:tag:cipher-token-deny',
      NULL
    );
    RAISE EXCEPTION 'expected XJ403 when token lacks category';
  EXCEPTION
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
      IF v_sqlstate IS DISTINCT FROM 'XJ403' THEN
        RAISE EXCEPTION 'token-deny expected XJ403, got %', v_sqlstate;
      END IF;
      IF v_msg ~* '(goals|cpf|bank|categories|whitelist)' THEN
        RAISE EXCEPTION 'deny message must not leak categories: %', v_msg;
      END IF;
  END;

  -- Revoked token → reject
  BEGIN
    PERFORM public.create_dashboard_block(
      'b4b4b4b4-b4b4-4b4b-8b4b-b4b4b4b4b4b4',
      'c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1',
      'text'::public.dashboard_block_type,
      2,
      'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
      '44444444-4444-4444-8444-444444444404',
      'v1:tok:tag:cipher-revoked',
      NULL
    );
    RAISE EXCEPTION 'expected XJ403 for revoked token';
  EXCEPTION
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
      IF v_sqlstate IS DISTINCT FROM 'XJ403' THEN
        RAISE EXCEPTION 'revoked expected XJ403, got %', v_sqlstate;
      END IF;
  END;

  -- Token belongs to another agent → reject
  BEGIN
    PERFORM public.create_dashboard_block(
      'b5b5b5b5-b5b5-4b5b-8b5b-b5b5b5b5b5b5',
      'c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1',
      'text'::public.dashboard_block_type,
      3,
      'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
      '55555555-5555-4555-8555-555555555505',
      'v1:tok:tag:cipher-other-agent',
      NULL
    );
    RAISE EXCEPTION 'expected XJ403 for other-agent token';
  EXCEPTION
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
      IF v_sqlstate IS DISTINCT FROM 'XJ403' THEN
        RAISE EXCEPTION 'other-agent expected XJ403, got %', v_sqlstate;
      END IF;
  END;

  -- p_token_id NULL → reject (no bypass); cast avoids overload ambiguity
  BEGIN
    PERFORM public.create_dashboard_block(
      'b6b6b6b6-b6b6-4b6b-8b6b-b6b6b6b6b6b6',
      'c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1',
      'text'::public.dashboard_block_type,
      4,
      'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
      NULL::uuid,
      'v1:tok:tag:cipher-null-token',
      NULL
    );
    RAISE EXCEPTION 'expected XJ403 for NULL p_token_id create';
  EXCEPTION
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
      IF v_sqlstate IS DISTINCT FROM 'XJ403' THEN
        RAISE EXCEPTION 'NULL token create expected XJ403, got %', v_sqlstate;
      END IF;
  END;

  -- Patch: both allow
  v_result := public.apply_agent_dashboard_block_patch(
    'b1b1b1b1-b1b1-4b1b-8b1b-b1b1b1b1b1b1',
    'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
    '11111111-1111-4111-8111-111111111101',
    false,
    'progress'::public.dashboard_block_type,
    true,
    9,
    false,
    NULL
  );
  IF (v_result->'block'->>'sort_order')::int <> 9 THEN
    RAISE EXCEPTION 'token patch should update sort_order';
  END IF;

  -- Patch: NULL token
  BEGIN
    PERFORM public.apply_agent_dashboard_block_patch(
      'b1b1b1b1-b1b1-4b1b-8b1b-b1b1b1b1b1b1',
      'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
      NULL::uuid,
      false,
      'progress'::public.dashboard_block_type,
      true,
      10,
      false,
      NULL
    );
    RAISE EXCEPTION 'expected XJ403 for NULL p_token_id patch';
  EXCEPTION
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
      IF v_sqlstate IS DISTINCT FROM 'XJ403' THEN
        RAISE EXCEPTION 'NULL token patch expected XJ403, got %', v_sqlstate;
      END IF;
  END;

  -- Patch: token lacks category
  BEGIN
    PERFORM public.apply_agent_dashboard_block_patch(
      'b1b1b1b1-b1b1-4b1b-8b1b-b1b1b1b1b1b1',
      'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
      '33333333-3333-4333-8333-333333333303',
      false,
      'progress'::public.dashboard_block_type,
      true,
      11,
      false,
      NULL
    );
    RAISE EXCEPTION 'expected XJ403 for patch token deny';
  EXCEPTION
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
      IF v_sqlstate IS DISTINCT FROM 'XJ403' THEN
        RAISE EXCEPTION 'patch token-deny expected XJ403, got %', v_sqlstate;
      END IF;
  END;

  -- Upsert: both allow
  v_result := public.upsert_dashboard_block_by_key(
    'b7b7b7b7-b7b7-4b7b-8b7b-b7b7b7b7b7b7',
    'c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1',
    'tok_slot',
    'text'::public.dashboard_block_type,
    1,
    'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
    '11111111-1111-4111-8111-111111111101',
    'v1:tok:tag:cipher-upsert-ok'
  );
  IF NOT (v_result->>'inserted')::boolean THEN
    RAISE EXCEPTION 'token upsert should insert';
  END IF;

  -- Upsert: NULL token
  BEGIN
    PERFORM public.upsert_dashboard_block_by_key(
      'b8b8b8b8-b8b8-4b8b-8b8b-b8b8b8b8b8b8',
      'c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1',
      'tok_slot_null',
      'text'::public.dashboard_block_type,
      0,
      'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
      NULL::uuid,
      'v1:tok:tag:cipher-upsert-null'
    );
    RAISE EXCEPTION 'expected XJ403 for NULL p_token_id upsert';
  EXCEPTION
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
      IF v_sqlstate IS DISTINCT FROM 'XJ403' THEN
        RAISE EXCEPTION 'NULL token upsert expected XJ403, got %', v_sqlstate;
      END IF;
  END;

  -- Upsert: agent missing writer
  BEGIN
    PERFORM public.upsert_dashboard_block_by_key(
      'b9b9b9b9-b9b9-4b9b-8b9b-b9b9b9b9b9b9',
      'c2c2c2c2-c2c2-4c2c-8c2c-c2c2c2c2c2c2',
      'goals_slot',
      'text'::public.dashboard_block_type,
      0,
      'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
      '22222222-2222-4222-8222-222222222202',
      'v1:tok:tag:cipher-upsert-agent-deny'
    );
    RAISE EXCEPTION 'expected XJ403 for upsert agent deny';
  EXCEPTION
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
      IF v_sqlstate IS DISTINCT FROM 'XJ403' THEN
        RAISE EXCEPTION 'upsert agent-deny expected XJ403, got %', v_sqlstate;
      END IF;
  END;
END;
$$;

-- ---------------------------------------------------------------------------
-- Old signatures still callable; agent-only gate unchanged
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_result jsonb;
  v_sqlstate text;
BEGIN
  v_result := public.create_dashboard_block(
    'b0b0b0b0-b0b0-4b0b-8b0b-b0b0b0b0b0b0',
    'c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1',
    'headline'::public.dashboard_block_type,
    5,
    'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
    'v1:tok:tag:cipher-old-create'
  );
  IF v_result->'block'->>'id' IS DISTINCT FROM 'b0b0b0b0-b0b0-4b0b-8b0b-b0b0b0b0b0b0' THEN
    RAISE EXCEPTION 'old create_dashboard_block signature must still work';
  END IF;

  v_result := public.apply_agent_dashboard_block_patch(
    'b0b0b0b0-b0b0-4b0b-8b0b-b0b0b0b0b0b0',
    'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
    false,
    'headline'::public.dashboard_block_type,
    true,
    6,
    false,
    NULL
  );
  IF (v_result->'block'->>'sort_order')::int <> 6 THEN
    RAISE EXCEPTION 'old apply_agent_dashboard_block_patch signature must still work';
  END IF;

  v_result := public.upsert_dashboard_block_by_key(
    'babaabab-baba-4bab-8aba-babaabababab',
    'c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1',
    'old_slot',
    'text'::public.dashboard_block_type,
    2,
    'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
    'v1:tok:tag:cipher-old-upsert'
  );
  IF NOT (v_result->>'inserted')::boolean THEN
    RAISE EXCEPTION 'old upsert_dashboard_block_by_key signature must still work';
  END IF;

  -- Old create still denies non-writer agent (no token param)
  BEGIN
    PERFORM public.create_dashboard_block(
      'bebebebe-bebe-4beb-8ebe-bebebebebebe',
      'c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1',
      'text'::public.dashboard_block_type,
      0,
      'b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2',
      'v1:tok:tag:cipher-old-deny'
    );
    RAISE EXCEPTION 'expected XJ403 for old signature non-writer';
  EXCEPTION
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
      IF v_sqlstate IS DISTINCT FROM 'XJ403' THEN
        RAISE EXCEPTION 'old non-writer expected XJ403, got %', v_sqlstate;
      END IF;
  END;
END;
$$;

-- ---------------------------------------------------------------------------
-- EXECUTE grants: anon/authenticated denied; service_role allowed
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF has_function_privilege(
    'anon',
    'public.is_dashboard_token_category_writer(uuid,uuid,text)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'anon must not EXECUTE is_dashboard_token_category_writer';
  END IF;
  IF has_function_privilege(
    'authenticated',
    'public.is_dashboard_token_category_writer(uuid,uuid,text)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'authenticated must not EXECUTE is_dashboard_token_category_writer';
  END IF;
  IF NOT has_function_privilege(
    'service_role',
    'public.is_dashboard_token_category_writer(uuid,uuid,text)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'service_role must EXECUTE is_dashboard_token_category_writer';
  END IF;

  IF has_function_privilege(
    'anon',
    'public.create_dashboard_block(uuid,uuid,public.dashboard_block_type,integer,uuid,uuid,text,text)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'anon must not EXECUTE create_dashboard_block token overload';
  END IF;
  IF has_function_privilege(
    'authenticated',
    'public.create_dashboard_block(uuid,uuid,public.dashboard_block_type,integer,uuid,uuid,text,text)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'authenticated must not EXECUTE create_dashboard_block token overload';
  END IF;
  IF NOT has_function_privilege(
    'service_role',
    'public.create_dashboard_block(uuid,uuid,public.dashboard_block_type,integer,uuid,uuid,text,text)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'service_role must EXECUTE create_dashboard_block token overload';
  END IF;

  IF has_function_privilege(
    'anon',
    'public.apply_agent_dashboard_block_patch(uuid,uuid,uuid,boolean,public.dashboard_block_type,boolean,integer,boolean,text,boolean,text)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'anon must not EXECUTE apply_agent_dashboard_block_patch token overload';
  END IF;
  IF has_function_privilege(
    'authenticated',
    'public.apply_agent_dashboard_block_patch(uuid,uuid,uuid,boolean,public.dashboard_block_type,boolean,integer,boolean,text,boolean,text)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'authenticated must not EXECUTE apply_agent_dashboard_block_patch token overload';
  END IF;
  IF NOT has_function_privilege(
    'service_role',
    'public.apply_agent_dashboard_block_patch(uuid,uuid,uuid,boolean,public.dashboard_block_type,boolean,integer,boolean,text,boolean,text)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'service_role must EXECUTE apply_agent_dashboard_block_patch token overload';
  END IF;

  IF has_function_privilege(
    'anon',
    'public.upsert_dashboard_block_by_key(uuid,uuid,text,public.dashboard_block_type,integer,uuid,uuid,text)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'anon must not EXECUTE upsert_dashboard_block_by_key token overload';
  END IF;
  IF has_function_privilege(
    'authenticated',
    'public.upsert_dashboard_block_by_key(uuid,uuid,text,public.dashboard_block_type,integer,uuid,uuid,text)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'authenticated must not EXECUTE upsert_dashboard_block_by_key token overload';
  END IF;
  IF NOT has_function_privilege(
    'service_role',
    'public.upsert_dashboard_block_by_key(uuid,uuid,text,public.dashboard_block_type,integer,uuid,uuid,text)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'service_role must EXECUTE upsert_dashboard_block_by_key token overload';
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- Backfill: empty whitelist only; do not expand existing; idempotent
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_empty int;
  v_partial int;
  v_a3_bank int;
  v_a3_cpf int;
BEGIN
  -- Before: A5 empty; A3 has only bank (partial — must NOT gain cpf)
  SELECT count(*) INTO v_empty
  FROM public.agent_token_dashboards
  WHERE token_id = '66666666-6666-4666-8666-666666666606';
  IF v_empty <> 0 THEN
    RAISE EXCEPTION 'A5 whitelist should start empty, got %', v_empty;
  END IF;

  -- Same INSERT as migration §3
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

  SELECT count(*) INTO v_empty
  FROM public.agent_token_dashboards
  WHERE token_id = '66666666-6666-4666-8666-666666666606';
  IF v_empty <> 1 THEN
    RAISE EXCEPTION 'empty backfill should copy 1 writer (cpf), got %', v_empty;
  END IF;

  SELECT count(*) INTO v_a3_bank
  FROM public.agent_token_dashboards
  WHERE token_id = '33333333-3333-4333-8333-333333333303'
    AND category = 'bank';
  SELECT count(*) INTO v_a3_cpf
  FROM public.agent_token_dashboards
  WHERE token_id = '33333333-3333-4333-8333-333333333303'
    AND category = 'cpf';
  IF v_a3_bank <> 1 OR v_a3_cpf <> 0 THEN
    RAISE EXCEPTION 'partial whitelist must not be expanded (bank=%, cpf=%)',
      v_a3_bank, v_a3_cpf;
  END IF;

  -- Idempotent re-run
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

  SELECT count(*) INTO v_partial
  FROM public.agent_token_dashboards
  WHERE token_id = '66666666-6666-4666-8666-666666666606';
  IF v_partial <> 1 THEN
    RAISE EXCEPTION 'backfill re-run must stay at 1, got %', v_partial;
  END IF;
END;
$$;

-- Temporary trigger still present (step ③ deletes it later)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_trigger
    WHERE tgname = 'agent_tokens_copy_dashboard_writers_trg'
  ) THEN
    RAISE EXCEPTION 'temporary trigger must remain after ②a migration';
  END IF;
END;
$$;

ROLLBACK;

\echo OK dashboard_token_category_writer_rpcs
