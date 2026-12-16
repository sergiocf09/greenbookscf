-- Phase 3: per-day rounds and playing groups for multi-day tournaments.

-- 1) Day rounds status. Members get counts; only the tournament creator gets who plays in each group.
CREATE OR REPLACE FUNCTION public.get_multi_day_day_rounds(p_leaderboard_id uuid)
RETURNS TABLE(
  round_id uuid,
  round_date date,
  course_id uuid,
  course_name text,
  round_status text,
  is_mine boolean,
  group_count integer,
  player_count integer,
  has_scores boolean,
  has_any_capture boolean,
  groups jsonb
)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_me uuid;
  v_is_creator boolean;
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_view_leaderboard(p_leaderboard_id) THEN
    RETURN;
  END IF;
  v_me := public.get_my_profile_id();
  SELECT (le.created_by = v_me) INTO v_is_creator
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
$$;

REVOKE ALL ON FUNCTION public.get_multi_day_day_rounds(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_multi_day_day_rounds(uuid) TO authenticated;

-- 2) Score-safe rebuild of a day round's groups: never deletes players once anything was captured.
CREATE OR REPLACE FUNCTION public.reset_multi_day_round_groups(p_leaderboard_id uuid, p_round_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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
  IF v_created_by IS NULL OR v_created_by <> v_me THEN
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
$$;

REVOKE ALL ON FUNCTION public.reset_multi_day_round_groups(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reset_multi_day_round_groups(uuid, uuid) TO authenticated;

-- 3) Rounds built ahead for a multi-day tournament must survive the abandoned-setup cleanup
--    until their own date has passed. Everything else behaves as before.
CREATE OR REPLACE FUNCTION public.cleanup_abandoned_setup_rounds()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count integer := 0;
  v_round record;
BEGIN
  FOR v_round IN
    SELECT r.id,
      EXISTS (
        SELECT 1 FROM public.round_players rp
        JOIN public.hole_scores hs ON hs.round_player_id = rp.id
        WHERE rp.round_id = r.id
      ) AS has_scores
    FROM public.rounds r
    WHERE r.status = 'setup'
      AND r.updated_at < now() - interval '48 hours'
      AND NOT (
        r.date >= CURRENT_DATE - 1
        AND EXISTS (
          SELECT 1 FROM public.leaderboard_rounds lr
          JOIN public.leaderboard_events le ON le.id = lr.leaderboard_id
          WHERE lr.round_id = r.id AND le.competition_type = 'multi_day'
        )
      )
  LOOP
    BEGIN
      IF v_round.has_scores THEN
        -- Never leave a scored round open forever: close it as incomplete
        -- (no snapshot, so no balances or ledger are generated).
        UPDATE public.rounds
        SET status = 'completed',
            is_incomplete = true,
            auto_close_pending = false,
            auto_close_scheduled_at = NULL,
            updated_at = now()
        WHERE id = v_round.id;
      ELSE
        DELETE FROM public.rounds WHERE id = v_round.id;
      END IF;
      v_count := v_count + 1;
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END LOOP;
  RETURN v_count;
END;
$$;