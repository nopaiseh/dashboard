-- update_agent: atomic rename/role + optional archive.
-- Relies on CI having applied 20261202000001; also re-\i that migration to
-- prove re-run safety (CREATE OR REPLACE). ROLLBACK at end.
BEGIN;

\i supabase/migrations/20261202000001_agent_update_atomic.sql

-- Function exists + EXECUTE grants match archive_agent conventions
DO $$
BEGIN
  IF to_regprocedure('public.update_agent(uuid, text, text, boolean)') IS NULL THEN
    RAISE EXCEPTION 'update_agent missing';
  END IF;
  IF has_function_privilege(
    'anon',
    'public.update_agent(uuid, text, text, boolean)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'anon must not EXECUTE update_agent';
  END IF;
  IF has_function_privilege(
    'authenticated',
    'public.update_agent(uuid, text, text, boolean)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'authenticated must not EXECUTE update_agent';
  END IF;
  IF NOT has_function_privilege(
    'service_role',
    'public.update_agent(uuid, text, text, boolean)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'service_role must EXECUTE update_agent';
  END IF;
  -- archive_agent signature must remain intact
  IF to_regprocedure('public.archive_agent(uuid)') IS NULL THEN
    RAISE EXCEPTION 'archive_agent missing';
  END IF;
END;
$$;

-- Fixture cleanup (test ids only)
DELETE FROM public.agent_token_dashboards
WHERE token_id IN (
  SELECT id FROM public.agent_tokens
  WHERE agent_id IN (
    'e1e1e1e1-e1e1-4e1e-8e1e-e1e1e1e1e1e1',
    'e2e2e2e2-e2e2-4e2e-8e2e-e2e2e2e2e2e2',
    'e3e3e3e3-e3e3-4e3e-8e3e-e3e3e3e3e3e3',
    'e4e4e4e4-e4e4-4e4e-8e4e-e4e4e4e4e4e4'
  )
  OR id IN (
    'f1f1f1f1-f1f1-4f1f-8f1f-f1f1f1f1f1f1',
    'f2f2f2f2-f2f2-4f2f-8f2f-f2f2f2f2f2f2',
    'f3f3f3f3-f3f3-4f3f-8f3f-f3f3f3f3f3f3',
    'f4f4f4f4-f4f4-4f4f-8f4f-f4f4f4f4f4f4'
  )
);
DELETE FROM public.agent_tokens
WHERE agent_id IN (
  'e1e1e1e1-e1e1-4e1e-8e1e-e1e1e1e1e1e1',
  'e2e2e2e2-e2e2-4e2e-8e2e-e2e2e2e2e2e2',
  'e3e3e3e3-e3e3-4e3e-8e3e-e3e3e3e3e3e3',
  'e4e4e4e4-e4e4-4e4e-8e4e-e4e4e4e4e4e4'
)
OR id IN (
  'f1f1f1f1-f1f1-4f1f-8f1f-f1f1f1f1f1f1',
  'f2f2f2f2-f2f2-4f2f-8f2f-f2f2f2f2f2f2',
  'f3f3f3f3-f3f3-4f3f-8f3f-f3f3f3f3f3f3',
  'f4f4f4f4-f4f4-4f4f-8f4f-f4f4f4f4f4f4'
);
DELETE FROM public.dashboard_writers
WHERE agent_id IN (
  'e1e1e1e1-e1e1-4e1e-8e1e-e1e1e1e1e1e1',
  'e2e2e2e2-e2e2-4e2e-8e2e-e2e2e2e2e2e2',
  'e3e3e3e3-e3e3-4e3e-8e3e-e3e3e3e3e3e3',
  'e4e4e4e4-e4e4-4e4e-8e4e-e4e4e4e4e4e4'
);
DELETE FROM public.agents
WHERE id IN (
  'e1e1e1e1-e1e1-4e1e-8e1e-e1e1e1e1e1e1',
  'e2e2e2e2-e2e2-4e2e-8e2e-e2e2e2e2e2e2',
  'e3e3e3e3-e3e3-4e3e-8e3e-e3e3e3e3e3e3',
  'e4e4e4e4-e4e4-4e4e-8e4e-e4e4e4e4e4e4'
)
OR slug LIKE 'update-atomic-%';

-- ---------------------------------------------------------------------------
-- 1) Rename only (name + area / role)
-- ---------------------------------------------------------------------------
INSERT INTO public.agents (id, slug, name, area)
VALUES (
  'e1e1e1e1-e1e1-4e1e-8e1e-e1e1e1e1e1e1',
  'update-atomic-rename',
  'Old Name',
  'ops'
);

INSERT INTO public.agent_tokens (id, agent_id, token_hash)
VALUES (
  'f1f1f1f1-f1f1-4f1f-8f1f-f1f1f1f1f1f1',
  'e1e1e1e1-e1e1-4e1e-8e1e-e1e1e1e1e1e1',
  'hash-update-atomic-rename'
);

INSERT INTO public.dashboard_writers (category, agent_id)
VALUES ('bank', 'e1e1e1e1-e1e1-4e1e-8e1e-e1e1e1e1e1e1');

SELECT * FROM public.update_agent(
  'e1e1e1e1-e1e1-4e1e-8e1e-e1e1e1e1e1e1',
  '  New Name  ',
  '  秘书  ',
  false
);

DO $$
DECLARE
  v_name text;
  v_area text;
  v_archived timestamptz;
  v_revoked timestamptz;
  v_writers int;
BEGIN
  SELECT name, area, archived_at INTO v_name, v_area, v_archived
  FROM public.agents WHERE id = 'e1e1e1e1-e1e1-4e1e-8e1e-e1e1e1e1e1e1';
  IF v_name IS DISTINCT FROM 'New Name' THEN
    RAISE EXCEPTION 'rename-only name expected New Name, got %', v_name;
  END IF;
  IF v_area IS DISTINCT FROM '秘书' THEN
    RAISE EXCEPTION 'rename-only area expected 秘书, got %', v_area;
  END IF;
  IF v_archived IS NOT NULL THEN
    RAISE EXCEPTION 'rename-only must not set archived_at';
  END IF;
  SELECT revoked_at INTO v_revoked
  FROM public.agent_tokens WHERE id = 'f1f1f1f1-f1f1-4f1f-8f1f-f1f1f1f1f1f1';
  IF v_revoked IS NOT NULL THEN
    RAISE EXCEPTION 'rename-only must not revoke tokens';
  END IF;
  SELECT count(*) INTO v_writers
  FROM public.dashboard_writers
  WHERE agent_id = 'e1e1e1e1-e1e1-4e1e-8e1e-e1e1e1e1e1e1';
  IF v_writers IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'rename-only must keep writers, got %', v_writers;
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2) Archive only
-- ---------------------------------------------------------------------------
INSERT INTO public.agents (id, slug, name, area)
VALUES (
  'e2e2e2e2-e2e2-4e2e-8e2e-e2e2e2e2e2e2',
  'update-atomic-archive',
  'Archive Only',
  '财务'
);

INSERT INTO public.agent_tokens (id, agent_id, token_hash)
VALUES (
  'f2f2f2f2-f2f2-4f2f-8f2f-f2f2f2f2f2f2',
  'e2e2e2e2-e2e2-4e2e-8e2e-e2e2e2e2e2e2',
  'hash-update-atomic-archive'
);

INSERT INTO public.dashboard_writers (category, agent_id)
VALUES ('cpf', 'e2e2e2e2-e2e2-4e2e-8e2e-e2e2e2e2e2e2');

SELECT * FROM public.update_agent(
  'e2e2e2e2-e2e2-4e2e-8e2e-e2e2e2e2e2e2',
  NULL,
  NULL,
  true
);

DO $$
DECLARE
  v_name text;
  v_area text;
  v_archived timestamptz;
  v_revoked timestamptz;
  v_writers int;
BEGIN
  SELECT name, area, archived_at INTO v_name, v_area, v_archived
  FROM public.agents WHERE id = 'e2e2e2e2-e2e2-4e2e-8e2e-e2e2e2e2e2e2';
  IF v_name IS DISTINCT FROM 'Archive Only' THEN
    RAISE EXCEPTION 'archive-only must keep name, got %', v_name;
  END IF;
  IF v_area IS DISTINCT FROM '财务' THEN
    RAISE EXCEPTION 'archive-only must keep area, got %', v_area;
  END IF;
  IF v_archived IS NULL THEN
    RAISE EXCEPTION 'archive-only did not set archived_at';
  END IF;
  SELECT revoked_at INTO v_revoked
  FROM public.agent_tokens WHERE id = 'f2f2f2f2-f2f2-4f2f-8f2f-f2f2f2f2f2f2';
  IF v_revoked IS NULL THEN
    RAISE EXCEPTION 'archive-only did not revoke tokens';
  END IF;
  SELECT count(*) INTO v_writers
  FROM public.dashboard_writers
  WHERE agent_id = 'e2e2e2e2-e2e2-4e2e-8e2e-e2e2e2e2e2e2';
  IF v_writers IS DISTINCT FROM 0 THEN
    RAISE EXCEPTION 'archive-only did not delete writers';
  END IF;
END;
$$;

-- Already archived → XJ410 (strict; archive_agent alone stays idempotent)
DO $$
DECLARE
  v_sqlstate text;
BEGIN
  BEGIN
    PERFORM * FROM public.update_agent(
      'e2e2e2e2-e2e2-4e2e-8e2e-e2e2e2e2e2e2',
      NULL,
      NULL,
      true
    );
    RAISE EXCEPTION 'expected already-archived failure';
  EXCEPTION
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
      IF v_sqlstate IS DISTINCT FROM 'XJ410' THEN
        RAISE EXCEPTION 'expected XJ410 for already archived, got %', v_sqlstate;
      END IF;
  END;
END;
$$;

-- archive_agent alone remains idempotent
SELECT public.archive_agent('e2e2e2e2-e2e2-4e2e-8e2e-e2e2e2e2e2e2');

-- ---------------------------------------------------------------------------
-- 3) Rename + archive together
-- ---------------------------------------------------------------------------
INSERT INTO public.agents (id, slug, name, area)
VALUES (
  'e3e3e3e3-e3e3-4e3e-8e3e-e3e3e3e3e3e3',
  'update-atomic-both',
  'Both Old',
  'ops'
);

