-- Tournament co-administrators: the creator may name other registered users who manage a
-- tournament (multi_day) exactly like the creator, except deleting it or naming administrators.
CREATE TABLE public.leaderboard_admins (
  leaderboard_id uuid NOT NULL REFERENCES public.leaderboard_events(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  added_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (leaderboard_id, profile_id)
);
CREATE INDEX leaderboard_admins_profile_id_idx ON public.leaderboard_admins (profile_id);
CREATE INDEX leaderboard_admins_added_by_idx ON public.leaderboard_admins (added_by);
GRANT SELECT, INSERT, DELETE ON public.leaderboard_admins TO authenticated;
GRANT ALL ON public.leaderboard_admins TO service_role;
ALTER TABLE public.leaderboard_admins ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.is_leaderboard_admin(_leaderboard_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.leaderboard_admins la
                 WHERE la.leaderboard_id = _leaderboard_id
                   AND la.profile_id = public.get_my_profile_id());
$$;
REVOKE ALL ON FUNCTION public.is_leaderboard_admin(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_leaderboard_admin(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_leaderboard_manager(_leaderboard_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.leaderboard_events le
                 WHERE le.id = _leaderboard_id
                   AND le.created_by = public.get_my_profile_id())
      OR public.is_leaderboard_admin(_leaderboard_id);
$$;
REVOKE ALL ON FUNCTION public.is_leaderboard_manager(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_leaderboard_manager(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.trg_guard_leaderboard_admins()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_type text; v_creator uuid;
BEGIN
  SELECT le.competition_type, le.created_by INTO v_type, v_creator
  FROM public.leaderboard_events le WHERE le.id = NEW.leaderboard_id;
  IF v_type IS DISTINCT FROM 'multi_day' THEN
    RAISE EXCEPTION 'ADMINS_TOURNAMENT_ONLY' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.profile_id = v_creator THEN
    RAISE EXCEPTION 'ADMIN_IS_CREATOR' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles p
                 WHERE p.id = NEW.profile_id AND p.user_id IS NOT NULL AND p.is_ghost = false) THEN
    RAISE EXCEPTION 'ADMIN_MUST_BE_REGISTERED' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.trg_guard_leaderboard_admins() FROM PUBLIC, anon;
CREATE TRIGGER guard_leaderboard_admins BEFORE INSERT ON public.leaderboard_admins
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_leaderboard_admins();

CREATE POLICY "Members can view tournament admins" ON public.leaderboard_admins
  FOR SELECT TO authenticated USING (public.can_view_leaderboard(leaderboard_id));
CREATE POLICY "Creator can add tournament admins" ON public.leaderboard_admins
  FOR INSERT TO authenticated
  WITH CHECK (added_by = public.get_my_profile_id()
              AND EXISTS (SELECT 1 FROM public.leaderboard_events le
                          WHERE le.id = leaderboard_admins.leaderboard_id
                            AND le.created_by = public.get_my_profile_id()));
CREATE POLICY "Creator can remove tournament admins" ON public.leaderboard_admins
  FOR DELETE TO authenticated
  USING (profile_id = public.get_my_profile_id()
         OR EXISTS (SELECT 1 FROM public.leaderboard_events le
                    WHERE le.id = leaderboard_admins.leaderboard_id
                      AND le.created_by = public.get_my_profile_id()));

-- Ownership never moves through an ordinary update.
CREATE OR REPLACE FUNCTION public.trg_guard_leaderboard_owner_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.created_by IS DISTINCT FROM OLD.created_by AND auth.uid() IS NOT NULL THEN
    RAISE EXCEPTION 'LEADERBOARD_OWNER_LOCKED' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.trg_guard_leaderboard_owner_change() FROM PUBLIC, anon;
CREATE TRIGGER guard_leaderboard_owner_change BEFORE UPDATE OF created_by ON public.leaderboard_events
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_leaderboard_owner_change();


ALTER POLICY "Creator or linked organizer can delete cup teams" ON public.cup_teams
  USING ((public.is_leaderboard_manager(leaderboard_id) OR public.is_linked_round_organizer(leaderboard_id)));

ALTER POLICY "Creator or linked organizer can insert cup teams" ON public.cup_teams
  WITH CHECK ((public.is_leaderboard_manager(leaderboard_id) OR public.is_linked_round_organizer(leaderboard_id)));

ALTER POLICY "Creator or linked organizer can update cup teams" ON public.cup_teams
  USING ((public.is_leaderboard_manager(leaderboard_id) OR public.is_linked_round_organizer(leaderboard_id)))
  WITH CHECK ((public.is_leaderboard_manager(leaderboard_id) OR public.is_linked_round_organizer(leaderboard_id)));

ALTER POLICY "Users can view own and participating leaderboards" ON public.leaderboard_events
  USING ((created_by = public.get_my_profile_id() OR public.is_leaderboard_admin(id) OR public.is_linked_round_organizer(id) OR EXISTS (SELECT 1 FROM public.leaderboard_participants lp WHERE lp.leaderboard_id = leaderboard_events.id AND lp.profile_id = public.get_my_profile_id() AND lp.is_active = true)));

ALTER POLICY "Creator or linked organizer can update leaderboard events" ON public.leaderboard_events
  USING ((created_by = public.get_my_profile_id() OR public.is_leaderboard_admin(id) OR public.is_linked_round_organizer(id)))
  WITH CHECK ((created_by = public.get_my_profile_id() OR public.is_leaderboard_admin(id) OR public.is_linked_round_organizer(id)));

ALTER POLICY "Creator or linked organizer can delete participants" ON public.leaderboard_participants
  USING ((public.is_leaderboard_manager(leaderboard_id) OR public.is_linked_round_organizer(leaderboard_id)));

ALTER POLICY "Creator or linked organizer can insert participants" ON public.leaderboard_participants
  WITH CHECK ((public.is_leaderboard_manager(leaderboard_id) OR public.is_linked_round_organizer(leaderboard_id)));

ALTER POLICY "Creator or linked organizer can update participants" ON public.leaderboard_participants
  USING ((public.is_leaderboard_manager(leaderboard_id) OR public.is_linked_round_organizer(leaderboard_id)));

ALTER POLICY "Creator can delete prizes" ON public.leaderboard_prizes
  USING (public.is_leaderboard_manager(leaderboard_id));

ALTER POLICY "Creator can insert prizes" ON public.leaderboard_prizes
  WITH CHECK (public.is_leaderboard_manager(leaderboard_id));

ALTER POLICY "Creator or organizer can view prizes" ON public.leaderboard_prizes
  USING ((public.is_leaderboard_manager(leaderboard_id) OR public.is_linked_round_organizer(leaderboard_id)));

ALTER POLICY "Creator can update prizes" ON public.leaderboard_prizes
  USING (public.is_leaderboard_manager(leaderboard_id))
  WITH CHECK (public.is_leaderboard_manager(leaderboard_id));

ALTER POLICY "Event creator can remove rounds" ON public.leaderboard_rounds
  USING (public.is_leaderboard_manager(leaderboard_id));

ALTER POLICY "Round organizer or event creator can add rounds" ON public.leaderboard_rounds
  WITH CHECK ((added_by = public.get_my_profile_id() AND (public.is_round_organizer(round_id) OR public.is_leaderboard_manager(leaderboard_id))));

ALTER POLICY "Event creator can delete leaderboard scores" ON public.leaderboard_scores
  USING (public.is_leaderboard_manager(leaderboard_id));

ALTER POLICY "Event creator can manage leaderboard scores" ON public.leaderboard_scores
  WITH CHECK (public.is_leaderboard_manager(leaderboard_id));

ALTER POLICY "Event creator can update leaderboard scores" ON public.leaderboard_scores
  USING (public.is_leaderboard_manager(leaderboard_id));

ALTER POLICY "Creator can delete team prizes" ON public.leaderboard_team_prizes
  USING (public.is_leaderboard_manager(leaderboard_id));

ALTER POLICY "Creator can insert team prizes" ON public.leaderboard_team_prizes
  WITH CHECK (public.is_leaderboard_manager(leaderboard_id));

ALTER POLICY "Members can view team prizes" ON public.leaderboard_team_prizes
  USING ((public.is_leaderboard_manager(leaderboard_id) OR public.is_linked_round_organizer(leaderboard_id)) OR ((status = ANY (ARRAY['live'::text, 'final'::text])) AND public.can_view_leaderboard(leaderboard_id)));

ALTER POLICY "Creator can update team prizes" ON public.leaderboard_team_prizes
  USING (public.is_leaderboard_manager(leaderboard_id))
  WITH CHECK (public.is_leaderboard_manager(leaderboard_id));



CREATE OR REPLACE FUNCTION public.can_view_leaderboard(_leaderboard_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT
    EXISTS (
      SELECT 1 FROM public.leaderboard_events le
      WHERE le.id = _leaderboard_id
        AND le.created_by = public.get_my_profile_id()
    )
    OR EXISTS (
      SELECT 1 FROM public.leaderboard_participants lp
      WHERE lp.leaderboard_id = _leaderboard_id
        AND lp.profile_id = public.get_my_profile_id()
    )
    OR public.is_linked_round_organizer(_leaderboard_id)
    OR public.is_leaderboard_admin(_leaderboard_id);
$function$;

CREATE OR REPLACE FUNCTION public.close_leaderboard(p_leaderboard_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_profile_id uuid;
BEGIN
  v_profile_id := public.get_my_profile_id();
  IF v_profile_id IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  UPDATE public.leaderboard_events
    SET status = 'completed', updated_at = now()
    WHERE id = p_leaderboard_id
      AND (created_by = v_profile_id OR public.is_leaderboard_admin(id));
  IF NOT FOUND THEN RAISE EXCEPTION 'Not found or not authorized'; END IF;

  INSERT INTO public.leaderboard_audit_log (
    leaderboard_id,
    actor_profile_id,
    action,
    details
  )
  VALUES (
    p_leaderboard_id,
    v_profile_id,
    'league_closed',
    '{}'::jsonb
  );

  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.reopen_leaderboard(p_leaderboard_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_profile_id uuid;
BEGIN
  v_profile_id := public.get_my_profile_id();
  IF v_profile_id IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  UPDATE public.leaderboard_events
    SET status = 'active', updated_at = now()
    WHERE id = p_leaderboard_id
      AND (created_by = v_profile_id OR public.is_leaderboard_admin(id));
  IF NOT FOUND THEN RAISE EXCEPTION 'Not found or not authorized'; END IF;

  INSERT INTO public.leaderboard_audit_log (
    leaderboard_id,
    actor_profile_id,
    action,
    details
  )
  VALUES (
    p_leaderboard_id,
    v_profile_id,
    'league_reopened',
    '{}'::jsonb
  );

  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_multi_day_day_rounds(p_leaderboard_id uuid)
 RETURNS TABLE(round_id uuid, round_date date, course_id uuid, course_name text, round_status text, is_mine boolean, group_count integer, player_count integer, has_scores boolean, has_any_capture boolean, groups jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_me uuid;
  v_is_creator boolean;
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_view_leaderboard(p_leaderboard_id) THEN
    RETURN;
  END IF;
  v_me := public.get_my_profile_id();
  SELECT (le.created_by = v_me OR public.is_leaderboard_admin(le.id)) INTO v_is_creator
  FROM public.leaderboard_events le WHERE le.id = p_leaderboard_id;

  RETURN QUERY
  SELECT
    r.id,
    r.date,
    r.course_id,
    COALESCE(gc.name, 'Campo'),
    r.status::text,
    (r.organizer_id = v_me),
    (SELECT count(*)::int FROM public.round_groups rg
       WHERE rg.round_id = r.id
         AND EXISTS (SELECT 1 FROM public.round_players rp
                     WHERE rp.group_id = rg.id AND rp.is_cross_only = false)),
    (SELECT count(*)::int FROM public.round_players rp
       WHERE rp.round_id = r.id AND rp.is_cross_only = false),
    EXISTS (SELECT 1 FROM public.round_players rp
            JOIN public.hole_scores hs ON hs.round_player_id = rp.id
            WHERE rp.round_id = r.id AND rp.is_cross_only = false
              AND hs.confirmed = true AND hs.strokes > 0),
    EXISTS (SELECT 1 FROM public.round_players rp
            JOIN public.hole_scores hs ON hs.round_player_id = rp.id
            WHERE rp.round_id = r.id),
    CASE WHEN COALESCE(v_is_creator, false) THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'group_number', rg.group_number,
               'players', COALESCE((
                 SELECT jsonb_agg(jsonb_build_object(
                          'round_player_id', rp.id,
                          'profile_id', rp.profile_id,
                          'guest_name', rp.guest_name,
                          'tee_color', rp.tee_color)
                        ORDER BY rp.joined_at, rp.id)
                 FROM public.round_players rp
                 WHERE rp.group_id = rg.id AND rp.is_cross_only = false), '[]'::jsonb))
             ORDER BY rg.group_number)
      FROM public.round_groups rg WHERE rg.round_id = r.id), '[]'::jsonb)
    ELSE NULL END
  FROM public.leaderboard_rounds lr
  JOIN public.rounds r ON r.id = lr.round_id
  LEFT JOIN public.golf_courses gc ON gc.id = r.course_id
  WHERE lr.leaderboard_id = p_leaderboard_id
  ORDER BY r.date, lr.added_at;
END;
$function$;

CREATE OR REPLACE FUNCTION public.reset_multi_day_round_groups(p_leaderboard_id uuid, p_round_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_me uuid;
  v_created_by uuid;
  v_type text;
  v_organizer uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'NOT_AUTHENTICATED' USING ERRCODE = '42501';
  END IF;
  v_me := public.get_my_profile_id();

  SELECT le.created_by, le.competition_type INTO v_created_by, v_type
  FROM public.leaderboard_events le WHERE le.id = p_leaderboard_id;
  IF v_created_by IS NULL OR NOT public.is_leaderboard_manager(p_leaderboard_id) THEN
    RAISE EXCEPTION 'DAY_ROUND_CREATOR_ONLY' USING ERRCODE = '42501';
  END IF;
  IF v_type IS DISTINCT FROM 'multi_day' THEN
    RAISE EXCEPTION 'DAY_ROUND_NOT_MULTI_DAY' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.leaderboard_rounds lr
                 WHERE lr.leaderboard_id = p_leaderboard_id AND lr.round_id = p_round_id) THEN
    RAISE EXCEPTION 'DAY_ROUND_NOT_LINKED' USING ERRCODE = 'P0001';
  END IF;

  SELECT r.organizer_id INTO v_organizer FROM public.rounds r WHERE r.id = p_round_id FOR UPDATE;
  IF v_organizer IS NULL OR v_organizer <> v_me THEN
    RAISE EXCEPTION 'DAY_ROUND_OTHER_ORGANIZER' USING ERRCODE = '42501';
  END IF;

  IF EXISTS (SELECT 1 FROM public.round_players rp
             JOIN public.hole_scores hs ON hs.round_player_id = rp.id
             WHERE rp.round_id = p_round_id) THEN
    RAISE EXCEPTION 'DAY_ROUND_HAS_SCORES' USING ERRCODE = 'P0001';
  END IF;

  DELETE FROM public.round_players WHERE round_id = p_round_id;
  DELETE FROM public.round_groups  WHERE round_id = p_round_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.trg_guard_leaderboard_guest_identity()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    IF v_type = 'multi_day' AND NOT public.is_leaderboard_manager(OLD.leaderboard_id) THEN
      RAISE EXCEPTION 'GUEST_HCP_CREATOR_ONLY' USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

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
  IF NOT FOUND OR NOT public.is_leaderboard_manager(p_leaderboard_id) THEN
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
