-- A round organizer who does not play in the round (tournament rounds built for
-- others) can open it, capture scores, edit bets and close it like a playing organizer.

CREATE POLICY "Organizers can view their round players profiles" ON public.profiles
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.round_players rp
                 WHERE rp.profile_id = profiles.id AND public.is_round_organizer(rp.round_id)));

CREATE POLICY "Organizers can view hole markers" ON public.hole_markers
  FOR SELECT TO authenticated
  USING (hole_score_id IN (SELECT hs.id FROM public.hole_scores hs
                           JOIN public.round_players rp ON rp.id = hs.round_player_id
                           WHERE public.is_round_organizer(rp.round_id)));

-- Same definitions as before; only the entry guard also admits the round organizer.
CREATE OR REPLACE FUNCTION public.get_cancelled_cross_bets_for_round(p_round_id uuid)
 RETURNS TABLE(invitation_id uuid, initiator_profile_id uuid, initiator_name text, target_profile_id uuid, target_name text, cancelled_by_profile_id uuid, cancelled_by_name text, was_accepted boolean, cancelled_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_date date;
BEGIN
  IF NOT (public.is_round_participant(p_round_id) OR public.is_round_organizer(p_round_id)) THEN RAISE EXCEPTION 'not_authorized'; END IF;
  SELECT r.date INTO v_date FROM rounds r WHERE r.id = p_round_id;
  RETURN QUERY
  SELECT i.id, i.initiator_profile_id, pi.display_name, i.target_profile_id, pt.display_name,
    i.cancelled_by_profile_id, pc.display_name, i.was_accepted, i.responded_at
  FROM cross_bet_invitations i
  JOIN profiles pi ON pi.id = i.initiator_profile_id
  JOIN profiles pt ON pt.id = i.target_profile_id
  LEFT JOIN profiles pc ON pc.id = i.cancelled_by_profile_id
  JOIN rounds orr ON orr.id = i.round_id
  WHERE i.status = 'cancelled'
    AND (i.round_id = p_round_id
      OR (orr.date = v_date AND EXISTS (SELECT 1 FROM round_players rp WHERE rp.round_id = p_round_id
            AND rp.profile_id = i.target_profile_id AND NOT rp.is_cross_only)))
  ORDER BY i.responded_at;
END $function$
;
CREATE OR REPLACE FUNCTION public.get_cross_bet_scores(p_round_id uuid)
 RETURNS TABLE(cross_bet_id uuid, profile_id uuid, hole_number integer, strokes integer, net_score integer, putts integer, oyes_proximity integer, oyes_proximity_sangron integer, markers jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT (public.is_round_participant(p_round_id) OR public.is_round_organizer(p_round_id)) THEN RAISE EXCEPTION 'not_authorized'; END IF;
  RETURN QUERY
  WITH cbs AS (
    SELECT g.cross_bet_id AS id, g.origin_round_id AS oround, g.initiator_profile_id AS ipid, g.target_profile_id AS tpid, r.date AS odate
    FROM public.get_cross_bets_for_round(p_round_id) g JOIN rounds r ON r.id = g.origin_round_id
  ),
  src AS (
    SELECT c.id AS cb_id, c.ipid AS pid,
      (SELECT rp.id FROM round_players rp WHERE rp.round_id = c.oround AND rp.profile_id = c.ipid AND NOT rp.is_cross_only LIMIT 1) AS rp_id
    FROM cbs c
    UNION ALL
    SELECT c.id, c.tpid,
      (SELECT rp.id FROM round_players rp JOIN rounds r ON r.id = rp.round_id
        WHERE rp.profile_id = c.tpid AND NOT rp.is_cross_only AND r.date = c.odate AND r.id <> c.oround
        ORDER BY r.created_at DESC LIMIT 1)
    FROM cbs c
  )
  SELECT s.cb_id, s.pid, hs.hole_number, hs.strokes, hs.net_score, hs.putts, hs.oyes_proximity, hs.oyes_proximity_sangron,
    COALESCE((SELECT jsonb_agg(jsonb_build_object('t', hm.marker_type::text, 'n', hm.marker_count)) FROM hole_markers hm WHERE hm.hole_score_id = hs.id), '[]'::jsonb)
  FROM src s JOIN hole_scores hs ON hs.round_player_id = s.rp_id
  WHERE hs.confirmed = true AND hs.strokes IS NOT NULL AND hs.strokes > 0;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.get_cross_bets_for_round(p_round_id uuid)
 RETURNS TABLE(cross_bet_id uuid, initiator_profile_id uuid, initiator_name text, initiator_initials text, initiator_color text, target_profile_id uuid, target_name text, target_initials text, target_color text, target_round_player_id uuid, bet_config jsonb, origin_round_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_date date;
BEGIN
  IF NOT (public.is_round_participant(p_round_id) OR public.is_round_organizer(p_round_id)) THEN RAISE EXCEPTION 'not_authorized'; END IF;
  SELECT r.date INTO v_date FROM rounds r WHERE r.id = p_round_id;
  RETURN QUERY
  SELECT cb.id, cb.initiator_profile_id, pi.display_name, pi.initials, pi.avatar_color,
    cb.target_profile_id, pt.display_name, pt.initials, pt.avatar_color,
    cb.target_round_player_id, cb.bet_config, cb.round_id
  FROM round_cross_bets cb
  JOIN profiles pi ON pi.id = cb.initiator_profile_id
  JOIN profiles pt ON pt.id = cb.target_profile_id
  JOIN rounds orr ON orr.id = cb.round_id
  WHERE cb.round_id = p_round_id
     OR (cb.round_id <> p_round_id AND orr.date = v_date
         AND EXISTS (SELECT 1 FROM round_players rp WHERE rp.round_id = p_round_id
                     AND rp.profile_id = cb.target_profile_id AND NOT rp.is_cross_only))
  ORDER BY cb.created_at;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.merge_round_bet_config(p_round_id uuid, p_base_config jsonb, p_bet_config jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_config jsonb;
  v_merged jsonb;
  v_updated_at timestamptz;
  v_own_groups text[];
  v_key text;
  v_new_gbo jsonb;
  v_old_gbo jsonb;
  v_is_admin boolean;
  v_scoped boolean := false;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT (public.is_round_participant(p_round_id) OR public.is_round_organizer(p_round_id)) THEN RAISE EXCEPTION 'Only round participants can update bet config'; END IF;

  SELECT COALESCE(bet_config,'{}'::jsonb), updated_at INTO v_config, v_updated_at
  FROM public.rounds WHERE id = p_round_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Round not found'; END IF;

  v_merged := public.merge_bet_config_changes(COALESCE(p_base_config,'{}'::jsonb), p_bet_config, v_config);
  v_is_admin := public.is_round_admin(p_round_id);

  IF NOT v_is_admin THEN
    -- Non-admin: a no-op save is acknowledged without writing.
    IF v_merged IS NOT DISTINCT FROM v_config THEN
      RETURN jsonb_build_object('bet_config', v_config, 'updated_at', v_updated_at);
    END IF;

    -- Everything outside per-group overrides is reserved to organizer/co-admins.
    IF (v_merged - 'groupBetOverrides') IS DISTINCT FROM (v_config - 'groupBetOverrides') THEN
      RAISE EXCEPTION 'ROUND_ADMIN_REQUIRED' USING ERRCODE = '42501';
    END IF;
    v_scoped := true;
  ELSIF NOT EXISTS (
    SELECT 1 FROM public.rounds r
    WHERE r.id = p_round_id AND r.organizer_id = public.get_my_profile_id()
  ) AND NOT EXISTS (
    SELECT 1 FROM public.round_players rp
    JOIN public.round_groups rg ON rg.id = rp.group_id
    WHERE rp.round_id = p_round_id
      AND rp.profile_id = public.get_my_profile_id()
      AND rp.is_admin = true
      AND rg.group_number = 1
  ) THEN
    -- Co-admin of a secondary group: other groups' overrides are off-limits.
    v_scoped := true;
  END IF;

  IF v_scoped THEN
    -- Players of secondary groups (G2+) may edit only their own group's overrides.
    SELECT array_agg(rp.group_id::text) INTO v_own_groups
    FROM public.round_players rp
    JOIN public.round_groups rg ON rg.id = rp.group_id
    WHERE rp.round_id = p_round_id
      AND rp.profile_id = public.get_my_profile_id()
      AND rg.group_number > 1;

    v_new_gbo := CASE WHEN jsonb_typeof(v_merged->'groupBetOverrides') = 'object' THEN v_merged->'groupBetOverrides' ELSE '{}'::jsonb END;
    v_old_gbo := CASE WHEN jsonb_typeof(v_config->'groupBetOverrides') = 'object' THEN v_config->'groupBetOverrides' ELSE '{}'::jsonb END;

    FOR v_key IN SELECT jsonb_object_keys(v_new_gbo || v_old_gbo) LOOP
      IF (v_new_gbo->v_key) IS DISTINCT FROM (v_old_gbo->v_key)
         AND NOT (v_key = ANY (COALESCE(v_own_groups, '{}'::text[]))) THEN
        RAISE EXCEPTION 'ROUND_ADMIN_REQUIRED' USING ERRCODE = '42501';
      END IF;
    END LOOP;
  END IF;

  UPDATE public.rounds SET bet_config = v_merged, updated_at = clock_timestamp()
  WHERE id = p_round_id RETURNING updated_at INTO v_updated_at;
  RETURN jsonb_build_object('bet_config', v_merged, 'updated_at', v_updated_at);
END;
$function$
;
