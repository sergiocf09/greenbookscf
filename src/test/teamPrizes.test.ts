import { describe, it, expect } from 'vitest';
import type { DayStanding } from '@/lib/leaderboardAggregation';
import { buildTeamStandings, type TeamDef, type TeamPlayer } from '@/lib/teamStandings';
import { teamCandidates } from '@/lib/prizeCandidates';
import { computePrizePayouts } from '@/lib/leaderboardPrizes';
import { perPlayerShare, teamInitials, teamResultStats } from '@/lib/teamPrizes';
import type { PrizeConfig, PrizePool } from '@/types/leaderboard';

const ds = (id: string, gross: number, net: number, stb: number, holes = 18): DayStanding => ({
  participantId: id, profile_id: null,
  grossTotal: 72 + gross, netTotal: 72 + net, grossVsPar: gross, netVsPar: net,
  stablefordTotal: stb, holesPlayed: holes, position: 0,
});
const player = (id: string, team: string | null): TeamPlayer => ({ id, cup_team_id: team, handicap_for_leaderboard: 10 });
const teams: TeamDef[] = [
  { id: 'T1', name: 'Equipo 1', color: '#111' },
  { id: 'T2', name: 'Equipo 2', color: '#222' },
  { id: 'T3', name: 'Equipo 3', color: '#333' },
];
const nine = ['a', 'b', 'c'].map(p => player(p, 'T1'))
  .concat(['d', 'e', 'f'].map(p => player(p, 'T2')))
  .concat(['g', 'h', 'i'].map(p => player(p, 'T3')));
/** One day where every member of a team shoots the same (gross, net, stb). */
const dayOf = (perTeam: Record<string, [number, number, number]>, short: Record<string, number> = {}) =>
  nine.map(p => {
    const [g, n, s] = perTeam[p.cup_team_id as string];
    return ds(p.id, g, n, s, short[p.id] ?? 18);
  });
const rowsFor = (
  standingsByDay: Record<number, DayStanding[]>,
  opts: { aggregation?: 'sum' | 'best_n'; best_n?: number; configuredDays?: number[]; expected?: Record<number, number> } = {},
) => buildTeamStandings({
  teams, participants: nine, teamSize: 3, sortMode: 'net', standingsByDay,
  rules: { aggregation: opts.aggregation ?? 'sum', best_n: opts.best_n },
  expectedHolesByDay: opts.expected ?? Object.fromEntries(Object.keys(standingsByDay).map(d => [Number(d), 18])),
  configuredDays: opts.configuredDays ?? Object.keys(standingsByDay).map(Number),
});
const byId = <T extends { participantId: string }>(list: T[]) => Object.fromEntries(list.map(c => [c.participantId, c]));

const pool = (p: Partial<PrizePool> & { id: string }): PrizePool => ({
  mode: 'net', categoryId: null, label: p.id, tiers: [], excludeWinnersOf: [], ...p,
});
const cfg = (pools: PrizePool[], totalPool: number | null = null): PrizeConfig => ({
  totalPool, categories: [], assignments: {}, pools, manualExclusions: [],
});