INSERT INTO public.agent_tokens (id, agent_id, token_hash)
VALUES (
  'f3f3f3f3-f3f3-4f3f-8f3f-f3f3f3f3f3f3',
  'e3e3e3e3-e3e3-4e3e-8e3e-e3e3e3e3e3e3',
  'hash-update-atomic-both'
);

INSERT INTO public.dashboard_writers (category, agent_id)
VALUES ('travel', 'e3e3e3e3-e3e3-4e3e-8e3e-e3e3e3e3e3e3');

SELECT * FROM public.update_agent(
  'e3e3e3e3-e3e3-4e3e-8e3e-e3e3e3e3e3e3',
  'Both New',
  '行程',
  true
);

DO $$
DECLARE
  v_name text;
  v_area text;
  v_archived timestamptz;
  v_revoked timestamptz;
  v_writers int;
BEGIN
  SELECT name, area, archived_at INTO v_name, v_area, v_archived
  FROM public.agents WHERE id = 'e3e3e3e3-e3e3-4e3e-8e3e-e3e3e3e3e3e3';
  IF v_name IS DISTINCT FROM 'Both New' THEN
    RAISE EXCEPTION 'rename+archive name expected Both New, got %', v_name;
  END IF;
  IF v_area IS DISTINCT FROM '行程' THEN
    RAISE EXCEPTION 'rename+archive area expected 行程, got %', v_area;
  END IF;
  IF v_archived IS NULL THEN
    RAISE EXCEPTION 'rename+archive did not set archived_at';
  END IF;
  SELECT revoked_at INTO v_revoked
  FROM public.agent_tokens WHERE id = 'f3f3f3f3-f3f3-4f3f-8f3f-f3f3f3f3f3f3';
  IF v_revoked IS NULL THEN
    RAISE EXCEPTION 'rename+archive did not revoke tokens';
  END IF;
  SELECT count(*) INTO v_writers
  FROM public.dashboard_writers
  WHERE agent_id = 'e3e3e3e3-e3e3-4e3e-8e3e-e3e3e3e3e3e3';
  IF v_writers IS DISTINCT FROM 0 THEN
    RAISE EXCEPTION 'rename+archive did not delete writers';
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- 4) Failure rolls back both (name change + archive side effects)
-- ---------------------------------------------------------------------------
INSERT INTO public.agents (id, slug, name, area)
VALUES (
  'e4e4e4e4-e4e4-4e4e-8e4e-e4e4e4e4e4e4',
  'update-atomic-rollback',
  'Rollback Name',
  'ops'
);

