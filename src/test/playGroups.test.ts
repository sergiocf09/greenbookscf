import { describe, it, expect } from 'vitest';
import {
  MULTI_DAY_MAX_GROUPS, PLAY_GROUP_MAX_PLAYERS,
  buildMixedGroups, buildSequentialGroups, buildTeamGroups, copyPreviousGroups, movePlayer,
  matchRoundPlayer, roundGroupsToParticipantGroups, validatePlayGroups, type PlayGroupPlayer,
} from '@/lib/playGroups';

/** n teams of `size` players: ids like "T1-1". */
const roster = (teamCount: number, size: number): { players: PlayGroupPlayer[]; teams: string[] } => {
  const teams = Array.from({ length: teamCount }, (_, i) => `T${i + 1}`);
  const players = teams.flatMap(t => Array.from({ length: size }, (_, k) => ({ id: `${t}-${k + 1}`, teamId: t })));
  return { players, teams };
};
const teamOf = (id: string) => id.split('-')[0];
/** Deterministic pseudo-random generator so draws are repeatable. */
const seeded = (seed: number) => () => {
  seed = (seed * 9301 + 49297) % 233280;
  return seed / 233280;
};
const holdsWholeTeam = (group: string[], players: PlayGroupPlayer[]) => {
  const sizes = new Map<string, number>();
  players.forEach(p => p.teamId && sizes.set(p.teamId, (sizes.get(p.teamId) ?? 0) + 1));
  const inGroup = new Map<string, number>();
  group.forEach(id => {
    const t = players.find(p => p.id === id)?.teamId;
    if (t) inGroup.set(t, (inGroup.get(t) ?? 0) + 1);
  });
  return Array.from(inGroup).some(([t, n]) => n === sizes.get(t));
};

describe('buildTeamGroups ("Por equipo")', () => {
  it('6 teams of 3 make 6 groups, one team each', () => {
    const { players, teams } = roster(6, 3);
    const r = buildTeamGroups(players, teams, 3);
    expect(r.groups).toHaveLength(6);
    r.groups.forEach(g => {
      expect(g).toHaveLength(3);
      expect(new Set(g.map(teamOf)).size).toBe(1);
    });
    expect(r.unplaced).toEqual([]);
  });

  it('teams of 4 make one group per team', () => {
    const { players, teams } = roster(5, 4);
    const r = buildTeamGroups(players, teams, 4);
    expect(r.groups.map(g => g.length)).toEqual([4, 4, 4, 4, 4]);
    r.groups.forEach(g => expect(new Set(g.map(teamOf)).size).toBe(1));
  });

  it('teams of 2 are joined two per group', () => {
    const { players, teams } = roster(6, 2);
    const r = buildTeamGroups(players, teams, 2);
    expect(r.groups.map(g => g.length)).toEqual([4, 4, 4]);
    expect(r.groups[0].map(teamOf)).toEqual(['T1', 'T1', 'T2', 'T2']);
  });

  it('an odd team of 2 plays as a pair and takes the leftovers', () => {
    const { players, teams } = roster(5, 2);
    const r = buildTeamGroups([...players, { id: 'solo', teamId: null }], teams, 2);
    expect(r.groups.map(g => g.length)).toEqual([4, 4, 3]);
    expect(r.groups[2]).toEqual(['T5-1', 'T5-2', 'solo']);
    expect(r.noTeamPlayers).toBe(1);
  });

  it('a short team and players without team go to the remaining groups, with counts for the notice', () => {
    const { players, teams } = roster(5, 3);
    const all: PlayGroupPlayer[] = [
      ...players,
      { id: 'T6-1', teamId: 'T6' }, { id: 'T6-2', teamId: 'T6' },
      { id: 'free-1', teamId: null }, { id: 'free-2', teamId: null }, { id: 'free-3', teamId: 'gone' },
    ];
    const r = buildTeamGroups(all, [...teams, 'T6'], 3);
    expect(r.groups.slice(0, 5).every(g => g.length === 3 && new Set(g.map(teamOf)).size === 1)).toBe(true);
    expect(r.groups[5]).toEqual(['T6-1', 'T6-2', 'free-1', 'free-2']);
    expect(r.groups[6]).toEqual(['free-3']);
    expect(r.incompleteTeamPlayers).toBe(2);
    expect(r.noTeamPlayers).toBe(3);
    expect(r.unplaced).toEqual([]);
  });

  it('never goes over 12 groups or 6 per group; extra players are left out', () => {
    const { players, teams } = roster(14, 3);
    const r = buildTeamGroups(players, teams, 3);
    expect(r.groups).toHaveLength(MULTI_DAY_MAX_GROUPS);
    expect(Math.max(...r.groups.map(g => g.length))).toBeLessThanOrEqual(PLAY_GROUP_MAX_PLAYERS);
    expect(r.groups.flat()).toHaveLength(42);
    expect(r.unplaced).toEqual([]);

    const big = roster(25, 3);
    const full = buildTeamGroups(big.players, big.teams, 3);
    expect(full.groups).toHaveLength(12);
    expect(full.groups.every(g => g.length === 6)).toBe(true);
    expect(full.unplaced).toHaveLength(3);
  });
});

