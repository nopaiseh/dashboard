-- calendar_events schema / grants / constraints / XJ410.
-- Relies on CI having applied 20261205000002. ROLLBACK at end.
BEGIN;

-- Schema
DO $$
BEGIN
  IF to_regclass('public.calendar_events') IS NULL THEN
    RAISE EXCEPTION 'calendar_events missing';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'calendar_events'
      AND column_name = 'deleted_at'
  ) THEN
    RAISE EXCEPTION 'calendar_events.deleted_at missing';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public'
      AND indexname = 'calendar_events_starts_at_alive_idx'
  ) THEN
    RAISE EXCEPTION 'calendar_events_starts_at_alive_idx missing';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public'
      AND indexname = 'calendar_events_agent_id_idx'
  ) THEN
    RAISE EXCEPTION 'calendar_events_agent_id_idx missing';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'calendar_events_set_updated_at'
  ) THEN
    RAISE EXCEPTION 'calendar_events_set_updated_at missing';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'calendar_events_reject_archived_agent'
  ) THEN
    RAISE EXCEPTION 'calendar_events_reject_archived_agent missing';
  END IF;
END;
$$;

-- RLS on
DO $$
BEGIN
  IF NOT (
    SELECT relrowsecurity FROM pg_class
    WHERE oid = 'public.calendar_events'::regclass
  ) THEN
    RAISE EXCEPTION 'calendar_events RLS must be enabled';
  END IF;
END;
$$;

-- Grants: anon/authenticated none; service_role SELECT/INSERT/UPDATE only
-- (REVOKE ALL then GRANT — no DELETE/TRUNCATE/REFERENCES/TRIGGER from defaults)
DO $$
BEGIN
  IF has_table_privilege('anon', 'public.calendar_events', 'SELECT')
    OR has_table_privilege('anon', 'public.calendar_events', 'INSERT')
    OR has_table_privilege('anon', 'public.calendar_events', 'UPDATE')
    OR has_table_privilege('anon', 'public.calendar_events', 'DELETE')
  THEN
    RAISE EXCEPTION 'anon must have no privileges on calendar_events';
  END IF;
  IF has_table_privilege('authenticated', 'public.calendar_events', 'SELECT')
    OR has_table_privilege('authenticated', 'public.calendar_events', 'INSERT')
    OR has_table_privilege('authenticated', 'public.calendar_events', 'UPDATE')
    OR has_table_privilege('authenticated', 'public.calendar_events', 'DELETE')
  THEN
    RAISE EXCEPTION 'authenticated must have no privileges on calendar_events';
  END IF;
  IF NOT has_table_privilege('service_role', 'public.calendar_events', 'SELECT') THEN
    RAISE EXCEPTION 'service_role must SELECT calendar_events';
  END IF;
  IF NOT has_table_privilege('service_role', 'public.calendar_events', 'INSERT') THEN
    RAISE EXCEPTION 'service_role must INSERT calendar_events';
  END IF;
  IF NOT has_table_privilege('service_role', 'public.calendar_events', 'UPDATE') THEN
    RAISE EXCEPTION 'service_role must UPDATE calendar_events';
  END IF;
  IF has_table_privilege('service_role', 'public.calendar_events', 'DELETE') THEN
    RAISE EXCEPTION 'service_role must not DELETE calendar_events';
  END IF;
  IF has_table_privilege('service_role', 'public.calendar_events', 'TRUNCATE') THEN
    RAISE EXCEPTION 'service_role must not TRUNCATE calendar_events';
  END IF;
  IF has_table_privilege('service_role', 'public.calendar_events', 'REFERENCES') THEN
    RAISE EXCEPTION 'service_role must not REFERENCES calendar_events';
  END IF;
  IF has_table_privilege('service_role', 'public.calendar_events', 'TRIGGER') THEN
    RAISE EXCEPTION 'service_role must not TRIGGER calendar_events';
  END IF;
END;
$$;

-- Trigger function uses empty search_path
DO $$
DECLARE
  v_cfg text[];
BEGIN
  SELECT p.proconfig INTO v_cfg
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'calendar_events_reject_archived_agent';
  IF v_cfg IS NULL OR NOT ('search_path=""' = ANY (v_cfg)) THEN
    RAISE EXCEPTION
      'expected search_path="", got %',
      coalesce(array_to_string(v_cfg, ','), '<null>');
  END IF;
END;
$$;

-- Fixture agents
DELETE FROM public.calendar_events
WHERE id IN (
  'c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1',
  'c2c2c2c2-c2c2-4c2c-8c2c-c2c2c2c2c2c2',
  'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3'
);
DELETE FROM public.agents
WHERE id IN (
  'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
  'a2a2a2a2-a2a2-4a2a-8a2a-a2a2a2a2a2a2'
);

INSERT INTO public.agents (id, slug, name, area, archived_at)
VALUES
  ('a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1', 'cal-active', '日历活', 'test', NULL),
  ('a2a2a2a2-a2a2-4a2a-8a2a-a2a2a2a2a2a2', 'cal-arch', '日历档', 'test', now());

