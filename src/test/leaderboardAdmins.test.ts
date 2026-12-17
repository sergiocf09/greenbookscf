import { describe, expect, it } from 'vitest';
import { canManageLeaderboard } from '@/hooks/useLeaderboardAdmins';

describe('Tournament management rights', () => {
  it('lets the creator manage without being a player', () => {
    expect(canManageLeaderboard('creator', 'creator', [])).toBe(true);
  });
  it('lets a named administrator manage', () => {
    expect(canManageLeaderboard('helper', 'creator', ['helper'])).toBe(true);
  });
  it('does not let anyone else manage', () => {
    expect(canManageLeaderboard('player', 'creator', ['helper'])).toBe(false);
    expect(canManageLeaderboard(null, 'creator', ['helper'])).toBe(false);
  });
});