describe('buildMixedGroups ("Mezclado")', () => {
  it('no group holds a whole team with 2 or more teams (many draws)', () => {
    for (const [teamCount, size] of [[6, 3], [5, 4], [6, 2], [2, 2], [2, 3], [3, 4], [9, 2]] as const) {
      const { players } = roster(teamCount, size);
      for (let seed = 1; seed <= 25; seed++) {
        const r = buildMixedGroups(players, undefined, seeded(seed));
        expect(r.groups.flat().sort()).toEqual(players.map(p => p.id).sort());
        r.groups.forEach(g => {
          expect(g.length).toBeLessThanOrEqual(PLAY_GROUP_MAX_PLAYERS);
          expect(holdsWholeTeam(g, players)).toBe(false);
        });
      }
    }
  });

  it('18 players in teams of 3 are spread in 5 balanced groups', () => {
    const { players } = roster(6, 3);
    const r = buildMixedGroups(players, undefined, seeded(7));
    expect(r.groups.map(g => g.length).sort()).toEqual([3, 3, 4, 4, 4]);
  });

  it('different draws give different groups', () => {
    const { players } = roster(6, 3);
    const a = buildMixedGroups(players, undefined, seeded(1)).groups;
    const b = buildMixedGroups(players, undefined, seeded(2)).groups;
    expect(a).not.toEqual(b);
  });

  it('without teams it is a plain draw in groups of 4, within the limits', () => {
    const players = Array.from({ length: 40 }, (_, i) => ({ id: `p${i}`, teamId: null }));
    const r = buildMixedGroups(players, undefined, seeded(3));
    expect(r.groups).toHaveLength(10);
    expect(r.groups.every(g => g.length === 4)).toBe(true);

    const crowd = Array.from({ length: 80 }, (_, i) => ({ id: `p${i}`, teamId: null }));
    const capped = buildMixedGroups(crowd, undefined, seeded(3));
    expect(capped.groups).toHaveLength(12);
    expect(capped.groups.every(g => g.length === 6)).toBe(true);
    expect(capped.unplaced).toHaveLength(8);
  });
});

describe('copyPreviousGroups (day 2 onward)', () => {
  it('repeats the previous day exactly', () => {
    const prev = [['a', 'b', 'c'], ['d', 'e', 'f']];
    const r = copyPreviousGroups(prev, ['a', 'b', 'c', 'd', 'e', 'f']);
    expect(r.groups).toEqual(prev);
    expect(r.newPlayers).toBe(0);
  });

  it('drops players that left the roster and adds the new ones where there is room', () => {
    const r = copyPreviousGroups([['a', 'b', 'c', 'x'], ['d', 'e', 'f', 'g'], ['y']], ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'n1', 'n2']);
    expect(r.groups).toEqual([['a', 'b', 'c', 'n1'], ['d', 'e', 'f', 'g'], ['n2']]);
    expect(r.newPlayers).toBe(2);
    expect(r.unplaced).toEqual([]);
  });
});

