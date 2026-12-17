/**
 * Display-only helpers for team prizes. Pure: they never rank or change payouts.
 * Payouts come from computePrizePayouts fed with teamCandidates.
 */
import type { TeamStandingRow } from '@/lib/teamStandings';
import { fmtVsPar, type PrizeResultStats } from '@/lib/prizeResultStats';

/** Short badge for a team: "Equipo 12" → "E12", "Los Tigres" → "LT". */
export function teamInitials(name: string): string {
  const clean = (name || '').trim();
  if (!clean) return 'EQ';
  const numbered = clean.match(/^(\S)\S*\s+(\d{1,2})$/);
  if (numbered) return `${numbered[1]}${numbered[2]}`.toUpperCase();
  const words = clean.split(/\s+/);
  const letters = words.length > 1 ? words.slice(0, 2).map(w => w[0]).join('') : clean.slice(0, 2);
  return letters.toUpperCase();
}

/**
 * Reference only: an equal split of a team's prize among its members, in whole pesos.
 * The real split is decided by the team outside the app.
 */
export function perPlayerShare(amount: number, teamSize: number): number {
  const a = Number(amount);
  if (!Number.isFinite(a) || a <= 0 || !(teamSize > 0)) return 0;
  return Math.round(a / teamSize);
}

/** Team results as the Equipos tab shows them (vs par, points); teams have no handicap. */
export function teamResultStats(rows: TeamStandingRow[], aggregation: 'sum' | 'best_n'): PrizeResultStats {
  const bestN = aggregation === 'best_n';
  const out: PrizeResultStats = {};
  for (const row of rows || []) {
    const a = row.accumulated;
    out[row.teamId] = {
      hcp: null,
      results: a && row.maxHoles > 0
        ? {
            gross: fmtVsPar(bestN ? a.bestNGross ?? 0 : a.totalGrossVsPar),
            net: fmtVsPar(bestN ? a.bestNNetVsPar ?? 0 : a.totalNetVsPar),
            stableford: String(bestN ? a.bestNStableford ?? 0 : a.totalStableford),
          }
        : {},
    };
  }
  return out;
}
