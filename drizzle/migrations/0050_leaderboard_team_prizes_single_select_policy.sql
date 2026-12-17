DROP POLICY "Creator or organizer can view team prizes" ON public.leaderboard_team_prizes;
DROP POLICY "Participants can view published team prizes" ON public.leaderboard_team_prizes;
CREATE POLICY "Members can view team prizes" ON public.leaderboard_team_prizes
  FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.leaderboard_events le
            WHERE le.id = leaderboard_team_prizes.leaderboard_id
              AND (le.created_by = public.get_my_profile_id() OR public.is_linked_round_organizer(le.id)))
    OR (status IN ('live','final') AND public.can_view_leaderboard(leaderboard_id))
  );