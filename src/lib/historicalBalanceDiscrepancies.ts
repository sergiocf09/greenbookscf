import type { RoundSnapshot } from './roundSnapshot';

export interface HistoricalBalanceDiscrepancy {
  roundId: string;
  date: string;
  courseName: string;
  rivalId: string;
  rivalName: string;
  rivalProfileId: string | null;
  recordedAmount: number;
  detailedAmount: number;
  difference: number;
}

/** Diagnose frozen records only: never calculate bets or infer a missing wager. */
export function historicalBalanceDiscrepancies(
  snapshot: RoundSnapshot,
  playerId: string,
): HistoricalBalanceDiscrepancy[] {
  const attributed = new Map<string, number>();
  for (const entry of snapshot.ledger) {
    if (entry.amount <= 0) continue;
    const won = entry.toPlayerId === playerId;
    const lost = entry.fromPlayerId === playerId;
    if (!won && !lost) continue;
    const rivalId = won ? entry.fromPlayerId : entry.toPlayerId;
    attributed.set(rivalId, (attributed.get(rivalId) ?? 0) + (won ? entry.amount : -entry.amount));
  }
  const balance = snapshot.balances.find(row => row.playerId === playerId);
  return (balance?.vsBalances ?? []).flatMap(row => {
    const recordedAmount = Number(row.netAmount) || 0;
    const detailedAmount = attributed.get(row.rivalId) ?? 0;
    const difference = Math.round((recordedAmount - detailedAmount) * 100) / 100;
    if (difference === 0) return [];
    const rival = snapshot.players.find(player => player.id === row.rivalId);
    return [{
      roundId: snapshot.roundId, date: snapshot.date, courseName: snapshot.courseName,
      rivalId: row.rivalId, rivalName: row.rivalName ?? rival?.name ?? 'Rival',
      rivalProfileId: rival?.profileId ?? null,
      recordedAmount, detailedAmount, difference,
    }];
  });
}