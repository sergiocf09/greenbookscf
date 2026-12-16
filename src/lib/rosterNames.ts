/**
 * Guest identity inside a tournament roster.
 *
 * `normalizeGuestName` must stay in sync with the database function
 * `public.normalize_guest_name`, which backs the unique index
 * `leaderboard_participants_guest_name_unique`.
 */

export const DEFAULT_GUEST_HCP = 20;
export const MIN_GUEST_HCP = 0;
export const MAX_GUEST_HCP = 54;

/** Case-, accent- and whitespace-insensitive key used to compare guest names. */
export function normalizeGuestName(name: string | null | undefined): string {
  return (name ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Display form: trimmed, inner whitespace collapsed (accents and case kept). */
export function cleanGuestName(name: string | null | undefined): string {
  return (name ?? '').replace(/\s+/g, ' ').trim();
}

export function buildGuestNameSet(names: Iterable<string | null | undefined>): Set<string> {
  const set = new Set<string>();
  for (const n of names) {
    const key = normalizeGuestName(n);
    if (key) set.add(key);
  }
  return set;
}

export function isGuestNameTaken(
  name: string,
  existing: Iterable<string | null | undefined>,
): boolean {
  const key = normalizeGuestName(name);
  if (!key) return false;
  return buildGuestNameSet(existing).has(key);
}

export type RosterLineError =
  | 'empty_name'
  | 'duplicate_in_list'
  | 'duplicate_existing'
  | 'hcp_invalid'
  | 'hcp_range';

export interface ParsedRosterLine {
  /** 1-based line number in the pasted text (blank lines are skipped but counted). */
  lineNumber: number;
  raw: string;
  name: string;
  hcp: number;
  error: RosterLineError | null;
}

const HCP_PATTERN = /^-?\d+(\.\d+)?$/;

/**
 * Parse a pasted roster: one player per line, "Name, HCP" (HCP optional).
 * A tab or semicolon also works as separator so spreadsheet columns paste cleanly.
 */
export function parseRosterPaste(
  text: string,
  existingGuestNames: Iterable<string | null | undefined> = [],
): ParsedRosterLine[] {
  const existing = buildGuestNameSet(existingGuestNames);
  const seen = new Set<string>();
  const out: ParsedRosterLine[] = [];

  text.split(/\r?\n/).forEach((rawLine, idx) => {
    if (!rawLine.trim()) return;
    const sepIdx = Math.max(rawLine.lastIndexOf(','), rawLine.lastIndexOf('\t'), rawLine.lastIndexOf(';'));
    const namePart = sepIdx >= 0 ? rawLine.slice(0, sepIdx) : rawLine;
    const hcpPart = sepIdx >= 0 ? rawLine.slice(sepIdx + 1).trim() : '';
    const name = cleanGuestName(namePart.replace(/[\t;]/g, ' '));

    let hcp = DEFAULT_GUEST_HCP;
    let error: RosterLineError | null = null;

    if (!name) {
      error = 'empty_name';
    } else if (hcpPart && !HCP_PATTERN.test(hcpPart)) {
      error = 'hcp_invalid';
    } else if (hcpPart) {
      const parsed = Number(hcpPart);
      if (parsed < MIN_GUEST_HCP || parsed > MAX_GUEST_HCP) error = 'hcp_range';
      else hcp = Math.round(parsed);
    }

    const key = normalizeGuestName(name);
    if (!error && existing.has(key)) error = 'duplicate_existing';
    if (!error && seen.has(key)) error = 'duplicate_in_list';
    if (!error) seen.add(key);

    out.push({ lineNumber: idx + 1, raw: rawLine, name, hcp, error });
  });

  return out;
}

/** Maps a database error from a roster write to a known guest-identity reason. */
export function rosterErrorReason(
  err: { code?: string; message?: string } | null | undefined,
): 'duplicate' | 'rename_locked' | 'hcp_creator_only' | null {
  const msg = err?.message ?? '';
  if (msg.includes('GUEST_RENAME_LOCKED')) return 'rename_locked';
  if (msg.includes('GUEST_HCP_CREATOR_ONLY')) return 'hcp_creator_only';
  if (err?.code === '23505' && msg.includes('leaderboard_participants_guest_name_unique')) return 'duplicate';
  return null;
}
