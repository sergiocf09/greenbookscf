-- Integration checks for migration 0051 (tournament administrators).
-- Run with the SQL write tool. The block creates its own fixtures, switches to the
-- `authenticated` role with the JWT of a creator / helper / stranger so RLS applies, and
-- ALWAYS ends with an exception so every row it wrote is rolled back.
-- Expected final message (one line):
--   ROLLBACK_OK before: helper_sees=0 helper_update_rows=0 helper_self_admin=denied
--   | creator_add=ok not_tournament=ADMINS_TOURNAMENT_ONLY creator_as_admin=ADMIN_IS_CREATOR
--   | helper_sees=1 helper_update_rows=1 helper_guest=ok helper_prizes=ok helper_team_prizes=ok
--   helper_teams=ok helper_close=ok helper_reopen=ok helper_delete_rows=0 helper_add_admin=denied
--   helper_owner=LEADERBOARD_OWNER_LOCKED | stranger_sees=0 stranger_admins=0
--   | creator_remove_rows=1 helper_after_sees=0 helper_after_update_rows=0
DO $$
DECLARE
  v_creator uuid; v_creator_uid uuid; v_helper uuid; v_helper_uid uuid; v_stranger uuid; v_stranger_uid uuid;
  v_lb uuid := gen_random_uuid(); v_plain uuid := gen_random_uuid();
  v_n int; res text := '';
