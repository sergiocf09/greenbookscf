import { describe, expect, it } from 'vitest';
import { repairHistoricalSnapshot, pairLedgerNet } from '../../docs/maintenance/historicalSettlementRepair';
import type { AuthorizedPairRepair } from '../../docs/maintenance/historicalSettlementRepair';
import { historicalBalanceDiscrepancies } from '@/lib/historicalBalanceDiscrepancies';
import type { RoundSnapshot, SnapshotLedgerEntry } from '@/lib/roundSnapshot';

function entry(net: number, betType = 'Rayas Front', rival = 'rival'): SnapshotLedgerEntry {
  return { fromPlayerId: net > 0 ? rival : 'me', toPlayerId: net > 0 ? 'me' : rival,
    fromPlayerName: 'A', toPlayerName: 'B', amount: Math.abs(net), betType, segment: 'total' };
}
function card(recorded: number, ledger: SnapshotLedgerEntry[]): RoundSnapshot {
  return { roundId: 'round', date: '2026-04-02', courseName: 'Juriquilla',
    players: [{ id: 'me', profileId: 'profile-me' }, { id: 'rival', profileId: 'profile-rival' }],
    balances: [{ playerId: 'me', totalNet: recorded, totalGross: 90,
      vsBalances: [{ rivalId: 'rival', netAmount: recorded, slidingStrokes: 4 }] },
    { playerId: 'rival', totalNet: -recorded, totalGross: 80,
      vsBalances: [{ rivalId: 'me', netAmount: -recorded }] }], ledger, scores: { me: [{ strokes: 5 }] },
    betConfig: { unchanged: true }, pairBreakdowns: {} } as unknown as RoundSnapshot;
}
function classification(recorded: number, original: SnapshotLedgerEntry[], replacement: SnapshotLedgerEntry[]) {
  return repairHistoricalSnapshot(card(recorded, original), [{ playerId: 'me', rivalId: 'rival',
    recorded, detailed: pairLedgerNet(original, 'me', 'rival'), mode: 'classify', replacementLedger: replacement }]);
}

