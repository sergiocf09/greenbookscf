/**
 * Tests for Rayas Calculations
 * 
 * These tests verify the logic for:
 * 1. Oyes rayas - absolute closest wins vs ALL rivals (included in Rayas Front/Back)
 * 2. Accumulated Oyes carry-over between holes
 * 3. Front Oyes accumulated pay at Front value when resolved in Back
 * 
 * NOTE: calculateRayasBets folds Oyes into 'Rayas Front' / 'Rayas Back' summaries.
 * It does NOT generate separate 'Rayas Oyes' entries.
 */

import { describe, it, expect } from 'vitest';
import { calculateRayasBets, getRayasDetailForPair } from '@/lib/rayasCalculations';
import { Player, PlayerScore, BetConfig, GolfCourse, defaultMarkerState } from '@/types/golf';
import { defaultBetConfig } from '@/components/setup/BetSetup';

// ============== TEST DATA SETUP ==============

const createTestCourse = (): GolfCourse => ({
  id: 'test-course',
  name: 'Test Golf Course',
  location: 'Test Location',
  holes: [
    // Front 9
    { number: 1, par: 4, handicapIndex: 5 },
    { number: 2, par: 4, handicapIndex: 13 },
    { number: 3, par: 3, handicapIndex: 17 }, // Par 3 - Oyes hole
    { number: 4, par: 5, handicapIndex: 1 },
    { number: 5, par: 4, handicapIndex: 9 },
    { number: 6, par: 3, handicapIndex: 15 }, // Par 3 - Oyes hole
    { number: 7, par: 4, handicapIndex: 7 },
    { number: 8, par: 4, handicapIndex: 11 },
    { number: 9, par: 5, handicapIndex: 3 },
    // Back 9
    { number: 10, par: 4, handicapIndex: 6 },
    { number: 11, par: 4, handicapIndex: 14 },
    { number: 12, par: 3, handicapIndex: 18 }, // Par 3 - Oyes hole
    { number: 13, par: 5, handicapIndex: 2 },
    { number: 14, par: 4, handicapIndex: 10 },
    { number: 15, par: 3, handicapIndex: 16 }, // Par 3 - Oyes hole
    { number: 16, par: 4, handicapIndex: 8 },
    { number: 17, par: 4, handicapIndex: 12 },
    { number: 18, par: 5, handicapIndex: 4 },
  ],
});

// Default to equal handicaps so bilateral handicap strokes do not add Skins/Medal rayas
// in tests that isolate Oyes rules (getAdjustedScoresForPair falls back to player.handicap diff).
const createTestPlayers = (handicaps: [number, number, number, number] = [10, 10, 10, 10]): Player[] => [
  { id: 'player-a', name: 'Alejandro', initials: 'AL', color: '#FF0000', handicap: handicaps[0] },
  { id: 'player-b', name: 'Bernardo', initials: 'BE', color: '#00FF00', handicap: handicaps[1] },
  { id: 'player-c', name: 'Carlos', initials: 'CA', color: '#0000FF', handicap: handicaps[2] },
  { id: 'player-d', name: 'David', initials: 'DA', color: '#FF00FF', handicap: handicaps[3] },
];

const createDefaultScores = (
  players: Player[],
  course: GolfCourse,
  overrides?: Partial<Record<string, Partial<PlayerScore>[]>>
): Map<string, PlayerScore[]> => {
  const scores = new Map<string, PlayerScore[]>();
  
  players.forEach(player => {
    const playerScores: PlayerScore[] = course.holes.map((hole) => {
      const override = overrides?.[player.id]?.find(o => o.holeNumber === hole.number);
      return {
        playerId: player.id,
        holeNumber: hole.number,
        strokes: override?.strokes ?? hole.par,
        putts: override?.putts ?? 2,
        markers: override?.markers ?? { ...defaultMarkerState },
        strokesReceived: 0,
        netScore: override?.netScore ?? (override?.strokes ?? hole.par),
        oyesProximity: override?.oyesProximity ?? null,
        confirmed: true,
      };
    });
    scores.set(player.id, playerScores);
  });
  
  return scores;
};

