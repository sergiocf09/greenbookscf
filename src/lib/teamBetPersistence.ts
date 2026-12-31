import { BetConfig, BetOverride, Player } from '@/types/golf';
import { resolveConfigForGroup } from './groupBetOverrides';

export type TeamSettlementBet = 'wolf' | 'sixes' | 'vegas';

export const TEAM_SETTLEMENT_BET_IDS: Record<TeamSettlementBet, string> = {
  wolf: 'wolf-primary',
  sixes: 'sixes-primary',
  vegas: 'vegas-primary',
};

export const isTeamSettlementBetDisabled = (
  config: Pick<BetConfig, 'disabledTeamBetIds'>,
  bet: TeamSettlementBet
): boolean => (config.disabledTeamBetIds || []).includes(TEAM_SETTLEMENT_BET_IDS[bet]);

export const getWolfBetToggleId = (groupId?: string, mainGroupId?: string): string =>
  !groupId || groupId === 'main' || groupId === mainGroupId
    ? TEAM_SETTLEMENT_BET_IDS.wolf
    : `wolf-${groupId}`;

export const isWolfSettlementActive = (
  config: Pick<BetConfig, 'wolfSetup' | 'disabledTeamBetIds' | 'groupBetOverrides'>,
  groupId?: string,
  mainGroupId?: string,
): boolean => {
  const resolved = groupId && groupId !== 'main'
    ? resolveConfigForGroup(config as BetConfig, groupId)
    : config;
  return resolved.wolfSetup?.enabled === true &&
    !(config.disabledTeamBetIds ?? []).includes(getWolfBetToggleId(groupId, mainGroupId));
};

type ListBetKind = 'sixes' | 'vegas';
type ListBetConfig = Pick<BetConfig, 'sixesEnabled' | 'sixesBets' | 'vegasEnabled' | 'vegasBets' | 'disabledTeamBetIds' | 'groupBetOverrides'>;

/** The first match keeps the historical shared id; later ones use their own. */
export const listBetToggleId = (kind: ListBetKind, bet: { id: string }, index: number): string =>
  index === 0 ? TEAM_SETTLEMENT_BET_IDS[kind] : bet.id;

export const isListBetDisabled = (
  config: Pick<BetConfig, 'disabledTeamBetIds'>, kind: ListBetKind, bet: { id: string }, index: number
): boolean => (config.disabledTeamBetIds ?? []).includes(listBetToggleId(kind, bet, index));

/** Sixes/Vegas switch as seen in a group's own matrix (its override, else Group 1's). */
export const isListBetOnForGroup = (config: ListBetConfig, kind: ListBetKind, groupId?: string): boolean => {
  const flag = kind === 'sixes' ? 'sixesEnabled' : 'vegasEnabled';
  const own = groupId ? (config.groupBetOverrides?.[groupId] as Record<string, unknown> | undefined)?.[flag] : undefined;
  if (typeof own === 'boolean') return own;
  return config[flag] ?? ((kind === 'sixes' ? config.sixesBets : config.vegasBets) ?? []).length > 0;
};

const isListBetActive = (config: ListBetConfig, kind: ListBetKind): boolean =>
  ((kind === 'sixes' ? config.sixesBets : config.vegasBets) ?? [] as Array<{ id: string }>)
    .some((bet: { id: string }, i: number) => !isListBetDisabled(config, kind, bet, i)) &&
  [undefined, ...Object.keys(config.groupBetOverrides ?? {})].some(groupId => isListBetOnForGroup(config, kind, groupId));

export const isSixesSettlementActive = (config: ListBetConfig): boolean => isListBetActive(config, 'sixes');

export const isVegasSettlementActive = (config: ListBetConfig): boolean => isListBetActive(config, 'vegas');

type LedgerLike = {
  fromPlayerId: string;
  toPlayerId: string;
  amount: number;
  betType: string;
};

const LEDGER_BET_TYPE_TO_TEAM_BET: Record<string, TeamSettlementBet> = {
  wolf: 'wolf',
  loba: 'wolf',
  sixes: 'sixes',
  vegas: 'vegas',
};

const normalizeBetType = (betType: string): string =>
  betType.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

const resolvePlayerId = (playerId: string, players: Pick<Player, 'id' | 'profileId'>[]): string => {
  const player = players.find(p => p.id === playerId || (!!p.profileId && p.profileId === playerId));
  return player?.id ?? playerId;
};