describe('manual editing and limits', () => {
  it('sequential start packs the roster in groups of 4', () => {
    const r = buildSequentialGroups(Array.from({ length: 10 }, (_, i) => `p${i}`));
    expect(r.groups.map(g => g.length)).toEqual([4, 4, 2]);
  });

  it('moves a player between groups, to a new group and out of the day', () => {
    const groups = [['a', 'b'], ['c']];
    expect(movePlayer(groups, 'a', 1)).toEqual([['b'], ['c', 'a']]);
    expect(movePlayer(groups, 'c', 0)).toEqual([['a', 'b', 'c']]);
    expect(movePlayer(groups, 'a', 'new')).toEqual([['b'], ['c'], ['a']]);
    expect(movePlayer(groups, 'c', null)).toEqual([['a', 'b']]);
    expect(movePlayer(groups, 'a', 0)).toEqual(groups);
    expect(groups).toEqual([['a', 'b'], ['c']]);
  });

  it('flags groups above 6 players and more than 12 groups', () => {
    const seven = ['1', '2', '3', '4', '5', '6', '7'];
    expect(validatePlayGroups([seven, ['x']])).toMatchObject({ ok: false, oversized: [1], tooManyGroups: false });
    expect(validatePlayGroups(Array.from({ length: 13 }, (_, i) => [`p${i}`]))).toMatchObject({ ok: false, tooManyGroups: true });
    expect(validatePlayGroups(Array.from({ length: 12 }, (_, i) => [`p${i}`])).ok).toBe(true);
    expect(validatePlayGroups([]).ok).toBe(false);
  });

  it('counts the organizer added by the round in group 1', () => {
    const six = ['1', '2', '3', '4', '5', '6'];
    expect(validatePlayGroups([six]).ok).toBe(true);
    expect(validatePlayGroups([six], undefined, 1)).toMatchObject({ ok: false, oversized: [1] });
  });
});

describe('reading an existing round back as roster groups', () => {
  const rosterList = [
    { id: 'reg', profile_id: 'prof-1', guest_name: null },
    { id: 'guest-a', profile_id: null, guest_name: 'Ana Ruiz', ghost_profile_id: 'ghost-a' },
    { id: 'guest-b', profile_id: null, guest_name: 'Beto Sol', ghost_profile_id: null },
  ];
  it('matches registered players by profile and guests by ghost profile or exact name', () => {
    expect(matchRoundPlayer({ round_player_id: '1', profile_id: 'prof-1', guest_name: null }, rosterList)).toBe('reg');
    expect(matchRoundPlayer({ round_player_id: '2', profile_id: 'ghost-a', guest_name: 'Ana R.' }, rosterList)).toBe('guest-a');
    expect(matchRoundPlayer({ round_player_id: '3', profile_id: 'ghost-x', guest_name: 'Beto Sol' }, rosterList)).toBe('guest-b');
    expect(matchRoundPlayer({ round_player_id: '4', profile_id: 'other', guest_name: null }, rosterList)).toBeNull();
  });
  it('keeps group order, skips players outside the roster and never repeats a participant', () => {
    const groups = [
      { group_number: 1, players: [
        { round_player_id: '1', profile_id: 'prof-1', guest_name: null },
        { round_player_id: '9', profile_id: 'organizer', guest_name: null },
      ] },
      { group_number: 2, players: [
        { round_player_id: '2', profile_id: 'ghost-a', guest_name: 'Ana Ruiz' },
        { round_player_id: '3', profile_id: 'ghost-x', guest_name: 'Beto Sol' },
        { round_player_id: '5', profile_id: 'prof-1', guest_name: null },
      ] },
      { group_number: 3, players: [{ round_player_id: '7', profile_id: 'nobody', guest_name: null }] },
    ];
    expect(roundGroupsToParticipantGroups(groups, rosterList)).toEqual([['reg'], ['guest-a', 'guest-b']]);
  });
});
