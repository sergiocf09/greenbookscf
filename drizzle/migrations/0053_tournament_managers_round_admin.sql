-- Tournament managers (creator + named administrators of a multi-day tournament)
-- get co-admin powers in the rounds linked to their tournament.

CREATE OR REPLACE FUNCTION public.is_round_tournament_manager(p_round_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.leaderboard_rounds lr
    JOIN public.leaderboard_events le ON le.id = lr.leaderboard_id
    WHERE lr.round_id = p_round_id
      AND le.competition_type = 'multi_day'
      AND public.is_leaderboard_manager(le.id)
  );
$$;
REVOKE ALL ON FUNCTION public.is_round_tournament_manager(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_round_tournament_manager(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public._round_tournament_manager_profile(p_round_id uuid, p_profile_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.leaderboard_rounds lr
    JOIN public.leaderboard_events le ON le.id = lr.leaderboard_id
    WHERE lr.round_id = p_round_id
      AND le.competition_type = 'multi_day'
      AND (le.created_by = p_profile_id
           OR EXISTS (SELECT 1 FROM public.leaderboard_admins la
                      WHERE la.leaderboard_id = le.id AND la.profile_id = p_profile_id))
  );
$$;
REVOKE ALL ON FUNCTION public._round_tournament_manager_profile(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- Marks the tournament managers who play in an open round as co-admins of their group.
CREATE OR REPLACE FUNCTION public._sync_tournament_round_admins(p_round_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.rounds r WHERE r.id = p_round_id AND r.status <> 'completed') THEN
    RETURN;
  END IF;
  PERFORM set_config('app.tournament_admin_sync', 'on', true);
  UPDATE public.round_players rp
     SET is_admin = true
   WHERE rp.round_id = p_round_id
     AND rp.profile_id IS NOT NULL
     AND rp.is_admin = false
     AND public._round_tournament_manager_profile(p_round_id, rp.profile_id);
  PERFORM set_config('app.tournament_admin_sync', 'off', true);
END;
$$;
REVOKE ALL ON FUNCTION public._sync_tournament_round_admins(uuid) FROM PUBLIC, anon, authenticated;

-- Existing guards: tournament managers pass like the round organizer.
CREATE OR REPLACE FUNCTION public.enforce_round_players_self_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF public.is_round_organizer(NEW.round_id) THEN
    RETURN NEW;
  END IF;
  IF public.is_round_tournament_manager(NEW.round_id)
     OR COALESCE(current_setting('app.tournament_admin_sync', true), '') = 'on' THEN
    RETURN NEW;
  END IF;
  IF NEW.profile_id IS DISTINCT FROM OLD.profile_id
     OR NEW.round_id IS DISTINCT FROM OLD.round_id
     OR NEW.group_id IS DISTINCT FROM OLD.group_id
     OR NEW.handicap_for_round IS DISTINCT FROM OLD.handicap_for_round
     OR NEW.is_organizer IS DISTINCT FROM OLD.is_organizer
     OR NEW.is_admin IS DISTINCT FROM OLD.is_admin
     OR NEW.guest_name IS DISTINCT FROM OLD.guest_name
     OR NEW.guest_initials IS DISTINCT FROM OLD.guest_initials
     OR NEW.guest_color IS DISTINCT FROM OLD.guest_color
     OR (NEW.cross_bet_id IS DISTINCT FROM OLD.cross_bet_id
         AND COALESCE(current_setting('app.cross_bet_accept', true), '') <> 'on')
  THEN
    RAISE EXCEPTION 'Only tee_color can be updated by non-organizer participants';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.prevent_round_player_escalation()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.role() = 'service_role' THEN
    RETURN NEW;
  END IF;
  IF public.is_round_organizer(NEW.round_id) THEN
    RETURN NEW;
  END IF;
  IF public.is_round_tournament_manager(NEW.round_id)
     OR COALESCE(current_setting('app.tournament_admin_sync', true), '') = 'on' THEN
    RETURN NEW;
  END IF;
  IF NEW.is_admin IS DISTINCT FROM OLD.is_admin
     OR NEW.is_organizer IS DISTINCT FROM OLD.is_organizer
     OR NEW.handicap_for_round IS DISTINCT FROM OLD.handicap_for_round
     OR NEW.group_id IS DISTINCT FROM OLD.group_id
     OR NEW.round_id IS DISTINCT FROM OLD.round_id
     OR NEW.profile_id IS DISTINCT FROM OLD.profile_id THEN
    RAISE EXCEPTION 'Not allowed to modify privileged round_player fields';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE POLICY "Tournament managers can update players" ON public.round_players
  FOR UPDATE TO authenticated
  USING (public.is_round_tournament_manager(round_id))
  WITH CHECK (public.is_round_tournament_manager(round_id));

-- Keep the co-admin flag in step with the tournament's administrators.
CREATE OR REPLACE FUNCTION public.trg_round_player_tournament_admin()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NEW.profile_id IS NOT NULL AND NOT COALESCE(NEW.is_admin, false)
     AND public._round_tournament_manager_profile(NEW.round_id, NEW.profile_id) THEN
    NEW.is_admin := true;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.trg_round_player_tournament_admin() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER round_player_tournament_admin BEFORE INSERT ON public.round_players
  FOR EACH ROW EXECUTE FUNCTION public.trg_round_player_tournament_admin();

CREATE OR REPLACE FUNCTION public.trg_tournament_round_admins_on_link()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  PERFORM public._sync_tournament_round_admins(NEW.round_id);
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.trg_tournament_round_admins_on_link() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER tournament_round_admins_on_link AFTER INSERT ON public.leaderboard_rounds
  FOR EACH ROW EXECUTE FUNCTION public.trg_tournament_round_admins_on_link();

CREATE OR REPLACE FUNCTION public.trg_tournament_round_admins_on_admin()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_round uuid;
BEGIN
  FOR v_round IN SELECT lr.round_id FROM public.leaderboard_rounds lr WHERE lr.leaderboard_id = NEW.leaderboard_id LOOP
    PERFORM public._sync_tournament_round_admins(v_round);
  END LOOP;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.trg_tournament_round_admins_on_admin() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER tournament_round_admins_on_admin AFTER INSERT ON public.leaderboard_admins
  FOR EACH ROW EXECUTE FUNCTION public.trg_tournament_round_admins_on_admin();

-- Apply the rule to tournament rounds that are still open.
DO $$
DECLARE v_round uuid;
BEGIN
  FOR v_round IN
    SELECT DISTINCT lr.round_id
    FROM public.leaderboard_rounds lr
    JOIN public.leaderboard_events le ON le.id = lr.leaderboard_id
    JOIN public.rounds r ON r.id = lr.round_id
    WHERE le.competition_type = 'multi_day' AND r.status <> 'completed'
  LOOP
    PERFORM public._sync_tournament_round_admins(v_round);
  END LOOP;
END $$;