-- Owner event (agent_id null, actor_type user)
INSERT INTO public.calendar_events (
  id, title, notes, starts_at, ends_at, all_day, agent_id, actor_type, category
) VALUES (
  'c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1',
  'v1:dGVzdA==:dGFn:Y2lwaGVy',
  '',
  '2026-12-08T10:00:00Z',
  '2026-12-08T11:00:00Z',
  false,
  NULL,
  'user',
  'cpf'
);

-- Active agent event
INSERT INTO public.calendar_events (
  id, title, notes, starts_at, ends_at, all_day, agent_id, actor_type
) VALUES (
  'c2c2c2c2-c2c2-4c2c-8c2c-c2c2c2c2c2c2',
  'v1:dGVzdA==:dGFn:Y2lwaGVyMg==',
  'v1:dGVzdA==:dGFn:bm90ZXM=',
  '2026-12-09T00:00:00Z',
  NULL,
  true,
  'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
  'agent'
);

-- Soft delete (UPDATE deleted_at)
UPDATE public.calendar_events
SET deleted_at = now()
WHERE id = 'c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1';

DO $$
DECLARE
  v_deleted timestamptz;
BEGIN
  SELECT deleted_at INTO v_deleted
  FROM public.calendar_events
  WHERE id = 'c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1';
  IF v_deleted IS NULL THEN
    RAISE EXCEPTION 'expected soft delete';
  END IF;
END;
$$;

-- updated_at trigger: disable briefly to plant a stale stamp, then UPDATE
ALTER TABLE public.calendar_events
  DISABLE TRIGGER calendar_events_set_updated_at;
UPDATE public.calendar_events
SET updated_at = '2020-01-01T00:00:00Z'
WHERE id = 'c2c2c2c2-c2c2-4c2c-8c2c-c2c2c2c2c2c2';
ALTER TABLE public.calendar_events
  ENABLE TRIGGER calendar_events_set_updated_at;

UPDATE public.calendar_events
SET notes = 'v1:dGVzdA==:dGFn:bm90ZXMy'
WHERE id = 'c2c2c2c2-c2c2-4c2c-8c2c-c2c2c2c2c2c2';

DO $$
DECLARE
  v_after timestamptz;
BEGIN
  SELECT updated_at INTO v_after
  FROM public.calendar_events
  WHERE id = 'c2c2c2c2-c2c2-4c2c-8c2c-c2c2c2c2c2c2';
  IF v_after <= '2020-01-01T00:00:00Z'::timestamptz THEN
    RAISE EXCEPTION 'updated_at trigger did not refresh';
  END IF;
END;
$$;

-- ends_at < starts_at rejected
DO $$
DECLARE
  v_sqlstate text;
BEGIN
  BEGIN
    INSERT INTO public.calendar_events (
      id, title, starts_at, ends_at, agent_id, actor_type
    ) VALUES (
      'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3',
      'v1:dGVzdA==:dGFn:YmFk',
      '2026-12-10T12:00:00Z',
      '2026-12-10T11:00:00Z',
      NULL,
      'user'
    );
    RAISE EXCEPTION 'expected ends_at check failure';
  EXCEPTION
    WHEN check_violation THEN
      NULL;
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
      IF v_sqlstate IS DISTINCT FROM '23514' THEN
        RAISE EXCEPTION 'expected 23514, got %', v_sqlstate;
      END IF;
  END;
END;
$$;

-- span > 366 days rejected
DO $$
DECLARE
  v_sqlstate text;
BEGIN
  BEGIN
    INSERT INTO public.calendar_events (
      id, title, starts_at, ends_at, agent_id, actor_type
    ) VALUES (
      'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3',
      'v1:dGVzdA==:dGFn:c3Bhbg==',
      '2026-01-01T00:00:00Z',
      '2027-01-03T00:00:00Z',
      NULL,
      'user'
    );
    RAISE EXCEPTION 'expected span check failure';
  EXCEPTION
    WHEN check_violation THEN
      NULL;
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
      IF v_sqlstate IS DISTINCT FROM '23514' THEN
        RAISE EXCEPTION 'expected 23514 for span, got %', v_sqlstate;
      END IF;
  END;
END;
$$;

-- empty title rejected
DO $$
BEGIN
  BEGIN
    INSERT INTO public.calendar_events (
      id, title, starts_at, agent_id, actor_type
    ) VALUES (
      'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3',
      '',
      '2026-12-10T12:00:00Z',
      NULL,
      'user'
    );
    RAISE EXCEPTION 'expected title length check failure';
  EXCEPTION
    WHEN check_violation THEN
      NULL;
  END;
END;
$$;

-- non-envelope title rejected
DO $$
BEGIN
  BEGIN
    INSERT INTO public.calendar_events (
      id, title, starts_at, agent_id, actor_type
    ) VALUES (
      'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3',
      'plaintext-title',
      '2026-12-10T12:00:00Z',
      NULL,
      'user'
    );
    RAISE EXCEPTION 'expected title envelope check failure';
  EXCEPTION
    WHEN check_violation THEN
      NULL;
  END;
