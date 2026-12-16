import { describe, it, expect } from 'vitest';
import {
  DEFAULT_GUEST_HCP,
  isGuestNameTaken,
  normalizeGuestName,
  parseRosterPaste,
  rosterErrorReason,
} from '@/lib/rosterNames';

describe('normalizeGuestName', () => {
  it('ignores accents', () => {
    expect(normalizeGuestName('José Peña Gómez')).toBe('jose pena gomez');
    expect(normalizeGuestName('ÁNGEL Ü')).toBe('angel u');
  });
  it('ignores upper/lower case', () => {
    expect(normalizeGuestName('JUAN perez')).toBe(normalizeGuestName('Juan Perez'));
  });
  it('ignores leading, trailing and repeated spaces', () => {
    expect(normalizeGuestName('  Juan    Pérez \t ')).toBe('juan perez');
  });
  it('handles empty values', () => {
    expect(normalizeGuestName(null)).toBe('');
    expect(normalizeGuestName('   ')).toBe('');
  });
});

describe('guest name uniqueness', () => {
  const roster = ['Juan Pérez', 'Luis  Gómez'];
  it('detects the same person written differently', () => {
    expect(isGuestNameTaken('juan perez', roster)).toBe(true);
    expect(isGuestNameTaken(' LUIS GOMEZ ', roster)).toBe(true);
  });
  it('lets a different name through', () => {
    expect(isGuestNameTaken('Juan Pérez Jr', roster)).toBe(false);
    expect(isGuestNameTaken('', roster)).toBe(false);
  });
});

describe('parseRosterPaste', () => {
  it('parses name and handicap, defaulting the handicap to 20', () => {
    const lines = parseRosterPaste('Juan Pérez, 12\nLuis Gómez\nAna  Ruiz ,  7.6');
    expect(lines.map(l => [l.name, l.hcp, l.error])).toEqual([
      ['Juan Pérez', 12, null],
      ['Luis Gómez', DEFAULT_GUEST_HCP, null],
      ['Ana Ruiz', 8, null],
    ]);
  });

  it('skips blank lines but keeps original line numbers', () => {
    const lines = parseRosterPaste('Uno, 1\n\n   \nDos, 2\r\nTres');
    expect(lines.map(l => l.lineNumber)).toEqual([1, 4, 5]);
  });

  it('accepts handicap limits 0 and 54 and rejects values outside', () => {
    const lines = parseRosterPaste('A, 0\nB, 54\nC, 55\nD, -1\nE, 54.5');
    expect(lines.map(l => l.error)).toEqual([null, null, 'hcp_range', 'hcp_range', 'hcp_range']);
  });

  it('flags a non-numeric handicap and an empty name', () => {
    const lines = parseRosterPaste('Pedro, abc\n, 12\nPérez, Juan');
    expect(lines.map(l => l.error)).toEqual(['hcp_invalid', 'empty_name', 'hcp_invalid']);
  });

  it('flags duplicates inside the list ignoring accents, case and spaces', () => {
    const lines = parseRosterPaste('José Peña, 10\njose  pena, 14\nJOSÉ PEÑA');
    expect(lines.map(l => l.error)).toEqual([null, 'duplicate_in_list', 'duplicate_in_list']);
  });

  it('flags names already in the tournament', () => {
    const lines = parseRosterPaste('juan perez, 10\nNuevo, 5', ['Juan Pérez']);
    expect(lines.map(l => l.error)).toEqual(['duplicate_existing', null]);
  });

  it('accepts tab-separated spreadsheet rows', () => {
    const lines = parseRosterPaste('Carlos Ruiz\t15');
    expect(lines[0]).toMatchObject({ name: 'Carlos Ruiz', hcp: 15, error: null });
  });

  it('handles a 20-line list with 2 errors', () => {
    const rows = Array.from({ length: 18 }, (_, i) => `Jugador ${i + 1}, ${i + 3}`);
    const lines = parseRosterPaste([...rows, 'Jugador 1, 9', 'Malo, 99'].join('\n'));
    expect(lines).toHaveLength(20);
    expect(lines.filter(l => !l.error)).toHaveLength(18);
    expect(lines.filter(l => l.error).map(l => l.error)).toEqual(['duplicate_in_list', 'hcp_range']);
  });
});

describe('rosterErrorReason', () => {
  it('recognises the database guards', () => {
    expect(rosterErrorReason({ code: '23505', message: 'duplicate key value violates unique constraint "leaderboard_participants_guest_name_unique"' })).toBe('duplicate');
    expect(rosterErrorReason({ code: 'P0001', message: 'GUEST_RENAME_LOCKED' })).toBe('rename_locked');
    expect(rosterErrorReason({ code: '42501', message: 'GUEST_HCP_CREATOR_ONLY' })).toBe('hcp_creator_only');
    expect(rosterErrorReason({ code: '23505', message: 'leaderboard_participants_leaderboard_id_profile_id_key' })).toBeNull();
  });
});
