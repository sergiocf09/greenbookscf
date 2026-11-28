import { describe, expect, it } from 'vitest';
import { birdieStreakDetail, scramblingKPI } from '@/lib/statsFormatters';

const base = { scrambling_pct: 66.7, scrambling_opportunities: 30, scrambling_saved: 20, putts_rounds_valid: 2 };
describe('Scrambling KPI eligibility', () => {
  it('shows the measured percentage at 20 or more opportunities', () => {
    expect(scramblingKPI(base)).toMatchObject({ state: 'ready', value: '66.7%' });
    expect(scramblingKPI({ ...base, scrambling_opportunities: 20 })).toMatchObject({ state: 'ready', value: '66.7%' });
  });
  it('withholds the percentage below 20 opportunities', () => {
    expect(scramblingKPI({ ...base, scrambling_opportunities: 19 })).toMatchObject({ state: 'insufficient', value: '—' });
  });
  it('does not turn a NULL metric into zero', () => {
    expect(scramblingKPI({ ...base, scrambling_pct: null })).toMatchObject({ state: 'unavailable', value: '—' });
  });
  it('withholds the percentage when no round has valid putts', () => {
    expect(scramblingKPI({ ...base, putts_rounds_valid: 0 })).toMatchObject({ state: 'no-putts', value: '—' });
  });
});

describe('Best birdie streak detail', () => {
  it('shows the course when exactly one round reached the best streak', () => {
    expect(birdieStreakDetail(3, 1, 'Querencia Alto')).toBe('Querencia Alto');
  });

  it('shows the number of rounds when several reached the best streak', () => {
    expect(birdieStreakDetail(3, 4, 'Querencia Alto')).toBe('4 veces');
    expect(birdieStreakDetail(3, 2, 'Querencia Alto', phrase => phrase === '{n} veces' ? '{n} times' : phrase)).toBe('2 times');
  });

  it('shows no detail without a birdie streak', () => {
    expect(birdieStreakDetail(0, 0, null)).toBeUndefined();
  });
});