describe('teamCandidates', () => {
  it('uses the team id and the summed team metrics in the three modes', () => {
    const rows = rowsFor({ 1: dayOf({ T1: [5, 1, 30], T2: [8, 2, 28], T3: [10, 4, 25] }) });
    const c = byId(teamCandidates({ rows, aggregation: 'sum' }));
    expect(c.T1).toEqual({ participantId: 'T1', completed: true, metrics: { gross: 15, net: 3, stableford: 90 } });
    expect(c.T3.metrics).toEqual({ gross: 30, net: 12, stableford: 75 });
  });

  it('a team with one member short of holes is not eligible', () => {
    const rows = rowsFor({ 1: dayOf({ T1: [5, 1, 30], T2: [0, -5, 40], T3: [10, 4, 25] }, { f: 9 }) });
    const c = byId(teamCandidates({ rows, aggregation: 'sum' }));
    expect(c.T1.completed).toBe(true);
    expect(c.T2.completed).toBe(false);
  });

  it('a configured day without a linked round leaves every team incomplete', () => {
    const rows = rowsFor(
      { 1: dayOf({ T1: [5, 1, 30], T2: [8, 2, 28], T3: [10, 4, 25] }) },
      { configuredDays: [1, 2], expected: { 1: 18 } },
    );
    expect(teamCandidates({ rows, aggregation: 'sum' }).every(c => !c.completed)).toBe(true);
  });

  it('best_n reads the best-N accumulated values of the team', () => {
    const rows = rowsFor(
      { 1: dayOf({ T1: [5, 1, 30], T2: [8, 2, 28], T3: [10, 4, 25] }), 2: dayOf({ T1: [9, 3, 26], T2: [2, 0, 33], T3: [10, 4, 25] }) },
      { aggregation: 'best_n', best_n: 1 },
    );
    const c = byId(teamCandidates({ rows, aggregation: 'best_n' }));
    expect(c.T1.metrics).toEqual({ gross: 15, net: 3, stableford: 90 });
    expect(c.T2.metrics).toEqual({ gross: 6, net: 0, stableford: 99 });
    expect(c.T1.completed).toBe(true);
  });

  it('projection counts any team with holes played, never a team without scores', () => {
    const day = dayOf({ T1: [5, 1, 30], T2: [0, -5, 40], T3: [0, 0, 0] }, { f: 9 }).filter(s => !['g', 'h', 'i'].includes(s.participantId));
    const rows = rowsFor({ 1: day });
    const c = byId(teamCandidates({ rows, aggregation: 'sum', projection: true }));
    expect(c.T1.completed).toBe(true);
    expect(c.T2.completed).toBe(true);
    expect(c.T3.completed).toBe(false);
  });

  it('live payouts rank teams with confirmed holes before they finish, and skip a team short of players', () => {
    // Every team is 9 holes in: nobody is complete, but the provisional view already pays.
    const day = dayOf({ T1: [5, 1, 30], T2: [0, -5, 40], T3: [10, 4, 25] }, { f: 9, a: 9, g: 9 }).filter(s => s.participantId !== 'i');
    const rows = rowsFor({ 1: day });
    expect(teamCandidates({ rows, aggregation: 'sum' }).every(c => !c.completed)).toBe(true);
    const live = computePrizePayouts({
      config: cfg([pool({ id: 'net', tiers: [{ place: 1, amount: 600 }, { place: 2, amount: 300 }] })]), awards: [],
      candidates: teamCandidates({ rows, aggregation: 'sum', projection: true, teamSize: 3 }),
    });
    expect(live.pools[0].rows.map(r => [r.participantId, r.amount])).toEqual([['T2', 600], ['T1', 300]]);
    // Teams of 3 in a tournament set to 4 per team are short of players: no provisional payout.
    expect(teamCandidates({ rows, aggregation: 'sum', projection: true, teamSize: 4 }).some(c => c.completed)).toBe(false);
  });
});

