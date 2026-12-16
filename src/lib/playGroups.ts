/**
 * Playing groups (who plays together on the course) for a tournament day.
 * Pure helpers: teams are fixed for the whole tournament, playing groups may change per day.
 * Groups are plain arrays of participant ids; index + 1 is the group number.
 */

/** A playing group never holds more than this many players. */
export const PLAY_GROUP_MAX_PLAYERS = 6;
/** Multi-day tournaments allow this many playing groups (Teams Cup keeps its own limit). */
export const MULTI_DAY_MAX_GROUPS = 12;
/** Preferred group size when players are packed automatically. */
export const PLAY_GROUP_TARGET = 4;

export interface PlayGroupPlayer {
  id: string;
  teamId: string | null;
}

export interface PlayGroupLimits {
  maxPerGroup?: number;
  maxGroups?: number;
  target?: number;
}

export interface PlayGroupsResult {
  groups: string[][];
  /** Players that did not fit within the limits ("no juega este día"). */
  unplaced: string[];
  /** Players of teams that are short of members. */
  incompleteTeamPlayers: number;
  /** Players without a team. */
  noTeamPlayers: number;
  /** Players that were not in the copied day and were added to the remaining groups. */
  newPlayers: number;
}

const resolveLimits = (l?: PlayGroupLimits) => ({
  maxPerGroup: l?.maxPerGroup ?? PLAY_GROUP_MAX_PLAYERS,
  maxGroups: l?.maxGroups ?? MULTI_DAY_MAX_GROUPS,
  target: Math.min(l?.target ?? PLAY_GROUP_TARGET, l?.maxPerGroup ?? PLAY_GROUP_MAX_PLAYERS),
});

const shuffled = <T,>(list: T[], rng: () => number): T[] => {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};

/**
 * Puts a unit (players that should stay together) in the first group flagged as open with room
 * up to the target size, else in a new group, else in the emptiest group up to the hard maximum,
 * else player by player. Whoever still does not fit is returned as unplaced.
 */
function placeUnit(
  groups: string[][],
  open: boolean[],
  unit: string[],
  limits: ReturnType<typeof resolveLimits>,
): string[] {
  if (unit.length === 0) return [];
  const fit = groups.findIndex((g, i) => open[i] && g.length + unit.length <= limits.target);
  if (fit >= 0) { groups[fit].push(...unit); return []; }
  if (groups.length < limits.maxGroups && unit.length <= limits.maxPerGroup) {
    groups.push([...unit]);
    open.push(true);
    return [];
  }
  const byRoom = groups
    .map((g, i) => ({ i, size: g.length }))
    .sort((a, b) => a.size - b.size || a.i - b.i);
  const whole = byRoom.find(g => g.size + unit.length <= limits.maxPerGroup);
  if (whole) { groups[whole.i].push(...unit); return []; }
  const left: string[] = [];
  for (const id of unit) {
    const slot = groups
      .map((g, i) => ({ i, size: g.length }))
      .sort((a, b) => a.size - b.size || a.i - b.i)
      .find(g => g.size < limits.maxPerGroup);
    if (slot) groups[slot.i].push(id); else left.push(id);
  }
  return left;
}

/**
 * "Por equipo": every team plays together. Teams of 3 or 4 make one group each; teams of 2 are
 * joined two per group (foursome). Short teams stay together and, with the players without team,
 * fill the remaining groups.
 */
