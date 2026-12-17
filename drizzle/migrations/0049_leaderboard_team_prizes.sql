CREATE TABLE public.leaderboard_team_prizes (
  leaderboard_id uuid PRIMARY KEY REFERENCES public.leaderboard_events(id) ON DELETE CASCADE,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  awards jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','live','final')),
  final_payouts jsonb,
  finalized_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.leaderboard_team_prizes TO authenticated;
GRANT ALL ON public.leaderboard_team_prizes TO service_role;
ALTER TABLE public.leaderboard_team_prizes ENABLE ROW LEVEL SECURITY;

-- Mirror of leaderboard_prizes: creator and linked-round organizers always; participants only once published.
CREATE POLICY "Creator or organizer can view team prizes" ON public.leaderboard_team_prizes
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.leaderboard_events le
                 WHERE le.id = leaderboard_team_prizes.leaderboard_id
                   AND (le.created_by = public.get_my_profile_id() OR public.is_linked_round_organizer(le.id))));
CREATE POLICY "Participants can view published team prizes" ON public.leaderboard_team_prizes
  FOR SELECT TO authenticated
  USING (status IN ('live','final') AND public.can_view_leaderboard(leaderboard_id));
CREATE POLICY "Creator can insert team prizes" ON public.leaderboard_team_prizes
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.leaderboard_events le
                      WHERE le.id = leaderboard_team_prizes.leaderboard_id AND le.created_by = public.get_my_profile_id()));
CREATE POLICY "Creator can update team prizes" ON public.leaderboard_team_prizes
  FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.leaderboard_events le
                 WHERE le.id = leaderboard_team_prizes.leaderboard_id AND le.created_by = public.get_my_profile_id()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.leaderboard_events le
                      WHERE le.id = leaderboard_team_prizes.leaderboard_id AND le.created_by = public.get_my_profile_id()));
CREATE POLICY "Creator can delete team prizes" ON public.leaderboard_team_prizes
  FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.leaderboard_events le
                 WHERE le.id = leaderboard_team_prizes.leaderboard_id AND le.created_by = public.get_my_profile_id()));

CREATE TRIGGER trg_leaderboard_team_prizes_updated_at
  BEFORE UPDATE ON public.leaderboard_team_prizes
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Team prizes only exist for multi-day tournaments with the team competition switched on.
CREATE OR REPLACE FUNCTION public.guard_leaderboard_team_prizes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_type text;
  v_rules jsonb;
BEGIN
  SELECT le.competition_type, le.rules_json INTO v_type, v_rules
  FROM public.leaderboard_events le WHERE le.id = NEW.leaderboard_id;
  IF v_type IS DISTINCT FROM 'multi_day' THEN
    RAISE EXCEPTION 'TEAM_PRIZES_MULTI_DAY_ONLY' USING ERRCODE = 'P0001';
  END IF;
  IF COALESCE(v_rules->'team_config'->>'enabled', 'false') <> 'true' THEN
    RAISE EXCEPTION 'TEAM_PRIZES_REQUIRE_TEAMS' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_leaderboard_team_prizes() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_leaderboard_team_prizes_guard
  BEFORE INSERT OR UPDATE ON public.leaderboard_team_prizes
  FOR EACH ROW EXECUTE FUNCTION public.guard_leaderboard_team_prizes();