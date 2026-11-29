-- Desk passkey cleanup: fake-row coverage for migration 20261129000002 logic.
-- Runs in a transaction and ROLLBACKs; never touches production data.
-- Credential ids / keys below are fixtures only (not real passkeys).
BEGIN;

TRUNCATE public.webauthn_credentials CASCADE;

-- ---------------------------------------------------------------------------
-- 0) Empty table → migration is a no-op (early return; CI / fresh installs)
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_before int;
  v_remaining int;
BEGIN
  -- Same body as supabase/migrations/20261129000002_delete_desk_passkeys.sql
  SELECT count(*) INTO v_before FROM public.webauthn_credentials;
  IF v_before = 0 THEN
    RETURN;
  END IF;

  DELETE FROM public.webauthn_credentials
  WHERE created_at < '2026-11-29T01:49:21.087Z'::timestamptz;

  SELECT count(*) INTO v_remaining FROM public.webauthn_credentials;
  IF v_remaining < 2 THEN
    RAISE EXCEPTION
      'refusing desk passkey cleanup: expected >= 2 credentials after delete (got %); rolling back',
      v_remaining;
  END IF;
END $$;

DO $$
DECLARE
  v_count int;
BEGIN
  SELECT count(*) INTO v_count FROM public.webauthn_credentials;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'empty no-op: expected still 0 rows after cleanup, got %', v_count;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 1) Happy path: deletes pre-cutoff rows, keeps post-cutoff rows (≥2 remain)
-- ---------------------------------------------------------------------------
INSERT INTO public.webauthn_credentials (
  id, credential_id, public_key, counter, transports, created_at
) VALUES
  (
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1',
    'fixture-desk-old-1',
    'fixture-pk-old-1',
    0,
    '{}'::text[],
    '2026-11-28T12:00:00Z'::timestamptz
  ),
  (
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2',
    'fixture-desk-old-2',
    'fixture-pk-old-2',
    0,
    '{}'::text[],
    '2026-11-29T01:49:21.086Z'::timestamptz
  ),
  (
    'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb1',
    'fixture-apex-new-1',
    'fixture-pk-new-1',
    0,
    '{}'::text[],
    '2026-11-29T01:49:21.087Z'::timestamptz
  ),
  (
    'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb2',
    'fixture-apex-new-2',
    'fixture-pk-new-2',
    0,
    '{}'::text[],
    '2026-11-29T02:00:00Z'::timestamptz
  );

DO $$
DECLARE
  v_remaining int;
  v_old int;
BEGIN
  DELETE FROM public.webauthn_credentials
  WHERE created_at < '2026-11-29T01:49:21.087Z'::timestamptz;

  SELECT count(*) INTO v_remaining FROM public.webauthn_credentials;
  IF v_remaining < 2 THEN
    RAISE EXCEPTION
      'refusing desk passkey cleanup: expected >= 2 credentials after delete (got %); rolling back',
      v_remaining;
  END IF;

  IF v_remaining <> 2 THEN
    RAISE EXCEPTION 'happy path: expected 2 remaining, got %', v_remaining;
  END IF;

  SELECT count(*) INTO v_old
  FROM public.webauthn_credentials
  WHERE credential_id LIKE 'fixture-desk-old-%';
  IF v_old <> 0 THEN
    RAISE EXCEPTION 'happy path: old desk fixtures should be gone, got %', v_old;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.webauthn_credentials
    WHERE credential_id = 'fixture-apex-new-1'
  ) OR NOT EXISTS (
    SELECT 1 FROM public.webauthn_credentials
    WHERE credential_id = 'fixture-apex-new-2'
  ) THEN
    RAISE EXCEPTION 'happy path: new apex fixtures must remain';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 2) Guard: fewer than 2 remaining → RAISE; nested subtxn rolls back delete
-- ---------------------------------------------------------------------------
TRUNCATE public.webauthn_credentials CASCADE;

INSERT INTO public.webauthn_credentials (
  id, credential_id, public_key, counter, transports, created_at
) VALUES
  (
    'cccccccc-cccc-cccc-cccc-ccccccccccc1',
    'fixture-guard-old',
    'fixture-pk-guard-old',
    0,
    '{}'::text[],
    '2026-11-20T00:00:00Z'::timestamptz
  ),
  (
    'cccccccc-cccc-cccc-cccc-ccccccccccc2',
    'fixture-guard-new-only',
    'fixture-pk-guard-new',
    0,
    '{}'::text[],
    '2026-11-29T03:00:00Z'::timestamptz
  );