export function buildTeamGroups(
  players: PlayGroupPlayer[],
  teamOrder: string[],
  teamSize: number,
  limits?: PlayGroupLimits,
): PlayGroupsResult {
  const lim = resolveLimits(limits);
  const known = new Set(teamOrder);
  const byTeam = new Map<string, string[]>();
  const noTeam: string[] = [];
  for (const p of players) {
    if (p.teamId && known.has(p.teamId)) {
      byTeam.set(p.teamId, [...(byTeam.get(p.teamId) ?? []), p.id]);
    } else {
      noTeam.push(p.id);
    }
  }
  const complete: string[][] = [];
  const incomplete: string[][] = [];
  for (const t of teamOrder) {
    const members = byTeam.get(t) ?? [];
    if (members.length === 0) continue;
    (members.length >= teamSize ? complete : incomplete).push(members);
  }

  const groups: string[][] = [];
  const open: boolean[] = [];
  const unplaced: string[] = [];
  const perGroup = teamSize === 2 ? 2 : 1;
  for (let i = 0; i < complete.length; i += perGroup) {
    const chunk = complete.slice(i, i + perGroup);
    const unit = chunk.flat();
    if (groups.length < lim.maxGroups && unit.length <= lim.maxPerGroup) {
      groups.push(unit);
      // A lone pair still has room for the leftovers; a full team group is left alone.
      open.push(perGroup === 2 && chunk.length === 1);
    } else {
      for (const team of chunk) unplaced.push(...placeUnit(groups, open, team, lim));
    }
  }
  for (const team of incomplete) unplaced.push(...placeUnit(groups, open, team, lim));
  for (const id of noTeam) unplaced.push(...placeUnit(groups, open, [id], lim));

  return {
    groups,
    unplaced,
    incompleteTeamPlayers: incomplete.reduce((s, t) => s + t.length, 0),
    noTeamPlayers: noTeam.length,
    newPlayers: 0,
  };
}

/**
 * "Mezclado": random draw where team mates are dealt to different groups, so with two or more
 * teams no group ever holds a whole team. Without teams it is a plain random draw.
 */
export function buildMixedGroups(
  players: PlayGroupPlayer[],
  limits?: PlayGroupLimits,
  rng: () => number = Math.random,
): PlayGroupsResult {
  const lim = resolveLimits(limits);
  const empty: PlayGroupsResult = { groups: [], unplaced: [], incompleteTeamPlayers: 0, noTeamPlayers: 0, newPlayers: 0 };
  if (players.length === 0) return empty;

  const byTeam = new Map<string, string[]>();
  const noTeam: string[] = [];
  for (const p of players) {
    if (p.teamId) byTeam.set(p.teamId, [...(byTeam.get(p.teamId) ?? []), p.id]);
    else noTeam.push(p.id);
  }
  const teamKeys = shuffled(Array.from(byTeam.keys()), rng);
  const order = [
    ...teamKeys.flatMap(k => shuffled(byTeam.get(k) ?? [], rng)),
    ...shuffled(noTeam, rng),
  ];

  let count = Math.ceil(order.length / lim.target);
  if (teamKeys.length >= 2) count = Math.max(count, 2);
  count = Math.max(1, Math.min(count, lim.maxGroups));
  const capacity = count * lim.maxPerGroup;
  const playing = order.slice(0, capacity);
  const groups: string[][] = Array.from({ length: count }, () => []);
  // Team mates sit next to each other in the order, so dealing in turn splits every team.
  playing.forEach((id, i) => groups[i % count].push(id));

  return {
    ...empty,
    groups: groups.filter(g => g.length > 0),
    unplaced: order.slice(capacity),
    noTeamPlayers: noTeam.length,
  };
}

/**
 * Day 2 onward: same groups as the previous day. Players no longer in the roster drop out and
 * players that did not play that day are added to the groups with room.
 */
export function copyPreviousGroups(
  previous: string[][],
  playerIds: string[],
  limits?: PlayGroupLimits,
): PlayGroupsResult {
  const lim = resolveLimits(limits);
  const current = new Set(playerIds);
  const seen = new Set<string>();
  const groups: string[][] = [];
  const unplaced: string[] = [];
  for (const prev of previous) {
    const kept: string[] = [];
    for (const id of prev) {
      if (!current.has(id) || seen.has(id)) continue;
      seen.add(id);
      if (kept.length < lim.maxPerGroup) kept.push(id); else unplaced.push(id);
    }
    if (kept.length === 0) continue;
    if (groups.length < lim.maxGroups) groups.push(kept); else unplaced.push(...kept);
  }
  const open = groups.map(() => true);
  const fresh = playerIds.filter(id => !seen.has(id));
  for (const id of fresh) unplaced.push(...placeUnit(groups, open, [id], lim));
  return { groups, unplaced, incompleteTeamPlayers: 0, noTeamPlayers: 0, newPlayers: fresh.length };
}

