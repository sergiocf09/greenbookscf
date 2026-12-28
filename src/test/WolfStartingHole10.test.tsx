import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { buildWolfHoleDetails, calculateWolfBets, computeWolfStateHoleValue, getWolfPlayerId, getWolfRedemptionHole } from '@/lib/bets/wolf';
import { WolfResultsCard } from '@/components/bets/WolfResultsCard';
import { defaultMarkerState, type GolfCourse, type Player, type PlayerScore, type WolfConfig, type WolfHoleState } from '@/types/golf';


const course: GolfCourse = { id: 'c', name: 'T', location: '', holes: Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, handicapIndex: i + 1 })) };
const players: Player[] = ['a', 'b', 'c', 'd'].map(id => ({ id, name: `${id.toUpperCase()} Uno`, initials: id.toUpperCase(), color: '', handicap: 0 }));
const ids = players.map(p => p.id);
const config: WolfConfig = { roundId: 'r', holeValue: 60, scoringMode: 'lowBall', useHandicap: false, timing: 'B', carryover: true, playerOrder: ids, participantIds: ids };
const scores = (wolfWins: number[], holes: number[]) => new Map<string, PlayerScore[]>(ids.map(id => [id, holes.map(h => {
  const strokes = id === 'a' && wolfWins.includes(h) ? 3 : 4;
  return { playerId: id, holeNumber: h, strokes, putts: 2, netScore: strokes, strokesReceived: 0, confirmed: true, markers: { ...defaultMarkerState } };
})]));
const state = (holeNumber: number, over: Partial<WolfHoleState> = {}): WolfHoleState =>
  ({ roundId: 'r', holeNumber, wolfPlayerId: 'a', partnerIds: ['b'], wentSolo: false, result: null, effectiveAmount: null, carryoverHoles: 0, ...over });
const net = (bets: ReturnType<typeof calculateWolfBets>) => bets.filter(b => b.playerId === 'a').reduce((s, b) => s + b.amount, 0);

afterEach(cleanup);

describe('La Loba when the round starts on hole 10', () => {
  it('carries a tie on 18 to hole 1', () => {
    const run = (start: 1 | 10) => net(calculateWolfBets(players, config, [state(1), state(18)], scores([1], [1, 18]), course, start));
    expect(run(10)).toBe(60); // pot 120, two winners
    expect(run(1)).toBe(30);
  });
  it('never carries a tie on 9 (last played) back to hole 10', () => {
    const run = (start: 1 | 10) => net(calculateWolfBets(players, config, [state(9), state(10)], scores([10], [9, 10]), course, start));
    expect(run(10)).toBe(30);
    expect(run(1)).toBe(60);
  });
  it('lists the holes in play order', () => {
    expect(buildWolfHoleDetails(players, scores([], [1, 10, 18]), config, [state(1), state(10), state(18)], course, 10).map(d => [d.holeNumber, d.carryoverHoles]))
      .toEqual([[10, 0], [18, 0], [1, 1]]);
  });
  it('starts the rotation on the first hole played', () => {
    expect([10, 11, 18, 1, 9].map(h => getWolfPlayerId(h, players, ids, 10))).toEqual(['a', 'b', 'a', 'b', 'b']);
    expect([1, 2].map(h => getWolfPlayerId(h, players, ids))).toEqual(['a', 'b']);
  });
  it('moves the recovery bet to hole 9, the last one played', () => {
    expect([getWolfRedemptionHole(10), getWolfRedemptionHole(1), getWolfRedemptionHole(10, 9)]).toEqual([9, 18, 18]);
    const allIn = state(9, { redemptionMode: 'all_in', allInAmount: 200, result: 'won' });
    expect(computeWolfStateHoleValue(config, allIn, 10)).toBe(400);
    expect(net(calculateWolfBets(players, config, [allIn], undefined, undefined, 10))).toBe(200);
  });
  it('shows 10-18 under Front 9', () => {
    const { container } = render(<WolfResultsCard players={players} wolfConfig={config} holeStates={[]} scores={scores([], [])} course={course} basePlayerId="a" startingHole={10} />);
    fireEvent.click(screen.getByText('Front 9'));
    const holes = [...container.querySelectorAll('.grid-cols-9 button')].map(b => b.querySelector('span')?.textContent);
    expect(holes).toEqual(['10', '11', '12', '13', '14', '15', '16', '17', '18']);
  });
});
