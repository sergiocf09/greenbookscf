import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

// No backend in tests: every query resolves empty and nothing is written.
vi.mock('@/integrations/supabase/client', () => {
  const result = { data: [], error: null };
  const chain: any = new Proxy(function () {}, {
    get: (_t, prop) => (prop === 'then' ? (res: any) => Promise.resolve(result).then(res) : chain),
    apply: () => chain,
  });
  return {
    supabase: {
      from: () => chain,
      rpc: () => chain,
      channel: () => ({ on: () => ({ subscribe: () => ({}) }), subscribe: () => ({}) }),
      removeChannel: () => {},
      auth: { getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    },
  };
});

import { BetDashboard } from '@/components/bets/BetDashboard';
import { defaultBetConfig } from '@/components/setup/bets/defaultBetConfig';
import { calculateAllBets } from '@/lib/betCalculations';
import { defaultMarkerState, type BetConfig, type GolfCourse, type Player, type PlayerScore } from '@/types/golf';

const course: GolfCourse = {
  id: 'c', name: 'Test', location: '',
  holes: Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, handicapIndex: i + 1 })),
};
const team = (ids: string[], groupId?: string): Player[] =>
  ids.map(id => ({ id, name: `${id.toUpperCase()} Uno`, initials: id.toUpperCase(), color: '', handicap: 0, groupId }));
const g1 = team(['a', 'b', 'c', 'd'], 'g1');
const g2 = team(['e', 'f', 'g', 'h'], 'g2');
/** Everyone makes 4 except the first player of each foursome, who wins every hole with 3. */
const scores = new Map<string, PlayerScore[]>([...g1, ...g2].map(p => [p.id, Array.from({ length: 18 }, (_, i) => {
  const strokes = p.id === 'a' || p.id === 'e' ? 3 : 4;
  return { playerId: p.id, holeNumber: i + 1, strokes, putts: 2, netScore: strokes, strokesReceived: 0, confirmed: true, markers: { ...defaultMarkerState }, oyesProximity: null };
})]));

const foursome = (id: string, teamA: string[], teamB: string[]) => ({
  id, enabled: true, teamA, teamB, scoringType: 'matchOnly', frontAmount: 50, backAmount: 100, totalAmount: 50, openingThreshold: 3, teamHandicaps: {},
});
const carrito = (id: string, teamA: string[], teamB: string[]) => ({
  id, enabled: true, teamA, teamB, scoringType: 'lowBall', frontAmount: 50, backAmount: 100, totalAmount: 50, teamHandicaps: {},
});
const config = (over: Partial<BetConfig>): BetConfig => ({ ...defaultBetConfig, ...over });
const foursomes = (enabled: boolean, over: Partial<BetConfig> = {}) => config({
  teamPressures: { enabled, bets: [foursome('f1', ['a', 'b'], ['c', 'd']), foursome('f2', ['e', 'f'], ['g', 'h'])] } as any, ...over,
});
const settle = (cfg: BetConfig) => calculateAllBets([...g1, ...g2], scores, cfg, course);
const betIds = (cfg: BetConfig) => [...new Set(settle(cfg).map(s => s.betId))];

const show = (betConfig: BetConfig, extra: Record<string, any> = {}) => {
  const emitted = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <BetDashboard players={g1} scores={scores} betConfig={betConfig} course={course} basePlayerId="a"
        startingHole={1} confirmedHoles={new Set(Array.from({ length: 18 }, (_, i) => i + 1))} onBetSummariesChange={emitted} {...extra} />
    </QueryClientProvider>,
  );
  return emitted;
};
const money = () => (document.body.textContent ?? '').match(/[+-]\$[1-9]\d*/g) ?? [];

afterEach(cleanup);

describe('A bet switched off in the matrix settles nothing', () => {
  it('Foursomes configured but off: no money in the engine', () => {
    expect(settle(foursomes(true)).length).toBeGreaterThan(0);
    expect(settle(foursomes(false))).toEqual([]);
  });

  it('Foursomes on: the general balance shows the result', async () => {
    const emitted = show(foursomes(true));
    await waitFor(() => expect(money()).toContain('+$200'));
    expect(emitted.mock.lastCall![0].length).toBeGreaterThan(0);
  });

  it('Foursomes off: the general balance has no amounts', async () => {
    const emitted = show(foursomes(false));
    await waitFor(() => expect(emitted).toHaveBeenCalled());
    expect(emitted.mock.lastCall![0]).toEqual([]);
    expect(money()).toEqual([]);
  });

  it('a group that switches Foursomes or Carritos off in its own matrix is not charged; the other group still plays', () => {
    const off = { groupBetOverrides: { g2: { teamPressures: { enabled: false }, carritos: { enabled: false } } } } as Partial<BetConfig>;
    expect(betIds(foursomes(true, off))).toEqual(['f1']);
    expect(betIds(config({
      carritos: { ...defaultBetConfig.carritos, enabled: true },
      carritosTeams: [carrito('c1', ['a', 'b'], ['c', 'd']), carrito('c2', ['e', 'f'], ['g', 'h'])] as any, ...off,
    }))).toEqual(['c1']);
  });

  it('a group that switches Foursomes on in its own matrix keeps its result when Group 1 has it off', () => {
    expect(betIds(foursomes(false, { groupBetOverrides: { g2: { teamPressures: { enabled: true } } } } as any))).toEqual(['f2']);
  });

  it.each(['pressures', 'matchPlay', 'bloques', 'rayas', 'medal'] as const)('%s switched off by a group settles nothing for that group', key => {
    const cfg = config({
      [key]: { ...(defaultBetConfig as any)[key], enabled: true },
      groupBetOverrides: { g2: { [key]: { enabled: false } } },
    } as any);
    const paid = settle(cfg).filter(s => s.amount !== 0);
    expect(paid.length).toBeGreaterThan(0);
    expect(paid.filter(s => g2.some(p => p.id === s.playerId))).toEqual([]);
  });

  it('Nines removed from the matrix is not charged from its saved row', async () => {
    const ninesHook = { isActive: true, loading: false, saveConfig: vi.fn(), ninesConfig: { roundId: 'r', valuePerPoint: 10, playerIds: ['a', 'b', 'c'] } };
    const on = show(config({ ninesBets: [{ id: 'n', valuePerPoint: 10, playerIds: ['a', 'b', 'c'] }] }), { ninesHook });
    await waitFor(() => expect(on.mock.lastCall![0].length).toBeGreaterThan(0));
    cleanup();
    const off = show(config({ ninesBets: [] }), { ninesHook });
    await waitFor(() => expect(off).toHaveBeenCalled());
    expect(off.mock.lastCall![0]).toEqual([]);
  });
});