const createRayasConfig = (frontValue = 100, backValue = 100, medalTotalValue = 200, oyesMode: 'singleWinner' | 'allVsAll' = 'singleWinner'): BetConfig => ({
  ...defaultBetConfig,
  rayas: {
    enabled: true,
    frontValue,
    backValue,
    medalTotalValue,
    skinVariant: 'acumulados',
    oyesMode,
  },
});

// Helper: get rayas summaries (Oyes are folded into Rayas Front/Back)
const getRayasSummaries = (summaries: ReturnType<typeof calculateRayasBets>) =>
  summaries.filter(s => s.betType === 'Rayas Front' || s.betType === 'Rayas Back' || s.betType === 'Rayas Medal Total');

// ============== TESTS ==============

describe('Rayas Oyes Calculations - Absolute Closest', () => {
  it('should award rayas to absolute closest player against ALL rivals on Par 3', () => {
    const course = createTestCourse();
    const players = createTestPlayers();
    
    // On hole 3 (Par 3), set proximities:
    // Player A: 1 (closest)
    // Player B: 2
    // Player C: 3
    // Player D: no proximity (missed green)
    const scores = createDefaultScores(players, course, {
      'player-a': [{ holeNumber: 3, strokes: 3, netScore: 3, oyesProximity: 1 }],
      'player-b': [{ holeNumber: 3, strokes: 3, netScore: 3, oyesProximity: 2 }],
      'player-c': [{ holeNumber: 3, strokes: 3, netScore: 3, oyesProximity: 3 }],
      'player-d': [{ holeNumber: 3, strokes: 3, netScore: 3, oyesProximity: null }],
    });
    
    const config = createRayasConfig(100, 100, 200);
    const summaries = calculateRayasBets(players, scores, config, course);
    
    // Oyes are folded into Rayas Front. Since all players score par, the only
    // Rayas Front contributions come from Oyes.
    const frontSummaries = summaries.filter(s => s.betType === 'Rayas Front');
    
    // Player A (closest) should win against B, C, and D
    const playerAWins = frontSummaries.filter(s => s.playerId === 'player-a' && s.amount > 0);
    expect(playerAWins.length).toBe(3); // Wins against 3 rivals
    
    // Each win should be 1 raya * 100 (front value)
    playerAWins.forEach(win => {
      expect(win.amount).toBe(100);
      expect(win.segment).toBe('front');
    });
    
    // Verify B, C, D each lost 100 to A
    const playerBLoss = frontSummaries.find(s => s.playerId === 'player-b' && s.vsPlayer === 'player-a');
    const playerCLoss = frontSummaries.find(s => s.playerId === 'player-c' && s.vsPlayer === 'player-a');
    const playerDLoss = frontSummaries.find(s => s.playerId === 'player-d' && s.vsPlayer === 'player-a');
    
    expect(playerBLoss?.amount).toBe(-100);
    expect(playerCLoss?.amount).toBe(-100);
    expect(playerDLoss?.amount).toBe(-100);
  });

  it('should NOT award hierarchical rayas (2nd vs 3rd should NOT earn)', () => {
    const course = createTestCourse();
    const players = createTestPlayers();
    
    // On hole 3 (Par 3):
    // Player A: 1 (closest)
    // Player B: 2
    // Player C: 3
    // Player D: 4
    const scores = createDefaultScores(players, course, {
      'player-a': [{ holeNumber: 3, strokes: 3, netScore: 3, oyesProximity: 1 }],
      'player-b': [{ holeNumber: 3, strokes: 3, netScore: 3, oyesProximity: 2 }],
      'player-c': [{ holeNumber: 3, strokes: 3, netScore: 3, oyesProximity: 3 }],
      'player-d': [{ holeNumber: 3, strokes: 3, netScore: 3, oyesProximity: 4 }],
    });
    
    const config = createRayasConfig(100, 100, 200);
    const summaries = calculateRayasBets(players, scores, config, course);
    
    const frontSummaries = summaries.filter(s => s.betType === 'Rayas Front');
    
    // Player B (2nd) should NOT win anything via Rayas Front
    const playerBWins = frontSummaries.filter(s => s.playerId === 'player-b' && s.amount > 0);
    expect(playerBWins.length).toBe(0);
    
    // Player C (3rd) should NOT win anything
    const playerCWins = frontSummaries.filter(s => s.playerId === 'player-c' && s.amount > 0);
    expect(playerCWins.length).toBe(0);
  });

  it('should accumulate Oyes when nobody hits the green (allVsAll mode)', () => {
    const course = createTestCourse();
    const players = createTestPlayers();
    
    // Hole 3 (Par 3): Nobody on green - accumulate
    // Hole 6 (Par 3): Player A closest - wins 2 rayas (1 current + 1 accumulated) per pair
    const scores = createDefaultScores(players, course, {
      'player-a': [
        { holeNumber: 3, strokes: 4, netScore: 4, oyesProximity: null },
        { holeNumber: 6, strokes: 3, netScore: 3, oyesProximity: 1 },
      ],
      'player-b': [
        { holeNumber: 3, strokes: 4, netScore: 4, oyesProximity: null },
        { holeNumber: 6, strokes: 3, netScore: 3, oyesProximity: 2 },
      ],
      'player-c': [
        { holeNumber: 3, strokes: 4, netScore: 4, oyesProximity: null },
        { holeNumber: 6, strokes: 3, netScore: 3, oyesProximity: null },
      ],
      'player-d': [
        { holeNumber: 3, strokes: 4, netScore: 4, oyesProximity: null },
        { holeNumber: 6, strokes: 3, netScore: 3, oyesProximity: null },
      ],
    });
    
    // Use allVsAll mode for accumulation
    const config = createRayasConfig(100, 100, 200, 'allVsAll');
    const summaries = calculateRayasBets(players, scores, config, course);
    
    const frontSummaries = summaries.filter(s => s.betType === 'Rayas Front');
    
    // Player A wins against each rival: 2 rayas each (1 carry + 1 current) * 100
    const playerAWins = frontSummaries.filter(s => s.playerId === 'player-a' && s.amount > 0);
    expect(playerAWins.length).toBe(3);
    
    // Each win should be 2 rayas * 100 = 200
    playerAWins.forEach(win => {
      expect(win.amount).toBe(200);
    });
  });

  it('should pay Front accumulated Oyes at Front value when resolved in Back (allVsAll mode)', () => {
    const course = createTestCourse();
    const players = createTestPlayers();
    
    // Both Front Par 3s (hole 3 and 6): Nobody on green - accumulate 2 front oyes per pair
    // Back Par 3 (hole 12): Player A closest - wins current (1) + 2 carried from front
    const scores = createDefaultScores(players, course, {
      'player-a': [
        { holeNumber: 3, strokes: 4, netScore: 4, oyesProximity: null },
        { holeNumber: 6, strokes: 4, netScore: 4, oyesProximity: null },
        { holeNumber: 12, strokes: 3, netScore: 3, oyesProximity: 1 },
      ],
      'player-b': [
        { holeNumber: 3, strokes: 4, netScore: 4, oyesProximity: null },
        { holeNumber: 6, strokes: 4, netScore: 4, oyesProximity: null },
        { holeNumber: 12, strokes: 3, netScore: 3, oyesProximity: 2 },
      ],
      'player-c': [
        { holeNumber: 3, strokes: 4, netScore: 4, oyesProximity: null },
        { holeNumber: 6, strokes: 4, netScore: 4, oyesProximity: null },
        { holeNumber: 12, strokes: 3, netScore: 3, oyesProximity: null },
      ],
      'player-d': [
        { holeNumber: 3, strokes: 4, netScore: 4, oyesProximity: null },
        { holeNumber: 6, strokes: 4, netScore: 4, oyesProximity: null },
        { holeNumber: 12, strokes: 3, netScore: 3, oyesProximity: null },
      ],
    });
    
    // Different values for Front and Back
    const config = createRayasConfig(100, 150, 200, 'allVsAll');
    const summaries = calculateRayasBets(players, scores, config, course);
    
    // Front carry (2 rayas at front value) + Back current (1 raya at back value) are
    // folded into a single Rayas Front and Rayas Back entry per pair.
    const frontSummaries = summaries.filter(s => s.betType === 'Rayas Front' && s.playerId === 'player-a' && s.amount > 0);
    const backSummaries = summaries.filter(s => s.betType === 'Rayas Back' && s.playerId === 'player-a' && s.amount > 0);
    
    // 3 rivals, front carry = 2 per rival at 100 = 200 per rival
    expect(frontSummaries.length).toBe(3);
    frontSummaries.forEach(win => {
      expect(win.amount).toBe(200); // 2 * 100
    });
    
    // 3 rivals, back current = 1 per rival at 150 = 150 per rival
    expect(backSummaries.length).toBe(3);
    backSummaries.forEach(win => {
      expect(win.amount).toBe(150); // 1 * 150
    });
  });

  it('should handle multiple Par 3 holes with different winners correctly', () => {
    const course = createTestCourse();
    const players = createTestPlayers();
    
    // Hole 3: Player A closest
    // Hole 6: Player B closest
    // Both in Front 9
    const scores = createDefaultScores(players, course, {
      'player-a': [
        { holeNumber: 3, strokes: 3, netScore: 3, oyesProximity: 1 },
        { holeNumber: 6, strokes: 3, netScore: 3, oyesProximity: 2 },
      ],
      'player-b': [
        { holeNumber: 3, strokes: 3, netScore: 3, oyesProximity: 2 },
        { holeNumber: 6, strokes: 3, netScore: 3, oyesProximity: 1 },
      ],
      'player-c': [
        { holeNumber: 3, strokes: 3, netScore: 3, oyesProximity: 3 },
        { holeNumber: 6, strokes: 3, netScore: 3, oyesProximity: null },
      ],
      'player-d': [
        { holeNumber: 3, strokes: 3, netScore: 3, oyesProximity: null },
        { holeNumber: 6, strokes: 3, netScore: 3, oyesProximity: 3 },
      ],
    });
    
    const config = createRayasConfig(100, 100, 200);
    const summaries = calculateRayasBets(players, scores, config, course);
    
    const frontSummaries = summaries.filter(s => s.betType === 'Rayas Front');
    
    // Player A wins H3 vs B,C,D (+300) but loses H6 vs B (-100) → net positive = 200
    const playerAWins = frontSummaries.filter(s => s.playerId === 'player-a' && s.amount > 0);
    const playerATotalWon = playerAWins.reduce((sum, s) => sum + s.amount, 0);
    expect(playerATotalWon).toBe(200);
    
    // Player B wins H6 vs A,C,D (+300) but loses H3 vs A (-100) → net positive = 200
    const playerBWins = frontSummaries.filter(s => s.playerId === 'player-b' && s.amount > 0);
    const playerBTotalWon = playerBWins.reduce((sum, s) => sum + s.amount, 0);
    expect(playerBTotalWon).toBe(200);
    
    // Net between A and B: A won 1 from B on H3, B won 1 from A on H6 → net = 0
    // But the entries are aggregated per pair, so A vs B Rayas Front = 0 (cancelled out)
    // and B vs A Rayas Front = 0 (cancelled out). These entries won't appear (amount=0 is skipped).
    const aVsBFront = frontSummaries.filter(
      s => s.playerId === 'player-a' && s.vsPlayer === 'player-b'
    );
    const bVsAFront = frontSummaries.filter(
      s => s.playerId === 'player-b' && s.vsPlayer === 'player-a'
    );
    const netAvsB = aVsBFront.reduce((sum, s) => sum + s.amount, 0) +
                    bVsAFront.reduce((sum, s) => sum + s.amount, 0);
    expect(netAvsB).toBe(0);
  });

  it('should correctly sum all Oyes rayas in total bilateral balance', () => {
    const course = createTestCourse();
    const players = createTestPlayers().slice(0, 2); // Just A and B
    
    // Player A wins all 4 Par 3s (holes 3, 6, 12, 15)
    const scores = createDefaultScores(players, course, {
      'player-a': [
        { holeNumber: 3, strokes: 3, netScore: 3, oyesProximity: 1 },
        { holeNumber: 6, strokes: 3, netScore: 3, oyesProximity: 1 },
        { holeNumber: 12, strokes: 3, netScore: 3, oyesProximity: 1 },
        { holeNumber: 15, strokes: 3, netScore: 3, oyesProximity: 1 },
      ],
      'player-b': [
        { holeNumber: 3, strokes: 3, netScore: 3, oyesProximity: 2 },
        { holeNumber: 6, strokes: 3, netScore: 3, oyesProximity: 2 },
        { holeNumber: 12, strokes: 3, netScore: 3, oyesProximity: 2 },
        { holeNumber: 15, strokes: 3, netScore: 3, oyesProximity: 2 },
      ],
    });
    
    const config = createRayasConfig(100, 150, 200);
    const summaries = calculateRayasBets(players, scores, config, course);
    
    // A wins all Oyes: Front (H3, H6) = 2 * 100 = 200, Back (H12, H15) = 2 * 150 = 300
    // Total = 500
    const aVsB = summaries.filter(
      s => (s.betType === 'Rayas Front' || s.betType === 'Rayas Back') && 
           s.playerId === 'player-a' && s.vsPlayer === 'player-b'
    );
    const totalAmount = aVsB.reduce((sum, s) => sum + s.amount, 0);
    expect(totalAmount).toBe(500);
  });
});

