-- Delete desk-bound WebAuthn credentials after the cutover to nopaiseh.com.
--
-- The table has no rp_id column, so split by created_at:
-- cutoff = READY time of production deployment #46
--   dpl_ZU5rurHbX9nnuHWWFcPxaBFuAZ88 → 2026-11-29T01:49:21.087Z
--   (= 2026-11-29 09:49:21.087 +08).
-- Rows created before that instant are treated as desk-bound passkeys.
--
-- Safety guard: after the delete, fewer than 1 remaining row aborts the
-- whole migration (owner has one nopaiseh.com key; guard prevents deleting
-- every credential). The surrounding --single-transaction / Supabase
-- migration wrapper rolls back.
--
-- Empty table (fresh install / CI) is a no-op so local migrate stays green;
-- the behavioural cases are covered by supabase/tests/desk_passkey_cleanup.sql.

DO $$
DECLARE
  v_before int;
  v_remaining int;
BEGIN
  SELECT count(*) INTO v_before FROM public.webauthn_credentials;
  IF v_before = 0 THEN
    RETURN;
  END IF;

  DELETE FROM public.webauthn_credentials
  WHERE created_at < '2026-11-29T01:49:21.087Z'::timestamptz;

  SELECT count(*) INTO v_remaining FROM public.webauthn_credentials;
  IF v_remaining < 1 THEN
    RAISE EXCEPTION
      'refusing desk passkey cleanup: expected >= 1 credentials after delete (got %); rolling back',
      v_remaining;
  END IF;
END $$;
