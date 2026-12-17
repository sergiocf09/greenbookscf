ALTER TABLE public.leaderboard_participants ADD COLUMN individual_enabled boolean NOT NULL DEFAULT true;
CREATE OR REPLACE FUNCTION public.guard_individual_participation() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
 IF (TG_OP = 'INSERT' AND NEW.individual_enabled = false) OR (TG_OP = 'UPDATE' AND NEW.individual_enabled IS DISTINCT FROM OLD.individual_enabled) THEN
  PERFORM 1 FROM public.leaderboard_events WHERE id = NEW.leaderboard_id FOR UPDATE;
  IF NOT EXISTS (SELECT 1 FROM public.leaderboard_events WHERE id=NEW.leaderboard_id AND competition_type='multi_day') THEN RAISE EXCEPTION 'INDIVIDUAL_TOURNAMENT_ONLY'; END IF;
  IF auth.uid() IS NULL OR NOT public.is_leaderboard_manager(NEW.leaderboard_id) THEN RAISE EXCEPTION 'INDIVIDUAL_MANAGER_REQUIRED'; END IF;
  IF EXISTS (SELECT 1 FROM public.leaderboard_prizes WHERE leaderboard_id=NEW.leaderboard_id AND status='final') THEN RAISE EXCEPTION 'INDIVIDUAL_PRIZES_FROZEN'; END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_individual_participation() FROM PUBLIC, anon;
CREATE TRIGGER guard_individual_participation BEFORE INSERT OR UPDATE ON public.leaderboard_participants FOR EACH ROW EXECUTE FUNCTION public.guard_individual_participation();
CREATE OR REPLACE FUNCTION public.lock_individual_prize_participation() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 PERFORM 1 FROM public.leaderboard_events WHERE id=NEW.leaderboard_id FOR UPDATE;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.lock_individual_prize_participation() FROM PUBLIC, anon;
CREATE TRIGGER lock_individual_prize_participation BEFORE INSERT OR UPDATE ON public.leaderboard_prizes FOR EACH ROW EXECUTE FUNCTION public.lock_individual_prize_participation();