BEGIN
  SELECT id, user_id INTO v_creator, v_creator_uid FROM public.profiles
    WHERE user_id IS NOT NULL AND NOT is_ghost ORDER BY created_at, id LIMIT 1;
  SELECT id, user_id INTO v_helper, v_helper_uid FROM public.profiles
    WHERE user_id IS NOT NULL AND NOT is_ghost AND id <> v_creator ORDER BY created_at, id LIMIT 1;
  SELECT id, user_id INTO v_stranger, v_stranger_uid FROM public.profiles
    WHERE user_id IS NOT NULL AND NOT is_ghost AND id NOT IN (v_creator, v_helper) ORDER BY created_at, id LIMIT 1;

  INSERT INTO public.leaderboard_events (id, name, type, status, start_date, end_date, scoring_modes, rules_json, code, created_by, competition_type) VALUES
    (v_lb, 'ITEST admins', 'single_day', 'active', '2031-02-05', '2031-02-05', '["gross","net"]',
     '{"aggregation":"sum","days":[{"date":"2031-02-05","day_number":1}],"team_config":{"enabled":true,"team_size":2}}',
     substr(md5(v_lb::text), 1, 6), v_creator, 'multi_day'),
    (v_plain, 'ITEST plain', 'single_day', 'active', '2031-02-05', '2031-02-05', '["gross","net"]',
     '{}', substr(md5(v_plain::text), 1, 6), v_creator, 'standard');

  -- helper before being named
  PERFORM set_config('request.jwt.claim.sub', v_helper_uid::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_helper_uid, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO v_n FROM public.leaderboard_events WHERE id = v_lb;
  res := 'before: helper_sees=' || v_n;
  UPDATE public.leaderboard_events SET name = 'hack' WHERE id = v_lb;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  res := res || ' helper_update_rows=' || v_n;
  BEGIN
    INSERT INTO public.leaderboard_admins (leaderboard_id, profile_id, added_by) VALUES (v_lb, v_helper, v_helper);
    res := res || ' helper_self_admin=NOT_REJECTED';
  EXCEPTION WHEN OTHERS THEN res := res || ' helper_self_admin=denied'; END;

  -- creator names the helper
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', v_creator_uid::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_creator_uid, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  INSERT INTO public.leaderboard_admins (leaderboard_id, profile_id, added_by) VALUES (v_lb, v_helper, v_creator);
  res := res || ' | creator_add=ok';
  BEGIN
    INSERT INTO public.leaderboard_admins (leaderboard_id, profile_id, added_by) VALUES (v_plain, v_helper, v_creator);
    res := res || ' not_tournament=NOT_REJECTED';
  EXCEPTION WHEN OTHERS THEN res := res || ' not_tournament=' || SQLERRM; END;
  BEGIN
    INSERT INTO public.leaderboard_admins (leaderboard_id, profile_id, added_by) VALUES (v_lb, v_creator, v_creator);
    res := res || ' creator_as_admin=NOT_REJECTED';
  EXCEPTION WHEN OTHERS THEN res := res || ' creator_as_admin=' || SQLERRM; END;

  -- helper as administrator
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', v_helper_uid::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_helper_uid, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO v_n FROM public.leaderboard_events WHERE id = v_lb;
  res := res || ' | helper_sees=' || v_n;
  UPDATE public.leaderboard_events SET name = 'ITEST admins edited' WHERE id = v_lb;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  res := res || ' helper_update_rows=' || v_n;
  BEGIN
    INSERT INTO public.leaderboard_participants (leaderboard_id, guest_name, guest_initials, guest_color, handicap_for_leaderboard, match_handicap, is_active)
    VALUES (v_lb, 'Itest Invitado', 'II', '#3B82F6', 20, 20, true);
    res := res || ' helper_guest=ok';
  EXCEPTION WHEN OTHERS THEN res := res || ' helper_guest=' || SQLERRM; END;
  BEGIN
    INSERT INTO public.leaderboard_prizes (leaderboard_id, config) VALUES (v_lb, '{"pools":[]}');
    res := res || ' helper_prizes=ok';
  EXCEPTION WHEN OTHERS THEN res := res || ' helper_prizes=' || SQLERRM; END;
  BEGIN
    INSERT INTO public.leaderboard_team_prizes (leaderboard_id, config) VALUES (v_lb, '{"pools":[]}');
    res := res || ' helper_team_prizes=ok';
  EXCEPTION WHEN OTHERS THEN res := res || ' helper_team_prizes=' || SQLERRM; END;
  BEGIN
    PERFORM public.set_leaderboard_teams(v_lb, '[]'::jsonb, '[]'::jsonb, false);
    res := res || ' helper_teams=ok';
  EXCEPTION WHEN OTHERS THEN res := res || ' helper_teams=' || SQLERRM; END;
  BEGIN
    PERFORM public.close_leaderboard(v_lb);
    res := res || ' helper_close=ok';
  EXCEPTION WHEN OTHERS THEN res := res || ' helper_close=' || SQLERRM; END;
  BEGIN
    PERFORM public.reopen_leaderboard(v_lb);
    res := res || ' helper_reopen=ok';
  EXCEPTION WHEN OTHERS THEN res := res || ' helper_reopen=' || SQLERRM; END;
  DELETE FROM public.leaderboard_events WHERE id = v_lb;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  res := res || ' helper_delete_rows=' || v_n;
  BEGIN
    INSERT INTO public.leaderboard_admins (leaderboard_id, profile_id, added_by) VALUES (v_lb, v_stranger, v_helper);
    res := res || ' helper_add_admin=NOT_REJECTED';
  EXCEPTION WHEN OTHERS THEN res := res || ' helper_add_admin=denied'; END;
  BEGIN
    UPDATE public.leaderboard_events SET created_by = v_helper WHERE id = v_lb;
    res := res || ' helper_owner=NOT_REJECTED';
  EXCEPTION WHEN OTHERS THEN res := res || ' helper_owner=' || SQLERRM; END;

  -- stranger
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', v_stranger_uid::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_stranger_uid, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO v_n FROM public.leaderboard_events WHERE id = v_lb;
  res := res || ' | stranger_sees=' || v_n;
  SELECT count(*) INTO v_n FROM public.leaderboard_admins WHERE leaderboard_id = v_lb;
  res := res || ' stranger_admins=' || v_n;

  -- creator removes the helper
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', v_creator_uid::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_creator_uid, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  DELETE FROM public.leaderboard_admins WHERE leaderboard_id = v_lb AND profile_id = v_helper;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  res := res || ' | creator_remove_rows=' || v_n;

  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', v_helper_uid::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_helper_uid, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO v_n FROM public.leaderboard_events WHERE id = v_lb;
  res := res || ' helper_after_sees=' || v_n;
  UPDATE public.leaderboard_events SET name = 'hack' WHERE id = v_lb;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  res := res || ' helper_after_update_rows=' || v_n;

  RESET ROLE;
  RAISE EXCEPTION 'ROLLBACK_OK %', res;
END $$;
