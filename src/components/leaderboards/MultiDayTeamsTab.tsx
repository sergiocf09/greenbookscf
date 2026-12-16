import { trs } from '@/i18n/tr';
import React, { useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { DayStanding } from '@/lib/leaderboardAggregation';
import type { MultiDayDay } from '@/types/leaderboard';
import { buildTeamStandings, type TeamDef, type TeamSortMode } from '@/lib/teamStandings';

interface TabParticipant {
  id: string;
  cup_team_id: string | null;
  handicap_for_leaderboard: number;
  display_name: string;
}

interface Props {
  teams: TeamDef[];
  participants: TabParticipant[];
  standingsByDay: Record<number, DayStanding[]>;
  days: MultiDayDay[];
  aggregation: 'sum' | 'best_n';
  bestN?: number;
  expectedHolesByDay: Record<number, number>;
  teamSize: number;
  sortMode: TeamSortMode;
  /** Same formatters the individual tables use, so both views look alike. */
  formatVsPar: (v: number) => string;
  vsParColor: (v: number) => string;
}

const metricOf = (s: DayStanding, mode: TeamSortMode) =>
  mode === 'stableford' ? s.stablefordTotal : mode === 'gross' ? s.grossVsPar : s.netVsPar;

export const MultiDayTeamsTab: React.FC<Props> = ({
  teams, participants, standingsByDay, days, aggregation, bestN, expectedHolesByDay,
  teamSize, sortMode, formatVsPar, vsParColor,
}) => {
  const [open, setOpen] = useState<Set<string>>(new Set());

  const rows = useMemo(
    () => buildTeamStandings({
      teams, participants, standingsByDay,
      rules: { aggregation, best_n: bestN },
      expectedHolesByDay, configuredDays: days.map(d => d.day_number), teamSize, sortMode,
    }),
    [teams, participants, standingsByDay, days, aggregation, bestN, expectedHolesByDay, teamSize, sortMode],
  );

  const teamById = useMemo(() => new Map(teams.map(t => [t.id, t])), [teams]);
  const partById = useMemo(() => new Map(participants.map(p => [p.id, p])), [participants]);
  const daysSorted = useMemo(() => [...days].sort((a, b) => a.day_number - b.day_number), [days]);
  const anyComplete = rows.some(r => r.complete);
  const anyInPlay = rows.some(r => !r.complete && r.total != null);
  const noTeam = participants.filter(p => !p.cup_team_id || !teamById.has(p.cup_team_id)).length;

  const fmt = (v: number) => (sortMode === 'stableford' ? String(v) : formatVsPar(v));
  const color = (v: number) => (sortMode === 'stableford' ? 'font-extrabold text-amber-600' : vsParColor(v));
  const toggle = (id: string) => setOpen(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  if (teams.length === 0) {
    return (
      <p className="py-8 text-center text-sm text-muted-foreground">
        {trs("Aún no hay equipos. El creador los arma en la pestaña Jugadores.")}
      </p>
    );
  }

  return (
    <div className="space-y-1.5" data-testid="multiday-teams-tab">
      <p className="px-1 text-[11px] text-muted-foreground">
        {trs("Resultado del equipo = suma de sus integrantes.")}
        {aggregation === 'best_n' && bestN ? ` ${trs("Mejores")} ${bestN} ${trs("días")}.` : ''}
        {anyComplete && anyInPlay ? ` ${trs("La posición oficial solo cuenta para equipos completos.")}` : ''}
      </p>

      {rows.map(row => {
        const team = teamById.get(row.teamId)!;
        const expanded = open.has(row.teamId);
        const showPos = row.position != null;
        return (
          <div key={row.teamId} className="rounded-md border bg-card" data-testid="team-standing-card">
            <button
              type="button"
              onClick={() => toggle(row.teamId)}
              aria-expanded={expanded}
              className="flex w-full items-center gap-2 px-2 py-2 text-left"
            >
              <span className="w-6 shrink-0 text-center text-sm font-bold text-muted-foreground" data-testid="team-position">
                {showPos ? row.position : '–'}
              </span>
              <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: team.color }} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{team.name}</span>
                {!row.complete && (
                  <span className="mt-0.5 inline-flex flex-wrap items-center gap-1 text-[10px] text-muted-foreground">
                    <span className="rounded-full bg-amber-100 px-1.5 py-px font-semibold uppercase text-amber-800">
                      {trs("En juego")}
                    </span>
                    {row.members.length !== teamSize && (
                      <span>{row.members.length}/{teamSize} {trs("jugadores")}</span>
                    )}
                    {row.total != null && (
                      <span>
                        {row.minHoles === row.maxHoles ? row.minHoles : `${row.minHoles}–${row.maxHoles}`} {trs("hoyos")}
                      </span>
                    )}
                  </span>
                )}
              </span>
              <span className={cn('shrink-0 text-base', row.total != null ? color(row.total) : 'text-muted-foreground')} data-testid="team-total">
                {row.total != null ? fmt(row.total) : '–'}
              </span>
              <ChevronDown className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', expanded && 'rotate-180')} />
            </button>

            {expanded && (
              <div className="overflow-x-auto border-t px-2 pb-2">
                <table className="w-full table-fixed text-xs">
                  <thead>
                    <tr className="border-b text-[10px] text-muted-foreground">
                      <th className="h-7 text-left font-medium">{trs("Jugador")}</th>
                      <th className="h-7 w-8 text-center font-medium">{trs("Hcp")}</th>
                      {daysSorted.map(d => (
                        <th key={d.day_number} className="h-7 w-11 text-center font-medium">D{d.day_number}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {row.members.length === 0 && (
                      <tr><td colSpan={2 + daysSorted.length} className="py-2 text-center italic text-muted-foreground">{trs("Sin jugadores")}</td></tr>
                    )}
                    {row.members.map(m => {
                      const p = partById.get(m.participantId);
                      return (
                        <tr key={m.participantId} className="border-b">
                          <td className="truncate py-1 font-medium">{p?.display_name ?? '—'}</td>
                          <td className="py-1 text-center text-muted-foreground">{p?.handicap_for_leaderboard ?? ''}</td>
                          {daysSorted.map(d => {
                            const s = m.days[d.day_number];
                            return (
                              <td key={d.day_number} className={cn('py-1 text-center', s ? color(metricOf(s, sortMode)) : 'text-muted-foreground')}>
                                {s ? fmt(metricOf(s, sortMode)) : '–'}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                    <tr className="bg-muted/40 font-semibold">
                      <td className="py-1" colSpan={2}>{trs("Equipo")}</td>
                      {daysSorted.map(d => {
                        const s = row.days[d.day_number];
                        return (
                          <td key={d.day_number} className={cn('py-1 text-center', s ? color(metricOf(s, sortMode)) : 'text-muted-foreground')}>
                            {s ? fmt(metricOf(s, sortMode)) : '–'}
                          </td>
                        );
                      })}
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </div>
        );
      })}

      {noTeam > 0 && (
        <p className="px-1 text-[11px] text-muted-foreground">
          {noTeam} {trs("jugador(es) sin equipo: aparecen en la tabla individual, no en equipos.")}
        </p>
      )}
    </div>
  );
};
