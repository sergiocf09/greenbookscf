/**
 * Auto-restore policy for pending rounds on app start.
 *
 * Only rounds dated today or yesterday (local calendar) reopen by themselves.
 * Older unfinished rounds stay in the pending list for a manual restore, so a
 * forgotten round from weeks ago never silently becomes the "current" round.
 * Rounds built ahead of time (tournament days) wait too: they reopen by
 * themselves from the eve of their date, not days before.
 */
export const AUTO_RESTORE_MAX_AGE_DAYS = 1;
/** One day of slack so a round dated "tomorrow" by a time-zone edge still reopens. */
export const AUTO_RESTORE_MAX_DAYS_AHEAD = 1;

const startOfLocalDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

export function isRecentEnoughToAutoRestore(roundDate: Date, now: Date = new Date()): boolean {
  if (!(roundDate instanceof Date) || Number.isNaN(roundDate.getTime())) return false;
  const diffDays = Math.round(
    (startOfLocalDay(now).getTime() - startOfLocalDay(roundDate).getTime()) / 86_400_000,
  );
  return diffDays <= AUTO_RESTORE_MAX_AGE_DAYS && diffDays >= -AUTO_RESTORE_MAX_DAYS_AHEAD;
}

export function pickAutoRestoreRoundId(
  pending: Array<{ roundId: string; date: Date }>,
  isExcluded: (roundId: string) => boolean,
  now: Date = new Date(),
): string | null {
  return (
    pending.find(r => !isExcluded(r.roundId) && isRecentEnoughToAutoRestore(r.date, now))?.roundId ?? null
  );
}

/**
 * Pending-round ids for a user: the rounds they play in first (original order),
 * then the rounds they organize without playing in (tournament rounds built for
 * others), without duplicates.
 */
export function mergeManagedRoundIds(playedRoundIds: string[], organizedRoundIds: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of [...playedRoundIds, ...organizedRoundIds]) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}
