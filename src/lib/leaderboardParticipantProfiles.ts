import { supabase } from '@/integrations/supabase/client';

export interface ParticipantProfile {
  id: string;
  display_name: string;
  initials: string;
  avatar_color: string;
  is_ghost: boolean;
}

/** Tournament-authorized identity only: never read private cards or broaden profiles RLS. */
export async function fetchLeaderboardParticipantProfiles(leaderboardId: string): Promise<Record<string, ParticipantProfile>> {
  const { data, error } = await supabase.rpc('get_leaderboard_participant_profiles', {
    p_leaderboard_id: leaderboardId,
  });
  if (error) throw error;
  return Object.fromEntries((data ?? []).map(p => [p.id, p]));
}
