import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { ScoringView } from '@/components/scoring/ScoringView';
import { defaultBetConfig } from '@/components/setup/bets/defaultBetConfig';
import { defaultMarkerState, type BetConfig, type GolfCourse, type Player, type PlayerScore, type WolfConfig, type WolfHoleState } from '@/types/golf';

const course: GolfCourse = { id: 'c', name: 'T', location: '', holes: Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, handicapIndex: i + 1 })) };
const players: Player[] = ['a', 'b', 'c', 'd'].map(id => ({ id, name: `${id.toUpperCase()} Uno`, initials: id.toUpperCase(), color: '', handicap: 0 }));
const ids = players.map(p => p.id);
const wolfConfig: WolfConfig = { roundId: 'r', holeValue: 60, scoringMode: 'lowBall', useHandicap: false, timing: 'B', carryover: true, playerOrder: ids, participantIds: ids };
/** Hole 10: a went solo and lost, so a is the biggest loser from then on. */
const scores = new Map<string, PlayerScore[]>(ids.map(id => [id, [{
  playerId: id, holeNumber: 10, strokes: id === 'a' ? 6 : 4, putts: 2, netScore: 4, strokesReceived: 0, confirmed: true, markers: { ...defaultMarkerState },
}]]));
const states: WolfHoleState[] = [{ roundId: 'r', holeNumber: 10, wolfPlayerId: 'a', partnerIds: [], wentSolo: true, result: 'lost', effectiveAmount: null, carryoverHoles: 0 }];
const betConfig = { ...defaultBetConfig, wolfSetup: { enabled: true, hole18Redemption: true } } as unknown as BetConfig;

const show = (currentHole: number, startingHole: 1 | 10) => render(<ScoringView
  players={players} playerGroups={[]} course={course} currentHole={currentHole} setCurrentHole={vi.fn()} scores={scores}
  confirmedHoles={new Set([10])} isHoleConfirmed={h => h === 10} confirmHole={vi.fn()} updateScore={vi.fn()}
  betConfig={betConfig} holePar={4} profile={{ id: 'x' }} wolfConfig={wolfConfig} wolfHoleStates={states} isOrganizer startingHole={startingHole}
/>);

beforeAll(() => { Element.prototype.scrollTo = vi.fn() as any; });
afterEach(cleanup);

describe('Capture when the round starts on hole 10', () => {
  it('lists the holes in play order', () => {
    const { container } = show(10, 10);
    const nav = [...container.querySelectorAll('.overflow-x-auto button')].map(b => b.textContent).slice(0, 18);
    expect(nav).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(String));
  });
  it('offers the Loba recovery on hole 9 and not on 18', () => {
    show(9, 10);
    expect(screen.getByText(/¿Toma La Loba en H9\?/)).toBeTruthy();
    cleanup();
    show(18, 10);
    expect(screen.queryByText(/¿Toma La Loba en/)).toBeNull();
    cleanup();
    show(18, 1);
    expect(screen.getByText(/¿Toma La Loba en H18\?/)).toBeTruthy();
  });
});
