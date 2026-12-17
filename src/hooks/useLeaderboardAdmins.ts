import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';

export interface LeaderboardAdmin {
  profileId: string;
  displayName: string;
}

export const leaderboardAdminsKey = (leaderboardId: string | null | undefined) =>
  ['leaderboard_admins', leaderboardId] as const;

/** True when `profileId` may manage the tournament: its creator or a named administrator. */
export function canManageLeaderboard(
  profileId: string | null | undefined,
  createdBy: string | null | undefined,
  adminIds: readonly string[],
): boolean {
  if (!profileId) return false;
  return profileId === createdBy || adminIds.includes(profileId);
}

/** Tournament co-administrators: named by the creator, they manage it without having to play. */
export function useLeaderboardAdmins(leaderboardId: string | null | undefined) {
  const { profile } = useAuth();
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: leaderboardAdminsKey(leaderboardId),
    enabled: !!leaderboardId,
    staleTime: 30_000,
    queryFn: async (): Promise<LeaderboardAdmin[]> => {
      const { data, error } = await supabase
        .from('leaderboard_admins')
        .select('profile_id, created_at')
        .eq('leaderboard_id', leaderboardId!)
        .order('created_at', { ascending: true });
      if (error) throw error;
      const ids = (data ?? []).map(r => r.profile_id);
      if (ids.length === 0) return [];
      const { data: profiles } = await supabase
        .from('profiles')
        .select('id, display_name')
        .in('id', ids);
      const names = new Map((profiles ?? []).map(p => [p.id, p.display_name]));
      return ids.map(id => ({ profileId: id, displayName: names.get(id) ?? '—' }));
    },
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: leaderboardAdminsKey(leaderboardId) });
    queryClient.invalidateQueries({ queryKey: ['leaderboard_event_creator', leaderboardId] });
    queryClient.invalidateQueries({ queryKey: ['leaderboard_team_event_creator', leaderboardId] });
  };

  const addMutation = useMutation({
    mutationFn: async (profileId: string) => {
      if (!leaderboardId || !profile?.id) throw new Error('missing leaderboard');
      const { error } = await supabase
        .from('leaderboard_admins')
        .insert({ leaderboard_id: leaderboardId, profile_id: profileId, added_by: profile.id });
      if (error) throw error;
    },
    onSuccess: invalidate,
  });

  const removeMutation = useMutation({
    mutationFn: async (profileId: string) => {
      if (!leaderboardId) throw new Error('missing leaderboard');
      const { data, error } = await supabase
        .from('leaderboard_admins')
        .delete()
        .eq('leaderboard_id', leaderboardId)
        .eq('profile_id', profileId)
        .select('profile_id');
      if (error) throw error;
      if (!data || data.length === 0) throw new Error('not allowed');
    },
    onSuccess: invalidate,
  });

  const admins = query.data ?? [];
  return {
    admins,
    loading: query.isLoading,
    isAdmin: !!profile?.id && admins.some(a => a.profileId === profile.id),
    addAdmin: addMutation.mutateAsync,
    removeAdmin: removeMutation.mutateAsync,
    saving: addMutation.isPending || removeMutation.isPending,
  };
}
