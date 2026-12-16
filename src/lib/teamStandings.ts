/**
 * Team competition for multi-day tournaments (fixed team size, same members every day).
 *
 * Business rule: a team's result is the SUM of its members' results. Nothing is
 * recalculated per player here: the input is the DayStanding rows that
 * buildMultiDayStandings already produced, and the multi-day accumulation is
 * delegated to computeAccumulatedStandings.
 */
import {
  computeAccumulatedStandings,
  type AccumulatedStanding,
  type DayStanding,
} from '@/lib/leaderboardAggregation';

export type TeamSize = 2 | 3 | 4;
export type TeamSortMode = 'gross' | 'net' | 'stableford';

export interface TeamConfig {
  enabled: boolean;
  team_size: TeamSize;
}

export const TEAM_SIZES: TeamSize[] = [2, 3, 4];

export const TEAM_COLORS = [
  '#2563EB', '#DC2626', '#16A34A', '#EA580C', '#7C3AED', '#DB2777',
  '#0D9488', '#CA8A04', '#4F46E5', '#65A30D', '#0891B2', '#9333EA',
];

/** Absent or malformed config = no teams (the tournament behaves exactly as before). */
export function resolveTeamConfig(rules: unknown): TeamConfig {
  const raw = (rules as { team_config?: { enabled?: unknown; team_size?: unknown } } | null | undefined)?.team_config;
  const size = Number(raw?.team_size);
  const team_size: TeamSize = size === 3 ? 3 : size === 4 ? 4 : 2;
  return { enabled: raw?.enabled === true && (size === 2 || size === 3 || size === 4), team_size };
}

export function teamCountFor(playerCount: number, teamSize: number): number {
  if (playerCount <= 0 || teamSize <= 0) return 0;
  return Math.ceil(playerCount / teamSize);
}

export interface TeamDef {
  id: string;
  name: string;
  color: string;
}

export interface TeamPlayer {
  id: string;
  cup_team_id?: string | null;
  handicap_for_leaderboard: number;
}

/**
 * Snake draft by handicap: players sorted from lowest to highest HCP are dealt
 * 1..N, N..1, 1..N… so no team concentrates the best players.
 * Players beyond the available seats stay unassigned.
 */
export function snakeAssign(
  players: Array<Pick<TeamPlayer, 'id' | 'handicap_for_leaderboard'>>,
  teamIds: string[],
  teamSize: number,
): Map<string, string> {
  const out = new Map<string, string>();
  const n = teamIds.length;
  if (n === 0) return out;
  const sorted = [...players].sort(
    (a, b) => a.handicap_for_leaderboard - b.handicap_for_leaderboard || a.id.localeCompare(b.id),
  );
  sorted.slice(0, n * teamSize).forEach((p, i) => {
    const lap = Math.floor(i / n);
    const pos = i % n;
    out.set(p.id, teamIds[lap % 2 === 0 ? pos : n - 1 - pos]);
  });
  return out;
}

/** Random draw: shuffled players dealt one per team in turn, never exceeding the team size. */
export function randomAssign(
  players: Array<Pick<TeamPlayer, 'id'>>,
  teamIds: string[],
  teamSize: number,
  rng: () => number = Math.random,
): Map<string, string> {
  const out = new Map<string, string>();
  const n = teamIds.length;
  if (n === 0) return out;
  const shuffled = [...players];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  shuffled.slice(0, n * teamSize).forEach((p, i) => out.set(p.id, teamIds[i % n]));
  return out;
}

export interface TeamMemberLine {
  participantId: string;
  /** This member's own standing per day (null when the member has no holes that day). */
  days: Record<number, DayStanding | null>;
  holesPlayed: number;
}

export interface TeamStandingRow {
  teamId: string;
  members: TeamMemberLine[];
  /** Synthetic per-day standing: sum of the members' standings. */
  days: Record<number, DayStanding | null>;
  accumulated: AccumulatedStanding | null;
  /** Team total in the active metric (vs par for gross/net, points for stableford); null without scores. */
  total: number | null;
  /** Every member (exactly team_size) has the expected holes on every configured day. */
  complete: boolean;
  /**
   * Shared on ties (1, 1, 3), same convention as individual prizes. Official only when
   * `complete`; while no team is complete it is a provisional rank among all teams with scores.
   */
  position: number | null;
  minHoles: number;
  maxHoles: number;
}

export interface TeamStandingsInput {
  teams: TeamDef[];
  /** Active participants only; a removed player simply is not here. */
  participants: TeamPlayer[];
  standingsByDay: Record<number, DayStanding[]>;
  rules: { aggregation: 'sum' | 'best_n'; best_n?: number };
  expectedHolesByDay: Record<number, number>;
  /**
   * Day numbers configured in rules.days. When given, a team must have every member with the
   * expected holes on ALL of them (a configured day without a linked round = incomplete),
   * same rule as multiDayCandidates. When absent, only days that already have a round count.
   */
  configuredDays?: number[];
  teamSize: number;
  sortMode: TeamSortMode;
}

