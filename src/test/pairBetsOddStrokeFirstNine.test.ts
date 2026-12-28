import { describe, it, expect } from 'vitest';

import { calculateStrokesPerHole } from '@/lib/handicapUtils';
import { computeCarritosStrokesResult } from '@/lib/bets/carritosStrokes';
import { buildVegasSetResults } from '@/lib/bets/vegas';
import { calculateAllBets } from '@/lib/betCalculations';
import { defaultBetConfig } from '@/components/setup/bets/defaultBetConfig';
import { defaultMarkerState, type BetConfig, type GolfCourse, type Player, type PlayerScore, type VegasConfig } from '@/types/golf';

/** Stroke index = hole number, so the lowest SI of each nine are its first holes. */
const course: GolfCourse = {
  id: 'c', name: 'Test', location: '',
  holes: Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, handicapIndex: i + 1 })),
};
const players: Player[] = ['a', 'b', 'c', 'd'].map(id => ({
  id, name: `${id.toUpperCase()} Uno`, initials: id.toUpperCase(), color: '', handicap: 0,
}));

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

const build = (holes: number[], grossFor: (h: number) => Record<string, number>) =>
  new Map<string, PlayerScore[]>(players.map(p => [p.id, holes.map(h => {
    const strokes = grossFor(h)[p.id];
    return {
      playerId: p.id, holeNumber: h, strokes, putts: 2, netScore: strokes, strokesReceived: 0,
      confirmed: true, markers: { ...defaultMarkerState },
    };
  })]));

/**
 * Holes 10-13: everyone makes 5 (team A wins them with the stroke).
 * Hole 14: everyone makes 4 — decided ONLY by the extra stroke.
 * Holes 15-18: team B makes 4 (team B wins them).
 * A 5th stroke on the played nine gives team A the segment; a 4th leaves it tied.
 */
const decisiveHole14 = (holes: number[]) => build(holes, (h) => {
  if (h === 14) return { a: 4, b: 4, c: 4, d: 4 };
  if (h >= 15) return { a: 5, b: 5, c: 4, d: 4 };
  return { a: 5, b: 5, c: 5, d: 5 };
});

const foursome = (hcpA: number): BetConfig => ({
  ...defaultBetConfig,
  roundHoles: 9,
  teamPressures: {
    enabled: true,
    bets: [{
      id: 'f1', enabled: true, teamA: ['a', 'b'], teamB: ['c', 'd'],
      scoringType: 'matchOnly', continua: true,
      frontAmount: 0, backAmount: 0, totalAmount: 100, openingThreshold: 2,
      teamHandicaps: { a: hcpA, b: 0, c: 0, d: 0 },
    }],
  } as any,
});

const carritosPoints = (hcpA: number): BetConfig => ({
  ...defaultBetConfig,
  roundHoles: 9,
  carritos: { ...defaultBetConfig.carritos, enabled: true },
  carritosTeams: [{
    id: 'c1', teamA: ['a', 'b'], teamB: ['c', 'd'], frontAmount: 100, backAmount: 0, totalAmount: 0,
    scoringType: 'lowBall', scoringMethod: 'points', teamHandicaps: { a: hcpA, b: 0, c: 0, d: 0 }, enabled: true,
  }],
});

const moneyFor = (cfg: BetConfig, scores: Map<string, PlayerScore[]>, betId: string) =>
  calculateAllBets(players, scores, cfg, course, 10)
    .filter(s => s.betId === betId && s.playerId === 'a')
    .reduce((sum, s) => sum + s.amount, 0);

describe('Odd handicap advantage in pair bets starts on the nine played first', () => {
  it('helper: with 9 strokes and a start at 10, holes 10-14 get 5 and holes 1-9 get 4', () => {
    const from10 = calculateStrokesPerHole(9, course, 10);
    expect(range(10, 14).every(h => from10[h - 1] === 1)).toBe(true);
    expect(range(15, 18).every(h => from10[h - 1] === 0)).toBe(true);
    expect(range(1, 4).every(h => from10[h - 1] === 1)).toBe(true);
    expect(range(5, 9).every(h => from10[h - 1] === 0)).toBe(true);

    const from1 = calculateStrokesPerHole(9, course, 1);
    expect(range(1, 5).every(h => from1[h - 1] === 1)).toBe(true);
    expect(range(10, 13).every(h => from1[h - 1] === 1)).toBe(true);
    expect(from1[13]).toBe(0); // hole 14
  });

  it('Medal por Parejas: hole 14 receives the extra stroke when the round starts at 10', () => {
    const scores = build(range(10, 18), () => ({ a: 5, b: 5, c: 5, d: 5 }));
    const result = computeCarritosStrokesResult({
      teamA: ['a', 'b'], teamB: ['c', 'd'], scoringType: 'lowBall',
      handicaps: { a: 9, b: 0, c: 0, d: 0 },
      course, startingHole: 10, roundHoles: 9,
      confirmedScores: scores, frontAmount: 100, backAmount: 0, totalAmount: 0,
    });
    const hole14 = result.holeDetailsFront.find(d => d?.holeNumber === 14);
    expect(hole14?.hcpA1).toBe(1);
    expect(result.holeDetailsFront.filter(d => d?.hcpA1 === 1)).toHaveLength(5);
  });

  it('Foursome: the 5th stroke on the played nine decides the match', () => {
    const scores = decisiveHole14(range(10, 18));
    expect(moneyFor(foursome(9), scores, 'f1')).toBeGreaterThan(0);
    expect(moneyFor(foursome(8), scores, 'f1')).toBe(0);
  });

  it('Carritos (points): the 5th stroke on the played nine decides the segment', () => {
    const scores = decisiveHole14(range(10, 18));
    expect(moneyFor(carritosPoints(9), scores, 'c1')).toBeGreaterThan(0);
    expect(moneyFor(carritosPoints(8), scores, 'c1')).toBe(0);
  });

  it('Las Vegas: hole 14 carries a stroke when the round starts at 10, and none when it starts at 1', () => {
    const config: VegasConfig = {
      roundId: 'r', valuePerPoint: 10, useHandicap: true, birdieMultiplier: false,
      variant: 'fixed', playerAId: 'a', playerBId: 'b', playerCId: 'c', playerDId: 'd',
      teamHandicaps: { a: 9, b: 0, c: 0, d: 0 },
    };
    const scores = build(range(1, 18), () => ({ a: 5, b: 5, c: 5, d: 5 }));
    const hole14 = (startingHole: 1 | 10) => buildVegasSetResults(players, scores, config, course, config.teamHandicaps, startingHole)
      .flatMap(s => s.holeDetails)
      .find(d => d.holeNumber === 14);

    // netA is the player's net for the hole: 5 made minus the stroke received.
    expect(hole14(10)?.netA).toBe(4);
    expect(hole14(1)?.netA).toBe(5);
  });
});
