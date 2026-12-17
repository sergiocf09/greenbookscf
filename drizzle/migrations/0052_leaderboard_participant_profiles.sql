CREATE OR REPLACE FUNCTION public.get_leaderboard_participant_profiles(p_leaderboard_id uuid)
RETURNS TABLE(id uuid, display_name text, initials text, avatar_color text, is_ghost boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_view_leaderboard(p_leaderboard_id) THEN
    RAISE EXCEPTION 'LEADERBOARD_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT DISTINCT p.id, p.display_name, p.initials, p.avatar_color, p.is_ghost
  FROM public.leaderboard_participants lp JOIN public.profiles p ON p.id = lp.profile_id
  WHERE lp.leaderboard_id = p_leaderboard_id AND lp.is_active = true;
END;
$$;
REVOKE ALL ON FUNCTION public.get_leaderboard_participant_profiles(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_leaderboard_participant_profiles(uuid) TO authenticated;