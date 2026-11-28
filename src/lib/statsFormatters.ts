// Formatters reutilizables para el módulo de estadísticas

export function fmtPct(value: number | null | undefined, decimals = 1): string {
  if (value === null || value === undefined || isNaN(value)) return '—';
  return `${Number(value).toFixed(decimals)}%`;
}

export function fmtAvg(value: number | null | undefined, decimals = 1): string {
  if (value === null || value === undefined || isNaN(value)) return '—';
  return Number(value).toFixed(decimals);
}

export function scramblingKPI(
  stats: { scrambling_pct: number | null; scrambling_opportunities: number; scrambling_saved: number; putts_rounds_valid: number },
  translate: (phrase: string) => string = phrase => phrase,
) {
  const opportunities = stats.scrambling_opportunities;
  if (stats.putts_rounds_valid === 0) {
    return { state: 'no-putts' as const, value: '—', sub: translate('Faltan datos: {n} de 20 oportunidades').replace('{n}', String(opportunities)) };
  }
  if (opportunities < 20) {
    return { state: 'insufficient' as const, value: '—', sub: translate('Faltan datos: {n} de 20 oportunidades').replace('{n}', String(opportunities)) };
  }
  return {
    state: stats.scrambling_pct == null ? 'unavailable' as const : 'ready' as const,
    value: fmtPct(stats.scrambling_pct),
    sub: translate('Salvados: {s} de {o}').replace('{s}', String(stats.scrambling_saved)).replace('{o}', String(opportunities)),
  };
}

export function birdieStreakDetail(
  best: number,
  occurrences: number,
  course: string | null | undefined,
  translate: (phrase: string) => string = phrase => phrase,
): string | undefined {
  if (best <= 0 || occurrences <= 0) return undefined;
  if (occurrences === 1) return course ?? undefined;
  return translate('{n} veces').replace('{n}', String(occurrences));
}

export function fmtVsPar(value: number | null | undefined): string {
  if (value === null || value === undefined || isNaN(value)) return '—';
  const n = Number(value);
  if (n > 0) return `+${n.toFixed(1)}`;
  return n.toFixed(1);
}

export function vsParColor(value: number | null | undefined): string {
  if (value === null || value === undefined) return 'text-muted-foreground';
  if (value < 0) return 'text-emerald-500';
  if (value <= 1.0) return 'text-yellow-500';
  return 'text-red-500';
}
