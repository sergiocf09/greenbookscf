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
import { settleNinesMatches, settleSixesMatches, settleVegasMatches } from '@/lib/bets/listTeamBets';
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

  it('Nines removed from the matrix is not charged; configured, it is', async () => {
    const on = show(config({ ninesBets: [{ id: 'n', valuePerPoint: 10, playerIds: ['a', 'b', 'c'] }] }));
    await waitFor(() => expect(on.mock.lastCall![0].length).toBeGreaterThan(0));
    cleanup();
    const off = show(config({ ninesBets: [] }));
    await waitFor(() => expect(off).toHaveBeenCalled());
    expect(off.mock.lastCall![0]).toEqual([]);
  });
});

const groupsPaid = (summaries: Array<{ playerId: string; amount: number }>) =>
  [...new Set(summaries.filter(s => s.amount !== 0).map(s => [...g1, ...g2].find(p => p.id === s.playerId)!.groupId))].sort();
/** What is stored after saving the round: undefined fields are lost. */
const saved = (cfg: BetConfig): BetConfig => JSON.parse(JSON.stringify(cfg));

describe('Round-wide pools follow each group matrix', () => {
  const pools = ['medalGeneral', 'stableford', 'puttsGeneral', 'girGeneral'] as const;
  // a and e: fewest putts and every green; the rest three-putt level and miss greens
  const poolScores = new Map([...scores].map(([id, hs]) => {
    const best = id === 'a' || id === 'e';
    return [id, hs.map(h => ({ ...h, strokes: best ? 3 : 5, putts: best ? 1 : 2 }))];
  }));
  const settlePool = (cfg: BetConfig) => calculateAllBets([...g1, ...g2], poolScores, saved(cfg), course);
  const poolConfig = (key: string, baseOver: object, g2Over?: object) => config({
    [key]: { ...(defaultBetConfig as any)[key], enabled: true, ...baseOver },
    groupBetOverrides: g2Over ? { g2: { [key]: g2Over } } : {},
  } as any);

  it.each(pools)('%s: a group that switches it off is out of the pool and Group 1 keeps competing', key => {
    expect(groupsPaid(settlePool(poolConfig(key, {})))).toEqual(['g1', 'g2']);
    expect(groupsPaid(settlePool(poolConfig(key, {}, { enabled: false, participantIds: [] })))).toEqual(['g1']);
  });

  it.each(pools)('%s: a group can play it alone, with its own amount, when Group 1 has it off', key => {
    const rows = settlePool(poolConfig(key, { enabled: false, participantIds: [] }, { enabled: true, participantIds: undefined, amount: 30 }));
    expect(groupsPaid(rows)).toEqual(['g2']);
    expect(Math.max(...rows.map(r => r.amount))).toBe(30);
  });

  it.each(pools)('%s: a player unticked in the matrix does not pay', key => {
    const rows = settlePool(poolConfig(key, { participantIds: ['a', 'b', 'c'] }));
    expect(rows.some(r => r.playerId === 'd')).toBe(false);
    expect(groupsPaid(rows)).toEqual(['g1', 'g2']);
  });
});

