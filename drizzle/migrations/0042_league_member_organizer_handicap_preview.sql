CREATE OR REPLACE FUNCTION public.get_league_round_handicaps(p_leaderboard_id uuid,p_round_id uuid)
RETURNS TABLE(round_player_id uuid,profile_id uuid,display_name text,round_handicap numeric,fixed_handicap numeric,effective_handicap integer,handicap_mode text,is_member boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_event public.leaderboard_events; v_me uuid; v_own_round boolean;
BEGIN
  v_me := public.get_my_profile_id();
  SELECT * INTO v_event FROM public.leaderboard_events WHERE id=p_leaderboard_id;
  IF v_me IS NULL OR v_event.competition_type IS DISTINCT FROM 'league' THEN RAISE EXCEPTION 'not allowed'; END IF;
  -- Non-creators may preview only their own organized rounds, while active members.
  -- Candidate discovery and foreign-round previews remain creator-only.
  IF v_event.created_by IS DISTINCT FROM v_me AND NOT (
    EXISTS (SELECT 1 FROM public.leaderboard_participants lp WHERE lp.leaderboard_id=p_leaderboard_id AND lp.profile_id=v_me AND lp.is_active)
    AND EXISTS (SELECT 1 FROM public.rounds r WHERE r.id=p_round_id AND r.organizer_id=v_me)
  ) THEN RAISE EXCEPTION 'not allowed'; END IF;
  SELECT r.organizer_id=v_me OR EXISTS(SELECT 1 FROM public.round_players rp WHERE rp.round_id=r.id AND rp.profile_id=v_me AND NOT rp.is_cross_only) INTO v_own_round FROM public.rounds r WHERE r.id=p_round_id;
  IF NOT COALESCE(v_own_round,false) AND NOT EXISTS (
    SELECT 1 FROM public.rounds r JOIN public.round_players rp ON rp.round_id=r.id AND NOT rp.is_cross_only
    JOIN public.leaderboard_participants lp ON lp.leaderboard_id=p_leaderboard_id AND lp.is_active AND lp.profile_id=rp.profile_id
    WHERE r.id=p_round_id AND r.date>=v_event.start_date AND (v_event.end_date IS NULL OR r.date<=v_event.end_date) AND r.status IN ('in_progress','completed')
  ) THEN RAISE EXCEPTION 'not allowed'; END IF;
  RETURN QUERY SELECT rp.id,rp.profile_id,COALESCE(p.display_name,rp.guest_name,'Jugador'),rp.handicap_for_round,lp.handicap_for_leaderboard,
    public._league_effective_handicap(v_event.rules_json,COALESCE(lp.handicap_for_leaderboard,rp.handicap_for_round),rp.handicap_for_round),
    COALESCE(v_event.rules_json->>'handicap_mode','fixed'),lp.id IS NOT NULL
  FROM public.round_players rp LEFT JOIN public.profiles p ON p.id=rp.profile_id
  LEFT JOIN public.leaderboard_participants lp ON lp.leaderboard_id=p_leaderboard_id AND lp.is_active AND ((rp.profile_id IS NOT NULL AND lp.profile_id=rp.profile_id) OR (rp.profile_id IS NULL AND lp.profile_id IS NULL AND lp.guest_name=rp.guest_name))
  WHERE rp.round_id=p_round_id AND NOT rp.is_cross_only AND (COALESCE(v_own_round,false) OR lp.id IS NOT NULL)
  ORDER BY COALESCE(p.display_name,rp.guest_name,'Jugador'),rp.id;
END $$;
REVOKE ALL ON FUNCTION public.get_league_round_handicaps(uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_league_round_handicaps(uuid,uuid) TO authenticated, service_role;