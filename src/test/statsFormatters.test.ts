import { describe, expect, it } from 'vitest';
import { scramblingKPI } from '@/lib/statsFormatters';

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