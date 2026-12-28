import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { calculateAllBets } from '@/lib/betCalculations';
import { getCarosHoles } from '@/lib/bets/caros';
import { calcHighlightsFromSnapshot } from '@/lib/shareHighlights';
import { HistoricalScorecard } from '@/components/HistoricalScorecard';
import { GroupBetsCard } from '@/components/bets/GroupBetsCard';
import { NinesResultsCard } from '@/components/bets/NinesResultsCard';
import { QuickScoreEntry } from '@/components/scoring/QuickScoreEntry';
import { defaultBetConfig } from '@/components/setup/bets/defaultBetConfig';
import { defaultMarkerState, type BetConfig, type GolfCourse, type Player, type PlayerScore } from '@/types/golf';

const course: GolfCourse = {
  id: 'c', name: 'Test', location: '',
  holes: Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, handicapIndex: i + 1 })),
};
const players: Player[] = ['a', 'b', 'c'].map(id => ({ id, name: `${id.toUpperCase()} Uno`, initials: id.toUpperCase(), color: '', handicap: 0 }));
const all = course.holes.map(h => h.number);
const second = all.slice(9);

/** A beats everyone (4 vs 5) only on holes 10-18; 1-9 is tied at 4. */
const strokesOf = (id: string, h: number) => (h >= 10 && id !== 'a' ? 5 : 4);
const scores = (holes: number[]) => new Map<string, PlayerScore[]>(players.map(p => [p.id, holes.map(h => ({
  playerId: p.id, holeNumber: h, strokes: strokesOf(p.id, h), putts: 2, netScore: strokesOf(p.id, h),
  strokesReceived: 0, confirmed: true, markers: { ...defaultMarkerState },
}))]));
const off = Object.fromEntries(Object.entries(defaultBetConfig).map(([k, v]) =>
  [k, v && typeof v === 'object' && !Array.isArray(v) && 'enabled' in v ? { ...v, enabled: false } : v])) as unknown as BetConfig;

afterEach(cleanup);

describe('holes 10-18 are the Front when the round starts on hole 10', () => {
  it('Skins Grupal pays 10-18 with the Front amount', () => {
    const cfg = { ...off, skinsGrupal: { enabled: true, modality: 'sinAcumular', frontAmount: 10, backAmount: 100 } } as unknown as BetConfig;
    const won = (start: 1 | 10) => calculateAllBets(players, scores(all), cfg, course, start)
      .filter(s => s.playerId === 'a' && s.vsPlayer === 'b').map(s => [s.betType, s.amount]);
    expect(won(10)).toEqual([['Skins Grupal Front', 90]]);
    expect(won(1)).toEqual([['Skins Grupal Back', 900]]);
  });

  it('Rayas pays the Front medal in a nine-hole round, whichever hole it starts on', () => {
    const seg = (enabled: boolean) => ({ enabled, frontValue: 25, backValue: 25 });
    const cfg = { ...off, roundHoles: 9, rayas: {
      ...defaultBetConfig.rayas, enabled: true,
      segments: { skins: seg(false), units: seg(false), oyes: seg(false), medal: seg(true) },
    } } as unknown as BetConfig;
    const net = calculateAllBets(players, scores(second), cfg, course, 10)
      .filter(s => s.playerId === 'a' && s.vsPlayer === 'b').reduce((sum, s) => sum + s.amount, 0);
    expect(net).toBe(25);
  });

  it('Caros 15-18 are the last four holes played', () => {
    expect(getCarosHoles(15, 18, 10)).toEqual([6, 7, 8, 9]);
    expect(getCarosHoles(undefined, undefined, 1)).toEqual([15, 16, 17, 18]);
  });

  it('shared image: best Front is 10-18, also in a nine-hole round', () => {
    const snap = (holes: number[], roundHoles: number) => ({
      startingHole: 10, betConfig: { roundHoles }, players: players.map(p => ({ id: p.id, name: p.name })),
      scores: Object.fromEntries(scores(holes)),
    });
    const full = calcHighlightsFromSnapshot(snap(all, 18));
    expect(full.front9.names).toHaveLength(1);
    expect(full.back9?.names).toHaveLength(3);
    expect(calcHighlightsFromSnapshot(snap(second, 9)).front9.score).toBe(36);
  });

  it('historical scorecard shows 10-18 first, and its scores in a nine-hole round', () => {
    render(<HistoricalScorecard
      course={course} teeColor="white" date="2026-12-28" roundHoles={9} startingHole={10}
      players={[{ playerId: 'b', playerName: 'B Uno', initials: 'B', color: '', handicap: 0, totalStrokes: 45, scores: second.map(h => ({ holeNumber: h, strokes: 5, putts: 2 })) }]}
    />);
    expect(screen.getAllByRole('columnheader').map(c => c.textContent).slice(1, 10)).toEqual(second.map(String));
    expect(screen.getAllByText('45').length).toBeGreaterThan(0);
  });

  it('Stableford card adds 10-18 into F', () => {
    const cfg = { ...off, stableford: { ...defaultBetConfig.stableford, enabled: true } } as BetConfig;
    const pts = cfg.stableford!.points;
    const { container } = render(<GroupBetsCard
      players={players} scores={scores(all)} betConfig={cfg} course={course} basePlayerId="a"
      confirmedHoles={new Set(all)} renderSection="grupales" startingHole={10}
    />);
    expect(container.textContent).toContain(`F${pts.bogey * 9}B${pts.par * 9}`);
  });

  it('Nines card adds 10-18 into F', () => {
    const { container } = render(<NinesResultsCard
      players={players} scores={scores(all)} course={course} basePlayerId="a" startingHole={10}
      ninesConfig={{ roundId: 'r', valuePerPoint: 10, playerIds: ['a', 'b', 'c'] } as any}
    />);
    expect(container.textContent).toContain('F45B27'); // 5 pts x 9 on 10-18, 3 pts x 9 tied
  });

  it('quick capture lists 10-18 first', () => {
    render(<QuickScoreEntry
      open onOpenChange={vi.fn()} playerName="B" playerInitials="B" playerColor="" playerId="b" course={course}
      currentScores={scores(all).get('b')!} onSaveScores={vi.fn()} roundHoles={18} startingHole={10}
    />);
    const text = screen.getByRole('dialog').textContent!;
    expect(text.indexOf('IDA (10-18)')).toBeGreaterThan(-1);
    expect(text.indexOf('IDA (10-18)')).toBeLessThan(text.indexOf('VUELTA (1-9)'));
    expect(text).toContain('OUT: 45');
    expect(text).toContain('IN: 36');
  });
});