describe('Rayas Zero-Sum Verification', () => {
  it('should maintain zero-sum property for all Rayas transactions', () => {
    const course = createTestCourse();
    const players = createTestPlayers([10, 12, 8, 15]);
    
    const scores = createDefaultScores(players, course, {
      'player-a': [
        { holeNumber: 3, strokes: 3, netScore: 3, oyesProximity: 1 },
        { holeNumber: 6, strokes: 3, netScore: 3, oyesProximity: 2 },
      ],
      'player-b': [
        { holeNumber: 3, strokes: 3, netScore: 3, oyesProximity: 2 },
        { holeNumber: 6, strokes: 3, netScore: 3, oyesProximity: 1 },
      ],
      'player-c': [
        { holeNumber: 3, strokes: 3, netScore: 3, oyesProximity: 3 },
        { holeNumber: 6, strokes: 3, netScore: 3, oyesProximity: 3 },
      ],
      'player-d': [
        { holeNumber: 3, strokes: 3, netScore: 3, oyesProximity: null },
        { holeNumber: 6, strokes: 3, netScore: 3, oyesProximity: null },
      ],
    });
    
    const config = createRayasConfig(100, 100, 200);
    const summaries = calculateRayasBets(players, scores, config, course);
    
    // Sum of ALL rayas amounts should be zero
    const totalSum = summaries.reduce((sum, s) => sum + s.amount, 0);
    expect(totalSum).toBe(0);
  });

  it('should maintain zero-sum for all Rayas transactions combined', () => {
    const course = createTestCourse();
    const players = createTestPlayers([10, 12, 8, 15]);
    
    // Set up some scores with birdies for units testing
    const scores = createDefaultScores(players, course, {
      'player-a': [
        { holeNumber: 1, strokes: 3, netScore: 3 }, // Birdie
        { holeNumber: 3, strokes: 3, netScore: 3, oyesProximity: 1 },
      ],
      'player-b': [
        { holeNumber: 2, strokes: 3, netScore: 3 }, // Birdie
        { holeNumber: 3, strokes: 3, netScore: 3, oyesProximity: 2 },
      ],
    });
    
    const config = createRayasConfig(100, 100, 200);
    const summaries = calculateRayasBets(players, scores, config, course);
    
    // All transactions should sum to zero
    const totalSum = summaries.reduce((sum, s) => sum + s.amount, 0);
    expect(totalSum).toBe(0);
  });
});

