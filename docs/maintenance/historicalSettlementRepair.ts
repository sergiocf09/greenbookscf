import type { RoundSnapshot, SnapshotLedgerEntry } from '../../src/lib/roundSnapshot';

export interface AuthorizedPairRepair {
  playerId: string;
  rivalId: string;
  recorded: number;
  detailed: number;
  mode: 'recover' | 'classify';
  replacementLedger?: SnapshotLedgerEntry[];
}

const cents = (value: number) => Math.round(value * 100);
const isPair = (entry: SnapshotLedgerEntry, a: string, b: string) =>
  (entry.fromPlayerId === a && entry.toPlayerId === b) ||
  (entry.fromPlayerId === b && entry.toPlayerId === a);

export function pairLedgerNet(ledger: SnapshotLedgerEntry[], a: string, b: string): number {
  return ledger.filter(entry => isPair(entry, a, b) && entry.amount > 0)
    .reduce((sum, entry) => sum + cents(entry.amount) * (entry.toPlayerId === a ? 1 : -1), 0) / 100;
}

// Maintenance only: never invoke from live scoring or recalculate a historical bet.
// The owner-approved manifest supplies exact before values and evidenced ledger rows.
export function repairHistoricalSnapshot(
  original: RoundSnapshot,
  repairs: AuthorizedPairRepair[],
): RoundSnapshot {
  const snapshot = structuredClone(original);
  const seen = new Set<string>();
  const teamTypes = new Set(['Carritos Front', 'Carritos Back', 'Carritos Total',
    'Presiones Parejas', 'Presiones Pareja', 'Wolf', 'Sixes', 'Vegas']);

  for (const repair of repairs) {
    const { playerId: a, rivalId: b } = repair;
    const key = [a, b].sort().join('::');
    if (a === b || seen.has(key)) throw new Error('Self or duplicate repair');
    seen.add(key);
    const player = snapshot.players.find(p => p.id === a);
    const rival = snapshot.players.find(p => p.id === b);
    if (!player?.profileId || !rival?.profileId || player.profileId === rival.profileId) {
      throw new Error('Unresolved or shared profile');
    }
    const aBalance = snapshot.balances.find(row => row.playerId === a);
    const bBalance = snapshot.balances.find(row => row.playerId === b);
    const aVs = aBalance?.vsBalances.find(row => row.rivalId === b);
    const bVs = bBalance?.vsBalances.find(row => row.rivalId === a);
    if (!aBalance || !bBalance || !aVs || !bVs) throw new Error('Missing bilateral balance');
    if (cents(aVs.netAmount) !== cents(repair.recorded) ||
      cents(bVs.netAmount) !== -cents(repair.recorded) ||
      cents(pairLedgerNet(snapshot.ledger, a, b)) !== cents(repair.detailed)) {
      throw new Error('Before values changed; abort repair');
    }
    if (repair.mode === 'recover') {
      if (repair.replacementLedger || cents(repair.recorded) !== 0) {
        throw new Error('Recovery must retain the original ledger and start at zero');
      }
    } else {
      const replacement = repair.replacementLedger;
      if (!replacement?.length || replacement.some(entry =>
        !isPair(entry, a, b) || !Number.isFinite(entry.amount) || entry.amount <= 0) ||
        cents(pairLedgerNet(replacement, a, b)) !== cents(repair.recorded)) {
        throw new Error('Classification must preserve the approved bilateral total');
      }
      snapshot.ledger = snapshot.ledger.filter(entry => !isPair(entry, a, b)).concat(replacement);
    }

    const next = repair.mode === 'recover' ? repair.detailed : repair.recorded;
    aVs.netAmount = next;
    bVs.netAmount = -next;
    aBalance.totalNet = aBalance.vsBalances.reduce((sum, row) => sum + cents(row.netAmount), 0) / 100;
    bBalance.totalNet = bBalance.vsBalances.reduce((sum, row) => sum + cents(row.netAmount), 0) / 100;

    if (snapshot.pairBreakdowns) {
      const breakdown: Record<string, number> = {};
      for (const entry of snapshot.ledger) {
        if (!isPair(entry, a, b) || entry.amount <= 0 || teamTypes.has(entry.betType)) continue;
        breakdown[entry.betType] = (cents(breakdown[entry.betType] ?? 0) +
          cents(entry.amount) * (entry.toPlayerId === a ? 1 : -1)) / 100;
      }
      snapshot.pairBreakdowns[`${a}::${b}`] = breakdown;
      snapshot.pairBreakdowns[`${b}::${a}`] = Object.fromEntries(
        Object.entries(breakdown).map(([type, amount]) => [type, -amount]));
    }
  }
  if (snapshot.balances.reduce((sum, row) => sum + cents(row.totalNet), 0) !== 0) {
    throw new Error('Round is not zero-sum');
  }
  return snapshot;
}