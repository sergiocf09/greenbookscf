import type { BetConfig, GolfCourse, Player, PlayerScore, WolfConfig, WolfHoleState } from '@/types/golf';
import { calculateWolfBets, computeAmountPerPair, computeWolfStateHoleValue, countWolfCarry } from './wolf';
import type { BetSummary } from './shared';
import { getWolfBetToggleId, isWolfSettlementActive } from '../teamBetPersistence';
import { resolveConfigForGroup } from '../groupBetOverrides';

export interface WolfGroupData {
  groupId?: string;
  config: WolfConfig;
  holeStates: WolfHoleState[];
  players: Player[];
}

export const wolfConfigFromRow = (row: any): WolfConfig => ({
  roundId: row.round_id,
  groupId: row.group_id ?? undefined,
  holeValue: row.hole_value ?? row.amount_per_hole,
  scoringMode: row.scoring_mode as WolfConfig['scoringMode'],
  useHandicap: row.use_handicap,
  timing: row.timing as WolfConfig['timing'],
  carryover: row.carryover,
  playerOrder: row.player_order ?? [],
  participantIds: row.participant_ids ?? [],
  playerHandicaps: row.player_handicaps ?? [],
});

export const wolfHoleStateFromRow = (row: any): WolfHoleState => ({
  roundId: row.round_id,
  groupId: row.group_id ?? undefined,
  holeNumber: row.hole_number,
  wolfPlayerId: row.wolf_player_id,
  partnerIds: row.partner_ids ?? [],
  wentSolo: row.went_solo,
  result: (row.result as WolfHoleState['result']) ?? null,
  effectiveAmount: row.effective_amount ?? null,
  carryoverHoles: Math.max(row.carryover_holes ?? 0, 0),
  redemptionMode: row.redemption_mode === 'normal' || row.redemption_mode === 'all_in' ? row.redemption_mode : undefined,
  allInAmount: row.all_in_amount ?? undefined,
});

/** Players in the selected Loba group; legacy ungrouped players belong to Group 1. */
export const getWolfGroupPlayers = (
  allPlayers: Player[],
  groupId?: string,
  mainGroupId?: string,
): Player[] => {
  const isMain = !groupId || groupId === 'main' || groupId === mainGroupId;
  return allPlayers.filter(player => {
    if (!isMain) return player.groupId === groupId;
    return !player.groupId || player.groupId === 'main' || (!!mainGroupId && player.groupId === mainGroupId);
  });
};

/** Build independent Loba contexts without mixing another group's hole decisions. */
export const buildWolfGroups = (
  configRows: any[] | null | undefined,
  stateRows: any[] | null | undefined,
  allPlayers: Player[],
  mainGroupId?: string,
  startingHole: 1 | 10 = 1,
): WolfGroupData[] => {
  const configs = (configRows ?? []).map(wolfConfigFromRow);
  const resolvedMainGroupId = mainGroupId ?? configs[0]?.groupId;
  const states = (stateRows ?? []).map(wolfHoleStateFromRow);

  return configs.map(config => {
    const groupId = config.groupId ?? resolvedMainGroupId;
    const groupPlayers = getWolfGroupPlayers(allPlayers, groupId, resolvedMainGroupId);
    const groupStates = states.filter(state => (state.groupId ?? resolvedMainGroupId) === groupId);
    const byHole = new Map(groupStates.map(state => [state.holeNumber, state]));
    const normalizedStates = groupStates.map(state => {
      const carryoverHoles = config.carryover && state.redemptionMode !== 'all_in'
        ? countWolfCarry(state.holeNumber, hole => byHole.get(hole)?.result === 'tied', startingHole)
        : 0;
      const normalized = { ...state, carryoverHoles };
      const teamSize = 1 + state.partnerIds.length;
      const participantCount = config.participantIds?.length || groupPlayers.length;
      const rivalCount = participantCount - teamSize;
      const holeValue = computeWolfStateHoleValue(config, normalized, startingHole);
      const effectiveAmount = state.redemptionMode === 'all_in'
        ? holeValue / Math.max(teamSize, 1)
        : computeAmountPerPair(config, carryoverHoles, state.wentSolo, teamSize, rivalCount) * Math.max(rivalCount, 1);
      return { ...normalized, effectiveAmount };
    });
    return {
      groupId,
      config: { ...config, groupId },
      holeStates: normalizedStates,
      players: groupPlayers,
    };
  });
};

/** Single settlement path used by the live dashboard and round close. */
export const calculateWolfGroupsBets = (
  groups: WolfGroupData[],
  betConfig: BetConfig,
  scores: Map<string, PlayerScore[]>,
  course: GolfCourse,
  startingHole: 1 | 10,
  mainGroupId?: string,
): BetSummary[] => groups.flatMap(group => {
  if (!isWolfSettlementActive(betConfig, group.groupId, mainGroupId)) return [];
  const resolvedBetConfig = group.groupId
    ? resolveConfigForGroup(betConfig, group.groupId)
    : betConfig;
  const config = {
    ...group.config,
    groupId: group.groupId,
    playerHandicaps: resolvedBetConfig.wolfSetup?.playerHandicaps ?? group.config.playerHandicaps,
    betId: getWolfBetToggleId(group.groupId, mainGroupId),
  };
  return calculateWolfBets(group.players, config, group.holeStates, scores, course, startingHole);
});
