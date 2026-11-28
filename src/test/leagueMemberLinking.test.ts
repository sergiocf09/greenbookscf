import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';

// Opt-in: create isolated QA fixtures before running; never mutate real leagues.
const fixedLeague = '00420000-0000-4000-8000-000000000010';
const variableLeague = '00420000-0000-4000-8000-000000000011';
const inactiveLeague = '00420000-0000-4000-8000-000000000012';
const ownRound = '00420000-0000-4000-8000-000000000020';
const foreignRound = '00420000-0000-4000-8000-000000000021';

describe.skipIf(!process.env.LEAGUE_MEMBER_TEST_TOKEN)('League member linking permissions', () => {
  let client: SupabaseClient;
  beforeAll(async () => {
    client = createClient(process.env.LEAGUE_MEMBER_TEST_URL ?? '', process.env.LEAGUE_MEMBER_TEST_KEY ?? '', {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${process.env.LEAGUE_MEMBER_TEST_TOKEN}` } },
    });
    const fixture = await client.from('leaderboard_events').select('name').eq('id', fixedLeague).single();
    expect(fixture.error).toBeNull();
    expect(fixture.data?.name).toBe('QA Member Linking Fixed');
  });

  it('allows a non-creator active member to preview their organized round with fixed HCP 14', async () => {
    const result = await client.rpc('get_league_round_handicaps', { p_leaderboard_id: fixedLeague, p_round_id: ownRound });
    expect(result.error).toBeNull();
    expect(result.data).toHaveLength(2);
    expect(result.data?.find((p: { is_member: boolean }) => p.is_member)?.effective_handicap).toBe(14);
  });

  it('uses saved round HCP 8 in variable mode for the same member', async () => {
    const result = await client.rpc('get_league_round_handicaps', { p_leaderboard_id: variableLeague, p_round_id: ownRound });
    expect(result.error).toBeNull();
    expect(result.data?.find((p: { is_member: boolean }) => p.is_member)?.effective_handicap).toBe(8);
  });

  it('denies another organizer’s round even when the member played in it', async () => {
    const result = await client.rpc('get_league_round_handicaps', { p_leaderboard_id: fixedLeague, p_round_id: foreignRound });
    expect(result.error?.message).toContain('not allowed');
    expect(result.data).toBeNull();
  });

  it('denies an inactive member’s own organized round', async () => {
    const result = await client.rpc('get_league_round_handicaps', { p_leaderboard_id: inactiveLeague, p_round_id: ownRound });
    expect(result.error?.message).toContain('not allowed');
    expect(result.data).toBeNull();
  });

  it('denies a league with no membership', async () => {
    const result = await client.rpc('get_league_round_handicaps', {
      p_leaderboard_id: '00420000-0000-4000-8000-000000000099', p_round_id: ownRound,
    });
    expect(result.error?.message).toContain('not allowed');
    expect(result.data).toBeNull();
  });

  it('denies anonymous preview access', async () => {
    const anon = createClient(process.env.LEAGUE_MEMBER_TEST_URL ?? '', process.env.LEAGUE_MEMBER_TEST_KEY ?? '', {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const result = await anon.rpc('get_league_round_handicaps', { p_leaderboard_id: fixedLeague, p_round_id: ownRound });
    expect(result.error).not.toBeNull();
    expect(result.data).toBeNull();
  });
});