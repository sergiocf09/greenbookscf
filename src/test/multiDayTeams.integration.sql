-- Integration checks for migration 0047 (multi-day teams). Run with the SQL write tool.
-- The block creates its own fixtures, exercises set_leaderboard_teams and the guards as a
-- signed-in creator / non-creator, and ALWAYS ends with an exception so every row it wrote
-- is rolled back. Expected final message (one line):
--   ROLLBACK_OK creator=4 | too_large=TEAM_TOO_LARGE | dup_participant=PARTICIPANT_DUPLICATED
--   | dup_name=TEAM_NAME_DUPLICATED | foreign_participant=PARTICIPANT_NOT_IN_LEADERBOARD
--   | direct_update=TEAMS_RPC_REQUIRED | swap_names=ok | disabled=TEAMS_NOT_ENABLED
--   | locked=TEAMS_LOCKED_HAS_SCORES | forced=ok | config_locked=TEAM_CONFIG_LOCKED_HAS_SCORES
--   | resize_resets=0 | non_creator=TEAMS_CREATOR_ONLY
DO $$
DECLARE
  v_creator uuid; v_creator_uid uuid; v_other_uid uuid;
  v_lb uuid := gen_random_uuid(); v_lb2 uuid := gen_random_uuid();
  t1 uuid := gen_random_uuid(); t2 uuid := gen_random_uuid();
  p1 uuid := gen_random_uuid(); p2 uuid := gen_random_uuid(); p3 uuid := gen_random_uuid(); p4 uuid := gen_random_uuid();
  px uuid := gen_random_uuid();
  v_round uuid; v_group uuid; v_rp uuid; v_course uuid;
  v_teams jsonb; v_ok jsonb; res text := '';
