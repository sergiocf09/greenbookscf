-- Shared guest-name normalization (keep in sync with normalizeGuestName in src/lib/rosterNames.ts).
CREATE OR REPLACE FUNCTION public.normalize_guest_name(p_name text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public
AS $$
  SELECT btrim(regexp_replace(
    lower(translate(
      coalesce(p_name, ''),
      'ÁÀÄÂÃÅáàäâãåÉÈËÊéèëêÍÌÏÎíìïîÓÒÖÔÕóòöôõÚÙÜÛúùüûÑñÇçÝýÿ',
      'AAAAAAaaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuNnCcYyy'
    )),
    '\s+', ' ', 'g'
  ));
$$;

REVOKE ALL ON FUNCTION public.normalize_guest_name(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.normalize_guest_name(text) TO authenticated, service_role;

-- One ghost profile per guest and tournament.
ALTER TABLE public.leaderboard_participants
  ADD COLUMN IF NOT EXISTS ghost_profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.leaderboard_participants.ghost_profile_id IS
  'Ghost profile reused for this guest in every round built from this leaderboard (NULL for registered players or until first round).';

CREATE INDEX IF NOT EXISTS idx_leaderboard_participants_ghost_profile
  ON public.leaderboard_participants (ghost_profile_id)
  WHERE ghost_profile_id IS NOT NULL;

-- Guest identity lock: unique normalized name among active guests of a leaderboard.
CREATE UNIQUE INDEX IF NOT EXISTS leaderboard_participants_guest_name_unique
  ON public.leaderboard_participants (leaderboard_id, public.normalize_guest_name(guest_name))
  WHERE profile_id IS NULL AND is_active;

-- Rename lock + creator-only guest HCP (multi-day).
CREATE OR REPLACE FUNCTION public.trg_guard_leaderboard_guest_identity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_type text;
  v_creator uuid;
BEGIN
  -- Only guests that stay guests are guarded (conversion to a registered profile is untouched).
  IF OLD.profile_id IS NOT NULL OR NEW.profile_id IS NOT NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.guest_name IS DISTINCT FROM OLD.guest_name THEN
    IF NEW.guest_name IS NULL OR btrim(NEW.guest_name) = '' THEN
      RAISE EXCEPTION 'GUEST_NAME_REQUIRED' USING ERRCODE = '23514';
    END IF;
    IF EXISTS (
         SELECT 1 FROM public.leaderboard_scores ls WHERE ls.participant_id = OLD.id
       )
       OR EXISTS (
         SELECT 1
         FROM public.leaderboard_rounds lr
         JOIN public.round_players rp ON rp.round_id = lr.round_id
         WHERE lr.leaderboard_id = OLD.leaderboard_id
           AND rp.is_cross_only = false
           AND (
             rp.guest_name = OLD.guest_name
             OR (OLD.ghost_profile_id IS NOT NULL AND rp.profile_id = OLD.ghost_profile_id)
           )
       ) THEN
      RAISE EXCEPTION 'GUEST_RENAME_LOCKED' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  IF NEW.handicap_for_leaderboard IS DISTINCT FROM OLD.handicap_for_leaderboard
     AND auth.uid() IS NOT NULL THEN
    SELECT le.competition_type, le.created_by INTO v_type, v_creator
    FROM public.leaderboard_events le WHERE le.id = OLD.leaderboard_id;
    IF v_type = 'multi_day' AND v_creator IS DISTINCT FROM public.get_my_profile_id() THEN
      RAISE EXCEPTION 'GUEST_HCP_CREATOR_ONLY' USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_guard_leaderboard_guest_identity() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.trg_guard_leaderboard_guest_identity() TO authenticated, service_role;

DROP TRIGGER IF EXISTS guard_leaderboard_guest_identity ON public.leaderboard_participants;
CREATE TRIGGER guard_leaderboard_guest_identity
  BEFORE UPDATE OF guest_name, handicap_for_leaderboard ON public.leaderboard_participants
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_leaderboard_guest_identity();