DO $$
DECLARE
  v_remaining int;
  v_sqlstate text;
  v_msg text;
  v_count int;
BEGIN
  BEGIN
    DELETE FROM public.webauthn_credentials
    WHERE created_at < '2026-11-29T01:49:21.087Z'::timestamptz;

    SELECT count(*) INTO v_remaining FROM public.webauthn_credentials;
    IF v_remaining < 2 THEN
      RAISE EXCEPTION
        'refusing desk passkey cleanup: expected >= 2 credentials after delete (got %); rolling back',
        v_remaining;
    END IF;

    RAISE EXCEPTION 'expected guard to raise when fewer than 2 remain';
  EXCEPTION
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS
        v_sqlstate = RETURNED_SQLSTATE,
        v_msg = MESSAGE_TEXT;
      IF v_msg NOT LIKE 'refusing desk passkey cleanup:%' THEN
        RAISE EXCEPTION 'unexpected guard failure: [%] %', v_sqlstate, v_msg;
      END IF;
  END;

  -- Nested exception rolled back the DELETE; both fixtures still present.
  SELECT count(*) INTO v_count FROM public.webauthn_credentials;
  IF v_count <> 2 THEN
    RAISE EXCEPTION
      'guard rollback: expected 2 rows retained after failed cleanup, got %',
      v_count;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 3) Only pre-cutoff rows → RAISE + nested rollback; all rows still present
-- ---------------------------------------------------------------------------
TRUNCATE public.webauthn_credentials CASCADE;

INSERT INTO public.webauthn_credentials (
  id, credential_id, public_key, counter, transports, created_at
) VALUES
  (
    'dddddddd-dddd-dddd-dddd-ddddddddddd1',
    'fixture-all-old-1',
    'fixture-pk-all-old-1',
    0,
    '{}'::text[],
    '2026-11-10T00:00:00Z'::timestamptz
  ),
  (
    'dddddddd-dddd-dddd-dddd-ddddddddddd2',
    'fixture-all-old-2',
    'fixture-pk-all-old-2',
    0,
    '{}'::text[],
    '2026-11-29T01:49:21.086Z'::timestamptz
  ),
  (
    'dddddddd-dddd-dddd-dddd-ddddddddddd3',
    'fixture-all-old-3',
    'fixture-pk-all-old-3',
    0,
    '{}'::text[],
    '2026-11-15T08:00:00Z'::timestamptz
  );

DO $$
DECLARE
  v_before int;
  v_remaining int;
  v_sqlstate text;
  v_msg text;
  v_count int;
BEGIN
  SELECT count(*) INTO v_before FROM public.webauthn_credentials;
  IF v_before = 0 THEN
    RAISE EXCEPTION 'all-old: expected fixtures before cleanup';
  END IF;

  BEGIN
    DELETE FROM public.webauthn_credentials
    WHERE created_at < '2026-11-29T01:49:21.087Z'::timestamptz;

    SELECT count(*) INTO v_remaining FROM public.webauthn_credentials;
    IF v_remaining < 2 THEN
      RAISE EXCEPTION
        'refusing desk passkey cleanup: expected >= 2 credentials after delete (got %); rolling back',
        v_remaining;
    END IF;

    RAISE EXCEPTION 'expected guard to raise when only pre-cutoff rows exist';
  EXCEPTION
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS
        v_sqlstate = RETURNED_SQLSTATE,
        v_msg = MESSAGE_TEXT;
      IF v_msg NOT LIKE 'refusing desk passkey cleanup:%' THEN
        RAISE EXCEPTION 'unexpected all-old failure: [%] %', v_sqlstate, v_msg;
      END IF;
  END;

  SELECT count(*) INTO v_count FROM public.webauthn_credentials;
  IF v_count <> 3 THEN
    RAISE EXCEPTION
      'all-old rollback: expected 3 rows retained after failed cleanup, got %',
      v_count;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.webauthn_credentials
    WHERE credential_id = 'fixture-all-old-1'
  ) OR NOT EXISTS (
    SELECT 1 FROM public.webauthn_credentials
    WHERE credential_id = 'fixture-all-old-2'
  ) OR NOT EXISTS (
    SELECT 1 FROM public.webauthn_credentials
    WHERE credential_id = 'fixture-all-old-3'
  ) THEN
    RAISE EXCEPTION 'all-old rollback: every pre-cutoff fixture must remain';
  END IF;
END $$;

ROLLBACK;

\echo OK desk_passkey_cleanup
