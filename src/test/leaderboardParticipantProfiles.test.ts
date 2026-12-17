import { beforeEach, describe, expect, it, vi } from 'vitest';
const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc } }));
import { fetchLeaderboardParticipantProfiles } from '@/lib/leaderboardParticipantProfiles';
beforeEach(() => vi.clearAllMocks());
describe('competition-authorized participant identities', () => {
  it('keeps an existing guest profile id and its real name, without creating another profile', async () => {
    const guest = { id: 'existing-guest', display_name: 'El Capi', initials: 'EC', avatar_color: '#006747', is_ghost: true };
    rpc.mockResolvedValue({ data: [guest], error: null });
    const profiles = await fetchLeaderboardParticipantProfiles('tournament');
    expect(profiles['existing-guest']).toEqual(guest);
    expect(rpc).toHaveBeenCalledExactlyOnceWith('get_leaderboard_participant_profiles', { p_leaderboard_id: 'tournament' });
  });
  it('keeps registered identities even when the viewer is not a player', async () => {
    rpc.mockResolvedValue({ data: [{ id: 'player', display_name: 'Santiago Viesca', is_ghost: false }], error: null });
    expect((await fetchLeaderboardParticipantProfiles('tournament')).player.display_name).toBe('Santiago Viesca');
  });
  it('propagates denied access rather than returning fake unnamed players', async () => {
    rpc.mockResolvedValue({ data: null, error: new Error('LEADERBOARD_ACCESS_DENIED') });
    await expect(fetchLeaderboardParticipantProfiles('other')).rejects.toThrow('LEADERBOARD_ACCESS_DENIED');
  });
});
