-- Desk passkey cleanup: fake-row coverage for migration 20261129000002 logic.
-- Runs in a transaction and ROLLBACKs; never touches production data.
-- Credential ids / keys below are fixtures only (not real passkeys).
BEGIN;

TRUNCATE public.webauthn_credentials CASCADE;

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

ROLLBACK;

\echo OK desk_passkey_cleanup
