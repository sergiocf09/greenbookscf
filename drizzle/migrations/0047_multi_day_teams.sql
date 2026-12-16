-- Internal: confirmed scores exist in rounds linked to a leaderboard (same rows the standings read).
CREATE OR REPLACE FUNCTION public._leaderboard_has_linked_scores(p_leaderboard_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.leaderboard_rounds lr
    JOIN public.round_players rp ON rp.round_id = lr.round_id AND rp.is_cross_only = false
    JOIN public.hole_scores hs ON hs.round_player_id = rp.id AND hs.confirmed = true AND hs.strokes > 0
    WHERE lr.leaderboard_id = p_leaderboard_id
  );
$$;
REVOKE ALL ON FUNCTION public._leaderboard_has_linked_scores(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._leaderboard_has_linked_scores(uuid) TO service_role;

-- Members can ask whether team settings are locked.
CREATE OR REPLACE FUNCTION public.leaderboard_has_linked_scores(p_leaderboard_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_view_leaderboard(p_leaderboard_id) THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  RETURN public._leaderboard_has_linked_scores(p_leaderboard_id);
END;
$$;
REVOKE ALL ON FUNCTION public.leaderboard_has_linked_scores(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.leaderboard_has_linked_scores(uuid) TO authenticated, service_role;

-- rules_json.team_config = { enabled: boolean, team_size: 2|3|4 } (optional; absent = no teams).
CREATE OR REPLACE FUNCTION public.trg_multi_day_team_config_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old jsonb := OLD.rules_json -> 'team_config';
  v_new jsonb := NEW.rules_json -> 'team_config';
BEGIN
  IF NEW.competition_type <> 'multi_day' OR v_new IS NOT DISTINCT FROM v_old THEN
    RETURN NEW;
  END IF;

  IF v_new IS NOT NULL AND jsonb_typeof(v_new) <> 'null' THEN
    IF jsonb_typeof(v_new) <> 'object'
       OR jsonb_typeof(v_new -> 'enabled') IS DISTINCT FROM 'boolean'
       OR (v_new ->> 'team_size') IS NULL
       OR (v_new ->> 'team_size') NOT IN ('2', '3', '4') THEN
      RAISE EXCEPTION 'TEAM_CONFIG_INVALID' USING ERRCODE = '23514';
    END IF;
  END IF;

  IF public._leaderboard_has_linked_scores(NEW.id) THEN
    RAISE EXCEPTION 'TEAM_CONFIG_LOCKED_HAS_SCORES' USING ERRCODE = 'P0001';
  END IF;

  -- Fixed team size: changing it restarts the teams.
  IF (v_new ->> 'team_size') IS DISTINCT FROM (v_old ->> 'team_size') AND v_old IS NOT NULL THEN
    UPDATE public.leaderboard_participants SET cup_team_id = NULL
    WHERE leaderboard_id = NEW.id AND cup_team_id IS NOT NULL;
    DELETE FROM public.cup_teams WHERE leaderboard_id = NEW.id;
  END IF;

  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.trg_multi_day_team_config_guard() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.trg_multi_day_team_config_guard() TO authenticated, service_role;

DROP TRIGGER IF EXISTS multi_day_team_config_guard ON public.leaderboard_events;
CREATE TRIGGER multi_day_team_config_guard
  BEFORE UPDATE OF rules_json ON public.leaderboard_events
  FOR EACH ROW EXECUTE FUNCTION public.trg_multi_day_team_config_guard();

-- Multi-day team membership is written only by set_leaderboard_teams (Teams Cup untouched).
CREATE OR REPLACE FUNCTION public.trg_multi_day_team_assignment_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.cup_team_id IS NOT NULL
     AND NEW.cup_team_id IS DISTINCT FROM OLD.cup_team_id
     AND COALESCE(current_setting('app.set_leaderboard_teams', true), '') <> '1'
     AND EXISTS (
       SELECT 1 FROM public.leaderboard_events le
       WHERE le.id = NEW.leaderboard_id AND le.competition_type = 'multi_day'
     ) THEN
    RAISE EXCEPTION 'TEAMS_RPC_REQUIRED' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.trg_multi_day_team_assignment_guard() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.trg_multi_day_team_assignment_guard() TO authenticated, service_role;

DROP TRIGGER IF EXISTS multi_day_team_assignment_guard ON public.leaderboard_participants;
CREATE TRIGGER multi_day_team_assignment_guard
  BEFORE UPDATE OF cup_team_id ON public.leaderboard_participants
  FOR EACH ROW EXECUTE FUNCTION public.trg_multi_day_team_assignment_guard();

-- Atomic, creator-only team editor for multi-day tournaments.
-- p_teams:       [{ "id": uuid, "name": text, "color": text }]  (full list; missing teams are deleted)
-- p_assignments: [{ "participant_id": uuid, "team_id": uuid|null }]  (unlisted players end without team)
CREATE OR REPLACE FUNCTION public.set_leaderboard_teams(
  p_leaderboard_id uuid,
  p_teams jsonb,
  p_assignments jsonb,
  p_force boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_me uuid := public.get_my_profile_id();
  v_event public.leaderboard_events%ROWTYPE;
  v_size int;
  v_teams jsonb := COALESCE(p_teams, '[]'::jsonb);
  v_assign jsonb := COALESCE(p_assignments, '[]'::jsonb);
BEGIN
  IF auth.uid() IS NULL OR v_me IS NULL THEN
    RAISE EXCEPTION 'TEAMS_CREATOR_ONLY' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_event FROM public.leaderboard_events WHERE id = p_leaderboard_id FOR UPDATE;
  IF NOT FOUND OR v_event.created_by IS DISTINCT FROM v_me THEN
    RAISE EXCEPTION 'TEAMS_CREATOR_ONLY' USING ERRCODE = '42501';
  END IF;
  IF v_event.competition_type <> 'multi_day'
     OR COALESCE((v_event.rules_json -> 'team_config' ->> 'enabled')::boolean, false) = false THEN
    RAISE EXCEPTION 'TEAMS_NOT_ENABLED' USING ERRCODE = 'P0001';
  END IF;
  v_size := (v_event.rules_json -> 'team_config' ->> 'team_size')::int;
  IF v_size IS NULL OR v_size NOT IN (2, 3, 4) THEN
    RAISE EXCEPTION 'TEAMS_NOT_ENABLED' USING ERRCODE = 'P0001';
  END IF;

  IF jsonb_typeof(v_teams) <> 'array' OR jsonb_typeof(v_assign) <> 'array' OR jsonb_array_length(v_teams) > 200 THEN
    RAISE EXCEPTION 'TEAMS_INVALID_PAYLOAD' USING ERRCODE = '22023';
  END IF;

  IF NOT COALESCE(p_force, false) AND public._leaderboard_has_linked_scores(p_leaderboard_id) THEN
    RAISE EXCEPTION 'TEAMS_LOCKED_HAS_SCORES' USING ERRCODE = 'P0001';
  END IF;

  CREATE TEMP TABLE _slt_teams ON COMMIT DROP AS
    SELECT (t ->> 'id')::uuid AS id,
           btrim(regexp_replace(COALESCE(t ->> 'name', ''), '\s+', ' ', 'g')) AS name,
           COALESCE(NULLIF(btrim(t ->> 'color'), ''), '#3B82F6') AS color
    FROM jsonb_array_elements(v_teams) t;
  CREATE TEMP TABLE _slt_assign ON COMMIT DROP AS
    SELECT (a ->> 'participant_id')::uuid AS participant_id,
           NULLIF(a ->> 'team_id', '')::uuid AS team_id
    FROM jsonb_array_elements(v_assign) a;

  IF EXISTS (SELECT 1 FROM _slt_teams WHERE id IS NULL OR name = '' OR length(name) > 40) THEN
    RAISE EXCEPTION 'TEAM_NAME_REQUIRED' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM _slt_teams GROUP BY id HAVING count(*) > 1)
     OR EXISTS (SELECT 1 FROM _slt_teams GROUP BY public.normalize_guest_name(name) HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'TEAM_NAME_DUPLICATED' USING ERRCODE = '23505';
  END IF;
  -- A team id may not belong to another tournament.
  IF EXISTS (
    SELECT 1 FROM _slt_teams t JOIN public.cup_teams ct ON ct.id = t.id
    WHERE ct.leaderboard_id <> p_leaderboard_id
  ) THEN
    RAISE EXCEPTION 'TEAMS_INVALID_PAYLOAD' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (SELECT 1 FROM _slt_assign WHERE participant_id IS NULL)
     OR EXISTS (SELECT 1 FROM _slt_assign GROUP BY participant_id HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'PARTICIPANT_DUPLICATED' USING ERRCODE = '23505';
  END IF;
  IF EXISTS (
    SELECT 1 FROM _slt_assign a
    LEFT JOIN public.leaderboard_participants lp
      ON lp.id = a.participant_id AND lp.leaderboard_id = p_leaderboard_id AND lp.is_active
    WHERE lp.id IS NULL
  ) THEN
    RAISE EXCEPTION 'PARTICIPANT_NOT_IN_LEADERBOARD' USING ERRCODE = '23503';
  END IF;
  IF EXISTS (
    SELECT 1 FROM _slt_assign a
    WHERE a.team_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM _slt_teams t WHERE t.id = a.team_id)
  ) THEN
    RAISE EXCEPTION 'TEAM_NOT_FOUND' USING ERRCODE = '23503';
  END IF;
  IF EXISTS (
    SELECT 1 FROM _slt_assign WHERE team_id IS NOT NULL GROUP BY team_id HAVING count(*) > v_size
  ) THEN
    RAISE EXCEPTION 'TEAM_TOO_LARGE' USING ERRCODE = '23514';
  END IF;

  PERFORM set_config('app.set_leaderboard_teams', '1', true);

  UPDATE public.leaderboard_participants SET cup_team_id = NULL
  WHERE leaderboard_id = p_leaderboard_id AND cup_team_id IS NOT NULL;

  DELETE FROM public.cup_teams ct
  WHERE ct.leaderboard_id = p_leaderboard_id
    AND NOT EXISTS (SELECT 1 FROM _slt_teams t WHERE t.id = ct.id);

  -- Two steps so swapping names never trips the (leaderboard_id, name) unique constraint.
  UPDATE public.cup_teams ct SET name = '~' || ct.id::text
  WHERE ct.leaderboard_id = p_leaderboard_id;
  UPDATE public.cup_teams ct SET name = t.name, color = t.color
  FROM _slt_teams t WHERE ct.id = t.id AND ct.leaderboard_id = p_leaderboard_id;

  INSERT INTO public.cup_teams (id, leaderboard_id, name, color)
  SELECT t.id, p_leaderboard_id, t.name, t.color
  FROM _slt_teams t
  WHERE NOT EXISTS (SELECT 1 FROM public.cup_teams ct WHERE ct.id = t.id);

  UPDATE public.leaderboard_participants lp SET cup_team_id = a.team_id
  FROM _slt_assign a
  WHERE lp.id = a.participant_id AND lp.leaderboard_id = p_leaderboard_id AND a.team_id IS NOT NULL;

  PERFORM set_config('app.set_leaderboard_teams', '', true);

  DROP TABLE _slt_teams;
  DROP TABLE _slt_assign;

  RETURN jsonb_build_object(
    'teams', (SELECT count(*) FROM public.cup_teams WHERE leaderboard_id = p_leaderboard_id),
    'assigned', (SELECT count(*) FROM public.leaderboard_participants
                 WHERE leaderboard_id = p_leaderboard_id AND cup_team_id IS NOT NULL)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.set_leaderboard_teams(uuid, jsonb, jsonb, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_leaderboard_teams(uuid, jsonb, jsonb, boolean) TO authenticated, service_role;