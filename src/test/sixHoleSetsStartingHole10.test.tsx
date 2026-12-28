import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { calculateAllBets } from '@/lib/betCalculations';
import { calculateConejaBets, calculateConejaSetResults, getConejaHoleDisplays } from '@/lib/conejaCalculations';
import { buildSixesSetResults } from '@/lib/bets/sixes';
import { buildNinesHoleDetails } from '@/lib/bets/nines';
import { resolveWolfHole } from '@/lib/bets/wolf';
import { getSetLabel } from '@/lib/handicapUtils';
import { SixesResultsCard } from '@/components/bets/SixesResultsCard';
import { GroupBetsCard } from '@/components/bets/GroupBetsCard';
import { defaultBetConfig } from '@/components/setup/bets/defaultBetConfig';
import { defaultMarkerState, type BetConfig, type GolfCourse, type Player, type PlayerScore } from '@/types/golf';

/** Stroke index = hole number: the odd extra stroke of hcp 1 falls on hole 1 or, from the 10th, on hole 10. */
const course: GolfCourse = {
  id: 'c', name: 'Test', location: '',
  holes: Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, handicapIndex: i + 1 })),
};
const mk = (hcpA = 0): Player[] => ['a', 'b', 'c', 'd'].map(id => ({ id, name: `${id.toUpperCase()} Uno`, initials: id.toUpperCase(), color: '', handicap: id === 'a' ? hcpA : 0 }));
const all = course.holes.map(h => h.number);
const build = (winner: (h: number) => string | null) => new Map<string, PlayerScore[]>(mk().map(p => [p.id, all.map(h => {
  const strokes = winner(h) === p.id ? 3 : 4;
  return { playerId: p.id, holeNumber: h, strokes, putts: 2, netScore: strokes, strokesReceived: 0, confirmed: true, markers: { ...defaultMarkerState } };
})]));
const off = Object.fromEntries(Object.entries(defaultBetConfig).map(([k, v]) =>
  [k, v && typeof v === 'object' && !Array.isArray(v) && 'enabled' in v ? { ...v, enabled: false } : v])) as unknown as BetConfig;
const coneja = { ...off, coneja: { enabled: true, amount: 50, handicapMode: 'individual' } } as unknown as BetConfig;
const sixes = (useHandicap = false) => ({ roundId: 'r', scoringMode: 'lowBall', cobro: 'per_hole', amount: 100, useHandicap,
  sets: [1, 2, 3].map(setNumber => ({ setNumber, team1: ['a', 'b'], team2: ['c', 'd'] })) }) as any;
const tied = build(() => null);

afterEach(cleanup);

