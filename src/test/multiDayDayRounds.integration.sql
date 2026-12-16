-- Integration checks for migration 0048 (multi-day day rounds). Run with the SQL write tool.
-- The block creates its own fixtures, exercises get_multi_day_day_rounds, the score-safe
-- reset_multi_day_round_groups and the abandoned-setup cleanup as a signed-in creator /
-- non-creator, and ALWAYS ends with an exception so every row it wrote is rolled back.
-- Expected final message (one line):
--   ROLLBACK_OK creator_groups=1/2 | reset_ok=0 | locked=DAY_ROUND_HAS_SCORES players_kept=1
--   | other_organizer=DAY_ROUND_OTHER_ORGANIZER | not_linked=DAY_ROUND_NOT_LINKED
--   | cleanup_keeps_linked=t cleanup_removes_unlinked=t | member_groups_hidden=t member_count=1
--   | non_creator=DAY_ROUND_CREATOR_ONLY
DO $$
DECLARE
  v_creator uuid; v_creator_uid uuid; v_other uuid; v_other_uid uuid;
  v_lb uuid := gen_random_uuid();
  p1 uuid := gen_random_uuid(); p2 uuid := gen_random_uuid();
  v_round uuid := gen_random_uuid(); v_round_other uuid := gen_random_uuid();
  v_round_free uuid := gen_random_uuid(); v_round_ahead uuid := gen_random_uuid();
  v_group uuid := gen_random_uuid(); v_rp uuid := gen_random_uuid();
  v_course uuid; v_n int; v_g int; v_hidden boolean; res text := '';
