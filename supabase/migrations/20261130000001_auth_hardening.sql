-- Auth, session revocation, WebAuthn purpose separation, atomic token issuance,
-- and login_attempts rate-limit concurrency hardening.

-- 1) Expand webauthn_challenges.purpose so login, register_invite, and owner_step_up
--    challenges can never be replayed across endpoints.
ALTER TABLE public.webauthn_challenges
  DROP CONSTRAINT IF EXISTS webauthn_challenges_purpose_check;

ALTER TABLE public.webauthn_challenges
  ADD CONSTRAINT webauthn_challenges_purpose_check
  CHECK (purpose IN ('login', 'register', 'step_up', 'owner_step_up', 'register_invite'));

-- 2) Server-side session revocation list (keyed by JWT jti).
CREATE TABLE IF NOT EXISTS public.revoked_sessions (
  jti text PRIMARY KEY,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS revoked_sessions_expires_at_idx
  ON public.revoked_sessions (expires_at);

ALTER TABLE public.revoked_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.revoked_sessions FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.revoked_sessions TO service_role;

CREATE OR REPLACE FUNCTION public.revoke_session_jti(
  p_jti text,
  p_expires_at timestamptz
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_jti IS NULL OR length(trim(p_jti)) = 0 THEN
    RETURN;
  END IF;

  INSERT INTO public.revoked_sessions (jti, expires_at)
  VALUES (p_jti, p_expires_at)
  ON CONFLICT (jti) DO UPDATE
    SET expires_at = GREATEST(public.revoked_sessions.expires_at, EXCLUDED.expires_at);

  -- Opportunistic cleanup of expired revocations (~5% of calls, bounded).
  IF random() < 0.05 THEN
    DELETE FROM public.revoked_sessions
    WHERE jti IN (
      SELECT jti FROM public.revoked_sessions
      WHERE expires_at <= now()
      LIMIT 500
    );
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.revoke_session_jti(text, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_session_jti(text, timestamptz)
  TO service_role;

-- 3) Fix concurrency race (23505) + bounded stale-row cleanup in rate_limit_auth_options
--    and rate_limit_register_options.
CREATE OR REPLACE FUNCTION public.rate_limit_auth_options(
  p_scope_key text,
  p_limit int,
  p_window_seconds int
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.login_attempts%ROWTYPE;
  v_allowed boolean := true;
BEGIN
  DELETE FROM public.webauthn_challenges WHERE expires_at <= now();

  IF random() < 0.01 THEN
    DELETE FROM public.login_attempts
    WHERE id IN (
      SELECT id FROM public.login_attempts
      WHERE updated_at < now() - interval '7 days'
        AND (locked_until IS NULL OR locked_until <= now())
      LIMIT 500
    );
  END IF;

  INSERT INTO public.login_attempts (scope, scope_key, failed_count, updated_at)
  VALUES ('auth_options', p_scope_key, 0, now())
  ON CONFLICT (scope, scope_key) DO NOTHING;

  SELECT * INTO v_row
  FROM public.login_attempts
  WHERE scope = 'auth_options' AND scope_key = p_scope_key
  FOR UPDATE;

  IF v_row.updated_at < now() - make_interval(secs => p_window_seconds) THEN
    UPDATE public.login_attempts
    SET failed_count = 1, updated_at = now(), locked_until = NULL
    WHERE id = v_row.id;
    RETURN true;
  END IF;

  IF v_row.failed_count >= p_limit THEN
    v_allowed := false;
  ELSE
    UPDATE public.login_attempts
    SET failed_count = v_row.failed_count + 1, updated_at = now()
    WHERE id = v_row.id;
  END IF;

  RETURN v_allowed;
END;
$$;

CREATE OR REPLACE FUNCTION public.rate_limit_register_options(
  p_scope_key text,
  p_limit int,
  p_window_seconds int
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.login_attempts%ROWTYPE;
BEGIN
  IF random() < 0.01 THEN
    DELETE FROM public.login_attempts
    WHERE id IN (
      SELECT id FROM public.login_attempts
      WHERE updated_at < now() - interval '7 days'
        AND (locked_until IS NULL OR locked_until <= now())
      LIMIT 500
    );
  END IF;

  INSERT INTO public.login_attempts (scope, scope_key, failed_count, updated_at)
  VALUES ('register_options', p_scope_key, 0, now())
  ON CONFLICT (scope, scope_key) DO NOTHING;

  SELECT * INTO v_row
  FROM public.login_attempts
  WHERE scope = 'register_options' AND scope_key = p_scope_key
  FOR UPDATE;

  IF v_row.updated_at < now() - make_interval(secs => p_window_seconds) THEN
    UPDATE public.login_attempts
    SET failed_count = 1, updated_at = now(), locked_until = NULL
    WHERE id = v_row.id;
    RETURN true;
  END IF;

  IF v_row.failed_count >= p_limit THEN
    RETURN false;
  END IF;

  UPDATE public.login_attempts
  SET failed_count = v_row.failed_count + 1, updated_at = now()
  WHERE id = v_row.id;

  RETURN true;
END;
$$;

-- 4) Atomic revoke-previous + insert for agent token issuance.
CREATE OR REPLACE FUNCTION public.issue_agent_token_atomic(
  p_agent_id uuid,
  p_token_hash text,
  p_revoke_previous boolean
)
RETURNS TABLE (
  id uuid,
  created_at timestamptz,
  agent_slug text
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_slug text;
  v_row public.agent_tokens%ROWTYPE;
BEGIN
  SELECT slug INTO v_slug
  FROM public.agents
  WHERE public.agents.id = p_agent_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'agent not found' USING ERRCODE = 'XJ404';
  END IF;

  IF p_revoke_previous THEN
    UPDATE public.agent_tokens
    SET revoked_at = now()
    WHERE agent_id = p_agent_id AND revoked_at IS NULL;
  END IF;

  INSERT INTO public.agent_tokens (agent_id, token_hash)
  VALUES (p_agent_id, p_token_hash)
  RETURNING * INTO v_row;

  RETURN QUERY SELECT v_row.id, v_row.created_at, v_slug;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.issue_agent_token_atomic(uuid, text, boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.issue_agent_token_atomic(uuid, text, boolean)
  TO service_role;
