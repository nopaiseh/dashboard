-- Calendar events (owner + agent). App-layer AES-GCM for title/notes
-- (ciphertext in text columns, same envelope style as items.title/body).
-- Soft delete via deleted_at; no hard DELETE grant for service_role.
-- Merging to main auto-applies on prod via the Supabase GitHub integration.
-- Do NOT wrap in BEGIN/COMMIT (Supabase already wraps each migration).

CREATE TABLE public.calendar_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- App-layer ciphertext (v{N}:iv:tag:ct); plaintext length enforced in API.
  -- Title ≤200 CJK ≈ ~850 ciphertext chars; notes ≤10000 CJK ≈ ~40045.
  title text NOT NULL,
  notes text NOT NULL DEFAULT '',
  starts_at timestamptz NOT NULL,
  ends_at timestamptz,
  all_day boolean NOT NULL DEFAULT false,
  -- NULL = created by the owner; otherwise the writing sister.
  agent_id uuid REFERENCES public.agents (id),
  actor_type public.actor_type NOT NULL,
  -- Optional dashboard category tag (e.g. cpf / travel); plaintext.
  category text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT calendar_events_title_len CHECK (
    char_length(title) BETWEEN 1 AND 4096
  ),
  CONSTRAINT calendar_events_notes_len CHECK (
    char_length(notes) <= 65536
  ),
  CONSTRAINT calendar_events_title_envelope CHECK (
    title ~ '^v[0-9]+:'
  ),
  CONSTRAINT calendar_events_notes_envelope CHECK (
    notes = '' OR notes ~ '^v[0-9]+:'
  ),
  CONSTRAINT calendar_events_category_format CHECK (
    category IS NULL OR category ~ '^[a-z0-9_-]{1,64}$'
  ),
  CONSTRAINT calendar_events_ends_after_starts CHECK (
    ends_at IS NULL OR ends_at >= starts_at
  ),
  CONSTRAINT calendar_events_span_max CHECK (
    ends_at IS NULL OR ends_at <= starts_at + interval '366 days'
  ),
  CONSTRAINT calendar_events_actor_agent_consistency CHECK (
    (actor_type = 'user' AND agent_id IS NULL)
    OR (actor_type = 'agent' AND agent_id IS NOT NULL)
  )
);

CREATE INDEX calendar_events_starts_at_alive_idx
  ON public.calendar_events (starts_at)
  WHERE deleted_at IS NULL;

CREATE INDEX calendar_events_agent_id_idx
  ON public.calendar_events (agent_id);

CREATE TRIGGER calendar_events_set_updated_at
  BEFORE UPDATE ON public.calendar_events
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Archived agents cannot INSERT events (XJ410), matching item write RPCs.
-- UPDATE is not gated here so the owner can still edit/soft-delete rows that
-- point at an archived agent_id; archived agents cannot authenticate to write.
CREATE OR REPLACE FUNCTION public.calendar_events_reject_archived_agent()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_archived_at timestamptz;
BEGIN
  IF NEW.agent_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT a.archived_at INTO v_archived_at
  FROM public.agents a
  WHERE a.id = NEW.agent_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'agent not found'
      USING ERRCODE = 'XJ404';
  END IF;

  IF v_archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'agent archived'
      USING ERRCODE = 'XJ410';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER calendar_events_reject_archived_agent
  BEFORE INSERT ON public.calendar_events
  FOR EACH ROW
  EXECUTE FUNCTION public.calendar_events_reject_archived_agent();

COMMENT ON TABLE public.calendar_events IS
  'Owner/agent calendar events. title/notes are app-layer AES-GCM ciphertext; soft-delete via deleted_at.';
COMMENT ON COLUMN public.calendar_events.title IS
  'Encrypted title envelope (v{N}:…); plaintext ≤200 enforced in API; ciphertext ≤4096.';
COMMENT ON COLUMN public.calendar_events.notes IS
  'Encrypted notes envelope or empty; plaintext ≤10000 enforced in API; ciphertext ≤65536.';
COMMENT ON COLUMN public.calendar_events.agent_id IS
  'Writing sister; NULL means owner-created (actor_type=user).';
COMMENT ON COLUMN public.calendar_events.deleted_at IS
  'Soft-delete timestamp; NULL = alive. No hard DELETE grant.';
COMMENT ON COLUMN public.calendar_events.category IS
  'Optional dashboard category; null or ^[a-z0-9_-]{1,64}$.';

ALTER TABLE public.calendar_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.calendar_events FROM PUBLIC;
REVOKE ALL ON TABLE public.calendar_events FROM anon, authenticated;
-- Clear default table privileges (arwxtm) then grant only SELECT/INSERT/UPDATE.
REVOKE ALL ON TABLE public.calendar_events FROM service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.calendar_events TO service_role;

COMMENT ON FUNCTION public.calendar_events_reject_archived_agent() IS
  'BEFORE INSERT: rows with agent_id reject archived agents (XJ410).';
