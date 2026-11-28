-- Execute with the database data-write tool. All fixtures are rolled back;
-- no existing scores are updated/deleted, and no close emails can commit.
-- Supply the current temporary auth user's profile/user IDs in these two lines.
BEGIN;
SELECT set_config('request.jwt.claim.sub', 'e60fe0dc-ecb3-4576-b7ca-a90e8017a52a', true);
SELECT set_config('request.jwt.claims', '{"sub":"e60fe0dc-ecb3-4576-b7ca-a90e8017a52a","role":"authenticated"}', true);
INSERT INTO public.golf_courses(id,name,location) VALUES
('de000000-0000-4000-8000-000000000001','Stats fixture A','Test'),
('de000000-0000-4000-8000-000000000002','Stats fixture B','Test'),
('de000000-0000-4000-8000-000000000003','Stats fixture C','Test');
INSERT INTO public.course_holes(course_id,hole_number,par,stroke_index)
SELECT c.id,n,4,n FROM public.golf_courses c CROSS JOIN generate_series(1,18) n
WHERE c.id IN ('de000000-0000-4000-8000-000000000001','de000000-0000-4000-8000-000000000002','de000000-0000-4000-8000-000000000003');
INSERT INTO public.rounds(id,organizer_id,course_id,date,status,bet_config,starting_hole)
SELECT ('df000000-0000-4000-8000-00000000000'||n)::uuid,
'a38b2b93-79a6-4af0-8c1d-80fe71e7a921',('de000000-0000-4000-8000-00000000000'||n)::uuid,
'2026-01-01'::date+n,'setup',jsonb_build_object('roundHoles',CASE WHEN n=3 THEN 9 ELSE 18 END),
CASE WHEN n=3 THEN 10 ELSE 1 END FROM generate_series(1,3) n;
INSERT INTO public.round_groups(id,round_id)
SELECT ('dc000000-0000-4000-8000-00000000000'||n)::uuid,('df000000-0000-4000-8000-00000000000'||n)::uuid FROM generate_series(1,3) n;
INSERT INTO public.round_players(id,round_id,group_id,profile_id,handicap_for_round,is_organizer)
SELECT ('db000000-0000-4000-8000-00000000000'||n)::uuid,('df000000-0000-4000-8000-00000000000'||n)::uuid,
('dc000000-0000-4000-8000-00000000000'||n)::uuid,'a38b2b93-79a6-4af0-8c1d-80fe71e7a921',0,true FROM generate_series(1,3) n;
INSERT INTO public.hole_scores(round_player_id,hole_number,strokes,putts,confirmed)
SELECT ('db000000-0000-4000-8000-00000000000'||r)::uuid,h,
CASE WHEN r=1 AND h=1 THEN 2 WHEN r=1 AND h=2 THEN 3
     WHEN r=2 AND h=2 THEN 3 WHEN r=2 AND h=3 THEN 5
     WHEN r=3 AND h<=9 THEN 2 WHEN r=3 AND h=11 THEN 5 ELSE 4 END,
CASE WHEN r=2 AND h=2 THEN 0 WHEN r=2 AND h IN (1,3) THEN 1
     WHEN r=3 AND h<=9 THEN 0 WHEN r=3 AND h IN (10,11) THEN 1 ELSE 2 END,true
FROM generate_series(1,3) r CROSS JOIN generate_series(1,18) h;
UPDATE public.rounds SET status='completed' WHERE id='df000000-0000-4000-8000-000000000001';
DO $$
DECLARE s record;
BEGIN
  -- The entire profile has only A completed at this point, not just a course filter.
  SELECT * INTO STRICT s FROM public.get_player_stats(NULL);
  IF s.putts_rounds_valid IS DISTINCT FROM 0 OR s.putts_rounds_total IS DISTINCT FROM 1
    OR s.gir_pct IS NOT NULL OR s.avg_putts_per_gir IS NOT NULL
    OR s.avg_putts_per_round IS NOT NULL OR s.pct_one_putt IS NOT NULL
    OR s.pct_three_putt_plus IS NOT NULL OR s.scrambling_pct IS NOT NULL
    THEN RAISE EXCEPTION 'Invalid-only profile must return NULL putting metrics: %',row_to_json(s); END IF;
