/**
 * Bet Calculations Engine — Orchestrator
 * 
 * All individual calculators live under src/lib/bets/.
 * This file re-exports everything for backward compatibility and contains
 * only the top-level `calculateAllBets` orchestrator.
 */
import { Player, PlayerScore, BetConfig, GolfCourse } from '@/types/golf';
import { isBetEnabledForGroup, resolveConfigForGroup } from './groupBetOverrides';
import { calculateOyesesBets } from './oyesesCalculations';
import { calculateRayasBets } from './rayasCalculations';
import { calculateConejaBets } from './conejaCalculations';

// ── Re-exports from modular files (backward compatibility) ──
export type { BetSummary } from './bets/shared';
export {
  groupPlayersByGroup,
  resolveParticipantsForGroup,
  shouldCalculatePair,
  resolveParticipantsWithOneVsAll,
  getBilateralHandicapForPair,
  getAdjustedScoresForPair,
  getHoleScore,
  getSegmentHoleRange,
  getSegmentNetTotal,
  getMutualSegmentNetTotals,
} from './bets/shared';

export { calculateMedalBets } from './bets/medal';
export { calculatePressureBets } from './bets/pressures';
export type { PressureHoleState, PressureEvolution } from './bets/pressures';
export { getPressureEvolution } from './bets/pressures';
export { calculateUnitsBets } from './bets/units';
export { calculateManchasBets } from './bets/manchas';
export { calculateCulebrasBets } from './bets/culebras';
export { calculatePinguinosBets } from './bets/pinguinos';
export { calculateMedalGeneralBets } from './bets/medalGeneral';
export { calculatePuttsBets } from './bets/putts';
export { calculateSideBets } from './bets/sideBets';
export { calculateStablefordBets } from './bets/stableford';
export { calculateSkinsBets } from './bets/skins';
export { calculateCarosBets } from './bets/caros';
export { calculateCarritosBets } from './bets/carritos';
export { calculateTeamPressuresBets } from './bets/teamPressures';
export { calculateZoologicoBets, calculateZoologicoAnimalResult } from './bets/zoologico';
export type { ZoologicoAnimalResult } from './bets/zoologico';
export { calculateSkinsGrupalBets } from './bets/skinsGrupal';
export { getSkinsEvolution } from './bets/skinsEvolution';
export type { SkinsHoleState, SkinsEvolution } from './bets/skinsEvolution';
export { getMatchPlayEvolution } from './bets/matchPlayEvolution';
export {
  getPlayerBalance,
  getBilateralBalance,
  groupSummariesByType,
  detectTiesNeedingResolution,
} from './bets/helpers';
export type { TieResolution } from './bets/helpers';

// ── Imports for the orchestrator ──
import type { BetSummary } from './bets/shared';
import { groupPlayersByGroup, resolveParticipantsForGroup } from './bets/shared';
import { calculateMedalBets } from './bets/medal';
import { calculatePressureBets } from './bets/pressures';
import { calculateMatchPlayBets } from './bets/matchPlay';
import { calculateBloquesBets } from './bets/bloques';
import { calculateUnitsBets } from './bets/units';
import { calculateManchasBets } from './bets/manchas';
import { calculateCulebrasBets } from './bets/culebras';
import { calculatePinguinosBets } from './bets/pinguinos';
import { calculateMedalGeneralBets } from './bets/medalGeneral';
import { calculatePuttsGeneralBets } from './bets/puttsGeneral';
import { calculateGIRGeneralBets } from './bets/girGeneral';
import { calculatePuttsBets } from './bets/putts';
import { calculateSideBets } from './bets/sideBets';
import { calculateStablefordBets } from './bets/stableford';
import { calculateSkinsBets } from './bets/skins';
import { calculateCarosBets } from './bets/caros';
import { calculateCarritosBets } from './bets/carritos';
import { calculateTeamPressuresBets } from './bets/teamPressures';
import { calculateZoologicoBets } from './bets/zoologico';
import { calculateSkinsGrupalBets } from './bets/skinsGrupal';