describe('owner-authorized historical settlement repair', () => {
  it('recovers Raul’s five April 2 counterparties: -8725 versus +8725, without touching scores/configuration', () => {
    const losses = [775, 1500, 2100, 2250, 2100];
    const original = card(0, []);
    original.players = [{ id: 'me', profileId: 'profile-me' }, ...losses.map((_, i) =>
      ({ id: `r${i}`, profileId: `p${i}` }))] as RoundSnapshot['players'];
    original.ledger = losses.map((n, i) => entry(-n, 'Rayas Front', `r${i}`));
    original.balances = [{ playerId: 'me', totalNet: 0, totalGross: 90,
      vsBalances: losses.map((_, i) => ({ rivalId: `r${i}`, rivalName: `r${i}`, netAmount: 0 })) },
    ...losses.map((_, i) => ({ playerId: `r${i}`, playerName: `r${i}`, totalNet: 0, totalGross: 80,
      vsBalances: [{ rivalId: 'me', rivalName: 'me', netAmount: 0 }] }))] as RoundSnapshot['balances'];
    const before = structuredClone(original);
    const repairs: AuthorizedPairRepair[] = losses.map((n, i) => ({ playerId: 'me', rivalId: `r${i}`,
      recorded: 0, detailed: -n, mode: 'recover' }));
    const after = repairHistoricalSnapshot(original, repairs);
    expect(after.balances[0].totalNet).toBe(-8725);
    expect(after.balances.slice(1).map(b => b.totalNet)).toEqual(losses);
    expect(after.balances.reduce((n, b) => n + b.totalNet, 0)).toBe(0);
    expect(after.ledger).toEqual(before.ledger);
    expect(after.scores).toEqual(before.scores);
    expect(after.betConfig).toEqual(before.betConfig);
    expect(original).toEqual(before);
    expect(historicalBalanceDiscrepancies(after, 'me')).toEqual([]);
  });
  it('classifies Sergio’s evidenced +350 as Presiones Front, preserving the +1000 pair total', () => {
    const after = classification(1000, [entry(675), entry(-25, 'Side Bet')],
      [entry(675), entry(-25, 'Side Bet'), entry(350, 'Presiones Front')]);
    expect(after.balances.map(b => b.totalNet)).toEqual([1000, -1000]);
    expect(after.pairBreakdowns?.['me::rival']['Presiones Front']).toBe(350);
    expect(historicalBalanceDiscrepancies(after, 'me')).toEqual([]);
  });
  it.each([
    ['Alex', 330, 480, -150], ['Luis Pablo', -700, -450, -250], ['Poncho', 550, 400, 150],
  ])('restores the evidenced Carritos rows for %s without changing the approved pair total', (_, recorded, detailed, delta) => {
    const after = classification(Number(recorded), [entry(Number(detailed))],
      [entry(Number(detailed)), entry(Number(delta), 'Carritos Total')]);
    expect(pairLedgerNet(after.ledger, 'me', 'rival')).toBe(recorded);
    expect(after.balances[1].totalNet).toBe(-Number(recorded));
    expect(after.pairBreakdowns?.['me::rival']['Carritos Total']).toBeUndefined();
  });
  it('keeps Humberto’s real Oyes -100, adds Medal -200/Match +200 and corrects Back pressure -400 to -200', () => {
    const oyes = entry(-100, 'Oyes');
    const original = [entry(100, 'Presiones Front'), entry(-400, 'Presiones Back'), oyes,
      entry(-250, 'Unidades'), entry(-150, 'Manchas')];
    const replacement = [entry(100, 'Presiones Front'), entry(-200, 'Presiones Back'), oyes,
      entry(-250, 'Unidades'), entry(-150, 'Manchas'), entry(-200, 'Medal Total'), entry(200, 'Presiones Match 18')];
    const after = classification(-600, original, replacement);
    expect(after.ledger.filter(e => e.betType === 'Oyes')).toEqual([oyes]);
    expect(after.pairBreakdowns?.['me::rival']['Medal Total']).toBe(-200);
    expect(after.pairBreakdowns?.['me::rival']['Presiones Match 18']).toBe(200);
    expect(after.balances[0].totalNet).toBe(-600);
    expect(historicalBalanceDiscrepancies(after, 'me')).toEqual([]);
  });
  it('classifies Raul Ortega’s +600 difference as Medal +400 and additional Back pressure +200', () => {
    const original = [entry(-100, 'Presiones Front'), entry(200, 'Presiones Back'), entry(150, 'Manchas')];
    const after = classification(850, original,
      [entry(-100, 'Presiones Front'), entry(400, 'Presiones Back'), entry(150, 'Manchas'),
        entry(100, 'Medal Front 9'), entry(100, 'Medal Back 9'), entry(200, 'Medal Total')]);
    expect(after.balances[0].totalNet).toBe(850);
    expect(after.pairBreakdowns?.['me::rival']['Presiones Back']).toBe(400);
    expect(historicalBalanceDiscrepancies(after, 'me')).toEqual([]);
  });
  it('refuses stale before values, asymmetry, duplicate scope and a classification that changes totals', () => {
    const repair: AuthorizedPairRepair = { playerId: 'me', rivalId: 'rival', recorded: 0, detailed: 100, mode: 'recover' };
    expect(() => repairHistoricalSnapshot(card(10, [entry(100)]), [repair])).toThrow('Before values changed');
    const asymmetric = card(0, [entry(100)]); asymmetric.balances[1].vsBalances[0].netAmount = 5;
    expect(() => repairHistoricalSnapshot(asymmetric, [repair])).toThrow('Before values changed');
    expect(() => repairHistoricalSnapshot(card(0, [entry(100)]), [repair, repair])).toThrow();
    expect(() => classification(100, [entry(50)], [entry(60)])).toThrow('preserve');
  });
});