describe('team payouts with the existing prize engine', () => {
  it('a tie for 1st adds the tied places and splits them', () => {
    const rows = rowsFor({ 1: dayOf({ T1: [5, 1, 30], T2: [8, 1, 28], T3: [10, 4, 25] }) });
    const res = computePrizePayouts({
      config: cfg([pool({ id: 'net', tiers: [{ place: 1, amount: 600 }, { place: 2, amount: 300 }] })]),
      awards: [], candidates: teamCandidates({ rows, aggregation: 'sum' }),
    });
    const r = byId(res.pools[0].rows);
    expect(r.T1).toMatchObject({ rank: 1, tied: true, tiedCount: 2, amount: 450 });
    expect(r.T2).toMatchObject({ rank: 1, tied: true, amount: 450 });
    expect(r.T3).toBeUndefined();
    expect(res.totalAllocated).toBe(900);
  });

  it('the whole pool is handed out among complete teams; places without a complete team stay unallocated', () => {
    const tiers = [{ place: 1, amount: 1000 }, { place: 2, amount: 600 }, { place: 3, amount: 400 }];
    const full = computePrizePayouts({
      config: cfg([pool({ id: 'net', tiers })], 2000), awards: [],
      candidates: teamCandidates({ rows: rowsFor({ 1: dayOf({ T1: [5, 1, 30], T2: [8, 2, 28], T3: [10, 4, 25] }) }), aggregation: 'sum' }),
    });
    expect(full.byParticipant.map(p => [p.participantId, p.total])).toEqual([['T1', 1000], ['T2', 600], ['T3', 400]]);
    expect(full.totalAllocated).toBe(2000);
    expect(full.totalUnallocated).toBe(0);

    // T2 has the best score but one member is short: it is not paid and its place is not handed down for free.
    const short = computePrizePayouts({
      config: cfg([pool({ id: 'net', tiers })], 2000), awards: [],
      candidates: teamCandidates({ rows: rowsFor({ 1: dayOf({ T1: [5, 1, 30], T2: [0, -9, 45], T3: [10, 4, 25] }, { f: 9 }) }), aggregation: 'sum' }),
    });
    expect(short.byParticipant.map(p => [p.participantId, p.total])).toEqual([['T1', 1000], ['T3', 600]]);
    expect(short.totalUnallocated).toBe(400);
  });

  it('a pool can exclude the winners of an earlier pool', () => {
    const rows = rowsFor({ 1: dayOf({ T1: [5, 1, 30], T2: [8, 2, 28], T3: [10, 4, 25] }) });
    const res = computePrizePayouts({
      config: cfg([
        pool({ id: 'net', mode: 'net', tiers: [{ place: 1, amount: 500 }] }),
        pool({ id: 'gross', mode: 'gross', tiers: [{ place: 1, amount: 300 }], excludeWinnersOf: ['net'] }),
      ]),
      awards: [], candidates: teamCandidates({ rows, aggregation: 'sum' }),
    });
    expect(res.pools[0].rows.map(r => r.participantId)).toEqual(['T1']);
    expect(res.pools[1].rows.map(r => r.participantId)).toEqual(['T2']);
  });

  it('stableford pools rank teams by most points', () => {
    const rows = rowsFor({ 1: dayOf({ T1: [5, 1, 30], T2: [8, 2, 36], T3: [10, 4, 25] }) });
    const res = computePrizePayouts({
      config: cfg([pool({ id: 'stb', mode: 'stableford', tiers: [{ place: 1, amount: 900 }] })]),
      awards: [], candidates: teamCandidates({ rows, aggregation: 'sum' }),
    });
    expect(res.pools[0].rows[0]).toMatchObject({ participantId: 'T2', amount: 900 });
  });
});

describe('team prize display helpers', () => {
  it('team badge', () => {
    expect(teamInitials('Equipo 1')).toBe('E1');
    expect(teamInitials('Equipo 12')).toBe('E12');
    expect(teamInitials('Los Tigres')).toBe('LT');
    expect(teamInitials('Aguilas')).toBe('AG');
    expect(teamInitials('')).toBe('EQ');
  });
  it('reference share per player is an equal split in whole pesos', () => {
    expect(perPlayerShare(900, 3)).toBe(300);
    expect(perPlayerShare(1000, 3)).toBe(333);
    expect(perPlayerShare(0, 3)).toBe(0);
    expect(perPlayerShare(500, 0)).toBe(0);
  });
  it('team results match the team table values; teams have no handicap', () => {
    const rows = rowsFor({ 1: dayOf({ T1: [5, -1, 30], T2: [0, 0, 28], T3: [10, 4, 25] }) });
    const st = teamResultStats(rows, 'sum');
    expect(st.T1).toEqual({ hcp: null, results: { gross: '+15', net: '-3', stableford: '90' } });
    expect(st.T2.results.net).toBe('E');
  });
});
