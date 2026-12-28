import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react';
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
import type { BetSummary } from '@/lib/bets/shared';
import { defaultMarkerState, type BetConfig, type GolfCourse, type Player, type PlayerScore } from '@/types/golf';

const course: GolfCourse = {
  id: 'c', name: 'Test', location: '',
  holes: Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: i === 2 || i === 11 ? 3 : 4, handicapIndex: i + 1 })),
};
const players: Player[] = ['a', 'b', 'c', 'd'].map(id => ({ id, name: `${id.toUpperCase()} Uno`, initials: id.toUpperCase(), color: '', handicap: 0 }));

/** Everyone makes 4; `wins` maps hole → team that makes one less with its first player. */
const buildScores = (holes: number[], wins: Record<number, 'A' | 'B'>, oyes: Record<number, string> = {}) =>
  new Map<string, PlayerScore[]>(players.map(p => [p.id, holes.map(h => {
    const strokes = (wins[h] === 'A' && p.id === 'a') || (wins[h] === 'B' && p.id === 'c') ? 3 : 4;
    return {
      playerId: p.id, holeNumber: h, strokes, putts: 2, netScore: strokes, strokesReceived: 0,
      confirmed: true, markers: { ...defaultMarkerState }, oyesProximity: oyes[h] === p.id ? 1 : null,
    };
  })]));

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const foursome = (over: Record<string, any> = {}): BetConfig => ({
  ...defaultBetConfig,
  teamPressures: {
    enabled: true,
    bets: [{
      id: 'f1', enabled: true, teamA: ['a', 'b'], teamB: ['c', 'd'], scoringType: 'lowBall',
      frontAmount: 50, backAmount: 100, totalAmount: 50, openingThreshold: 2,
      teamHandicaps: { a: 0, b: 0, c: 0, d: 0 }, ...over,
    }],
  } as any,
});
const carritos = (scoringMethod: 'points' | 'strokes'): BetConfig => ({
  ...defaultBetConfig,
  carritos: { ...defaultBetConfig.carritos, enabled: true },
  carritosTeams: [{
    id: 'c1', teamA: ['a', 'b'], teamB: ['c', 'd'], frontAmount: 100, backAmount: 200, totalAmount: 0,
    scoringType: 'lowBall', scoringMethod, teamHandicaps: { a: 0, b: 0, c: 0, d: 0 }, enabled: true,
  }],
});

const show = (betConfig: BetConfig, scores: Map<string, PlayerScore[]>, extra: Record<string, any> = {}) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <BetDashboard players={players} scores={scores} betConfig={betConfig} course={course} basePlayerId="a"
        startingHole={10} confirmedHoles={new Set(range(1, 18))} {...extra} />
    </QueryClientProvider>,
  );

afterEach(cleanup);

describe('Pair bets in a round that starts at hole 10', () => {
  it('Foursome: holes 10-18 are the Front, and the card shows what the engine pays', async () => {
    const scores = buildScores(range(10, 18), { 12: 'A' });
    show(foursome(), scores);
    expect(await screen.findByText('F9 +1')).toBeInTheDocument();
    expect(screen.getByText('B9 +0')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ver detalle' }));
    const text = document.body.textContent ?? '';
    // First pill after the Front heading is hole 10; first one after the Back heading is hole 1.
    expect(text).toMatch(/Front 9\+1\+\$5010/);
    expect(text).toMatch(/Back 9\+01–2–/);
    const paid = calculateAllBets(players, scores, foursome(), course, 10)
      .filter(s => s.betId === 'f1' && s.playerId === 'a').reduce((sum, s) => sum + s.amount, 0);
    expect(paid).toBe(100); // Front $50 + match $50
  });

  it('Foursome: a tied 10-18 carries to holes 1-9 (Front ×2 + Total)', async () => {
    const scores = buildScores(range(1, 18), { 1: 'B' });
    show(foursome(), scores);
    expect(await screen.findByText('F9 +0')).toBeInTheDocument();
    expect(screen.getByText('B9 -1')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ver detalle' }));
    expect(screen.getByText(/^Carry ×/)).toHaveTextContent('Carry ×150');
  });

  it('Foursome Oyes: unplayed holes 1-9 do not accumulate into the first par 3 played', () => {
    const cfg = foursome({ oyesesConfig: { enabled: true, modality: 'acumulados', valuePerOyes: 30 } });
    const scores = buildScores(range(10, 18), {}, { 12: 'a' });
    const net = calculateAllBets(players, scores, cfg, course, 10)
      .filter(s => s.betId === 'f1' && s.playerId === 'a').reduce((sum, s) => sum + s.amount, 0);
    expect(net).toBe(30);
  });

  it.each(['points', 'strokes'] as const)('Carritos (%s): holes 10-18 pay the Front amount', async (method) => {
    const scores = buildScores(range(10, 18), { 12: 'A' });
    let emitted: BetSummary[] = [];
    show(carritos(method), scores, { onBetSummariesChange: (s: BetSummary[]) => { emitted = s; } });
    await waitFor(() => expect(emitted.some(s => s.betId === 'c1')).toBe(true));
    const engine = calculateAllBets(players, scores, carritos(method), course, 10);
    for (const list of [emitted, engine]) {
      const mine = list.filter(s => s.betId === 'c1' && s.playerId === 'a' && s.amount !== 0);
      expect(mine.map(s => s.segment)).toEqual(['front', 'front']);
      expect(mine.reduce((sum, s) => sum + s.amount, 0)).toBe(100);
    }
  });
});
