import { describe, it, expect } from 'vitest';
import type { DayStanding } from '@/lib/leaderboardAggregation';
import {
  buildTeamStandings, randomAssign, resolveTeamConfig, snakeAssign, teamCountFor,
  type TeamDef, type TeamPlayer,
} from '@/lib/teamStandings';

const ds = (id: string, gross: number, net: number, stb: number, holes = 18): DayStanding => ({
  participantId: id, profile_id: null,
  grossTotal: 72 + gross, netTotal: 72 + net, grossVsPar: gross, netVsPar: net,
  stablefordTotal: stb, holesPlayed: holes, position: 0,
});
const player = (id: string, team: string | null, hcp = 10): TeamPlayer => ({ id, cup_team_id: team, handicap_for_leaderboard: hcp });
const teams: TeamDef[] = [
  { id: 'T1', name: 'Equipo 1', color: '#111' },
  { id: 'T2', name: 'Equipo 2', color: '#222' },
];
const six = [player('a', 'T1'), player('b', 'T1'), player('c', 'T1'), player('d', 'T2'), player('e', 'T2'), player('f', 'T2')];
const day = (rows: Array<[string, number, number, number, number?]>) => rows.map(r => ds(...r));

const base = { teams, participants: six, teamSize: 3, rules: { aggregation: 'sum' as const } };

describe('resolveTeamConfig / teamCountFor', () => {
  it('absent config means no teams', () => {
    expect(resolveTeamConfig({ days: [] }).enabled).toBe(false);
    expect(resolveTeamConfig(null).enabled).toBe(false);
  });
  it('reads a valid config and rejects other sizes', () => {
    expect(resolveTeamConfig({ team_config: { enabled: true, team_size: 3 } })).toEqual({ enabled: true, team_size: 3 });
    expect(resolveTeamConfig({ team_config: { enabled: true, team_size: 5 } }).enabled).toBe(false);
  });
  it('number of teams is ceil(players / size)', () => {
    expect(teamCountFor(18, 3)).toBe(6);
    expect(teamCountFor(17, 3)).toBe(6);
    expect(teamCountFor(0, 3)).toBe(0);
  });
});

