import { trs } from '@/i18n/tr';
import React, { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { AlertTriangle, Loader2, Shuffle, Users } from 'lucide-react';
import { format } from 'date-fns';
import { enUS, es } from 'date-fns/locale';
import i18n from '@/i18n';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { parseLocalDate } from '@/lib/dateUtils';
import { CourseSelect } from '@/components/setup/CourseSelect';
import { PlayerAvatar } from '@/components/PlayerAvatar';
import { TeePicker, type TeeColor } from '@/components/leaderboards/TeePicker';
import { createRoundFromCup, type ParticipantPlayOverride } from '@/lib/teamsCupRoundBuilder';
import { calculateCourseHandicap } from '@/lib/usgaHandicap';
import { getDayForRoundDate } from '@/lib/leaderboardAggregation';
import type { MultiDayDay } from '@/types/leaderboard';
import type { TeamDef } from '@/lib/teamStandings';
import {
  MULTI_DAY_MAX_GROUPS, PLAY_GROUP_MAX_PLAYERS,
  buildMixedGroups, buildSequentialGroups, buildTeamGroups, copyPreviousGroups, movePlayer,
  validatePlayGroups, type PlayGroupsResult,
} from '@/lib/playGroups';

export interface DayRoundParticipant {
  id: string;
  profile_id: string | null;
  display_name: string;
  initials: string;
  avatar_color: string;
  handicap_for_leaderboard: number;
  cup_team_id: string | null;
  tee_color?: string | null;
}

type Mode = 'team' | 'mixed' | 'copy' | 'manual';

interface Props {
  open: boolean;
  onClose: () => void;
  leaderboardId: string;
  organizerProfileId: string;
  day: MultiDayDay;
  /** All configured days: the round date must map back to `day`. */
  days: MultiDayDay[];
  participants: DayRoundParticipant[];
  /** Initials already disambiguated by the parent, keyed by participant id. */
  initialsMap: Map<string, string>;
  teams: TeamDef[];
  /** Fixed team size, or null when the tournament has no team competition. */
  teamSize: number | null;
  /** Groups of the closest earlier day that has a round (participant ids), if any. */
  previousGroups: string[][] | null;
  previousDayNumber: number | null;
  /** Rebuild the groups of the creator's own round (only offered while nothing was captured). */
  rebuild?: { roundId: string; courseId: string | null; courseName: string; currentGroups: string[][] } | null;
  onCreated: () => void;
}

const TEES: TeeColor[] = ['blue', 'white', 'yellow', 'red'];
const asTee = (v: string | null | undefined): TeeColor => (TEES.includes(v as TeeColor) ? (v as TeeColor) : 'white');

const errorText = (err: any): string => {
  const msg = String(err?.message ?? '');
  if (msg.includes('DAY_ROUND_HAS_SCORES')) return trs("Esta ronda ya tiene scores capturados: los grupos ya no se pueden recrear.");
  if (msg.includes('DAY_ROUND_OTHER_ORGANIZER')) return trs("Esta ronda la organizó otra persona: no se puede recrear.");
  if (msg.includes('DAY_ROUND_CREATOR_ONLY')) return trs("Solo el creador del torneo puede armar la ronda.");
  if (msg.includes('DAY_ROUND_EXISTS')) return trs("Este día ya tiene una ronda vinculada.");
  return trs("Error al crear ronda: ") + (msg || 'desconocido');
};

export const CreateMultiDayRoundDialog: React.FC<Props> = ({
  open, onClose, leaderboardId, organizerProfileId, day, days, participants, initialsMap, teams, teamSize,
  previousGroups, previousDayNumber, rebuild = null, onCreated,
}) => {
  const queryClient = useQueryClient();
  const hasTeams = !!teamSize && teams.length > 0;
  const hasPrevious = !rebuild && !!previousGroups && previousGroups.length > 0;

  const [courseId, setCourseId] = useState<string | null>(null);
  const [teeColor, setTeeColor] = useState<TeeColor>('white');
  const [startingHole, setStartingHole] = useState<1 | 10>(1);
  const [roundHoles, setRoundHoles] = useState<9 | 18>(18);
  const [teeByPart, setTeeByPart] = useState<Map<string, TeeColor>>(new Map());
  const [teeData, setTeeData] = useState<Map<string, { rating: number; slope: number }>>(new Map());
  const [coursePar, setCoursePar] = useState(72);
  const [groups, setGroups] = useState<string[][]>([]);
  const [mode, setMode] = useState<Mode>('manual');
  const [lastResult, setLastResult] = useState<PlayGroupsResult | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const partById = useMemo(() => new Map(participants.map(p => [p.id, p])), [participants]);
  const teamById = useMemo(() => new Map(teams.map(t => [t.id, t])), [teams]);
  const groupPlayers = useMemo(
    () => participants.map(p => ({ id: p.id, teamId: p.cup_team_id && teamById.has(p.cup_team_id) ? p.cup_team_id : null })),
    [participants, teamById],
  );

  const generate = (m: Mode): PlayGroupsResult | null => {
    if (m === 'team' && teamSize) return buildTeamGroups(groupPlayers, teams.map(t => t.id), teamSize);
    if (m === 'mixed') return buildMixedGroups(groupPlayers);
    if (m === 'copy' && previousGroups) return copyPreviousGroups(previousGroups, participants.map(p => p.id));
    return null;
  };
  const applyMode = (m: Mode) => {
    setMode(m);
    const result = generate(m);
    if (!result) return; // manual: keep what is on screen
    setGroups(result.groups);
    setLastResult(result);
  };

  // Starting point each time the dialog opens.
  useEffect(() => {
    if (!open) return;
    setTeeByPart(new Map(participants.map(p => [p.id, asTee(p.tee_color)])));
    setCourseId(rebuild?.courseId ?? null);
    if (rebuild) {
      setMode('manual');
      setGroups(rebuild.currentGroups);
      setLastResult(null);
    } else if (hasPrevious) {
      applyMode('copy');
    } else if (hasTeams && groupPlayers.some(p => p.teamId)) {
      applyMode('team');
    } else {
      setMode('manual');
      setGroups(buildSequentialGroups(participants.map(p => p.id)).groups);
      setLastResult(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Tee rating/slope and par of the chosen course, for each player's course handicap.
  useEffect(() => {
    let cancelled = false;
    if (!courseId) { setTeeData(new Map()); setCoursePar(72); return; }
    (async () => {
      const [teesRes, holesRes] = await Promise.all([
        supabase.from('course_tees').select('tee_color, course_rating, slope_rating').eq('course_id', courseId),
        supabase.from('course_holes').select('par').eq('course_id', courseId),
      ]);
      if (cancelled) return;
      const tm = new Map<string, { rating: number; slope: number }>();
      (teesRes.data ?? []).forEach((t: any) => {
        tm.set(t.tee_color, { rating: Number(t.course_rating) || 72, slope: Number(t.slope_rating) || 113 });
      });
      setTeeData(tm);
      setCoursePar((holesRes.data ?? []).reduce((s: number, h: any) => s + (h.par ?? 0), 0) || 72);
    })();
    return () => { cancelled = true; };
  }, [courseId]);

  const courseHcp = (index: number, tee: TeeColor): number => {
    const td = teeData.get(tee);
    if (!td) return Math.round(index);
    return calculateCourseHandicap(index, td.slope, td.rating, coursePar);
  };

  const placed = useMemo(() => new Set(groups.flat()), [groups]);
  const benched = participants.filter(p => !placed.has(p.id));
  const playingCount = placed.size;
  // A new round always seats its organizer in group 1, also when they do not play this day.
  const organizerPart = participants.find(p => p.profile_id === organizerProfileId);
  const organizerExtra = !rebuild && (!organizerPart || !placed.has(organizerPart.id)) ? 1 : 0;
  const validation = validatePlayGroups(groups, undefined, organizerExtra);

  const move = (id: string, target: number | 'new' | null) => {
    setGroups(prev => movePlayer(prev, id, target));
    setMode('manual');
    setLastResult(null);
  };

  const handleSubmit = async () => {
    if (!rebuild && !courseId) { toast.error(trs("Selecciona el campo")); return; }
    if (!validation.ok) return;
    setSubmitting(true);
    try {
      if (!rebuild) {
        // A day keeps a single round: a round linked meanwhile (or by hand) wins.
        const { data: current, error: curErr } = await supabase.rpc('get_multi_day_day_rounds', { p_leaderboard_id: leaderboardId });
        if (curErr) throw curErr;
        if ((current ?? []).some(r => getDayForRoundDate({ days } as any, r.round_date) === day.day_number)) {
          throw new Error('DAY_ROUND_EXISTS');
        }
      }
      const overrides = new Map<string, ParticipantPlayOverride>();
      participants.forEach(p => {
        const tee = teeByPart.get(p.id) ?? 'white';
        overrides.set(p.id, { courseHandicap: courseHcp(Number(p.handicap_for_leaderboard ?? 0), tee), teeColor: tee });
      });
      await createRoundFromCup({
        leaderboardId,
        organizerProfileId,
        courseId: (courseId ?? rebuild?.courseId) as string,
        teeColor,
        startingHole,
        roundHoles,
        // Noon keeps the calendar date of the configured day in every time zone.
        date: new Date(`${day.date}T12:00:00Z`),
        groups: groups.filter(g => g.length > 0).map((ids, i) => ({ groupNumber: i + 1, participantIds: ids })),
        playerOverrides: overrides,
        existingRoundId: rebuild?.roundId ?? null,
        targetSlot: null,
        protectScores: true,
      });
      toast.success(rebuild ? trs("Grupos recreados") : trs("Ronda creada y vinculada"));
      queryClient.invalidateQueries({ queryKey: ['leaderboard_events'] });
      queryClient.invalidateQueries({ queryKey: ['leaderboard_expected_holes', leaderboardId] });
      onCreated();
      onClose();
    } catch (err: any) {
      console.error('createMultiDayRound error:', err);
      toast.error(errorText(err));
    } finally {
      setSubmitting(false);
    }
  };

  const en = i18n.language === 'en';
  const dateLabel = day.date
    ? format(parseLocalDate(day.date), en ? 'MMM d, yyyy' : "d 'de' MMM yyyy", { locale: en ? enUS : es })
    : '';

  const modeOptions: Array<{ key: Mode; label: string }> = [
    ...(hasTeams ? [{ key: 'team' as Mode, label: trs("Por equipo") }] : []),
    { key: 'mixed', label: hasTeams ? trs("Mezclado") : trs("Al azar") },
    ...(hasPrevious ? [{ key: 'copy' as Mode, label: `${trs("Igual que Día")} ${previousDayNumber}` }] : []),
    { key: 'manual', label: trs("Manual") },
  ];

  const renderPlayer = (p: DayRoundParticipant, groupIndex: number | null) => {
    const tee = teeByPart.get(p.id) ?? 'white';
    const index = Number(p.handicap_for_leaderboard ?? 0);
    const team = p.cup_team_id ? teamById.get(p.cup_team_id) : undefined;
    return (
      <div
        key={p.id}
        className="flex flex-col gap-1 py-1 pl-2 min-w-0"
        style={{ borderLeft: `3px solid ${team?.color ?? 'transparent'}` }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <PlayerAvatar initials={initialsMap.get(p.id) ?? p.initials} background={p.avatar_color} size="xs" />
          <span className="text-xs font-medium truncate flex-1 min-w-0">{p.display_name}</span>
          <select
            aria-label={`${trs("Grupo de")} ${p.display_name}`}
            value={groupIndex === null ? 'none' : String(groupIndex)}
            onChange={e => {
              const v = e.target.value;
              move(p.id, v === 'none' ? null : v === 'new' ? 'new' : Number(v));
            }}
            className="h-7 shrink-0 rounded-md border border-input bg-background px-1 text-[11px]"
          >
            {groups.map((_, i) => (
              <option key={i} value={String(i)}>{trs("Grupo")} {i + 1}</option>
            ))}
            {groups.length < MULTI_DAY_MAX_GROUPS && <option value="new">{trs("+ Nuevo grupo")}</option>}
            <option value="none">{trs("No juega")}</option>
          </select>
        </div>
        <div className="flex items-center justify-between gap-2 pl-7">
          <span className="text-[10px] text-muted-foreground truncate">
            {team ? `${team.name} · ` : ''}HCP {index} → <span className="font-semibold text-foreground">CH {courseHcp(index, tee)}</span>
          </span>
          <TeePicker value={tee} onChange={(t) => setTeeByPart(prev => new Map(prev).set(p.id, t))} size="xs" />
        </div>
      </div>
    );
  };

  const leftovers = (lastResult?.incompleteTeamPlayers ?? 0) + (lastResult?.noTeamPlayers ?? 0);

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v && !submitting) onClose(); }}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto overflow-x-hidden">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Users className="h-4 w-4" />
            {rebuild ? trs("Recrear grupos") : trs("Crear ronda y grupos")} · {trs("Día")} {day.day_number}
          </DialogTitle>
          <DialogDescription>
            {dateLabel}{rebuild ? ` · ${rebuild.courseName}` : ` · ${trs("La ronda usa la fecha de este día.")}`}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {!rebuild && (
            <CourseSelect
              selectedCourseId={courseId}
              onChange={setCourseId}
              teeColor={teeColor}
              onTeeColorChange={setTeeColor}
              startingHole={startingHole}
              onStartingHoleChange={setStartingHole}
              roundHoles={roundHoles}
              onRoundHolesChange={setRoundHoles}
              enabled={true}
            />
          )}

          <div className="space-y-2 pt-2 border-t">
            <div className="flex items-center justify-between gap-2">
              <Label className="text-xs font-semibold">
                {trs("Grupos de juego")} ({playingCount}/{participants.length})
              </Label>
              {(mode === 'mixed' || mode === 'copy') && (
                <Button size="sm" variant="outline" className="h-7 text-[10px] gap-1" type="button" onClick={() => applyMode('mixed')}>
                  <Shuffle className="h-3 w-3" />
                  {trs("Mezclar de nuevo")}
                </Button>
              )}
            </div>

            <div className="flex gap-1 flex-wrap" role="group" aria-label={trs("Forma de armar los grupos")}>
              {modeOptions.map(o => (
                <button
                  key={o.key}
                  type="button"
                  aria-pressed={mode === o.key}
                  onClick={() => applyMode(o.key)}
                  className={cn(
                    'h-7 px-2.5 rounded-full text-[11px] font-semibold border',
                    mode === o.key
                      ? 'bg-primary text-primary-foreground border-primary'
                      : 'border-border text-muted-foreground hover:bg-muted',
                  )}
                >
                  {o.label}
                </button>
              ))}
            </div>

            {mode === 'team' && leftovers > 0 && (
              <p className="text-[11px] text-amber-700 dark:text-amber-400 flex gap-1">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-px" />
                <span>{leftovers} {trs("jugadores sin equipo completo se acomodaron en los grupos restantes.")}</span>
              </p>
            )}
            {mode === 'copy' && (lastResult?.newPlayers ?? 0) > 0 && (
              <p className="text-[11px] text-amber-700 dark:text-amber-400 flex gap-1">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-px" />
                <span>{lastResult?.newPlayers} {trs("jugadores no jugaron ese día y se agregaron a los grupos con lugar.")}</span>
              </p>
            )}
            {(lastResult?.unplaced.length ?? 0) > 0 && (
              <p className="text-[11px] text-destructive flex gap-1">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-px" />
                <span>{lastResult?.unplaced.length} {trs("jugadores no cupieron y quedaron como «No juega».")}</span>
              </p>
            )}
            {organizerExtra > 0 && (
              <p className="text-[11px] text-muted-foreground flex gap-1">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-px" />
                <span>{trs("No estás entre los jugadores de este día: como organizador de la ronda quedarás en el Grupo 1.")}</span>
              </p>
            )}

            <div className="space-y-2">
              {groups.map((ids, i) => {
                const over = validation.oversized.includes(i + 1);
                return (
                  <div key={i} className={cn('border rounded-lg p-2', over ? 'border-destructive bg-destructive/5' : 'border-border')}>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-bold">{trs("Grupo")} {i + 1}</span>
                      <span className={cn(
                        'text-[10px] font-semibold px-1.5 py-0.5 rounded',
                        over ? 'bg-destructive/20 text-destructive' : 'bg-muted text-muted-foreground',
                      )}>
                        {ids.length} {ids.length === 1 ? trs("jugador") : trs("jugadores")}
                      </span>
                    </div>
                    <div className="divide-y">
                      {ids.map(id => {
                        const p = partById.get(id);
                        return p ? renderPlayer(p, i) : null;
                      })}
                    </div>
                  </div>
                );
              })}

              {benched.length > 0 && (
                <div className="border border-dashed rounded-lg p-2">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs font-bold text-muted-foreground">{trs("No juegan este día")}</span>
                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-muted text-muted-foreground">{benched.length}</span>
                  </div>
                  <div className="divide-y">{benched.map(p => renderPlayer(p, null))}</div>
                </div>
              )}
            </div>
          </div>

          {validation.oversized.length > 0 && (
            <p className="text-[11px] text-destructive">
              {trs("Máximo")} {PLAY_GROUP_MAX_PLAYERS} {trs("jugadores por grupo. Revisa:")}{' '}
              {validation.oversized.map(n => `${trs("Grupo")} ${n}`).join(', ')}
            </p>
          )}
          {validation.tooManyGroups && (
            <p className="text-[11px] text-destructive">{trs("Máximo")} {MULTI_DAY_MAX_GROUPS} {trs("grupos por ronda.")}</p>
          )}

          <div className="flex gap-2 pt-2 border-t">
            <Button variant="outline" className="flex-1" onClick={onClose} disabled={submitting}>
              {trs("Cancelar")}
            </Button>
            <Button className="flex-1" onClick={handleSubmit} disabled={submitting || !validation.ok || (!rebuild && !courseId)}>
              {submitting && <Loader2 className="h-4 w-4 animate-spin mr-1" />}
              {rebuild ? trs("Recrear grupos") : trs("Crear ronda")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