// Calculate ALL bet summaries with bet overrides and bilateral handicap overrides applied
export const calculateAllBets = (
  players: Player[],
  scores: Map<string, PlayerScore[]>,
  config: BetConfig,
  course: GolfCourse,
  startingHole: 1 | 10 = 1,
  confirmedHoles: Set<number> = new Set()
): BetSummary[] => {
  const bilateralHandicaps = config.bilateralHandicaps;
  
  // Convert Coneja bets to BetSummary format (scoped PER GROUP)
  const conejaSummaries: BetSummary[] = [];
  if (players.length >= 2) {
    const playersByGroup = groupPlayersByGroup(players);
    
    playersByGroup.forEach(groupPlayers => {
      if (groupPlayers.length < 2) return;
      const groupId = groupPlayers[0]?.groupId;
      const resolvedConfig = resolveConfigForGroup(config, groupId);
      if (!resolvedConfig.coneja?.enabled) return;

      const participatingPlayers = resolveParticipantsForGroup(
        players,
        resolvedConfig.coneja.participantIds,
        groupPlayers
      );
      if (participatingPlayers.length < 2) return;

      const conejaBets = calculateConejaBets(participatingPlayers, scores, course, resolvedConfig, confirmedHoles, startingHole);
      conejaBets.forEach(bet => {
        conejaSummaries.push({
          playerId: bet.winnerId,
          vsPlayer: bet.loserId,
          betType: 'Coneja',
          amount: bet.amount,
          segment: 'total',
          description: bet.description,
        });
        conejaSummaries.push({
          playerId: bet.loserId,
          vsPlayer: bet.winnerId,
          betType: 'Coneja',
          amount: -bet.amount,
          segment: 'total',
          description: bet.description,
        });
      });
    });
  }
  
  // Single gate for every bet: whatever is switched off in the matrix for a
  // group never reaches the balances. Round-wide pools (Medal General, Putts,
  // GIR, Stableford) decide their players per group in getRoundPools.
  const groupByPlayer = new Map(players.map(p => [p.id, p.groupId]));
  const activeOnly = (betKey: keyof BetConfig, summaries: BetSummary[]): BetSummary[] => {
    const enabledByGroup = new Map<string | undefined, boolean>();
    const isOn = (playerId: string): boolean => {
      const groupId = groupByPlayer.get(playerId);
      if (!enabledByGroup.has(groupId)) enabledByGroup.set(groupId, isBetEnabledForGroup(config, betKey, groupId));
      return enabledByGroup.get(groupId)!;
    };
    return summaries.filter(s => isOn(s.playerId) && isOn(s.vsPlayer));
  };

  // When a group changed the bet in its matrix, each group is settled with its own
  // config (amounts and options), since engines read some options from the round config.
  const perGroup = (betKey: keyof BetConfig, settle: (groupConfig: BetConfig) => BetSummary[]): BetSummary[] => {
    const groupIds = [...new Set(players.map(p => p.groupId))];
    if (!groupIds.some(id => id && config.groupBetOverrides?.[id]?.[betKey])) return activeOnly(betKey, settle(config));
    return groupIds
      .filter(id => isBetEnabledForGroup(config, betKey, id))
      .flatMap(id => settle(resolveConfigForGroup(config, id))
        .filter(s => groupByPlayer.get(s.playerId) === id && groupByPlayer.get(s.vsPlayer) === id));
  };

  const allSummaries = [
    ...perGroup('medal', groupConfig => calculateMedalBets(players, scores, groupConfig, course, bilateralHandicaps, startingHole)),
    ...perGroup('pressures', groupConfig => calculatePressureBets(players, scores, groupConfig, course, bilateralHandicaps, startingHole)),
    ...perGroup('matchPlay', groupConfig => calculateMatchPlayBets(players, scores, groupConfig, course, bilateralHandicaps, startingHole)),
    ...perGroup('bloques', groupConfig => calculateBloquesBets(players, scores, groupConfig, course, bilateralHandicaps, startingHole)),
    ...perGroup('skins', groupConfig => calculateSkinsBets(players, scores, groupConfig, course, bilateralHandicaps, startingHole)),
    ...perGroup('caros', groupConfig => calculateCarosBets(players, scores, groupConfig, course, bilateralHandicaps, startingHole)),
    ...activeOnly('oyeses', calculateOyesesBets(players, scores, config, course, startingHole)),
    ...perGroup('units', groupConfig => calculateUnitsBets(players, scores, groupConfig, course)),
    ...perGroup('manchas', groupConfig => calculateManchasBets(players, scores, groupConfig)),
    ...perGroup('culebras', groupConfig => calculateCulebrasBets(players, scores, groupConfig, startingHole)),
    ...perGroup('pinguinos', groupConfig => calculatePinguinosBets(players, scores, groupConfig, course, startingHole)),
    ...perGroup('zoologico', groupConfig => calculateZoologicoBets(players, groupConfig, startingHole)),
    ...perGroup('rayas', groupConfig => calculateRayasBets(players, scores, groupConfig, course, bilateralHandicaps, startingHole)),
    ...calculateMedalGeneralBets(players, scores, config, course, startingHole),
    ...calculatePuttsGeneralBets(players, scores, config, course, startingHole),
    ...calculateGIRGeneralBets(players, scores, config, course, startingHole),
    ...activeOnly('coneja', conejaSummaries),
    ...perGroup('putts', groupConfig => calculatePuttsBets(players, scores, groupConfig, startingHole)),
    ...activeOnly('sideBets', calculateSideBets(players, config)),
    ...calculateStablefordBets(players, scores, config, course, startingHole),
    ...activeOnly('teamPressures', calculateTeamPressuresBets(players, scores, config, course, startingHole)),
    ...activeOnly('carritos', calculateCarritosBets(players, scores, config, course, startingHole)),
    ...activeOnly('skinsGrupal', calculateSkinsGrupalBets(players, scores, config, course, startingHole)),
  ];
  
  // Apply bet overrides - cancel disabled bets and apply amount overrides
  if (config.betOverrides && config.betOverrides.length > 0) {
    const resolveOverridePlayerId = (pid: string): string => {
      const direct = players.find((p) => p.id === pid);
      if (direct) return direct.id;
      const byProfile = players.find((p) => p.profileId === pid);
      return byProfile?.id ?? pid;
    };

    return allSummaries.map(summary => {
      const matchesOverride = (o: typeof config.betOverrides[number]) => {
        const aId = resolveOverridePlayerId(o.playerAId);
        const bId = resolveOverridePlayerId(o.playerBId);
        const matchesPair = (aId === summary.playerId && bId === summary.vsPlayer) ||
                           (aId === summary.vsPlayer && bId === summary.playerId);
        const summaryType = summary.betType.toLowerCase();
        const rawOverrideType = (o.betType ?? '').toLowerCase();
        const overrideType = (() => {
          switch (rawOverrideType) {
            case 'pressures': return 'presiones';
            case 'oyeses': return 'oyes';
            case 'units': return 'unidades';
            case 'pinguinos': return 'pingüinos';
            case 'medalgeneral': return 'medal general';
            case 'zoologico': return 'zoológico';
            default: return rawOverrideType;
          }
        })();

        const isCarryLabel = summaryType.includes('(carry');

        const matchesBetType = (() => {
          if (isCarryLabel) return summaryType.includes(overrideType);
          if (overrideType === 'medal' && (summaryType.includes('medal general') || summaryType.includes('rayas medal'))) return false;
          if (overrideType === 'rayas' && summaryType.includes('rayas medal') && o.enabled !== false) return false;
          if (overrideType === 'presiones' && summaryType.includes('presiones parejas')) return false;
          return summaryType.includes(overrideType);
        })();
        return matchesPair && matchesBetType;
      };

      const matchingOverrides = (config.betOverrides ?? []).filter(matchesOverride);
      // A parent-level cancellation (enabled:false) must take priority over any
      // sub-variant amount override (e.g., "Presiones" disabled wins over a
      // residual "Presiones Front" amount). Otherwise pick the first match.
      const disabledOverride = matchingOverrides.find(o => o.enabled === false);
      // Prefer the most specific override (e.g. "Medal Front 9" over a generic
      // "Medal" enabled marker without amount) so per-segment amounts apply.
      const specificOverride = [...matchingOverrides]
        .filter(o => o.amountOverride !== undefined)
        .sort((a, b) => (b.betType ?? '').length - (a.betType ?? '').length)[0];
      const override = disabledOverride ?? specificOverride ?? matchingOverrides[0];

      if (override) {
        if (override.enabled === false) return { ...summary, amount: 0 };
        const isRayasType = summary.betType === 'Rayas Front' || 
                            summary.betType === 'Rayas Back' || 
                            summary.betType === 'Rayas Medal Total' ||
                            summary.betType === 'Rayas Oyes';
        // Oyes amounts already reflect per-pair overrides (with accumulation/zapato)
        // via calculateOyesesBets → getOyesesPairAmount. Skip flat replacement.
        const isOyesType = summary.betType === 'Oyes';
        // Carry-label summaries (e.g. "Presiones Back (Carry x2+Match)") carry a
        // derived baseUnitAmount computed by the engine (2*front + match18). A flat
        // "Presiones Back" amount override must NOT overwrite that derived value.
        const isCarryDerived = summary.betType.toLowerCase().includes('(carry');
        if (override.amountOverride !== undefined && summary.amount !== 0 && !isRayasType && !isOyesType && !isCarryDerived) {
          if (typeof summary.units === 'number') {
            const sign = summary.amount > 0 ? 1 : -1;
            const mult = typeof summary.multiplier === 'number' ? summary.multiplier : 1;
            return { ...summary, baseUnitAmount: override.amountOverride, amount: sign * Math.abs(summary.units) * override.amountOverride * mult };
          }
          const sign = summary.amount > 0 ? 1 : -1;
          return { ...summary, amount: sign * override.amountOverride };
        }
      }
      return summary;
    }).filter(s => s.amount !== 0 || !config.betOverrides?.some(o => {
      if (o.enabled !== false) return false;
      const aId = resolveOverridePlayerId(o.playerAId);
      const bId = resolveOverridePlayerId(o.playerBId);
      return (aId === s.playerId && bId === s.vsPlayer) || (aId === s.vsPlayer && bId === s.playerId);
    }));
  }
  
  return allSummaries.map(s => ({ ...s, amount: Math.round(s.amount) }));
};