export function teamTotal(
  a: AccumulatedStanding,
  aggregation: 'sum' | 'best_n',
  sortMode: TeamSortMode,
): number {
  if (sortMode === 'stableford') return aggregation === 'best_n' ? (a.bestNStableford ?? 0) : a.totalStableford;
  if (sortMode === 'gross') return aggregation === 'best_n' ? (a.bestNGross ?? 0) : a.totalGrossVsPar;
  return aggregation === 'best_n' ? (a.bestNNetVsPar ?? 0) : a.totalNetVsPar;
}

export function buildTeamStandings(input: TeamStandingsInput): TeamStandingRow[] {
  const { teams, participants, standingsByDay, rules, expectedHolesByDay, configuredDays, teamSize, sortMode } = input;
  const teamIds = new Set(teams.map(t => t.id));
  const dayNumbers = Object.keys(standingsByDay).map(Number);
  const roundDays = Object.keys(expectedHolesByDay).map(Number);
  const requiredDays = configuredDays && configuredDays.length > 0 ? configuredDays : roundDays;

  const lookup: Record<number, Map<string, DayStanding>> = {};
  for (const d of dayNumbers) {
    lookup[d] = new Map((standingsByDay[d] || []).map(s => [s.participantId, s]));
  }

  const membersByTeam = new Map<string, TeamPlayer[]>();
  for (const t of teams) membersByTeam.set(t.id, []);
  for (const p of participants) {
    // A player without team (or pointing to a team that no longer exists) never scores for a team.
    if (p.cup_team_id && teamIds.has(p.cup_team_id)) membersByTeam.get(p.cup_team_id)!.push(p);
  }

  const syntheticByDay: Record<number, DayStanding[]> = {};
  const partial = teams.map(team => {
    const players = membersByTeam.get(team.id) || [];
    const members: TeamMemberLine[] = players.map(p => {
      const days: Record<number, DayStanding | null> = {};
      let holes = 0;
      for (const d of dayNumbers) {
        const s = lookup[d].get(p.id);
        const played = s && s.holesPlayed > 0 ? s : null;
        days[d] = played;
        holes += played ? played.holesPlayed : 0;
      }
      return { participantId: p.id, days, holesPlayed: holes };
    });

    const days: Record<number, DayStanding | null> = {};
    for (const d of dayNumbers) {
      const played = members.map(m => m.days[d]).filter(Boolean) as DayStanding[];
      if (played.length === 0) { days[d] = null; continue; }
      const sum: DayStanding = {
        participantId: team.id,
        profile_id: null,
        grossTotal: 0, netTotal: 0, grossVsPar: 0, netVsPar: 0, stablefordTotal: 0, holesPlayed: 0,
        position: 0,
      };
      for (const s of played) {
        sum.grossTotal += s.grossTotal;
        sum.netTotal += s.netTotal;
        sum.grossVsPar += s.grossVsPar;
        sum.netVsPar += s.netVsPar;
        sum.stablefordTotal += s.stablefordTotal;
        sum.holesPlayed += s.holesPlayed;
      }
      days[d] = sum;
      (syntheticByDay[d] ||= []).push(sum);
    }

    const complete =
      members.length === teamSize &&
      requiredDays.length > 0 &&
      requiredDays.every(d =>
        expectedHolesByDay[d] != null &&
        members.every(m => (m.days[d]?.holesPlayed ?? 0) >= expectedHolesByDay[d]));

    const holes = members.map(m => m.holesPlayed);
    return {
      teamId: team.id,
      members,
      days,
      complete,
      minHoles: holes.length ? Math.min(...holes) : 0,
      maxHoles: holes.length ? Math.max(...holes) : 0,
    };
  });

  // Same accumulation as individuals (sum / best N days), fed with the synthetic team rows.
  const accumulated = computeAccumulatedStandings(syntheticByDay, rules.aggregation, rules.best_n, sortMode);
  const accById = new Map(accumulated.map(a => [a.participantId, a]));
  const order = new Map(teams.map((t, i) => [t.id, i]));

  const rows: TeamStandingRow[] = partial.map(p => {
    const acc = accById.get(p.teamId) ?? null;
    return { ...p, accumulated: acc, total: acc ? teamTotal(acc, rules.aggregation, sortMode) : null, position: null };
  });

  const better = (a: number, b: number) => (sortMode === 'stableford' ? b - a : a - b);
  const byMetric = (a: TeamStandingRow, b: TeamStandingRow) => {
    if (a.total == null && b.total == null) return order.get(a.teamId)! - order.get(b.teamId)!;
    if (a.total == null) return 1;
    if (b.total == null) return -1;
    return better(a.total, b.total) || order.get(a.teamId)! - order.get(b.teamId)!;
  };
  const rank = (list: TeamStandingRow[]) => {
    let pos = 0;
    list.forEach((r, i) => {
      if (r.total == null) return;
      if (i === 0 || list[i - 1].total !== r.total) pos = i + 1;
      r.position = pos;
    });
  };

  const complete = rows.filter(r => r.complete).sort(byMetric);
  const inPlay = rows.filter(r => !r.complete).sort(byMetric);
  if (complete.length > 0) rank(complete);
  else rank(inPlay);
  return [...complete, ...inPlay];
}
