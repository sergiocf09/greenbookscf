-- All fixtures roll back at the final expected exception; real tournaments are untouched.
DO $$
DECLARE
 creator uuid; creator_uid uuid; admin uuid; admin_uid uuid; outsider_uid uuid;
 lb uuid := gen_random_uuid(); player uuid := gen_random_uuid(); before_row jsonb; after_row jsonb;
BEGIN
 SELECT id,user_id INTO creator,creator_uid FROM public.profiles WHERE user_id IS NOT NULL AND NOT is_ghost ORDER BY id LIMIT 1;
 SELECT id,user_id INTO admin,admin_uid FROM public.profiles WHERE user_id IS NOT NULL AND NOT is_ghost AND id<>creator ORDER BY id LIMIT 1;
 SELECT user_id INTO outsider_uid FROM public.profiles WHERE user_id IS NOT NULL AND NOT is_ghost AND id NOT IN (creator,admin) ORDER BY id LIMIT 1;
 INSERT INTO public.leaderboard_events(id,name,type,status,start_date,scoring_modes,rules_json,code,created_by,competition_type)
 VALUES(lb,'ITEST individual participation','single_day','active','2026-12-17','["net"]','{"days":[{"day_number":1,"date":"2026-12-17"}],"aggregation":"sum"}',substr(md5(lb::text),1,6),creator,'multi_day');
 INSERT INTO public.leaderboard_participants(id,leaderboard_id,guest_name,handicap_for_leaderboard) VALUES(player,lb,'ITest Player',12);
 INSERT INTO public.leaderboard_admins(leaderboard_id,profile_id,added_by) VALUES(lb,admin,creator);
 SELECT to_jsonb(p)-'individual_enabled' INTO before_row FROM public.leaderboard_participants p WHERE id=player;
 PERFORM set_config('request.jwt.claim.sub',creator_uid::text,true);
 UPDATE public.leaderboard_participants SET individual_enabled=false WHERE id=player;
 IF (SELECT individual_enabled FROM public.leaderboard_participants WHERE id=player) THEN RAISE EXCEPTION 'FAIL creator'; END IF;
 PERFORM set_config('request.jwt.claim.sub',admin_uid::text,true);
 UPDATE public.leaderboard_participants SET individual_enabled=true WHERE id=player;
 IF NOT (SELECT individual_enabled FROM public.leaderboard_participants WHERE id=player) THEN RAISE EXCEPTION 'FAIL admin restore'; END IF;
 PERFORM set_config('request.jwt.claim.sub',outsider_uid::text,true);
 BEGIN
  UPDATE public.leaderboard_participants SET individual_enabled=false WHERE id=player;
  RAISE EXCEPTION 'FAIL outsider allowed';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'INDIVIDUAL_MANAGER_REQUIRED' THEN RAISE; END IF; END;
 PERFORM set_config('request.jwt.claim.sub','',true);
 BEGIN
  UPDATE public.leaderboard_participants SET individual_enabled=false WHERE id=player;
  RAISE EXCEPTION 'FAIL anon allowed';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'INDIVIDUAL_MANAGER_REQUIRED' THEN RAISE; END IF; END;
 PERFORM set_config('request.jwt.claim.sub',creator_uid::text,true);
 INSERT INTO public.leaderboard_prizes(leaderboard_id,status) VALUES(lb,'final');
 BEGIN
  UPDATE public.leaderboard_participants SET individual_enabled=false WHERE id=player;
  RAISE EXCEPTION 'FAIL frozen allowed';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'INDIVIDUAL_PRIZES_FROZEN' THEN RAISE; END IF; END;
 UPDATE public.leaderboard_prizes SET status='live' WHERE leaderboard_id=lb;
 UPDATE public.leaderboard_participants SET individual_enabled=false WHERE id=player;
 BEGIN
  UPDATE public.leaderboard_prizes SET status='final',final_payouts=jsonb_build_object('participants',jsonb_build_object(player::text,jsonb_build_object('name','ITest Player'))) WHERE leaderboard_id=lb;
  RAISE EXCEPTION 'FAIL stale freeze allowed';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'INDIVIDUAL_PARTICIPATION_CHANGED_REFRESH' THEN RAISE; END IF; END;
 UPDATE public.leaderboard_participants SET individual_enabled=true WHERE id=player;
 SELECT to_jsonb(p)-'individual_enabled' INTO after_row FROM public.leaderboard_participants p WHERE id=player;
 IF before_row IS DISTINCT FROM after_row THEN RAISE EXCEPTION 'FAIL roster changed'; END IF;
 RAISE EXCEPTION 'ROLLBACK_OK creator exclusion; admin restoration; outsider/anon denied; frozen locked; reopen allowed; stale freeze denied; roster intact';
END $$;
