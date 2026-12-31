/**
 * Sixes, Las Vegas and Nines bets configured in the round, one entry per match.
 * Every match settles on its own, so each group can play its own and switch it
 * on or off in its matrix without affecting the others.
 */
import { BetConfig, GolfCourse, NinesConfig, Player, PlayerScore, SixesConfig, VegasConfig } from '@/types/golf';
import { isListBetDisabled, isListBetOnForGroup, listBetToggleId } from '../teamBetPersistence';
import type { BetSummary } from './shared';
import { calculateSixesBets } from './sixes';
import { calculateVegasBets } from './vegas';
import { calculateNinesBets } from './nines';

export interface ListTeamBet<T> {
  key: string;
  /** Id stored in `disabledTeamBetIds` when the match is cancelled from its card. */
  toggleId: string;
  disabled: boolean;
  playerIds: string[];
  config: T;
}

const isOnForPlayers = (config: BetConfig, bet: 'sixes' | 'vegas', playerIds: string[], players: Player[]): boolean => {
  const groups = new Set(playerIds.map(id => players.find(p => p.id === id)?.groupId));
  return [...groups].every(groupId => isListBetOnForGroup(config, bet, groupId));
};

export const getSixesMatches = (config: BetConfig, players: Player[]): ListTeamBet<SixesConfig>[] =>
  (config.sixesBets ?? []).map((bet, i) => ({
    key: bet.id,
    toggleId: listBetToggleId('sixes', bet, i),
    disabled: isListBetDisabled(config, 'sixes', bet, i),
    playerIds: [...new Set((bet.sets ?? []).flatMap(s => [...s.team1, ...s.team2]).filter(Boolean))],
    config: { ...bet, roundId: '', sets: bet.sets ?? [] },
  })).filter(m => m.playerIds.length > 0 && isOnForPlayers(config, 'sixes', m.playerIds, players));

export const getVegasMatches = (config: BetConfig, players: Player[]): ListTeamBet<VegasConfig>[] =>
  (config.vegasBets ?? []).map((bet, i) => ({
    key: bet.id,
    toggleId: listBetToggleId('vegas', bet, i),
    disabled: isListBetDisabled(config, 'vegas', bet, i),
    playerIds: [bet.playerAId, bet.playerBId, bet.playerCId, bet.playerDId].filter(Boolean),
    config: { ...bet, roundId: '' },
  })).filter(m => m.playerIds.length > 0 && isOnForPlayers(config, 'vegas', m.playerIds, players));

export const getNinesMatches = (config: BetConfig): ListTeamBet<NinesConfig>[] =>
  (config.ninesBets ?? []).filter(bet => (bet.playerIds?.length ?? 0) >= 3).map(bet => ({
    key: bet.id,
    toggleId: bet.id,
    disabled: false,
    playerIds: bet.playerIds.slice(0, 3),
    config: { roundId: '', valuePerPoint: bet.valuePerPoint ?? 10, playerIds: bet.playerIds.slice(0, 3), playerHandicaps: bet.playerHandicaps },
  }));

type SettleArgs = [players: Player[], scores: Map<string, PlayerScore[]>, config: BetConfig, course: GolfCourse, startingHole?: 1 | 10];

export const settleSixesMatches = (...[players, scores, config, course, startingHole]: SettleArgs): BetSummary[] =>
  getSixesMatches(config, players).filter(m => !m.disabled)
    .flatMap(m => calculateSixesBets(players, scores, m.config, course, m.config.teamHandicaps, startingHole));

export const settleVegasMatches = (...[players, scores, config, course, startingHole]: SettleArgs): BetSummary[] =>
  getVegasMatches(config, players).filter(m => !m.disabled && m.playerIds.length === 4)
    .flatMap(m => calculateVegasBets(players, scores, m.config, course, m.config.teamHandicaps, startingHole));

export const settleNinesMatches = (...[players, scores, config, course, startingHole]: SettleArgs): BetSummary[] =>
  getNinesMatches(config).flatMap(m => calculateNinesBets(players, scores, m.config, course, startingHole));