const overrideAppliesToLedgerEntry = (
  override: BetOverride,
  entry: LedgerLike,
  players: Pick<Player, 'id' | 'profileId'>[]
): boolean => {
  if (override.enabled !== false) return false;
  const overrideTeamBet = LEDGER_BET_TYPE_TO_TEAM_BET[normalizeBetType(override.betType)];
  const entryTeamBet = LEDGER_BET_TYPE_TO_TEAM_BET[normalizeBetType(entry.betType)];
  if (!overrideTeamBet || overrideTeamBet !== entryTeamBet) return false;

  const playerAId = resolvePlayerId(override.playerAId, players);
  const playerBId = resolvePlayerId(override.playerBId, players);
  return (
    (playerAId === entry.fromPlayerId && playerBId === entry.toPlayerId) ||
    (playerAId === entry.toPlayerId && playerBId === entry.fromPlayerId)
  );
};

export const getCanceledTeamBetLedgerViolations = (
  config: Pick<BetConfig, 'wolfSetup' | 'sixesEnabled' | 'sixesBets' | 'vegasEnabled' | 'vegasBets' | 'disabledTeamBetIds' | 'betOverrides' | 'groupBetOverrides'>,
  ledger: LedgerLike[],
  players: Pick<Player, 'id' | 'profileId' | 'groupId'>[] = []
): string[] => {
  const mainGroupId = players[0]?.groupId;
  const activeByBet: Record<TeamSettlementBet, boolean> = {
    wolf: isWolfSettlementActive(config),
    sixes: isSixesSettlementActive(config),
    vegas: isVegasSettlementActive(config),
  };

  return ledger.flatMap(entry => {
    const teamBet = LEDGER_BET_TYPE_TO_TEAM_BET[normalizeBetType(entry.betType)];
    if (!teamBet || entry.amount <= 0) return [];

    const pairLabel = `${entry.fromPlayerId}::${entry.toPlayerId}`;
    const violations: string[] = [];
    let isActive = activeByBet[teamBet];
    if (teamBet === 'wolf' && players.length > 0) {
      const fromPlayer = players.find(p => p.id === entry.fromPlayerId || p.profileId === entry.fromPlayerId);
      const toPlayer = players.find(p => p.id === entry.toPlayerId || p.profileId === entry.toPlayerId);
      const groupIds = new Set([fromPlayer?.groupId, toPlayer?.groupId]);
      isActive = [...groupIds].every(groupId => isWolfSettlementActive(config, groupId, mainGroupId));
    }
    if (!isActive) {
      violations.push(`Canceled ${entry.betType} ledger entry recreated for pair ${pairLabel}`);
    }
    if ((config.betOverrides || []).some(override => overrideAppliesToLedgerEntry(override, entry, players))) {
      violations.push(`Pair-canceled ${entry.betType} ledger entry recreated for pair ${pairLabel}`);
    }
    return violations;
  });
};

export const assertNoCanceledTeamBetLedgerEntries = (
  config: Pick<BetConfig, 'wolfSetup' | 'sixesEnabled' | 'sixesBets' | 'vegasEnabled' | 'vegasBets' | 'disabledTeamBetIds' | 'betOverrides' | 'groupBetOverrides'>,
  ledger: LedgerLike[],
  players: Pick<Player, 'id' | 'profileId' | 'groupId'>[] = []
): void => {
  const violations = getCanceledTeamBetLedgerViolations(config, ledger, players);
  if (violations.length > 0) {
    throw new Error(`Canceled team bet ledger validation failed: ${violations.join('; ')}`);
  }
};
/**
 * Sixes/Vegas keep their configured bets when switched off, so the explicit
 * `sixesEnabled` / `vegasEnabled` flags must be persisted and restored;
 * otherwise the "has bets" fallback re-enables a removed bet on reload.
 */
export const pickTeamBetToggles = (
  config: Partial<Pick<BetConfig, 'sixesEnabled' | 'vegasEnabled'>> | null | undefined
): Partial<Pick<BetConfig, 'sixesEnabled' | 'vegasEnabled'>> => {
  const toggles: Partial<Pick<BetConfig, 'sixesEnabled' | 'vegasEnabled'>> = {};
  if (typeof config?.sixesEnabled === 'boolean') toggles.sixesEnabled = config.sixesEnabled;
  if (typeof config?.vegasEnabled === 'boolean') toggles.vegasEnabled = config.vegasEnabled;
  return toggles;
};