// ============== SANGRÓN MODE TESTS ==============

describe('Rayas Oyes - Sangrón Mode (Todos vs Todos)', () => {
  it('should resolve each Par 3 immediately based on ranking comparison', () => {
    const course = createTestCourse();
    const players = createTestPlayers();
    
    // Create scores with Sangrón proximities
    const scores = createDefaultScores(players, course, {
      'player-a': [{ holeNumber: 3, strokes: 3, netScore: 3 }],
      'player-b': [{ holeNumber: 3, strokes: 3, netScore: 3 }],
      'player-c': [{ holeNumber: 3, strokes: 3, netScore: 3 }],
      'player-d': [{ holeNumber: 3, strokes: 3, netScore: 3 }],
    });
    
    // Manually set Sangrón proximities
    const scoresA = scores.get('player-a')!;
    const h3a = scoresA.find(s => s.holeNumber === 3)!;
    (h3a as any).oyesProximitySangron = 1;
    
    const scoresB = scores.get('player-b')!;
    const h3b = scoresB.find(s => s.holeNumber === 3)!;
    (h3b as any).oyesProximitySangron = 2;
    
    const scoresC = scores.get('player-c')!;
    const h3c = scoresC.find(s => s.holeNumber === 3)!;
    (h3c as any).oyesProximitySangron = 3;
    
    const scoresD = scores.get('player-d')!;
    const h3d = scoresD.find(s => s.holeNumber === 3)!;
    (h3d as any).oyesProximitySangron = 4;
    
    // Configure with allVsAll mode and Sangrón modality
    const config: BetConfig = {
      ...defaultBetConfig,
      rayas: {
        enabled: true,
        frontValue: 100,
        backValue: 150,
        medalTotalValue: 200,
        skinVariant: 'acumulados',
        oyesMode: 'allVsAll',
        bilateralOverrides: {
          'player-a': [
            { rivalId: 'player-b', enabled: true, segments: { oyes: { enabled: true, modality: 'sangron' } } },
            { rivalId: 'player-c', enabled: true, segments: { oyes: { enabled: true, modality: 'sangron' } } },
            { rivalId: 'player-d', enabled: true, segments: { oyes: { enabled: true, modality: 'sangron' } } },
          ],
        },
      },
    };
    
    const summaries = calculateRayasBets(players, scores, config, course);
    const frontSummaries = summaries.filter(s => s.betType === 'Rayas Front');
    
    // Player A should win 3 rayas front (vs B, C, D) in sangrón mode
    const playerAWins = frontSummaries.filter(s => s.playerId === 'player-a' && s.amount > 0);
    expect(playerAWins.length).toBe(3);
    expect(playerAWins.every(w => w.amount === 100)).toBe(true); // Front value
    
    // Verify A won against each of B, C, D
    expect(playerAWins.some(w => w.vsPlayer === 'player-b')).toBe(true);
    expect(playerAWins.some(w => w.vsPlayer === 'player-c')).toBe(true);
    expect(playerAWins.some(w => w.vsPlayer === 'player-d')).toBe(true);
  });

  it('should handle partial rankings in Sangrón (one player without ranking loses)', () => {
    const course = createTestCourse();
    const players = createTestPlayers().slice(0, 2); // Just A and B
    
    const scores = createDefaultScores(players, course, {
      'player-a': [{ holeNumber: 3, strokes: 3, netScore: 3 }],
      'player-b': [{ holeNumber: 3, strokes: 3, netScore: 3 }],
    });
    
    // A has Sangrón ranking, B does not
    const scoresA = scores.get('player-a')!;
    const h3a = scoresA.find(s => s.holeNumber === 3)!;
    (h3a as any).oyesProximitySangron = 1;
    
    // B has null (didn't make green in Sangrón)
    const scoresB = scores.get('player-b')!;
    const h3b = scoresB.find(s => s.holeNumber === 3)!;
    (h3b as any).oyesProximitySangron = null;
    
    const config: BetConfig = {
      ...defaultBetConfig,
      rayas: {
        enabled: true,
        frontValue: 100,
        backValue: 150,
        medalTotalValue: 200,
        skinVariant: 'acumulados',
        oyesMode: 'allVsAll',
        bilateralOverrides: {
          'player-a': [
            { rivalId: 'player-b', enabled: true, segments: { oyes: { enabled: true, modality: 'sangron' } } },
          ],
        },
      },
    };
    
    const summaries = calculateRayasBets(players, scores, config, course);
    const frontSummaries = summaries.filter(s => s.betType === 'Rayas Front');
    
    // A should win vs B (has ranking vs no ranking)
    const playerAWins = frontSummaries.filter(s => s.playerId === 'player-a' && s.amount > 0);
    expect(playerAWins.length).toBe(1);
    expect(playerAWins[0].amount).toBe(100);
    expect(playerAWins[0].vsPlayer).toBe('player-b');
  });
});

