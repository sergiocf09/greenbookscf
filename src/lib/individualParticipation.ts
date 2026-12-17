/** Official individual-only participation. Never filter the roster used by teams. */
export function individualParticipants<T extends { individual_enabled?: boolean }>(participants: T[]): T[] {
  return participants.filter(p => p.individual_enabled !== false);
}

export function individualStandings<T extends { participantId: string }>(
  rows: T[], participants: { id: string; individual_enabled?: boolean }[],
): T[] {
  const ids = new Set(individualParticipants(participants).map(p => p.id));
  return rows.filter(row => ids.has(row.participantId));
}