INSERT INTO public.agent_tokens (id, agent_id, token_hash)
VALUES (
  'f4f4f4f4-f4f4-4f4f-8f4f-f4f4f4f4f4f4',
  'e4e4e4e4-e4e4-4e4e-8e4e-e4e4e4e4e4e4',
  'hash-update-atomic-rollback'
);

INSERT INTO public.dashboard_writers (category, agent_id)
VALUES ('goals', 'e4e4e4e4-e4e4-4e4e-8e4e-e4e4e4e4e4e4');

-- Force archive_agent's DELETE dashboard_writers step to fail mid-flight.
CREATE OR REPLACE FUNCTION public._update_agent_test_boom()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF OLD.agent_id = 'e4e4e4e4-e4e4-4e4e-8e4e-e4e4e4e4e4e4'::uuid THEN
    RAISE EXCEPTION 'simulated archive failure'
      USING ERRCODE = 'XJ500';
  END IF;
  RETURN OLD;
END;
$$;

CREATE TRIGGER update_agent_test_boom_writers
  BEFORE DELETE ON public.dashboard_writers
  FOR EACH ROW
  EXECUTE FUNCTION public._update_agent_test_boom();

DO $$
DECLARE
  v_sqlstate text;
  v_name text;
  v_area text;
  v_archived timestamptz;
  v_revoked timestamptz;
  v_writers int;