BEGIN
  SELECT id, user_id INTO v_creator, v_creator_uid FROM public.profiles
    WHERE user_id IS NOT NULL AND NOT is_ghost ORDER BY created_at, id LIMIT 1;
  SELECT id, user_id INTO v_other, v_other_uid FROM public.profiles
    WHERE user_id IS NOT NULL AND NOT is_ghost AND id <> v_creator ORDER BY created_at, id LIMIT 1;
  SELECT id INTO v_course FROM public.golf_courses ORDER BY created_at LIMIT 1;

  INSERT INTO public.leaderboard_events (id, name, type, status, start_date, end_date, scoring_modes, rules_json, code, created_by, competition_type)
  VALUES (v_lb, 'ITEST day rounds', 'single_day', 'active', '2031-01-05', '2031-01-06', '["gross","net"]',
     '{"aggregation":"sum","days":[{"date":"2031-01-05","day_number":1},{"date":"2031-01-06","day_number":2}]}',
     substr(md5(v_lb::text), 1, 6), v_creator, 'multi_day');
  INSERT INTO public.leaderboard_participants (id, leaderboard_id, guest_name, guest_initials, guest_color, handicap_for_leaderboard, match_handicap, is_active)
  VALUES (p1, v_lb, 'ITest Uno', 'I1', '#111111', 5, 5, true), (p2, v_lb, 'ITest Dos', 'I2', '#111111', 10, 10, true);

  INSERT INTO public.rounds (id, course_id, organizer_id, tee_color, date, status, bet_config) VALUES
    (v_round, v_course, v_creator, 'white', '2031-01-05', 'setup', '{}'),
    (v_round_other, v_course, v_other, 'white', '2031-01-06', 'setup', '{}'),
    (v_round_free, v_course, v_creator, 'white', '2031-01-06', 'setup', '{}'),
    (v_round_ahead, v_course, v_creator, 'white', CURRENT_DATE + 5, 'setup', '{}');
  INSERT INTO public.round_groups (id, round_id, group_number) VALUES (v_group, v_round, 1);
  INSERT INTO public.round_players (round_id, group_id, profile_id, handicap_for_round, is_organizer, guest_name, guest_initials)
  VALUES (v_round, v_group, NULL, 5, false, 'ITest Uno', 'I1'), (v_round, v_group, NULL, 10, false, 'ITest Dos', 'I2');
  INSERT INTO public.leaderboard_rounds (leaderboard_id, round_id, added_by)
  VALUES (v_lb, v_round, v_creator), (v_lb, v_round_other, v_creator), (v_lb, v_round_ahead, v_creator);

  -- as the creator
  PERFORM set_config('request.jwt.claim.sub', v_creator_uid::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_creator_uid, 'role', 'authenticated')::text, true);

  SELECT d.group_count, jsonb_array_length(d.groups->0->'players') INTO v_g, v_n
    FROM public.get_multi_day_day_rounds(v_lb) d WHERE d.round_id = v_round;
  res := 'creator_groups=' || v_g || '/' || v_n;

  PERFORM public.reset_multi_day_round_groups(v_lb, v_round);
  SELECT count(*) INTO v_n FROM public.round_players WHERE round_id = v_round;
  res := res || ' | reset_ok=' || v_n;

  INSERT INTO public.round_groups (id, round_id, group_number) VALUES (v_group, v_round, 1);
  INSERT INTO public.round_players (id, round_id, group_id, profile_id, handicap_for_round, is_organizer, guest_name, guest_initials)
  VALUES (v_rp, v_round, v_group, NULL, 5, false, 'ITest Uno', 'I1');
  -- an unconfirmed capture is enough to lock the rebuild
  INSERT INTO public.hole_scores (round_player_id, hole_number, strokes, confirmed) VALUES (v_rp, 1, 4, false);
  BEGIN
    PERFORM public.reset_multi_day_round_groups(v_lb, v_round);
    res := res || ' | locked=NOT_REJECTED';
  EXCEPTION WHEN OTHERS THEN res := res || ' | locked=' || SQLERRM; END;
  SELECT count(*) INTO v_n FROM public.round_players WHERE round_id = v_round;
  res := res || ' players_kept=' || v_n;

  BEGIN
    PERFORM public.reset_multi_day_round_groups(v_lb, v_round_other);
    res := res || ' | other_organizer=NOT_REJECTED';
  EXCEPTION WHEN OTHERS THEN res := res || ' | other_organizer=' || SQLERRM; END;
  BEGIN
    PERFORM public.reset_multi_day_round_groups(v_lb, v_round_free);
    res := res || ' | not_linked=NOT_REJECTED';
  EXCEPTION WHEN OTHERS THEN res := res || ' | not_linked=' || SQLERRM; END;

  -- abandoned-setup cleanup: a round built ahead for the tournament survives, an unlinked one does not
  BEGIN
    SET LOCAL session_replication_role = replica;
    UPDATE public.rounds SET updated_at = now() - interval '5 days' WHERE id IN (v_round_ahead, v_round_free);
    SET LOCAL session_replication_role = origin;
    PERFORM public.cleanup_abandoned_setup_rounds();
    res := res || ' | cleanup_keeps_linked=' || EXISTS (SELECT 1 FROM public.rounds WHERE id = v_round_ahead)
               || ' cleanup_removes_unlinked=' || NOT EXISTS (SELECT 1 FROM public.rounds WHERE id = v_round_free);
  EXCEPTION WHEN OTHERS THEN res := res || ' | cleanup=SKIPPED ' || SQLERRM; END;

  -- as a member that is not the creator
  INSERT INTO public.leaderboard_participants (leaderboard_id, profile_id, handicap_for_leaderboard, match_handicap, is_active)
  VALUES (v_lb, v_other, 12, 12, true);
  PERFORM set_config('request.jwt.claim.sub', v_other_uid::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_other_uid, 'role', 'authenticated')::text, true);
  SELECT d.groups IS NULL, d.group_count INTO v_hidden, v_g
    FROM public.get_multi_day_day_rounds(v_lb) d WHERE d.round_id = v_round;
  res := res || ' | member_groups_hidden=' || v_hidden || ' member_count=' || v_g;
  BEGIN
    PERFORM public.reset_multi_day_round_groups(v_lb, v_round);
    res := res || ' | non_creator=NOT_REJECTED';
  EXCEPTION WHEN OTHERS THEN res := res || ' | non_creator=' || SQLERRM; END;

  RAISE EXCEPTION 'ROLLBACK_OK %', res;
END $$;