END;
$$;
UPDATE public.rounds SET status='completed' WHERE id IN
('df000000-0000-4000-8000-000000000001','df000000-0000-4000-8000-000000000002','df000000-0000-4000-8000-000000000003');
DO $$
DECLARE s record; rr record;
BEGIN
  SELECT * INTO STRICT s FROM public.get_player_stats('de000000-0000-4000-8000-000000000001');
  IF s.putts_rounds_valid <> 0 OR s.putts_rounds_total <> 1 OR s.scrambling_opportunities <> 0
    OR s.gir_pct IS NOT NULL OR s.avg_putts_per_gir IS NOT NULL OR s.avg_putts_per_round IS NOT NULL
    OR s.pct_one_putt IS NOT NULL OR s.pct_three_putt_plus IS NOT NULL OR s.scrambling_pct IS NOT NULL
    OR s.gir_pct_par3 IS NOT NULL OR s.gir_pct_par4 IS NOT NULL OR s.gir_pct_par5 IS NOT NULL
    OR s.eagles_count <> 1 OR s.birdies_count <> 1 OR s.pars_count <> 16
    OR s.holes_played <> 18 OR s.rounds_played <> 1 OR s.avg_gross_score <> 69
    OR s.best_gross_score <> 69 OR s.worst_gross_score <> 69 OR s.avg_score_vs_par <> -3
    OR s.avg_vs_par_par4 <> -0.17 THEN RAISE EXCEPTION 'A: exclusion/score preservation failed: %',row_to_json(s); END IF;
  SELECT * INTO STRICT rr FROM public.get_player_recent_rounds('de000000-0000-4000-8000-000000000001');
  IF rr.total_putts IS NOT NULL OR rr.total_strokes <> 69 OR rr.holes_played <> 18 THEN RAISE EXCEPTION 'A: recent failed'; END IF;
  SELECT * INTO STRICT s FROM public.get_player_stats('de000000-0000-4000-8000-000000000002');
  -- Non-GIR holes: 4/1 par, 3/0 chip-in birdie, 5/1 bogey => 2/3 saved.
  IF s.scrambling_opportunities <> 3 OR s.scrambling_saved <> 2 OR s.scrambling_pct <> 66.7
    OR s.gir_pct <> 83.3 OR s.avg_putts_per_gir <> 2.00 OR s.pct_one_putt <> 11.1
    OR s.pct_three_putt_plus <> 0 OR s.avg_putts_per_round <> 32 OR s.avg_gross_score <> 72
    OR s.putts_rounds_valid <> 1 THEN RAISE EXCEPTION 'B: known math/chip-in failed: %',row_to_json(s); END IF;
  SELECT * INTO STRICT rr FROM public.get_player_recent_rounds('de000000-0000-4000-8000-000000000002');
  IF rr.total_putts <> 32 OR rr.total_strokes <> 72 THEN RAISE EXCEPTION 'B: recent failed'; END IF;
  SELECT * INTO STRICT s FROM public.get_player_stats('de000000-0000-4000-8000-000000000003');
  IF s.holes_played <> 9 OR s.eagles_count <> 0 OR s.scrambling_opportunities <> 2
    OR s.scrambling_saved <> 1 OR s.scrambling_pct <> 50 OR s.gir_pct <> 77.8
    OR s.avg_gross_score IS NOT NULL OR s.avg_putts_per_round IS NOT NULL
    OR s.putts_rounds_valid <> 1 THEN RAISE EXCEPTION 'C: played nine failed: %',row_to_json(s); END IF;
  SELECT * INTO STRICT rr FROM public.get_player_recent_rounds('de000000-0000-4000-8000-000000000003');
  IF rr.total_putts <> 16 OR rr.total_strokes <> 37 OR rr.holes_played <> 9 THEN RAISE EXCEPTION 'C: recent failed'; END IF;
  SELECT * INTO STRICT s FROM public.get_player_stats(NULL);
  IF s.holes_played <> 45 OR s.putts_rounds_valid <> 2 OR s.putts_rounds_total <> 3
    OR s.scrambling_opportunities <> 5 OR s.scrambling_saved <> 3 OR s.scrambling_pct <> 60
    OR s.gir_pct <> 81.5 OR s.avg_gross_score <> 70.5 OR s.avg_putts_per_round <> 32
    THEN RAISE EXCEPTION 'Combined denominators failed: %',row_to_json(s); END IF;
END;
$$;
ROLLBACK;
