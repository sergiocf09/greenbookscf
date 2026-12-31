import { describe, expect, it } from 'vitest';
import type { BetConfig, Player, WolfConfig, WolfHoleState } from '@/types/golf';
import { buildWolfGroups, calculateWolfGroupsBets, getWolfGroupPlayers } from '@/lib/bets/wolfGroups';
import { getCanceledTeamBetLedgerViolations, isWolfSettlementActive } from '@/lib/teamBetPersistence';

const playersFor = (groupId: string, prefix: string): Player[] =>
  ['a', 'b', 'c', 'd'].map(suffix => ({
    id: `${prefix}${suffix}`,
    name: `${prefix}${suffix}`,
    initials: suffix.toUpperCase(),
    color: '#000',
    handicap: 0,
    groupId,
  }));

const g1Players = playersFor('g1', '1');
const g2Players = playersFor('g2', '2');
const allPlayers = [...g1Players, ...g2Players];

const configFor = (groupId: string, players: Player[]): WolfConfig => ({
  roundId: 'round',
  groupId,
  holeValue: 100,
  scoringMode: 'lowBall',
  useHandicap: false,
  timing: 'B',
  carryover: false,
  playerOrder: players.map(p => p.id),
  participantIds: players.map(p => p.id),
});

const stateFor = (groupId: string, wolfPlayerId: string, partnerId: string): WolfHoleState => ({
  roundId: 'round',
  groupId,
  holeNumber: 1,
  wolfPlayerId,
  partnerIds: [partnerId],
  wentSolo: false,
  result: 'won',
  effectiveAmount: null,
  carryoverHoles: 0,
});

const baseConfig = (overrides: Partial<BetConfig> = {}): BetConfig => ({
  wolfSetup: { enabled: true },
  ...overrides,
} as BetConfig);

const groups = [
  { groupId: 'g1', config: configFor('g1', g1Players), holeStates: [stateFor('g1', '1a', '1b')], players: g1Players },
  { groupId: 'g2', config: configFor('g2', g2Players), holeStates: [stateFor('g2', '2a', '2b')], players: g2Players },
];

describe('Loba independiente por grupo', () => {
  it('liquida ambas Lobas y conserva un identificador de cancelación por grupo', () => {
    const summaries = calculateWolfGroupsBets(groups, baseConfig(), undefined as any, undefined as any, 1, 'g1');
    expect(summaries.length).toBeGreaterThan(0);
    expect(new Set(summaries.map(s => s.betId))).toEqual(new Set(['wolf-primary', 'wolf-g2']));
    expect(summaries.some(s => s.playerId === '1a')).toBe(true);
    expect(summaries.some(s => s.playerId === '2a')).toBe(true);
  });

  it('permite que Grupo 2 juegue Loba aunque Grupo 1 la tenga apagada', () => {
    const fullSetup = baseConfig().wolfSetup;
    const config = baseConfig({
      wolfSetup: { ...fullSetup, enabled: false },
      groupBetOverrides: { g2: { wolfSetup: { ...fullSetup, enabled: true } } },
    });
    expect(isWolfSettlementActive(config, 'g1', 'g1')).toBe(false);
    expect(isWolfSettlementActive(config, 'g2', 'g1')).toBe(true);
    const summaries = calculateWolfGroupsBets(groups, config, undefined as any, undefined as any, 1, 'g1');
    expect(summaries.every(s => s.playerId.startsWith('2') || s.vsPlayer.startsWith('2'))).toBe(true);
    expect(new Set(summaries.map(s => s.betId))).toEqual(new Set(['wolf-g2']));
  });

  it('apagar una Loba no apaga la del otro grupo ni permite recrear sus movimientos', () => {
    const config = baseConfig({ disabledTeamBetIds: ['wolf-g2'] });
    const summaries = calculateWolfGroupsBets(groups, config, undefined as any, undefined as any, 1, 'g1');
    expect(new Set(summaries.map(s => s.betId))).toEqual(new Set(['wolf-primary']));
    const violations = getCanceledTeamBetLedgerViolations(config, [
      { fromPlayerId: '1c', toPlayerId: '1a', amount: 25, betType: 'Wolf' },
      { fromPlayerId: '2c', toPlayerId: '2a', amount: 25, betType: 'Wolf' },
    ], allPlayers);
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain('2c::2a');
  });

  it('no mezcla estados de hoyo ni jugadores entre grupos al leer la base', () => {
    const rows = groups.map(group => ({
      round_id: 'round',
      group_id: group.groupId,
      hole_value: 100,
      scoring_mode: 'lowBall',
      use_handicap: false,
      timing: 'B',
      carryover: false,
      player_order: group.config.playerOrder,
      participant_ids: group.config.participantIds,
    }));
    const stateRows = groups.map(group => ({
      round_id: 'round',
      group_id: group.groupId,
      hole_number: 1,
      wolf_player_id: group.holeStates[0].wolfPlayerId,
      partner_ids: group.holeStates[0].partnerIds,
      went_solo: false,
      result: 'won',
    }));
    const loaded = buildWolfGroups(rows, stateRows, allPlayers, 'g1');
    expect(loaded).toHaveLength(2);
    expect(loaded[0].holeStates[0].wolfPlayerId).toBe('1a');
    expect(loaded[1].holeStates[0].wolfPlayerId).toBe('2a');
    expect(loaded[0].players.map(p => p.id)).toEqual(g1Players.map(p => p.id));
    expect(loaded[1].players.map(p => p.id)).toEqual(g2Players.map(p => p.id));
  });

  it('mantiene a los jugadores sin grupo como Grupo 1 legado', () => {
    const legacy = g1Players.map(p => ({ ...p, groupId: undefined }));
    expect(getWolfGroupPlayers([...legacy, ...g2Players], undefined, undefined).map(p => p.id))
      .toEqual(legacy.map(p => p.id));
  });
});
