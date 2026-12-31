/**
 * Round-wide pools (Medal General, Stableford, Putts General, GIR General).
 * Single source for "who competes against whom", shared by the engines and the
 * dashboard cards so the money and what is shown always come from the same pool.
 *
 * - Every group's own matrix decides whether its players join, and with whom:
 *   scope 'group' = only among themselves, 'global' = the round pool, 'both' = both.
 * - When Group 1 has the bet off, any group that switches it on plays its own
 *   local pool with its own amounts.
 */
import { BetConfig, Player } from '@/types/golf';
import { resolveConfigForGroup } from '../groupBetOverrides';
import { groupPlayersByGroup } from './shared';

export type RoundPoolKey = 'medalGeneral' | 'stableford' | 'puttsGeneral' | 'girGeneral';

export interface RoundPool {
  scope: 'group' | 'global';
  players: Player[];
  config: BetConfig;
}

interface PoolBet {
  enabled?: boolean;
  participantIds?: string[];
  scope?: 'group' | 'global' | 'both';
  playerHandicaps?: Array<{ playerId: string; handicap: number }>;
}

const poolParticipants = (ids: string[] | undefined, group: Player[], all: Player[]): Player[] => {
  if (ids === undefined) return group;
  const listed = (p: Player) => ids.includes(p.id) || (!!p.profileId && ids.includes(p.profileId));
  const own = group.filter(listed);
  // A list saved by another group is a template: this group plays in full.
  return own.length > 0 || !all.some(listed) ? own : group;
};

export const getRoundPools = (config: BetConfig, betKey: RoundPoolKey, players: Player[]): RoundPool[] => {
  const groups = groupPlayersByGroup(players).map(group => {
    const resolved = resolveConfigForGroup(config, group[0]?.groupId);
    const bet = resolved[betKey] as PoolBet | undefined;
    return {
      config: resolved,
      bet,
      members: group,
      players: bet?.enabled ? poolParticipants(bet.participantIds, group, players) : [],
    };
  });
  if (groups.length === 1) {
    const [only] = groups;
    return only.players.length >= 2 ? [{ scope: 'global', players: only.players, config: only.config }] : [];
  }

  const base = config[betKey] as PoolBet | undefined;
  const scopeOf = (bet?: PoolBet) => bet?.scope ?? 'global';
  const pools: RoundPool[] = groups
    .filter(g => g.players.length >= 2 && (!base?.enabled || scopeOf(g.bet) !== 'global'))
    .map(g => ({ scope: 'group', players: g.players, config: g.config }));

  if (base?.enabled) {
    const globalPlayers = groups.filter(g => scopeOf(g.bet) !== 'group').flatMap(g => g.players);
    if (globalPlayers.length >= 2) {
      // Each group keeps the handicaps it set for its own players
      const playerHandicaps = groups.flatMap(g =>
        (g.bet?.playerHandicaps ?? []).filter(h => g.members.some(p => p.id === h.playerId)));
      pools.push({
        scope: 'global',
        players: globalPlayers,
        config: { ...config, [betKey]: { ...base, playerHandicaps } } as BetConfig,
      });
    }
  }
  return pools;
};