describe('Rayas Oyes - Carry Front→Back Segmented Attribution', () => {
  it('should attribute carried Front rayas to Front segment when resolved in Back', () => {
    const course = createTestCourse();
    const players = createTestPlayers().slice(0, 2); // Just A and B
    
    // Front Par 3s (H3, H6): Both empty → carry = 2
    // Back Par 3 (H12): A wins → pays 2 rayas at FRONT value to FRONT segment
    //                          + 1 raya at BACK value to BACK segment
    const scores = createDefaultScores(players, course, {
      'player-a': [
        { holeNumber: 3, strokes: 4, netScore: 4, oyesProximity: null },
        { holeNumber: 6, strokes: 4, netScore: 4, oyesProximity: null },
        { holeNumber: 12, strokes: 3, netScore: 3, oyesProximity: 1 },
      ],
      'player-b': [
        { holeNumber: 3, strokes: 4, netScore: 4, oyesProximity: null },
        { holeNumber: 6, strokes: 4, netScore: 4, oyesProximity: null },
        { holeNumber: 12, strokes: 3, netScore: 3, oyesProximity: 2 },
      ],
    });
    
    const config = createRayasConfig(50, 100, 200, 'allVsAll');
    const summaries = calculateRayasBets(players, scores, config, course);
    
    // Front entry: 2 carried rayas * 50 = 100
    const frontEntry = summaries.find(s => s.betType === 'Rayas Front' && s.playerId === 'player-a' && s.amount > 0);
    // Back entry: 1 current raya * 100 = 100
    const backEntry = summaries.find(s => s.betType === 'Rayas Back' && s.playerId === 'player-a' && s.amount > 0);
    
    expect(frontEntry).toBeDefined();
    expect(frontEntry?.amount).toBe(100); // 2 rayas * 50 front value
    
    expect(backEntry).toBeDefined();
    expect(backEntry?.amount).toBe(100); // 1 raya * 100 back value
    
    // Total A won vs B: 200
    const totalWon = (frontEntry?.amount ?? 0) + (backEntry?.amount ?? 0);
    expect(totalWon).toBe(200);
  });

  it('should NOT mix front carry with back carry', () => {
    const course = createTestCourse();
    const players = createTestPlayers().slice(0, 2);
    
    // Front Par 3s: H3 empty, H6 A wins
    // Back Par 3s: H12 empty, H15 A wins
    const scores = createDefaultScores(players, course, {
      'player-a': [
        { holeNumber: 3, strokes: 4, netScore: 4, oyesProximity: null },
        { holeNumber: 6, strokes: 3, netScore: 3, oyesProximity: 1 },
        { holeNumber: 12, strokes: 4, netScore: 4, oyesProximity: null },
        { holeNumber: 15, strokes: 3, netScore: 3, oyesProximity: 1 },
      ],
      'player-b': [
        { holeNumber: 3, strokes: 4, netScore: 4, oyesProximity: null },
        { holeNumber: 6, strokes: 3, netScore: 3, oyesProximity: 2 },
        { holeNumber: 12, strokes: 4, netScore: 4, oyesProximity: null },
        { holeNumber: 15, strokes: 3, netScore: 3, oyesProximity: 2 },
      ],
    });
    
    const config = createRayasConfig(50, 100, 200, 'allVsAll');
    const summaries = calculateRayasBets(players, scores, config, course);
    
    // Front: H3 empty carry + H6 A wins = 2 rayas at 50 = 100
    const frontWins = summaries.filter(s => s.betType === 'Rayas Front' && s.playerId === 'player-a' && s.amount > 0);
    const frontTotal = frontWins.reduce((sum, s) => sum + s.amount, 0);
    expect(frontTotal).toBe(100); // 2 * 50
    
    // Back: H12 empty carry + H15 A wins = 2 rayas at 100 = 200
    const backWins = summaries.filter(s => s.betType === 'Rayas Back' && s.playerId === 'player-a' && s.amount > 0);
    const backTotal = backWins.reduce((sum, s) => sum + s.amount, 0);
    expect(backTotal).toBe(200); // 2 * 100
    
    // Total = 300
    expect(frontTotal + backTotal).toBe(300);
  });
});
