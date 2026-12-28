import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { calculatePuttsBets } from '@/lib/bets/putts';
import { BilateralDetail } from '@/components/bets/BilateralDetail';
import { defaultBetConfig } from '@/components/setup/bets/defaultBetConfig';
import { defaultMarkerState, type BetConfig, type GolfCourse, type Player, type PlayerScore } from '@/types/golf';

const course: GolfCourse = {
  id: 'c', name: 'Test', location: '',
  holes: Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, handicapIndex: i + 1 })),
};
const players: Player[] = ['a', 'b'].map(id => ({ id, name: `${id.toUpperCase()} Uno`, initials: id.toUpperCase(), color: '', handicap: 0 }));
const [a, b] = players;

/** A: 1 putt on 10-18 and 2 on 1-9 (27). B: 2 putts everywhere (36). */
const scores = (holes: number[]) => new Map<string, PlayerScore[]>(players.map(p => [p.id, holes.map(h => ({
  playerId: p.id, holeNumber: h, strokes: 4, putts: p.id === 'a' && h >= 10 ? 1 : 2, netScore: 4,
  strokesReceived: 0, confirmed: true, markers: { ...defaultMarkerState },
}))]));
const all = course.holes.map(h => h.number);
const config = (roundHoles: 9 | 18 = 18): BetConfig => ({
  ...defaultBetConfig, roundHoles,
  putts: { ...defaultBetConfig.putts, enabled: true, frontAmount: 10, backAmount: 20, totalAmount: 100 },
} as BetConfig);
const paid = (start: 1 | 10, holes = all, nh: 9 | 18 = 18) =>
  Object.fromEntries(calculatePuttsBets(players, scores(holes), config(nh), start).filter(s => s.playerId === 'a').map(s => [s.betType, s.amount]));

afterEach(cleanup);

describe('Putts with a round starting on hole 10', () => {
  it('pays Total 18 and treats 10-18 as the Front', () => {
    expect(paid(10)).toEqual({ 'Putts Front 9': 10, 'Putts Total': 100 });
  });
  it('keeps the hole-1 start result', () => {
    expect(paid(1)).toEqual({ 'Putts Back 9': 20, 'Putts Total': 100 });
  });
  it('does not pay a Total in a nine-hole round', () => {
    expect(paid(10, all.slice(9), 9)).toEqual({ 'Putts Front 9': 10 });
  });
  it('shows the putts of 10-18 in the Front row of the bilateral card', () => {
    const cfg = config();
    const sc = scores(all);
    const grouped: any = {};
    calculatePuttsBets(players, sc, cfg, 10).filter(s => s.playerId === 'a')
      .forEach(s => { grouped[s.betType] = { total: s.amount, details: [s] }; });
    render(<BilateralDetail
      players={players} groupPlayers={players} allPlayers={players} player={a} rival={b}
      groupedSummaries={grouped} totalBalance={110} expandedTypes={['putts']}
      onToggleExpand={vi.fn()} onUpdateBilateralHandicap={vi.fn()}
      betConfig={cfg} effectiveBetConfig={cfg} confirmedScores={sc} allScores={sc} course={course}
      confirmedHoles={new Set(all)} startingHole={10}
    />);
    const row = (label: string) => screen.getByText(label).closest('button')!;
    expect(row('Front 9').textContent).toContain('9vs18');
    expect(row('Back 9').textContent).toContain('18vs18');
    expect(row('Total 18').textContent).toContain('27vs36');

    fireEvent.click(row('Total 18'));
    const popover = screen.getByText('Putts Total 18').parentElement!;
    expect(popover.textContent).toContain('101112131415161718123456789');
  });
});
