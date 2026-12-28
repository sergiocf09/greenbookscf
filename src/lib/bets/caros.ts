/**
 * Caros Bet Calculator — configurable hole range (default 15-18) special bet
 */
import { Player, PlayerScore, BetConfig, GolfCourse, BilateralHandicap } from '@/types/golf';
import { getNineHoles } from '../handicapUtils';
import { resolveConfigForGroup, isBetEnabledAnywhere } from '../groupBetOverrides';
import {
  BetSummary,
  groupPlayersByGroup,
  resolveParticipantsWithOneVsAll,
  shouldCalculatePair,
  getAdjustedScoresForPair,
  getHoleScore,
} from './shared';

/**
 * Physical holes of the Caros bet. startHole/endHole are play-order positions
 * (1..18): when the round starts on hole 10, "15-18" are the 15th-18th holes
 * PLAYED, i.e. physical holes 6-9.
 */
export const getCarosHoles = (startHole = 15, endHole = 18, startingHole: 1 | 10 = 1): number[] => {
  const nines = getNineHoles(startingHole);
  return [...nines.front, ...nines.back].slice(startHole - 1, endHole);
};

export const calculateCarosBets = (
  players: Player[],
  scores: Map<string, PlayerScore[]>,
  config: BetConfig,
  course: GolfCourse,
  bilateralHandicaps?: BilateralHandicap[],
  startingHole: 1 | 10 = 1
): BetSummary[] => {
  if (!isBetEnabledAnywhere(config, 'caros')) return [];

  const playersByGroup = groupPlayersByGroup(players);
  const participatingPlayers = playersByGroup.flatMap(groupPlayers => {
    const groupId = groupPlayers[0]?.groupId;
    const resolved = resolveConfigForGroup(config, groupId);
    if (!resolved.caros.enabled || resolved.caros.amount <= 0) return [];
    return resolveParticipantsWithOneVsAll(resolved.caros, players, resolved.caros.participantIds, groupPlayers);
  });

  const summaries: BetSummary[] = [];

  for (let i = 0; i < participatingPlayers.length; i++) {
    for (let j = i + 1; j < participatingPlayers.length; j++) {
      const playerA = participatingPlayers[i];
      const playerB = participatingPlayers[j];
      if (playerA.groupId && playerB.groupId && playerA.groupId !== playerB.groupId) continue;
      
      // Resolve group-specific config for this pair
      const pairGroupId = playerA.groupId || playerB.groupId;
      const rc = resolveConfigForGroup(config, pairGroupId);
      if (!rc.caros.enabled || rc.caros.amount <= 0) continue;
      if (!shouldCalculatePair(rc.caros, playerA.id, playerB.id)) continue;

      const caroHoles = getCarosHoles(rc.caros.startHole, rc.caros.endHole, startingHole);

      const adjustedScores = getAdjustedScoresForPair(playerA, playerB, scores, course, bilateralHandicaps, startingHole);

      let totalA = 0, totalB = 0, played = 0;
      caroHoles.forEach(holeNum => {
        const scoreA = getHoleScore(playerA.id, holeNum, adjustedScores);
        const scoreB = getHoleScore(playerB.id, holeNum, adjustedScores);
        if (scoreA === null || scoreB === null) return;
        played += 1;
        totalA += scoreA;
        totalB += scoreB;
      });

      if (played === 0) continue;

      if (totalA < totalB) {
        summaries.push({ playerId: playerA.id, vsPlayer: playerB.id, betType: 'Caros', amount: rc.caros.amount, segment: 'back', description: `${totalA} vs ${totalB} (${played}/${caroHoles.length})` });
        summaries.push({ playerId: playerB.id, vsPlayer: playerA.id, betType: 'Caros', amount: -rc.caros.amount, segment: 'back', description: `${totalB} vs ${totalA} (${played}/${caroHoles.length})` });
      } else if (totalB < totalA) {
        summaries.push({ playerId: playerB.id, vsPlayer: playerA.id, betType: 'Caros', amount: rc.caros.amount, segment: 'back', description: `${totalB} vs ${totalA} (${played}/${caroHoles.length})` });
        summaries.push({ playerId: playerA.id, vsPlayer: playerB.id, betType: 'Caros', amount: -rc.caros.amount, segment: 'back', description: `${totalA} vs ${totalB} (${played}/${caroHoles.length})` });
      }
    }
  }

  return summaries;
};