BEGIN
  BEGIN
    PERFORM * FROM public.update_agent(
      'e4e4e4e4-e4e4-4e4e-8e4e-e4e4e4e4e4e4',
      'Should Not Stick',
      '财务',
      true
    );
    RAISE EXCEPTION 'expected simulated archive failure';
  EXCEPTION
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
      IF v_sqlstate IS DISTINCT FROM 'XJ500' THEN
        RAISE EXCEPTION 'expected XJ500 from boom trigger, got %', v_sqlstate;
      END IF;
  END;

  SELECT name, area, archived_at INTO v_name, v_area, v_archived
  FROM public.agents WHERE id = 'e4e4e4e4-e4e4-4e4e-8e4e-e4e4e4e4e4e4';
  IF v_name IS DISTINCT FROM 'Rollback Name' THEN
    RAISE EXCEPTION 'failure must roll back name, got %', v_name;
  END IF;
  IF v_area IS DISTINCT FROM 'ops' THEN
    RAISE EXCEPTION 'failure must roll back area, got %', v_area;
  END IF;
  IF v_archived IS NOT NULL THEN
    RAISE EXCEPTION 'failure must roll back archived_at';
  END IF;
  SELECT revoked_at INTO v_revoked
  FROM public.agent_tokens WHERE id = 'f4f4f4f4-f4f4-4f4f-8f4f-f4f4f4f4f4f4';
  IF v_revoked IS NOT NULL THEN
    RAISE EXCEPTION 'failure must roll back token revoke';
  END IF;
  SELECT count(*) INTO v_writers
  FROM public.dashboard_writers
  WHERE agent_id = 'e4e4e4e4-e4e4-4e4e-8e4e-e4e4e4e4e4e4';
  IF v_writers IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'failure must keep writers, got %', v_writers;
  END IF;
END;
$$;

DROP TRIGGER update_agent_test_boom_writers ON public.dashboard_writers;
DROP FUNCTION public._update_agent_test_boom();

-- ---------------------------------------------------------------------------
-- Validation: empty / whitespace name or area, missing agent, nothing to do
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_sqlstate text;
BEGIN
  BEGIN
    PERFORM * FROM public.update_agent(
      'e1e1e1e1-e1e1-4e1e-8e1e-e1e1e1e1e1e1',
      '   ',
      NULL,
      false
    );
    RAISE EXCEPTION 'expected empty name failure';
  EXCEPTION
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
      IF v_sqlstate IS DISTINCT FROM 'XJ400' THEN
        RAISE EXCEPTION 'expected XJ400 for empty name, got %', v_sqlstate;
      END IF;
  END;

  BEGIN
    PERFORM * FROM public.update_agent(
      'e1e1e1e1-e1e1-4e1e-8e1e-e1e1e1e1e1e1',
      NULL,
      '   ',
      false
    );
    RAISE EXCEPTION 'expected empty area failure';
  EXCEPTION
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
      IF v_sqlstate IS DISTINCT FROM 'XJ400' THEN
        RAISE EXCEPTION 'expected XJ400 for empty area, got %', v_sqlstate;
      END IF;
  END;

  BEGIN
    PERFORM * FROM public.update_agent(
      'e1e1e1e1-e1e1-4e1e-8e1e-e1e1e1e1e1e1',
      NULL,
      NULL,
      false
    );
    RAISE EXCEPTION 'expected nothing-to-update failure';
  EXCEPTION
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
      IF v_sqlstate IS DISTINCT FROM 'XJ400' THEN
        RAISE EXCEPTION 'expected XJ400 for nothing to update, got %', v_sqlstate;
      END IF;
  END;

  BEGIN
    PERFORM * FROM public.update_agent(
      '00000000-0000-4000-8000-000000000099',
      'Ghost',
      NULL,
      false
    );
    RAISE EXCEPTION 'expected agent-not-found failure';
  EXCEPTION
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
      IF v_sqlstate IS DISTINCT FROM 'XJ404' THEN
        RAISE EXCEPTION 'expected XJ404 for missing agent, got %', v_sqlstate;
      END IF;
  END;
END;
$$;

ROLLBACK;