BEGIN
  SELECT id, user_id INTO v_creator, v_creator_uid FROM public.profiles
    WHERE user_id IS NOT NULL AND NOT is_ghost ORDER BY created_at, id LIMIT 1;
  SELECT user_id INTO v_other_uid FROM public.profiles
    WHERE user_id IS NOT NULL AND NOT is_ghost AND id <> v_creator ORDER BY created_at, id LIMIT 1;
  SELECT id INTO v_course FROM public.golf_courses ORDER BY created_at LIMIT 1;

  INSERT INTO public.leaderboard_events (id, name, type, status, start_date, end_date, scoring_modes, rules_json, code, created_by, competition_type)
  VALUES
    (v_lb, 'ITEST teams', 'single_day', 'active', '2026-01-05', '2026-01-06', '["gross","net"]',
     '{"aggregation":"sum","days":[{"date":"2026-01-05","day_number":1},{"date":"2026-01-06","day_number":2}],"team_config":{"enabled":true,"team_size":2}}',
     substr(md5(v_lb::text), 1, 6), v_creator, 'multi_day'),
    (v_lb2, 'ITEST no teams', 'single_day', 'active', '2026-01-05', '2026-01-06', '["gross","net"]',
     '{"aggregation":"sum","days":[{"date":"2026-01-05","day_number":1},{"date":"2026-01-06","day_number":2}]}',
     substr(md5(v_lb2::text), 1, 6), v_creator, 'multi_day');
  INSERT INTO public.leaderboard_participants (id, leaderboard_id, guest_name, guest_initials, guest_color, handicap_for_leaderboard, match_handicap, is_active)
  VALUES (p1, v_lb, 'ITest Uno', 'I1', '#111111', 5, 5, true), (p2, v_lb, 'ITest Dos', 'I2', '#111111', 10, 10, true),
         (p3, v_lb, 'ITest Tres', 'I3', '#111111', 15, 15, true), (p4, v_lb, 'ITest Cuatro', 'I4', '#111111', 20, 20, true),
         (px, v_lb2, 'ITest Ajeno', 'IA', '#111111', 20, 20, true);

  v_teams := jsonb_build_array(jsonb_build_object('id', t1, 'name', 'Equipo 1', 'color', '#2563EB'),
                               jsonb_build_object('id', t2, 'name', 'Equipo 2', 'color', '#DC2626'));
  v_ok := jsonb_build_array(jsonb_build_object('participant_id', p1, 'team_id', t1), jsonb_build_object('participant_id', p2, 'team_id', t1),
                            jsonb_build_object('participant_id', p3, 'team_id', t2), jsonb_build_object('participant_id', p4, 'team_id', t2));

  -- signed in as the creator
  PERFORM set_config('request.jwt.claim.sub', v_creator_uid::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_creator_uid, 'role', 'authenticated')::text, true);

  PERFORM public.set_leaderboard_teams(v_lb, v_teams, v_ok);
  res := 'creator=' || (SELECT count(*) FROM public.leaderboard_participants WHERE leaderboard_id = v_lb AND cup_team_id IS NOT NULL);

  BEGIN
    PERFORM public.set_leaderboard_teams(v_lb, v_teams, (v_ok - 2) || jsonb_build_array(jsonb_build_object('participant_id', p3, 'team_id', t1)));
    res := res || ' | too_large=NOT_REJECTED';
  EXCEPTION WHEN OTHERS THEN res := res || ' | too_large=' || SQLERRM; END;

  BEGIN
    PERFORM public.set_leaderboard_teams(v_lb, v_teams, v_ok || jsonb_build_array(jsonb_build_object('participant_id', p1, 'team_id', t2)));
    res := res || ' | dup_participant=NOT_REJECTED';
  EXCEPTION WHEN OTHERS THEN res := res || ' | dup_participant=' || SQLERRM; END;

  BEGIN
    PERFORM public.set_leaderboard_teams(v_lb, jsonb_build_array(
      jsonb_build_object('id', t1, 'name', 'Águilas', 'color', '#2563EB'),
      jsonb_build_object('id', t2, 'name', ' aguilas ', 'color', '#DC2626')), v_ok);
    res := res || ' | dup_name=NOT_REJECTED';
  EXCEPTION WHEN OTHERS THEN res := res || ' | dup_name=' || SQLERRM; END;

  BEGIN
    PERFORM public.set_leaderboard_teams(v_lb, v_teams, jsonb_build_array(jsonb_build_object('participant_id', px, 'team_id', t1)));
    res := res || ' | foreign_participant=NOT_REJECTED';
  EXCEPTION WHEN OTHERS THEN res := res || ' | foreign_participant=' || SQLERRM; END;

  BEGIN
    UPDATE public.leaderboard_participants SET cup_team_id = t2 WHERE id = p1;
    res := res || ' | direct_update=NOT_REJECTED';
  EXCEPTION WHEN OTHERS THEN res := res || ' | direct_update=' || SQLERRM; END;

  PERFORM public.set_leaderboard_teams(v_lb, jsonb_build_array(
    jsonb_build_object('id', t1, 'name', 'Equipo 2', 'color', '#2563EB'),
    jsonb_build_object('id', t2, 'name', 'Equipo 1', 'color', '#DC2626')), v_ok);
  res := res || ' | swap_names=' || CASE WHEN (SELECT name FROM public.cup_teams WHERE id = t1) = 'Equipo 2' THEN 'ok' ELSE 'WRONG' END;

  BEGIN
    PERFORM public.set_leaderboard_teams(v_lb2, v_teams, '[]'::jsonb);
    res := res || ' | disabled=NOT_REJECTED';
  EXCEPTION WHEN OTHERS THEN res := res || ' | disabled=' || SQLERRM; END;

  -- a linked round with one confirmed score
  INSERT INTO public.rounds (organizer_id, course_id, tee_color, date, status) VALUES (v_creator, v_course, 'white', '2026-01-05', 'in_progress') RETURNING id INTO v_round;
  INSERT INTO public.round_groups (round_id, group_number) VALUES (v_round, 1) RETURNING id INTO v_group;
  INSERT INTO public.round_players (round_id, group_id, profile_id, handicap_for_round, is_organizer) VALUES (v_round, v_group, v_creator, 10, true) RETURNING id INTO v_rp;
  INSERT INTO public.hole_scores (round_player_id, hole_number, strokes, confirmed) VALUES (v_rp, 1, 4, true);
  INSERT INTO public.leaderboard_rounds (leaderboard_id, round_id, added_by) VALUES (v_lb, v_round, v_creator);

  BEGIN
    PERFORM public.set_leaderboard_teams(v_lb, v_teams, v_ok);
    res := res || ' | locked=NOT_REJECTED';
  EXCEPTION WHEN OTHERS THEN res := res || ' | locked=' || SQLERRM; END;

  PERFORM public.set_leaderboard_teams(v_lb, v_teams, v_ok, true);
  res := res || ' | forced=ok';

  BEGIN
    UPDATE public.leaderboard_events SET rules_json = jsonb_set(rules_json, '{team_config,team_size}', '3') WHERE id = v_lb;
    res := res || ' | config_locked=NOT_REJECTED';
  EXCEPTION WHEN OTHERS THEN res := res || ' | config_locked=' || SQLERRM; END;

  -- without scores, changing the size restarts the teams
  DELETE FROM public.leaderboard_rounds WHERE leaderboard_id = v_lb;
  UPDATE public.leaderboard_events SET rules_json = jsonb_set(rules_json, '{team_config,team_size}', '3') WHERE id = v_lb;
  res := res || ' | resize_resets=' || ((SELECT count(*) FROM public.cup_teams WHERE leaderboard_id = v_lb)
    + (SELECT count(*) FROM public.leaderboard_participants WHERE leaderboard_id = v_lb AND cup_team_id IS NOT NULL));

  -- signed in as someone else
  PERFORM set_config('request.jwt.claim.sub', v_other_uid::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_other_uid, 'role', 'authenticated')::text, true);
  BEGIN
    PERFORM public.set_leaderboard_teams(v_lb, '[]'::jsonb, '[]'::jsonb);
    res := res || ' | non_creator=NOT_REJECTED';
  EXCEPTION WHEN OTHERS THEN res := res || ' | non_creator=' || SQLERRM; END;

  RAISE EXCEPTION 'ROLLBACK_OK %', res;
END $$;