describe('Any group can switch on its own bets', () => {
  it.each(['matchPlay', 'bloques', 'rayas', 'medal', 'pressures', 'skins', 'coneja', 'skinsGrupal'] as const)('%s on only for Group 2', key => {
    const cfg = saved(config({
      [key]: { ...(defaultBetConfig as any)[key], enabled: false, participantIds: [] },
      groupBetOverrides: { g2: { [key]: { enabled: true, participantIds: undefined } } },
    } as any));
    const rows = calculateAllBets([...g1, ...g2], scores, cfg, course, 1, new Set(Array.from({ length: 18 }, (_, i) => i + 1)));
    expect(groupsPaid(rows)).toEqual(['g2']);
  });

  it('Match Play uses the amount the group set', () => {
    const cfg = config({ matchPlay: { ...defaultBetConfig.matchPlay, enabled: true, amount: 50 } as any, groupBetOverrides: { g2: { matchPlay: { amount: 80 } } } as any });
    const win = (a: string, b: string) => settle(cfg).find(s => s.playerId === a && s.vsPlayer === b)!.amount;
    expect([win('a', 'c'), win('e', 'g')]).toEqual([50, 80]);
  });

  it('Carritos on only for Group 2', () => {
    expect(betIds(config({
      carritosTeams: [carrito('c1', ['a', 'b'], ['c', 'd']), carrito('c2', ['e', 'f'], ['g', 'h'])] as any,
      groupBetOverrides: { g2: { carritos: { enabled: true } } } as any,
    }))).toEqual(['c2']);
  });

  it('Sixes, Vegas and Nines settle for every group, and each group switches its own', () => {
    const sixes = (id: string, [a, b, c, d]: string[]) => ({ id, scoringMode: 'lowBall', cobro: 'per_set', amount: 100, useHandicap: false,
      sets: [1, 2, 3].map(setNumber => ({ setNumber, team1: [a, b], team2: [c, d] })) });
    const vegas = (id: string, [a, b, c, d]: string[]) => ({ id, valuePerPoint: 10, useHandicap: false, birdieMultiplier: false, variant: 'fixed', playerAId: a, playerBId: b, playerCId: c, playerDId: d });
    const all = [...g1, ...g2];
    const cfg = config({
      sixesBets: [sixes('s1', ['a', 'b', 'c', 'd']), sixes('s2', ['e', 'f', 'g', 'h'])] as any,
      vegasBets: [vegas('v1', ['a', 'b', 'c', 'd']), vegas('v2', ['e', 'f', 'g', 'h'])] as any,
      ninesBets: [{ id: 'n1', valuePerPoint: 10, playerIds: ['a', 'b', 'c'] }, { id: 'n2', valuePerPoint: 10, playerIds: ['e', 'f', 'g'] }],
    });
    const paid = (c: BetConfig) => [settleSixesMatches, settleVegasMatches, settleNinesMatches].map(f => groupsPaid(f(all, scores, c, course, 1)));
    expect(paid(cfg)).toEqual([['g1', 'g2'], ['g1', 'g2'], ['g1', 'g2']]);
    const g2Off = { ...cfg, groupBetOverrides: { g2: { sixesEnabled: false, vegasEnabled: false } } } as BetConfig;
    expect(paid(g2Off).slice(0, 2)).toEqual([['g1'], ['g1']]);
    const onlyG2 = { ...cfg, sixesEnabled: false, vegasEnabled: false, groupBetOverrides: { g2: { sixesEnabled: true, vegasEnabled: true } } } as BetConfig;
    expect(paid(onlyG2).slice(0, 2)).toEqual([['g2'], ['g2']]);
  });
});

describe('The dashboard matches the engine for every group', () => {
  const groups = [{ id: 'g2', groupNumber: 2, players: g2 }] as any;
  const everything = () => {
    const on = (key: string) => ({ ...(defaultBetConfig as any)[key], enabled: true });
    const off = (key: string) => ({ ...(defaultBetConfig as any)[key], enabled: false, participantIds: [] });
    return saved(config({
      rayas: off('rayas'), matchPlay: off('matchPlay'), bloques: off('bloques'), coneja: off('coneja'),
      medalGeneral: on('medalGeneral'), stableford: on('stableford'),
      groupBetOverrides: { g2: {
        rayas: { enabled: true, frontValue: 40 }, matchPlay: { enabled: true, amount: 80 }, bloques: { enabled: true, amountPerBlock: 70 }, coneja: { enabled: true, amount: 60 },
        medalGeneral: { enabled: false, participantIds: [] }, stableford: { enabled: false, participantIds: [] },
      } },
    } as any));
  };
  it.each([['a', g1], ['e', g2]] as const)('balance of %s equals the engine total', async (id, group) => {
    const cfg = everything();
    const rows = calculateAllBets([...g1, ...g2], scores, cfg, course, 1, new Set(Array.from({ length: 18 }, (_, i) => i + 1)));
    const expected = rows.filter(r => r.playerId === id && group.some(p => p.id === r.vsPlayer)).reduce((sum, r) => sum + r.amount, 0);
    expect(expected).toBeGreaterThan(0);
    show(cfg, { playerGroups: groups, basePlayerId: id });
    await waitFor(() => expect((document.body.textContent ?? '').replace(/,/g, '')).toContain(`+$${expected}`));
  });
});
