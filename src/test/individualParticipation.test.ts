import { describe, expect, it } from 'vitest';
import { individualParticipants, individualStandings } from '@/lib/individualParticipation';
import { multiDayCandidates, withoutStaleWinners } from '@/lib/prizeCandidates';
import { computePrizePayouts } from '@/lib/leaderboardPrizes';
import { buildTeamStandings } from '@/lib/teamStandings';
import type { DayStanding } from '@/lib/leaderboardAggregation';
import type { PrizeConfig } from '@/types/leaderboard';

const roster = [
  { id: 'a', individual_enabled: false, cup_team_id: 't', display_name: 'A', handicap_for_leaderboard: 10 },
  { id: 'b', individual_enabled: true, cup_team_id: 't', display_name: 'B', handicap_for_leaderboard: 12 },
];
const rows: DayStanding[] = roster.map((p, i) => ({ participantId: p.id, profile_id: null, grossTotal: 72 + i,
  netTotal: 62 + i, grossVsPar: i, netVsPar: i - 10, stablefordTotal: 40 - i, holesPlayed: 18, position: i + 1 }));

describe('official individual participation', () => {
  it('excludes only disabled players, preserving older default participation', () => {
    expect(individualParticipants<{ id: string; individual_enabled?: boolean }>([...roster, { id: 'old' }]).map(p => p.id)).toEqual(['b', 'old']);
    expect(roster).toHaveLength(2);
  });
  it('filters every individual mode without changing scores and restores with the same flag', () => {
    expect(individualStandings(rows, roster)).toEqual([rows[1]]);
    expect(individualStandings(rows, roster.map(p => ({ ...p, individual_enabled: true })))).toEqual(rows);
    expect(rows[0].holesPlayed).toBe(18);
  });
  it('leaves team completion and totals identical', () => {
    const input = { teams: [{ id: 't', name: 'Team', color: '#006747' }], participants: roster,
      standingsByDay: { 1: rows }, rules: { aggregation: 'sum' as const }, expectedHolesByDay: { 1: 18 },
      configuredDays: [1], teamSize: 2, sortMode: 'net' as const };
    const before = buildTeamStandings(input);
    const after = buildTeamStandings({ ...input, participants: roster.map(p => ({ ...p, individual_enabled: true })) });
    expect(before).toEqual(after);
    expect(before[0].complete).toBe(true);
    expect(before[0].members).toHaveLength(2);
  });
  it('omits the excluded winner from both provisional and strict prizes and restores the prize', () => {
    const config: PrizeConfig = { totalPool: null, categories: [], assignments: {}, manualExclusions: [],
      pools: [{ id: 'net', mode: 'net', categoryId: null, label: 'Net', excludeWinnersOf: [], tiers: [{ place: 1, amount: 10000 }] }] };
    const accumulated = rows.map(r => ({ participantId: r.participantId, profile_id: null, daysPlayed: 1,
      totalGross: r.grossTotal, totalGrossVsPar: r.grossVsPar, totalNetVsPar: r.netVsPar, totalStableford: r.stablefordTotal,
      dayNetScores: [], dayGrossScores: [], dayStablefordScores: [], position: 1 }));
    for (const projection of [true, false]) {
      const calc = (participants: typeof roster) => computePrizePayouts({ config, awards: [], candidates: multiDayCandidates({
        participants: individualParticipants(participants), standingsByDay: { 1: rows },
        rules: { days: [{ day_number: 1, date: '2026-12-17' }], aggregation: 'sum' },
        expectedHolesByDay: { 1: 18 }, accumulated, projection,
      }) });
      expect(calc(roster).pools[0].rows[0].participantId).toBe('b');
      expect(calc(roster.map(p => ({ ...p, individual_enabled: true }))).pools[0].rows[0].participantId).toBe('a');
    }
  });
  it('does not pay individual special awards to excluded players', () => {
    expect(withoutStaleWinners([{ winnerParticipantId: 'a' }], individualParticipants(roster).map(p => p.id))[0].winnerParticipantId).toBeNull();
  });
});