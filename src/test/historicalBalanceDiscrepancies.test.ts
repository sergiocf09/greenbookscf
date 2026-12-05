import { describe, expect, it } from 'vitest';
import { historicalBalanceDiscrepancies } from '@/lib/historicalBalanceDiscrepancies';
import type { RoundSnapshot } from '@/lib/roundSnapshot';

function snapshot(expected: number, amounts: number[], type = 'Presiones Front'): RoundSnapshot {
  return {
    roundId: 'round', date: '2026-01-14', courseName: 'Course',
    players: [{ id: 'me', profileId: 'profile' }, { id: 'rival', name: 'Rival', profileId: 'rival-profile' }],
    balances: [{ playerId: 'me', vsBalances: [{ rivalId: 'rival', rivalName: 'Rival', netAmount: expected }] }],
    ledger: amounts.map(amount => ({ fromPlayerId: amount > 0 ? 'rival' : 'me', toPlayerId: amount > 0 ? 'me' : 'rival', amount: Math.abs(amount), betType: type })),
  } as RoundSnapshot;
}

describe('historical frozen balance diagnostics', () => {
  it('reproduces the five differences in Sergio’s four rounds: -880, without attributing them to side bets', () => {
    const cases = [[0, 100], [0, 20], [0, -40], [1000, 650], [0, 1150]];
    const rows = cases.flatMap(([expected, detailed]) => historicalBalanceDiscrepancies(snapshot(expected, [detailed]), 'me'));
    expect(rows.map(row => row.difference)).toEqual([-100, -20, 40, 350, -1150]);
    expect(rows.reduce((sum, row) => sum + row.difference, 0)).toBe(-880);
    expect(rows.map(row => row.recordedAmount)).toEqual([0, 0, 0, 1000, 0]);
  });
  it('does not report correctly recorded side bets as a discrepancy', () => {
    expect(historicalBalanceDiscrepancies(snapshot(-25, [-25], 'Side Bet'), 'me')).toEqual([]);
  });
  it('preserves frozen records and reconciles detailed totals with recorded balances', () => {
    const original = snapshot(1000, [675, -25]);
    const before = structuredClone(original);
    const [row] = historicalBalanceDiscrepancies(original, 'me');
    expect(row.detailedAmount + row.difference).toBe(1000);
    expect(original).toEqual(before);
  });
  it('keeps opposite discrepancies visible even when their combined total is zero', () => {
    const rows = [snapshot(0, [100]), snapshot(100, [])].flatMap(s => historicalBalanceDiscrepancies(s, 'me'));
    expect(rows).toHaveLength(2);
    expect(rows.reduce((sum, row) => sum + row.difference, 0)).toBe(0);
  });
  it('ignores sub-cent noise, unrelated players and empty snapshots', () => {
    expect(historicalBalanceDiscrepancies(snapshot(100.000001, [100]), 'me')).toEqual([]);
    expect(historicalBalanceDiscrepancies(snapshot(100, [100]), 'other')).toEqual([]);
  });
});