/** Roster order packed in groups of the target size (starting point of the manual mode). */
export function buildSequentialGroups(playerIds: string[], limits?: PlayGroupLimits): PlayGroupsResult {
  const lim = resolveLimits(limits);
  const groups: string[][] = [];
  const open: boolean[] = [];
  const unplaced: string[] = [];
  for (const id of playerIds) unplaced.push(...placeUnit(groups, open, [id], lim));
  return { groups, unplaced, incompleteTeamPlayers: 0, noTeamPlayers: 0, newPlayers: 0 };
}

/**
 * Moves one player: to an existing group (0-based index), to a new group ('new') or out of the
 * day (null). Emptied groups disappear so group numbers stay consecutive.
 */
export function movePlayer(groups: string[][], playerId: string, target: number | 'new' | null): string[][] {
  const destination = typeof target === 'number' ? groups[target] : null;
  const next = groups.map(g => (g === destination ? g : g.filter(id => id !== playerId)));
  if (typeof target === 'number') {
    if (!destination) return groups;
    const i = groups.indexOf(destination);
    if (!next[i].includes(playerId)) next[i] = [...next[i], playerId];
  } else if (target === 'new') {
    next.push([playerId]);
  }
  return next.filter(g => g.length > 0);
}

export interface PlayGroupsValidation {
  ok: boolean;
  tooManyGroups: boolean;
  /** 1-based numbers of the groups above the per-group maximum. */
  oversized: number[];
  empty: boolean;
}

/**
 * `extraInFirstGroup` counts people the round adds on its own to group 1
 * (the organizer when they are not among the players of the day).
 */
export function validatePlayGroups(
  groups: string[][],
  limits?: PlayGroupLimits,
  extraInFirstGroup = 0,
): PlayGroupsValidation {
  const lim = resolveLimits(limits);
  const used = groups.filter(g => g.length > 0);
  const oversized = used
    .map((g, i) => (g.length + (i === 0 ? extraInFirstGroup : 0) > lim.maxPerGroup ? i + 1 : 0))
    .filter(n => n > 0);
  const tooManyGroups = used.length > lim.maxGroups;
  const empty = used.length === 0;
  return { ok: !tooManyGroups && oversized.length === 0 && !empty, tooManyGroups, oversized, empty };
}

/* ── Reading the groups of an existing round back as roster participants ── */

export interface DayRoundPlayer {
  round_player_id: string;
  profile_id: string | null;
  guest_name: string | null;
  tee_color?: string | null;
}

export interface DayRoundGroup {
  group_number: number;
  players: DayRoundPlayer[];
}

export interface GroupRosterEntry {
  id: string;
  profile_id: string | null;
  guest_name: string | null;
  ghost_profile_id?: string | null;
}

/**
 * Roster participant behind a round player: registered players by profile, guests by their
 * remembered ghost profile and then by the exact guest name (same key the standings use).
 */
export function matchRoundPlayer(player: DayRoundPlayer, roster: GroupRosterEntry[]): string | null {
  if (player.guest_name) {
    const byGhost = player.profile_id
      ? roster.find(r => !r.profile_id && r.ghost_profile_id && r.ghost_profile_id === player.profile_id)
      : undefined;
    const hit = byGhost ?? roster.find(r => !r.profile_id && r.guest_name === player.guest_name);
    return hit?.id ?? null;
  }
  if (!player.profile_id) return null;
  return roster.find(r => r.profile_id === player.profile_id)?.id ?? null;
}

/** Groups of one or more rounds of a day as participant-id groups; unknown players are skipped. */
export function roundGroupsToParticipantGroups(groups: DayRoundGroup[], roster: GroupRosterEntry[]): string[][] {
  const seen = new Set<string>();
  const out: string[][] = [];
  for (const g of groups) {
    const ids: string[] = [];
    for (const p of g.players) {
      const id = matchRoundPlayer(p, roster);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      ids.push(id);
    }
    if (ids.length > 0) out.push(ids);
  }
  return out;
}