describe('buildTeamStandings', () => {
  const d1 = day([['a', 5, 1, 34], ['b', 10, 2, 33], ['c', 15, 3, 32], ['d', 4, 0, 36], ['e', 8, -1, 37], ['f', 20, 6, 28]]);

  it('team result is the sum of its 3 members in gross, net and stableford (1 day)', () => {
    const run = (sortMode: 'gross' | 'net' | 'stableford') =>
      buildTeamStandings({ ...base, standingsByDay: { 1: d1 }, expectedHolesByDay: { 1: 18 }, sortMode });
    const gross = run('gross');
    expect(gross.map(r => [r.teamId, r.total, r.position])).toEqual([['T1', 30, 1], ['T2', 32, 2]]);
    const net = run('net');
    expect(net.map(r => [r.teamId, r.total, r.position])).toEqual([['T2', 5, 1], ['T1', 6, 2]]);
    const stb = run('stableford');
    expect(stb.map(r => [r.teamId, r.total, r.position])).toEqual([['T2', 101, 1], ['T1', 99, 2]]);
    expect(gross[0].days[1]).toMatchObject({ grossVsPar: 30, netVsPar: 6, stablefordTotal: 99, holesPlayed: 54, grossTotal: 246 });
    expect(gross.every(r => r.complete)).toBe(true);
  });

  it('adds days with aggregation sum (2 and 3 days)', () => {
    const d2 = day([['a', 1, 0, 36], ['b', 1, 0, 36], ['c', 1, 0, 36], ['d', 2, 1, 35], ['e', 2, 1, 35], ['f', 2, 1, 35]]);
    const d3 = day([['a', 0, 0, 36], ['b', 0, 0, 36], ['c', 0, 0, 36], ['d', -5, -5, 41], ['e', 0, 0, 36], ['f', 0, 0, 36]]);
    const two = buildTeamStandings({ ...base, standingsByDay: { 1: d1, 2: d2 }, expectedHolesByDay: { 1: 18, 2: 18 }, sortMode: 'gross' });
    expect(two.map(r => [r.teamId, r.total])).toEqual([['T1', 33], ['T2', 38]]);
    const three = buildTeamStandings({ ...base, standingsByDay: { 1: d1, 2: d2, 3: d3 }, expectedHolesByDay: { 1: 18, 2: 18, 3: 18 }, sortMode: 'gross' });
    expect(three.map(r => [r.teamId, r.total])).toEqual([['T1', 33], ['T2', 33]]);
    expect(three.map(r => r.position)).toEqual([1, 1]);
  });

  it('best_n keeps the best N team days', () => {
    const d2 = day([['a', 1, 0, 36], ['b', 1, 0, 36], ['c', 1, 0, 36], ['d', 2, 1, 35], ['e', 2, 1, 35], ['f', 2, 1, 35]]);
    const d3 = day([['a', 9, 9, 20], ['b', 9, 9, 20], ['c', 9, 9, 20], ['d', 0, 0, 36], ['e', 0, 0, 36], ['f', 0, 0, 36]]);
    const input = { ...base, rules: { aggregation: 'best_n' as const, best_n: 2 }, standingsByDay: { 1: d1, 2: d2, 3: d3 }, expectedHolesByDay: { 1: 18, 2: 18, 3: 18 } };
    // T1 days gross: 30, 3, 27 -> best 2 = 30;  T2: 32, 6, 0 -> 6
    expect(buildTeamStandings({ ...input, sortMode: 'gross' }).map(r => [r.teamId, r.total])).toEqual([['T2', 6], ['T1', 30]]);
    // stableford T1: 99, 108, 60 -> 207;  T2: 101, 105, 108 -> 213
    expect(buildTeamStandings({ ...input, sortMode: 'stableford' }).map(r => [r.teamId, r.total])).toEqual([['T2', 213], ['T1', 207]]);
  });

  it('ties share the position and the next team skips it (1, 1, 3)', () => {
    const three: TeamDef[] = [...teams, { id: 'T3', name: 'Equipo 3', color: '#333' }];
    const parts = [player('a', 'T1'), player('b', 'T2'), player('c', 'T3')];
    const rows = buildTeamStandings({
      teams: three, participants: parts, teamSize: 1, rules: { aggregation: 'sum' }, sortMode: 'net',
      standingsByDay: { 1: day([['a', 3, 2, 30], ['b', 5, 2, 30], ['c', 9, 4, 28]]) }, expectedHolesByDay: { 1: 18 },
    });
    expect(rows.map(r => [r.teamId, r.position])).toEqual([['T1', 1], ['T2', 1], ['T3', 3]]);
  });

  it('an incomplete team never ranks above a complete one, even with a better sum', () => {
    // T2 is missing player f: its sum (12) looks better than T1 (30).
    const partialDay = day([['a', 5, 1, 34], ['b', 10, 2, 33], ['c', 15, 3, 32], ['d', 4, 0, 36], ['e', 8, -1, 37], ['f', 0, 0, 0, 0]]);
    const rows = buildTeamStandings({ ...base, standingsByDay: { 1: partialDay }, expectedHolesByDay: { 1: 18 }, sortMode: 'gross' });
    expect(rows.map(r => [r.teamId, r.complete, r.position, r.total])).toEqual([
      ['T1', true, 1, 30],
      ['T2', false, null, 12],
    ]);
    expect([rows[1].minHoles, rows[1].maxHoles]).toEqual([0, 18]);
  });

  it('a member still on the course keeps the team in play', () => {
    const live = day([['a', 5, 1, 34], ['b', 10, 2, 33], ['c', 15, 3, 32], ['d', 4, 0, 36], ['e', 8, -1, 37], ['f', 2, 1, 16, 9]]);
    const rows = buildTeamStandings({ ...base, standingsByDay: { 1: live }, expectedHolesByDay: { 1: 18 }, sortMode: 'net' });
    const t2 = rows.find(r => r.teamId === 'T2')!;
    expect(t2.complete).toBe(false);
    expect([t2.minHoles, t2.maxHoles]).toEqual([9, 18]);
    expect(rows[0].teamId).toBe('T1');
  });

  it('while no team is complete, all are ordered by the metric with a provisional rank', () => {
    const live = day([['a', 1, 0, 10, 9], ['b', 1, 0, 10, 9], ['c', 1, 0, 10, 9], ['d', 0, 0, 12, 9], ['e', 0, 0, 12, 9], ['f', 0, 0, 12, 9]]);
    const rows = buildTeamStandings({ ...base, standingsByDay: { 1: live }, expectedHolesByDay: { 1: 18 }, sortMode: 'gross' });
    expect(rows.map(r => [r.teamId, r.complete, r.position])).toEqual([['T2', false, 1], ['T1', false, 2]]);
  });

  it('a team needs every day that has a round to be complete', () => {
    const d2 = day([['a', 1, 0, 36], ['b', 1, 0, 36], ['c', 1, 0, 36], ['d', 2, 1, 35], ['e', 2, 1, 35]]);
    const rows = buildTeamStandings({ ...base, standingsByDay: { 1: d1, 2: d2 }, expectedHolesByDay: { 1: 18, 2: 18 }, sortMode: 'gross' });
    expect(rows.map(r => [r.teamId, r.complete])).toEqual([['T1', true], ['T2', false]]);
  });

  it('2-day tournament: a round only on day 1 keeps every team in play, both days make it complete', () => {
    const d2 = day([['a', 1, 0, 36], ['b', 1, 0, 36], ['c', 1, 0, 36], ['d', 2, 1, 35], ['e', 2, 1, 35], ['f', 2, 1, 35]]);
    const onlyDay1 = buildTeamStandings({
      ...base, standingsByDay: { 1: d1 }, expectedHolesByDay: { 1: 18 }, configuredDays: [1, 2], sortMode: 'gross',
    });
    expect(onlyDay1.map(r => [r.teamId, r.complete, r.position])).toEqual([['T1', false, 1], ['T2', false, 2]]);
    const bothDays = buildTeamStandings({
      ...base, standingsByDay: { 1: d1, 2: d2 }, expectedHolesByDay: { 1: 18, 2: 18 }, configuredDays: [1, 2], sortMode: 'gross',
    });
    expect(bothDays.map(r => [r.teamId, r.complete, r.position])).toEqual([['T1', true, 1], ['T2', true, 2]]);
  });

  it('ignores a player without team', () => {
    const parts = [...six, player('z', null)];
    const withZ = day([...d1.map(s => [s.participantId, s.grossVsPar, s.netVsPar, s.stablefordTotal] as [string, number, number, number]), ['z', -10, -10, 50]]);
    const rows = buildTeamStandings({ ...base, participants: parts, standingsByDay: { 1: withZ }, expectedHolesByDay: { 1: 18 }, sortMode: 'gross' });
    expect(rows.map(r => [r.teamId, r.total])).toEqual([['T1', 30], ['T2', 32]]);
    expect(rows.flatMap(r => r.members.map(m => m.participantId))).not.toContain('z');
  });

  it('a removed member leaves the team incomplete and out of its sum', () => {
    // f was removed from the tournament: not in the active participants any more.
    const rows = buildTeamStandings({ ...base, participants: six.filter(p => p.id !== 'f'), standingsByDay: { 1: d1 }, expectedHolesByDay: { 1: 18 }, sortMode: 'gross' });
    const t2 = rows.find(r => r.teamId === 'T2')!;
    expect(t2.members).toHaveLength(2);
    expect(t2.total).toBe(12);
    expect(t2.complete).toBe(false);
    expect(rows[0].teamId).toBe('T1');
  });

  it('teams without scores go last with no total', () => {
    const rows = buildTeamStandings({ ...base, standingsByDay: {}, expectedHolesByDay: {}, sortMode: 'net' });
    expect(rows.map(r => [r.teamId, r.total, r.position, r.complete])).toEqual([['T1', null, null, false], ['T2', null, null, false]]);
  });
});

