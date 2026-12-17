-- Integration checks for migrations 0049/0050 (team prizes of multi-day tournaments).
-- Run with the SQL write tool. The block creates its own fixtures, switches to the
-- `authenticated` role with the JWT of a creator / member / stranger so RLS applies, and
-- ALWAYS ends with an exception so every row it wrote is rolled back.
-- Expected final message (one line):
--   ROLLBACK_OK creator_insert=ok creator_sees=1 | no_teams=TEAM_PRIZES_REQUIRE_TEAMS
--   | not_multi_day=TEAM_PRIZES_MULTI_DAY_ONLY | member_draft_sees=0 member_update_rows=0
--   member_insert=denied member_delete_rows=0 | stranger_draft_sees=0
--   | member_live_sees=1 stranger_live_sees=0 | member_final_sees=1
--   | creator_delete_rows=1 | individual_rows=0
DO $$
DECLARE
  v_creator uuid; v_creator_uid uuid; v_member uuid; v_member_uid uuid; v_stranger_uid uuid;
  v_lb uuid := gen_random_uuid(); v_lb_plain uuid := gen_random_uuid(); v_cup uuid := gen_random_uuid();
  v_n int; res text := '';
BEGIN
  SELECT id, user_id INTO v_creator, v_creator_uid FROM public.profiles
    WHERE user_id IS NOT NULL AND NOT is_ghost ORDER BY created_at, id LIMIT 1;
  SELECT id, user_id INTO v_member, v_member_uid FROM public.profiles
    WHERE user_id IS NOT NULL AND NOT is_ghost AND id <> v_creator ORDER BY created_at, id LIMIT 1;
  SELECT user_id INTO v_stranger_uid FROM public.profiles
    WHERE user_id IS NOT NULL AND NOT is_ghost AND id NOT IN (v_creator, v_member) ORDER BY created_at, id LIMIT 1;

  INSERT INTO public.leaderboard_events (id, name, type, status, start_date, end_date, scoring_modes, rules_json, code, created_by, competition_type, cup_format) VALUES
    (v_lb, 'ITEST team prizes', 'single_day', 'active', '2031-02-05', '2031-02-05', '["gross","net"]',
     '{"aggregation":"sum","days":[{"date":"2031-02-05","day_number":1}],"team_config":{"enabled":true,"team_size":2}}',
     substr(md5(v_lb::text), 1, 6), v_creator, 'multi_day', NULL),
    (v_lb_plain, 'ITEST no teams', 'single_day', 'active', '2031-02-05', '2031-02-05', '["gross","net"]',
     '{"aggregation":"sum","days":[{"date":"2031-02-05","day_number":1}]}',
     substr(md5(v_lb_plain::text), 1, 6), v_creator, 'multi_day', NULL),
    (v_cup, 'ITEST cup', 'tournament', 'active', '2031-02-05', '2031-02-05', '["gross","net"]',
     '{"team_config":{"enabled":true,"team_size":2}}', substr(md5(v_cup::text), 1, 6), v_creator, 'teams_cup', 'match_individual');
  INSERT INTO public.leaderboard_participants (leaderboard_id, profile_id, handicap_for_leaderboard, match_handicap, is_active)
  VALUES (v_lb, v_member, 12, 12, true);

  -- creator
  PERFORM set_config('request.jwt.claim.sub', v_creator_uid::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_creator_uid, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  INSERT INTO public.leaderboard_team_prizes (leaderboard_id, config) VALUES (v_lb, '{"pools":[]}');
  SELECT count(*) INTO v_n FROM public.leaderboard_team_prizes WHERE leaderboard_id = v_lb;
  res := 'creator_insert=ok creator_sees=' || v_n;
  BEGIN
    INSERT INTO public.leaderboard_team_prizes (leaderboard_id) VALUES (v_lb_plain);
    res := res || ' | no_teams=NOT_REJECTED';
  EXCEPTION WHEN OTHERS THEN res := res || ' | no_teams=' || SQLERRM; END;
  BEGIN
    INSERT INTO public.leaderboard_team_prizes (leaderboard_id) VALUES (v_cup);
    res := res || ' | not_multi_day=NOT_REJECTED';
  EXCEPTION WHEN OTHERS THEN res := res || ' | not_multi_day=' || SQLERRM; END;

  -- member, draft
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', v_member_uid::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_member_uid, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO v_n FROM public.leaderboard_team_prizes WHERE leaderboard_id = v_lb;
  res := res || ' | member_draft_sees=' || v_n;
  UPDATE public.leaderboard_team_prizes SET status = 'live' WHERE leaderboard_id = v_lb;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  res := res || ' member_update_rows=' || v_n;
  BEGIN
    INSERT INTO public.leaderboard_team_prizes (leaderboard_id) VALUES (v_lb);
    res := res || ' member_insert=NOT_REJECTED';
  EXCEPTION WHEN OTHERS THEN res := res || ' member_insert=denied'; END;
  DELETE FROM public.leaderboard_team_prizes WHERE leaderboard_id = v_lb;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  res := res || ' member_delete_rows=' || v_n;

  -- stranger, draft
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', v_stranger_uid::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_stranger_uid, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO v_n FROM public.leaderboard_team_prizes WHERE leaderboard_id = v_lb;
  res := res || ' | stranger_draft_sees=' || v_n;

  -- creator publishes
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', v_creator_uid::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_creator_uid, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  UPDATE public.leaderboard_team_prizes SET status = 'live' WHERE leaderboard_id = v_lb;

  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', v_member_uid::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_member_uid, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO v_n FROM public.leaderboard_team_prizes WHERE leaderboard_id = v_lb;
  res := res || ' | member_live_sees=' || v_n;

  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', v_stranger_uid::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_stranger_uid, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO v_n FROM public.leaderboard_team_prizes WHERE leaderboard_id = v_lb;
  res := res || ' stranger_live_sees=' || v_n;

  -- creator freezes, member still sees, creator deletes
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', v_creator_uid::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_creator_uid, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  UPDATE public.leaderboard_team_prizes SET status = 'final', final_payouts = '{}', finalized_at = now() WHERE leaderboard_id = v_lb;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', v_member_uid::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_member_uid, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO v_n FROM public.leaderboard_team_prizes WHERE leaderboard_id = v_lb;
  res := res || ' | member_final_sees=' || v_n;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', v_creator_uid::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_creator_uid, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  DELETE FROM public.leaderboard_team_prizes WHERE leaderboard_id = v_lb;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  res := res || ' | creator_delete_rows=' || v_n;

  RESET ROLE;
  SELECT count(*) INTO v_n FROM public.leaderboard_prizes WHERE leaderboard_id IN (v_lb, v_lb_plain, v_cup);
  res := res || ' | individual_rows=' || v_n;
  RAISE EXCEPTION 'ROLLBACK_OK %', res;
END $$;
