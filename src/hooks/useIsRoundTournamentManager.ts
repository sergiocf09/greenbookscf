import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';

/**
 * True when the signed-in user created, or is a named administrator of, the
 * tournament this round belongs to. Such users may name group co-admins and
 * adjust round handicaps like the round organizer; closing stays with the organizer.
 */
export function useIsRoundTournamentManager(roundId: string | null | undefined): boolean {
  const { profile } = useAuth();
  const { data } = useQuery({
    queryKey: ['round_tournament_manager', roundId, profile?.id],
    enabled: !!roundId && !!profile?.id,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('is_round_tournament_manager', { p_round_id: roundId! });
      if (error) return false;
      return data === true;
    },
  });
  return data === true;
}