describe('snakeAssign (Balancear por HCP)', () => {
  const players = Array.from({ length: 18 }, (_, i) => ({ id: `p${String(i + 1).padStart(2, '0')}`, handicap_for_leaderboard: i + 1 }));
  const ids = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6'];

  it('deals 1..N then N..1 so the best players are spread', () => {
    const m = snakeAssign(players, ids, 3);
    expect(['p01', 'p02', 'p06', 'p07', 'p08', 'p12', 'p13', 'p18'].map(p => m.get(p))).toEqual(
      ['T1', 'T2', 'T6', 'T6', 'T5', 'T1', 'T1', 'T6']);
  });
  it('fills every team to the fixed size with balanced handicap totals', () => {
    const m = snakeAssign(players, ids, 3);
    const sums = ids.map(t => players.filter(p => m.get(p.id) === t).reduce((s, p) => s + p.handicap_for_leaderboard, 0));
    expect(ids.map(t => players.filter(p => m.get(p.id) === t).length)).toEqual([3, 3, 3, 3, 3, 3]);
    expect(Math.max(...sums) - Math.min(...sums)).toBeLessThanOrEqual(5);
  });
  it('never exceeds the size and leaves the surplus unassigned', () => {
    const m = snakeAssign(players, ['T1', 'T2'], 3);
    expect(m.size).toBe(6);
    expect([...m.keys()].sort()).toEqual(['p01', 'p02', 'p03', 'p04', 'p05', 'p06']);
  });
  it('17 players in teams of 3 leave one short team', () => {
    const m = snakeAssign(players.slice(0, 17), ids, 3);
    expect(ids.map(t => [...m.values()].filter(v => v === t).length).sort()).toEqual([2, 3, 3, 3, 3, 3]);
  });
});

describe('randomAssign (Sorteo)', () => {
  const players = Array.from({ length: 18 }, (_, i) => ({ id: `p${i}` }));
  const ids = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6'];
  const seeded = (seed: number) => () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };

  it('assigns everyone respecting the team size', () => {
    const m = randomAssign(players, ids, 3, seeded(7));
    expect(m.size).toBe(18);
    expect(ids.map(t => [...m.values()].filter(v => v === t).length)).toEqual([3, 3, 3, 3, 3, 3]);
  });
  it('different draws give different teams', () => {
    const a = randomAssign(players, ids, 3, seeded(1));
    const b = randomAssign(players, ids, 3, seeded(99));
    expect(players.some(p => a.get(p.id) !== b.get(p.id))).toBe(true);
  });
  it('never exceeds the size when there are more players than seats', () => {
    const m = randomAssign(players, ['T1', 'T2'], 4, seeded(3));
    expect(m.size).toBe(8);
    expect(['T1', 'T2'].map(t => [...m.values()].filter(v => v === t).length)).toEqual([4, 4]);
  });
});
