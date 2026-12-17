CREATE OR REPLACE FUNCTION public.lock_individual_prize_participation() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 PERFORM 1 FROM public.leaderboard_events WHERE id=NEW.leaderboard_id FOR UPDATE;
 IF NEW.status='final' AND EXISTS (SELECT 1 FROM public.leaderboard_participants p WHERE p.leaderboard_id=NEW.leaderboard_id AND p.individual_enabled=false AND COALESCE(NEW.final_payouts->'participants','{}'::jsonb) ? p.id::text) THEN
  RAISE EXCEPTION 'INDIVIDUAL_PARTICIPATION_CHANGED_REFRESH';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.lock_individual_prize_participation() FROM PUBLIC, anon;