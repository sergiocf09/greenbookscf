import { trs } from '@/i18n/tr';
import React from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { CalendarPlus, Eye, RefreshCw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { matchRoundPlayer, type DayRoundGroup, type GroupRosterEntry } from '@/lib/playGroups';

/** One round linked to the tournament, as returned by get_multi_day_day_rounds. */
export interface DayRoundInfo {
  round_id: string;
  round_date: string;
  course_id: string | null;
  course_name: string;
  round_status: string;
  is_mine: boolean;
  group_count: number;
  player_count: number;
  /** A confirmed score exists (what the standings count). */
  has_scores: boolean;
  /** Anything at all was captured: rebuilding the groups would delete it. */
  has_any_capture: boolean;
  /** Only the tournament creator receives who plays in each group. */
  groups: DayRoundGroup[] | null;
}

export function parseDayRounds(rows: unknown): DayRoundInfo[] {
  if (!Array.isArray(rows)) return [];
  return rows.map((r: any) => ({
    round_id: r.round_id,
    round_date: r.round_date,
    course_id: r.course_id ?? null,
    course_name: r.course_name || 'Campo',
    round_status: r.round_status,
    is_mine: !!r.is_mine,
    group_count: Number(r.group_count) || 0,
    player_count: Number(r.player_count) || 0,
    has_scores: !!r.has_scores,
    has_any_capture: !!r.has_any_capture,
    groups: Array.isArray(r.groups)
      ? r.groups.map((g: any) => ({
          group_number: Number(g.group_number) || 0,
          players: Array.isArray(g.players) ? g.players : [],
        }))
      : null,
  }));
}

export type DayRoundState = 'none' | 'created' | 'scored';

export const dayRoundState = (rounds: DayRoundInfo[]): DayRoundState =>
  rounds.length === 0 ? 'none' : rounds.some(r => r.has_scores) ? 'scored' : 'created';

interface StatusProps {
  rounds: DayRoundInfo[];
  /** Tournament creator: sees the actions. Everyone else only gets the status. */
  isCreator: boolean;
  /** Creating needs an active tournament. */
  canCreate: boolean;
  onCreate: () => void;
  onView: () => void;
}

/** Status line of a tournament day: no round / round created · N groups / with scores. */
export const DayRoundStatus: React.FC<StatusProps> = ({ rounds, isCreator, canCreate, onCreate, onView }) => {
  const state = dayRoundState(rounds);
  const groups = rounds.reduce((s, r) => s + r.group_count, 0);
  const label = state === 'none' ? trs("Sin ronda") : state === 'scored' ? trs("Con scores") : trs("Ronda creada");
  return (
    <div className="flex items-center justify-between gap-2 rounded-md border bg-muted/30 px-2 py-1.5 mb-2 min-w-0">
      <div className="flex items-center gap-1.5 min-w-0 text-xs">
        <span
          className={cn(
            'shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold',
            state === 'none' && 'bg-muted text-muted-foreground',
            state === 'created' && 'bg-primary/10 text-primary',
            state === 'scored' && 'bg-amber-500/15 text-amber-700 dark:text-amber-400',
          )}
        >
          {label}
        </span>
        {state !== 'none' && (
          <span className="text-muted-foreground truncate">
            {groups} {groups === 1 ? trs("grupo") : trs("grupos")}
            {rounds.length > 1 ? ` · ${rounds.length} ${trs("rondas")}` : ''}
          </span>
        )}
      </div>
      {isCreator && state === 'none' && canCreate && (
        <Button size="sm" className="h-7 text-[11px] gap-1 shrink-0" onClick={onCreate}>
          <CalendarPlus className="h-3.5 w-3.5" />
          {trs("Crear ronda y grupos")}
        </Button>
      )}
      {isCreator && state !== 'none' && (
        <Button size="sm" variant="outline" className="h-7 text-[11px] gap-1 shrink-0" onClick={onView}>
          <Eye className="h-3.5 w-3.5" />
          {trs("Ver ronda")}
        </Button>
      )}
    </div>
  );
};

interface GroupsDialogProps {
  open: boolean;
  onClose: () => void;
  dayNumber: number;
  rounds: DayRoundInfo[];
  participants: Array<GroupRosterEntry & { display_name: string; cup_team_id?: string | null }>;
  teamColorById: Map<string, string>;
  /** Rebuilding is offered only for the creator's own round with nothing captured. */
  canRebuild: boolean;
  onRebuild: (round: DayRoundInfo) => void;
}

/** Read-only view of a day's round(s) and playing groups, with the score-safe rebuild entry. */
export const DayRoundGroupsDialog: React.FC<GroupsDialogProps> = ({
  open, onClose, dayNumber, rounds, participants, teamColorById, canRebuild, onRebuild,
}) => {
  const partById = new Map(participants.map(p => [p.id, p]));
  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto overflow-x-hidden">
        <DialogHeader>
          <DialogTitle>{trs("Ronda del Día")} {dayNumber}</DialogTitle>
          <DialogDescription>{trs("Grupos de juego de este día.")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {rounds.map(round => {
            const locked = round.has_any_capture;
            const offerRebuild = canRebuild && round.is_mine && !locked && round.round_status !== 'completed';
            return (
              <div key={round.round_id} className="space-y-2">
                <div className="flex items-center gap-1.5 flex-wrap text-xs">
                  <span className="font-semibold truncate">{round.course_name}</span>
                  <span className="rounded-full border px-1.5 py-0.5 text-[10px] text-muted-foreground">
                    {round.is_mine ? trs("Tu ronda") : trs("De otro organizador")}
                  </span>
                  {round.has_scores && (
                    <span className="rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-400 px-1.5 py-0.5 text-[10px] font-semibold">
                      {trs("Con scores")}
                    </span>
                  )}
                </div>
                {(round.groups ?? []).filter(g => g.players.length > 0).map(g => (
                  <div key={g.group_number} className="border rounded-lg p-2">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-bold">{trs("Grupo")} {g.group_number}</span>
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                        {g.players.length} {g.players.length === 1 ? trs("jugador") : trs("jugadores")}
                      </span>
                    </div>
                    <div className="space-y-0.5">
                      {g.players.map(p => {
                        const partId = matchRoundPlayer(p, participants);
                        const part = partId ? partById.get(partId) : undefined;
                        const color = part?.cup_team_id ? teamColorById.get(part.cup_team_id) : undefined;
                        return (
                          <div
                            key={p.round_player_id}
                            className="text-xs py-0.5 pl-2 truncate"
                            style={{ borderLeft: `3px solid ${color ?? 'transparent'}` }}
                          >
                            {part
                              ? part.display_name
                              : <span className="text-muted-foreground">{p.guest_name || trs("Jugador fuera del roster")}</span>}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
                {offerRebuild ? (
                  <Button size="sm" variant="outline" className="w-full h-8 text-xs gap-1" onClick={() => onRebuild(round)}>
                    <RefreshCw className="h-3.5 w-3.5" />
                    {trs("Recrear grupos")}
                  </Button>
                ) : (
                  <p className="text-[11px] text-muted-foreground">
                    {!round.is_mine
                      ? trs("Esta ronda la organizó otra persona: aquí solo se muestra.")
                      : locked
                        ? trs("Esta ronda ya tiene scores capturados: los grupos ya no se pueden recrear.")
                        : round.round_status === 'completed'
                          ? trs("La ronda ya está cerrada.")
                          : null}
                  </p>
                )}
              </div>
            );
          })}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{trs("Cerrar")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
