import { describe, it, expect } from 'vitest';
import { snapshotLedgerToBetSummaries, type SnapshotLedgerEntry } from '@/lib/roundSnapshot';

const entry = (from: string, to: string, amount: number): SnapshotLedgerEntry => ({
  fromPlayerId: from,
  fromPlayerName: from,
  toPlayerId: to,
  toPlayerName: to,
  amount,
  betType: 'Carritos Front',
  segment: 'front',
});

describe('movements of a player against himself', () => {
  it('never become a rival balance when reading a saved round', () => {
    const summaries = snapshotLedgerToBetSummaries([
      entry('saucedo', 'saucedo', 200),
      entry('antonio', 'saucedo', 50),
    ]);

    expect(summaries.some(s => s.playerId === s.vsPlayer)).toBe(false);
    expect(summaries).toHaveLength(2);
    expect(summaries.find(s => s.playerId === 'saucedo')?.amount).toBe(50);
    expect(summaries.find(s => s.playerId === 'antonio')?.amount).toBe(-50);
  });
});