describe('6-hole sets when the round starts on hole 10', () => {
  it('are 10-15, 16-3 and 4-9', () => {
    expect([1, 2, 3].map(n => getSetLabel(n as 1, 10))).toEqual(['10–15', '16–3', '4–9']);
    expect([1, 2, 3].map(n => getSetLabel(n as 1, 1))).toEqual(['1–6', '7–12', '13–18']);
  });

  it('Coneja: an empty set carries to the next one PLAYED', () => {
    // Set 1 (10-15) tied; a wins hole 16, first of set 2 (16-3); set 3 (4-9) tied.
    const scores = build(h => (h === 16 ? 'a' : null));
    const won = (start: 1 | 10) => calculateConejaBets(mk(), scores, course, coneja, new Set(all), start)
      .filter(b => b.loserId === 'b').map(b => [b.winnerId, b.accumulatedSets, b.amount]);
    expect(won(10)).toEqual([['a', [1], 50], ['a', [], 50]]);
    // From hole 1, hole 16 is in the last set: it collects the two tied ones.
    expect(won(1)).toEqual([['a', [1, 2], 100], ['a', [], 50]]);
    expect(calculateConejaSetResults(mk(), scores, course, coneja, new Set(all), 10).find(r => r.setNumber === 2 && r.winnerId)?.wonOnHole).toBe(3);
    expect(getConejaHoleDisplays(mk(), scores, course, coneja, new Set(all), 10).map(d => d.holeNumber))
      .toEqual([...all.slice(9), ...all.slice(0, 9)]);
  });

  it('Sixes: each set scores its holes in play order', () => {
    const sets = buildSixesSetResults(mk(), build(h => (h === 2 ? 'a' : null)), sixes(), course, undefined, 10);
    expect(sets.map(s => s.holeDetails.map(d => d.holeNumber))).toEqual([[10, 11, 12, 13, 14, 15], [16, 17, 18, 1, 2, 3], [4, 5, 6, 7, 8, 9]]);
    expect(sets.map(s => s.pointsTeam1)).toEqual([0, 1, 0]);
  });

  it('Sixes card labels the sets in play order', () => {
    const { container } = render(<SixesResultsCard players={mk()} sixesConfig={sixes()} scores={tied} course={course} basePlayerId="a" startingHole={10} />);
    expect(container.textContent).toContain('H10–15');
    expect(container.textContent).toContain('H16–3');
    expect(container.textContent).toContain('H4–9');
  });

  it('a closed round settled by hole number keeps its Coneja card', () => {
    const { container } = render(<GroupBetsCard players={mk()} scores={build(h => (h === 16 ? 'a' : null))} betConfig={coneja} course={course}
      basePlayerId="a" confirmedHoles={new Set(all)} renderSection="grupales" startingHole={10} groupBetsStartingHole={1} />);
    expect(container.textContent).toContain('Sets 1+2 (H16)');
  });
});

describe('odd extra stroke falls on the Front (10-18 when starting on hole 10)', () => {
  const players = mk(1);
  it.each([[1, 1], [10, 10]] as const)('start %i: hole %i decides', (start, hole) => {
    const other = hole === 1 ? 10 : 1;
    const wins = calculateConejaBets(players, tied, course, coneja, new Set(all), start);
    expect(wins.filter(b => b.loserId === 'b').length).toBeGreaterThan(0);
    const six = buildSixesSetResults(players, tied, sixes(true), course, undefined, start).flatMap(s => s.holeDetails);
    expect(six.filter(d => d.pointsTeam1 === 1).map(d => d.holeNumber)).toEqual([hole]);
    const nines = buildNinesHoleDetails(players, tied, { roundId: 'r', valuePerPoint: 1, playerIds: ['a', 'b', 'c'] } as any, course, start);
    expect(nines.filter(d => d.playerScores[0].strokes > 0).map(d => d.holeNumber)).toEqual([hole]);
    const wolf = (h: number) => resolveWolfHole(['a', 'b'], ['c', 'd'], h, players, tied, course, { scoringMode: 'lowBall', useHandicap: true } as any, start).winner;
    expect([wolf(hole), wolf(other)]).toEqual(['wolf', 'tied']);
    const skins = { ...off, skinsGrupal: { enabled: true, modality: 'sinAcumular', frontAmount: 10, backAmount: 100 } } as unknown as BetConfig;
    expect(calculateAllBets(players, tied, skins, course, start).filter(s => s.playerId === 'a' && s.vsPlayer === 'b').map(s => s.betType)).toEqual(['Skins Grupal Front']);
  });

  it('Stableford: the stroke only counts on the hole where it falls', () => {
    const cfg = { ...off, roundHoles: 9, stableford: { ...defaultBetConfig.stableford, enabled: true, amount: 100 } } as BetConfig;
    const nine = new Map([...tied].map(([id, l]) => [id, l.filter(s => s.holeNumber >= 10)]));
    const net = (start: 1 | 10) => calculateAllBets(players, nine, cfg, course, start).filter(s => s.playerId === 'a').reduce((t, s) => t + s.amount, 0);
    expect(net(10)).toBe(300);
    expect(net(1)).toBe(0);
  });
});
