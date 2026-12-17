-- Integration checks for migration 0053 (tournament managers act as round admins).
-- Run with the SQL write tool. Creates its own fixtures and ALWAYS ends with an
-- exception so every row it wrote is rolled back.
-- Expected final message (one line):
--   ROLLBACK_OK auto_on_link=true | plain_before=false | auto_on_admin=true | manager_names_coadmin=true manager_hcp=7.0
--   | outsider=Only tee_color can be updated by non-organizer participants | closed_untouched=false | league_creator=false
DO $$
DECLARE
  v_creator uuid; v_creator_uid uuid; v_admin uuid; v_admin_uid uuid;
  v_late uuid; v_late_uid uuid; v_plain uuid; v_plain_uid uuid;
  v_lb uuid := gen_random_uuid(); v_league uuid := gen_random_uuid();
  v_round uuid := gen_random_uuid(); v_closed uuid := gen_random_uuid(); v_lround uuid := gen_random_uuid();
  g1 uuid := gen_random_uuid(); g2 uuid := gen_random_uuid(); gc uuid := gen_random_uuid(); gl uuid := gen_random_uuid();
  v_course uuid; v_b boolean; v_h numeric; res text := '';
BEGIN
  SELECT id, user_id INTO v_creator, v_creator_uid FROM public.profiles WHERE user_id IS NOT NULL AND NOT is_ghost ORDER BY created_at, id LIMIT 1;
  SELECT id, user_id INTO v_admin, v_admin_uid FROM public.profiles WHERE user_id IS NOT NULL AND NOT is_ghost ORDER BY created_at, id OFFSET 1 LIMIT 1;
  SELECT id, user_id INTO v_late, v_late_uid FROM public.profiles WHERE user_id IS NOT NULL AND NOT is_ghost ORDER BY created_at, id OFFSET 2 LIMIT 1;
  SELECT id, user_id INTO v_plain, v_plain_uid FROM public.profiles WHERE user_id IS NOT NULL AND NOT is_ghost ORDER BY created_at, id OFFSET 3 LIMIT 1;
  SELECT id INTO v_course FROM public.golf_courses ORDER BY created_at LIMIT 1;

  PERFORM set_config('request.jwt.claim.sub', v_creator_uid::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_creator_uid, 'role', 'authenticated')::text, true);

  INSERT INTO public.leaderboard_events (id, name, type, status, start_date, end_date, scoring_modes, rules_json, code, created_by, competition_type)
  VALUES (v_lb, 'ITEST round admins', 'single_day', 'active', '2031-01-05', '2031-01-05', '["gross","net"]',
     '{"aggregation":"sum","days":[{"date":"2031-01-05","day_number":1}]}', substr(md5(v_lb::text), 1, 6), v_creator, 'multi_day');
  INSERT INTO public.leaderboard_participants (leaderboard_id, profile_id, handicap_for_leaderboard, match_handicap, is_active)
  VALUES (v_lb, v_admin, 10, 10, true), (v_lb, v_late, 10, 10, true), (v_lb, v_plain, 10, 10, true);
  INSERT INTO public.leaderboard_admins (leaderboard_id, profile_id, added_by) VALUES (v_lb, v_admin, v_creator);

  -- open round, organizer (creator) does not play; players inserted BEFORE the link
  INSERT INTO public.rounds (id, organizer_id, course_id, tee_color, date, status) VALUES (v_round, v_creator, v_course, 'white', '2031-01-05', 'setup');
  INSERT INTO public.round_groups (id, round_id, group_number) VALUES (g1, v_round, 1), (g2, v_round, 2);
  INSERT INTO public.round_players (round_id, group_id, profile_id, handicap_for_round, is_organizer)
  VALUES (v_round, g1, v_admin, 10, false), (v_round, g2, v_late, 10, false), (v_round, g2, v_plain, 10, false);
  INSERT INTO public.leaderboard_rounds (leaderboard_id, round_id, added_by) VALUES (v_lb, v_round, v_creator);
  SELECT is_admin INTO v_b FROM public.round_players WHERE round_id = v_round AND profile_id = v_admin;
  res := res || 'auto_on_link=' || v_b;
  SELECT is_admin INTO v_b FROM public.round_players WHERE round_id = v_round AND profile_id = v_late;
  res := res || ' | plain_before=' || v_b;

  -- a closed round of the same tournament must stay untouched
  INSERT INTO public.rounds (id, organizer_id, course_id, tee_color, date, status) VALUES (v_closed, v_creator, v_course, 'white', '2031-01-04', 'setup');
  INSERT INTO public.round_groups (id, round_id, group_number) VALUES (gc, v_closed, 1);
  INSERT INTO public.round_players (round_id, group_id, profile_id, handicap_for_round, is_organizer) VALUES (v_closed, gc, v_late, 10, false);
  UPDATE public.rounds SET status = 'completed' WHERE id = v_closed;
  INSERT INTO public.leaderboard_rounds (leaderboard_id, round_id, added_by) VALUES (v_lb, v_closed, v_creator);

  -- naming an administrator later makes them co-admin of the open round only
  INSERT INTO public.leaderboard_admins (leaderboard_id, profile_id, added_by) VALUES (v_lb, v_late, v_creator);
  SELECT is_admin INTO v_b FROM public.round_players WHERE round_id = v_round AND profile_id = v_late;
  res := res || ' | auto_on_admin=' || v_b;

  -- a league whose creator is NOT the round organizer gives no power
  INSERT INTO public.leaderboard_events (id, name, type, status, start_date, scoring_modes, rules_json, code, created_by, competition_type)
  VALUES (v_league, 'ITEST league', 'tournament', 'active', '2031-01-05', '["gross","net"]', '{}', substr(md5(v_league::text), 1, 6), v_admin, 'league');
  INSERT INTO public.rounds (id, organizer_id, course_id, tee_color, date, status) VALUES (v_lround, v_creator, v_course, 'white', '2031-01-05', 'setup');
  INSERT INTO public.round_groups (id, round_id, group_number) VALUES (gl, v_lround, 1);
  INSERT INTO public.leaderboard_rounds (leaderboard_id, round_id, added_by) VALUES (v_league, v_lround, v_creator);

  -- as the tournament administrator (plays in G1, is not the round organizer)
  PERFORM set_config('request.jwt.claim.sub', v_admin_uid::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_admin_uid, 'role', 'authenticated')::text, true);
  UPDATE public.round_players SET is_admin = true, handicap_for_round = 7 WHERE round_id = v_round AND profile_id = v_plain;
  SELECT is_admin, handicap_for_round INTO v_b, v_h FROM public.round_players WHERE round_id = v_round AND profile_id = v_plain;
  res := res || ' | manager_names_coadmin=' || v_b || ' manager_hcp=' || v_h;
  SELECT public.is_round_tournament_manager(v_lround) INTO v_b;

  -- as a plain player
  PERFORM set_config('request.jwt.claim.sub', v_plain_uid::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_plain_uid, 'role', 'authenticated')::text, true);
  BEGIN
    UPDATE public.round_players SET handicap_for_round = 1 WHERE round_id = v_round AND profile_id = v_plain;
    res := res || ' | outsider=NOT_REJECTED';
  EXCEPTION WHEN OTHERS THEN res := res || ' | outsider=' || SQLERRM; END;

  res := res || ' | closed_untouched=' || (SELECT is_admin FROM public.round_players WHERE round_id = v_closed AND profile_id = v_late);
  res := res || ' | league_creator=' || v_b;
  RAISE EXCEPTION 'ROLLBACK_OK %', res;
END $$;
