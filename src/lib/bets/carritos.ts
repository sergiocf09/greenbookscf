/**
 * Carritos (Team Bets) Calculator — lowball/highball/combined/all with 50/50 settlement
 */
import { Player, PlayerScore, BetConfig, GolfCourse } from '@/types/golf';
import { calculateStrokesPerHole, calculateStrokesPerHoleWithHalf, getNineHoles } from '../handicapUtils';
import { BetSummary } from './shared';
import { isBetEnabledAnywhere } from '../groupBetOverrides';
import { computeCarritosStrokesResult, getCarritosStrokesPaidSegments } from './carritosStrokes';

export const calculateCarritosBets = (
  players: Player[],
  scores: Map<string, PlayerScore[]>,
  config: BetConfig,
  course: GolfCourse,
  startingHole: 1 | 10 = 1,
): BetSummary[] => {
  if (!isBetEnabledAnywhere(config, 'carritos')) return [];
  const summaries: BetSummary[] = [];

  const configs: Array<{
    id?: string;
    teamA: [string, string];
    teamB: [string, string];
    frontAmount: number;
    backAmount: number;
    totalAmount: number;
    scoringType: 'lowBall' | 'highBall' | 'combined' | 'all';
    teamHandicaps?: Record<string, number>;
    useTeamHandicaps?: boolean;
    handicapConfig?: { mode?: string; slidingHalfPointMode?: 'halfPoint' | 'roundDown' };
    scoringMethod?: 'points' | 'strokes';
  }> = [];

  const disabledIds = new Set(config.disabledTeamBetIds || []);
  const hasCarritosTeams = (config.carritosTeams?.length ?? 0) > 0;

  if (!hasCarritosTeams) {
    const c = config.carritos;
    const hasTeams = c.teamA[0] && c.teamA[1] && c.teamB[0] && c.teamB[1];
    if (hasTeams) {
      configs.push({
        id: 'carritos-legacy',
        teamA: c.teamA, teamB: c.teamB,
        frontAmount: c.frontAmount, backAmount: c.backAmount, totalAmount: c.totalAmount,
        scoringType: c.scoringType, teamHandicaps: c.teamHandicaps, useTeamHandicaps: c.useTeamHandicaps,
        handicapConfig: c.handicapConfig,
        scoringMethod: c.scoringMethod,
      });
    }
  }

  config.carritosTeams?.forEach((team, idx) => {
    const teamId = team.id || `carritos-${idx}`;
    if (disabledIds.has(teamId)) return;
    const hasTeams = team.teamA[0] && team.teamA[1] && team.teamB[0] && team.teamB[1];
    if (hasTeams) {
      configs.push({
        id: teamId,
        teamA: team.teamA, teamB: team.teamB,
        frontAmount: team.frontAmount, backAmount: team.backAmount, totalAmount: team.totalAmount,
        scoringType: team.scoringType, teamHandicaps: team.teamHandicaps, useTeamHandicaps: true,
        handicapConfig: team.handicapConfig,
        scoringMethod: team.scoringMethod,
      });
    }
  });

  const resolvePlayerId = (pid: string): string => {
    if (scores.has(pid)) return pid;
    const match = players.find(p => p.profileId === pid);
    return match?.id ?? pid;
  };

  configs.forEach((cfg, cfgIndex) => {
    const betId = cfg.id ?? `carritos-legacy-${cfgIndex}`;
    const teamA: [string, string] = [resolvePlayerId(cfg.teamA[0]), resolvePlayerId(cfg.teamA[1])];
    const teamB: [string, string] = [resolvePlayerId(cfg.teamB[0]), resolvePlayerId(cfg.teamB[1])];

    const getHandicap = (playerId: string): number => {
      const th = cfg.teamHandicaps;
      if (th) {
        const direct = th[playerId];
        if (typeof direct === 'number' && Number.isFinite(direct)) return direct;
        const byProfile = players.find(p => p.id === playerId)?.profileId;
        if (byProfile) {
          const h = th[byProfile];
          if (typeof h === 'number' && Number.isFinite(h)) return h;
        }
      }
      return players.find(p => p.id === playerId)?.handicap ?? 0;
    };

    // "Medal por Parejas": accumulated team net strokes per segment (shared pure engine).
    if (cfg.scoringMethod === 'strokes') {
      const handicaps: Record<string, number> = {};
      [...teamA, ...teamB].forEach(pid => { handicaps[pid] = getHandicap(pid); });
      const result = computeCarritosStrokesResult({
        teamA, teamB,
        scoringType: cfg.scoringType,
        handicaps,
        handicapConfig: cfg.handicapConfig,
        course,
        startingHole,
        confirmedScores: scores,
        roundHoles: config.roundHoles,
        frontAmount: cfg.frontAmount,
        backAmount: cfg.backAmount,
        totalAmount: cfg.totalAmount,
      });
      getCarritosStrokesPaidSegments(result).forEach(({ label, segment, moneyA, descriptionA, descriptionB }) => {
        const perPairAmount = moneyA / 2;
        teamA.forEach(aId => {
          teamB.forEach(bId => {
            summaries.push({ playerId: aId, vsPlayer: bId, betType: label, amount: perPairAmount, segment, betId, description: descriptionA });
            summaries.push({ playerId: bId, vsPlayer: aId, betType: label, amount: -perPairAmount, segment, betId, description: descriptionB });
          });
        });
      });
      return;
    }

    // Detect if any player has a .5 handicap (half-point mode)
    const isHalfPointMode = cfg.handicapConfig?.slidingHalfPointMode === 'halfPoint';
    let halfStrokeHole: number | null = null;
    let halfReceivingTeam: 'A' | 'B' | null = null;
    let halfPlayerId: string | null = null;

    const strokesMap = new Map<string, number[]>();
    [...new Set([...teamA, ...teamB])].forEach(pid => {
      const hcp = getHandicap(pid);
      const hasHalf = hcp % 1 !== 0;
      if (hasHalf && isHalfPointMode) {
        const result = calculateStrokesPerHoleWithHalf(hcp, true, course, startingHole);
        strokesMap.set(pid, result.strokesPerHole);
        halfStrokeHole = result.halfStrokeHole;
        halfReceivingTeam = teamA.includes(pid) ? 'A' : 'B';
        halfPlayerId = pid;
      } else {
        strokesMap.set(pid, calculateStrokesPerHole(Math.round(hcp), course, startingHole));
      }
    });

    const getNet = (playerId: string, holeNum: number): number | null => {
      const score = scores.get(playerId)?.find(s => s.holeNumber === holeNum && s.confirmed);
      if (!score || typeof score.strokes !== 'number') return null;
      const sr = strokesMap.get(playerId)?.[holeNum - 1] ?? 0;
      return score.strokes - sr;
    };

    // 'combined' = "Bola Baja + Bola Alta": low vs low and high vs high (2 points).
    // 'all' adds the team sum as a third point.
    const includeLowBall = cfg.scoringType === 'lowBall' || cfg.scoringType === 'combined' || cfg.scoringType === 'all';
    const includeHighBall = cfg.scoringType === 'highBall' || cfg.scoringType === 'combined' || cfg.scoringType === 'all';
    const includeCombined = cfg.scoringType === 'all';

    const getHolePoints = (holeNum: number): { pA: number; pB: number } | null => {
      const a1 = getNet(teamA[0], holeNum), a2 = getNet(teamA[1], holeNum);
      const b1 = getNet(teamB[0], holeNum), b2 = getNet(teamB[1], holeNum);
      if (a1 === null || a2 === null || b1 === null || b2 === null) return null;
      let pA = 0, pB = 0;

      // Half-point tie-break: on the halfStrokeHole, ties go to the receiving team
      const isHalfHole = halfStrokeHole === holeNum && halfReceivingTeam !== null;

      // Determine half-point player's net on their team
      const halfPlayerNet = halfPlayerId ? getNet(halfPlayerId, holeNum) : null;
      const halfTeamNets: number[] | null = isHalfHole && halfPlayerId && halfPlayerNet !== null
        ? (halfReceivingTeam === 'A' ? [a1, a2] : [b1, b2])
        : null;

      if (includeLowBall) {
        const lA = Math.min(a1, a2), lB = Math.min(b1, b2);
        if (lA < lB) pA++;
        else if (lB < lA) pB++;
        else if (isHalfHole && halfTeamNets && halfPlayerNet === Math.min(...halfTeamNets)) {
          if (halfReceivingTeam === 'A') pA++; else pB++;
        }
      }
      if (includeHighBall) {
        const hA = Math.max(a1, a2), hB = Math.max(b1, b2);
        if (hA < hB) pA++;
        else if (hB < hA) pB++;
        else if (isHalfHole && halfTeamNets && halfPlayerNet === Math.max(...halfTeamNets) && halfPlayerNet !== Math.min(...halfTeamNets)) {
          if (halfReceivingTeam === 'A') pA++; else pB++;
        }
      }
      if (includeCombined) {
        const cA = a1 + a2, cB = b1 + b2;
        if (cA < cB) pA++;
        else if (cB < cA) pB++;
        else if (isHalfHole) { if (halfReceivingTeam === 'A') pA++; else pB++; }
      }
      return { pA, pB };
    };

    const calcSegment = (holes: number[]): { pA: number; pB: number } => {
      let pA = 0, pB = 0;
      holes.forEach(h => { const r = getHolePoints(h); if (r) { pA += r.pA; pB += r.pB; } });
      return { pA, pB };
    };

    const { front: frontHoles, back: backHoles } = getNineHoles(startingHole);
    const front = calcSegment(frontHoles);
    const back = calcSegment(backHoles);
    const totalPtsA = front.pA + back.pA;
    const totalPtsB = front.pB + back.pB;

    const isNineHole = (config.roundHoles ?? 18) === 9;
    const segments: Array<{ label: string; segment: 'front' | 'back' | 'total'; moneyA: number }> = [];
    if (front.pA !== front.pB) segments.push({ label: 'Carritos Front', segment: 'front', moneyA: front.pA > front.pB ? cfg.frontAmount : -cfg.frontAmount });
    if (!isNineHole && back.pA !== back.pB) segments.push({ label: 'Carritos Back', segment: 'back', moneyA: back.pA > back.pB ? cfg.backAmount : -cfg.backAmount });
    if (!isNineHole && totalPtsA !== totalPtsB) segments.push({ label: 'Carritos Total', segment: 'total', moneyA: totalPtsA > totalPtsB ? cfg.totalAmount : -cfg.totalAmount });

    segments.forEach(({ label, segment, moneyA }) => {
      const perPairAmount = moneyA / 2;
      teamA.forEach(aId => {
        teamB.forEach(bId => {
          if (perPairAmount !== 0) {
            summaries.push({ playerId: aId, vsPlayer: bId, betType: label, amount: perPairAmount, segment, betId });
            summaries.push({ playerId: bId, vsPlayer: aId, betType: label, amount: -perPairAmount, segment, betId });
          }
        });
      });
    });
  });

  return summaries;
};