END;
$$;

-- actor/agent consistency: agent without agent_id rejected
DO $$
BEGIN
  BEGIN
    INSERT INTO public.calendar_events (
      id, title, starts_at, agent_id, actor_type
    ) VALUES (
      'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3',
      'v1:dGVzdA==:dGFn:YWN0b3I=',
      '2026-12-10T12:00:00Z',
      NULL,
      'agent'
    );
    RAISE EXCEPTION 'expected actor consistency failure';
  EXCEPTION
    WHEN check_violation THEN
      NULL;
  END;
END;
$$;

-- category must match ^[a-z0-9_-]{1,64}$
DO $$
BEGIN
  BEGIN
    INSERT INTO public.calendar_events (
      id, title, starts_at, agent_id, actor_type, category
    ) VALUES (
      'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3',
      'v1:dGVzdA==:dGFn:Y2F0',
      '2026-12-10T12:00:00Z',
      NULL,
      'user',
      'CPF'
    );
    RAISE EXCEPTION 'expected category format failure';
  EXCEPTION
    WHEN check_violation THEN
      NULL;
  END;
END;
$$;

-- notes ciphertext up to 65536 accepted (10000 CJK encrypt ≈ 40045)
DO $$
DECLARE
  v_notes text := 'v1:aa:bb:' || repeat('中', 40040);
BEGIN
  IF char_length(v_notes) > 65536 THEN
    RAISE EXCEPTION 'test fixture too long';
  END IF;
  INSERT INTO public.calendar_events (
    id, title, notes, starts_at, agent_id, actor_type
  ) VALUES (
    'c4c4c4c4-c4c4-4c4c-8c4c-c4c4c4c4c4c4',
    'v1:dGVzdA==:dGFn:bG9uZw==',
    v_notes,
    '2026-12-12T09:00:00Z',
    NULL,
    'user'
  );
  DELETE FROM public.calendar_events
  WHERE id = 'c4c4c4c4-c4c4-4c4c-8c4c-c4c4c4c4c4c4';
END;
$$;

-- notes over 65536 rejected
DO $$
BEGIN
  BEGIN
    INSERT INTO public.calendar_events (
      id, title, notes, starts_at, agent_id, actor_type
    ) VALUES (
      'c4c4c4c4-c4c4-4c4c-8c4c-c4c4c4c4c4c4',
      'v1:dGVzdA==:dGFn:bG9uZw==',
      'v1:aa:bb:' || repeat('x', 65530),
      '2026-12-12T09:00:00Z',
      NULL,
      'user'
    );
    RAISE EXCEPTION 'expected notes length failure';
  EXCEPTION
    WHEN check_violation THEN
      NULL;
  END;
END;
$$;

-- Archived agent INSERT → XJ410
DO $$
DECLARE
  v_sqlstate text;
BEGIN
  BEGIN
    INSERT INTO public.calendar_events (
      id, title, starts_at, agent_id, actor_type
    ) VALUES (
      'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3',
      'v1:dGVzdA==:dGFn:YXJjaA==',
      '2026-12-10T12:00:00Z',
      'a2a2a2a2-a2a2-4a2a-8a2a-a2a2a2a2a2a2',
      'agent'
    );
    RAISE EXCEPTION 'expected XJ410 for archived agent';
  EXCEPTION
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
      IF v_sqlstate IS DISTINCT FROM 'XJ410' THEN
        RAISE EXCEPTION 'expected XJ410, got %', v_sqlstate;
      END IF;
  END;
END;
$$;

-- Owner may soft-delete an event whose agent was later archived
INSERT INTO public.calendar_events (
  id, title, starts_at, agent_id, actor_type
) VALUES (
  'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3',
  'v1:dGVzdA==:dGFn:bGF0ZXI=',
  '2026-12-11T09:00:00Z',
  'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
  'agent'
);

UPDATE public.agents
SET archived_at = now()
WHERE id = 'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1';

UPDATE public.calendar_events
SET deleted_at = now()
WHERE id = 'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3';

DO $$
DECLARE
  v_deleted timestamptz;
BEGIN
  SELECT deleted_at INTO v_deleted
  FROM public.calendar_events
  WHERE id = 'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3';
  IF v_deleted IS NULL THEN
    RAISE EXCEPTION 'owner soft-delete of archived-agent event failed';
  END IF;
END;
$$;

-- Cleanup
DELETE FROM public.calendar_events
WHERE id IN (
  'c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1',
  'c2c2c2c2-c2c2-4c2c-8c2c-c2c2c2c2c2c2',
  'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3'
);
DELETE FROM public.agents
WHERE id IN (
  'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
  'a2a2a2a2-a2a2-4a2a-8a2a-a2a2a2a2a2a2'
);

ROLLBACK;
