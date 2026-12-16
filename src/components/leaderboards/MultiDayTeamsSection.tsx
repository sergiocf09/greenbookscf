import { trs } from '@/i18n/tr';
import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertTriangle, Loader2, Pencil, Scale, Shuffle, Trash2, Users } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import {
  TEAM_COLORS, randomAssign, snakeAssign, teamCountFor, type TeamDef,
} from '@/lib/teamStandings';

export interface TeamSectionParticipant {
  id: string;
  cup_team_id: string | null;
  handicap_for_leaderboard: number;
  display_name: string;
}

interface Props {
  leaderboardId: string;
  teamSize: number;
  teams: TeamDef[];
  participants: TeamSectionParticipant[];
  /** Only the tournament creator can edit; everyone else sees the saved teams. */
  canEdit: boolean;
  /** Linked rounds already hold scores: saving needs an explicit confirmation. */
  hasLinkedScores: boolean;
  onChanged: () => void;
}

type Assign = Record<string, string | null>;

const newId = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Adds automatic teams ("Equipo k", automatic colour) until there are `count`. */
function withAutoTeams(teams: TeamDef[], count: number): TeamDef[] {
  const out = [...teams];
  const used = new Set(out.map(t => norm(t.name)));
  let k = 1;
  while (out.length < count) {
    while (used.has(norm(`Equipo ${k}`))) k++;
    const name = `Equipo ${k}`;
    used.add(norm(name));
    out.push({ id: newId(), name, color: TEAM_COLORS[out.length % TEAM_COLORS.length] });
  }
  return out;
}

const signature = (teams: TeamDef[], assign: Assign, ids: string[]) =>
  JSON.stringify([
    teams.map(t => [t.id, t.name, t.color]),
    [...ids].sort().map(id => [id, assign[id] ?? null]),
  ]);

export const MultiDayTeamsSection: React.FC<Props> = ({
  leaderboardId, teamSize, teams, participants, canEdit, hasLinkedScores, onChanged,
}) => {
  const neededTeams = teamCountFor(participants.length, teamSize);
  const activeIds = useMemo(() => participants.map(p => p.id), [participants]);

  const savedAssign = useMemo<Assign>(() => {
    const valid = new Set(teams.map(t => t.id));
    return Object.fromEntries(participants.map(p => [p.id, p.cup_team_id && valid.has(p.cup_team_id) ? p.cup_team_id : null]));
  }, [participants, teams]);
  const savedSig = useMemo(() => signature(teams, savedAssign, activeIds), [teams, savedAssign, activeIds]);

  const [draftTeams, setDraftTeams] = useState<TeamDef[]>(teams);
  const [draftAssign, setDraftAssign] = useState<Assign>(savedAssign);
  const [saving, setSaving] = useState(false);
  const [pickFor, setPickFor] = useState<TeamSectionParticipant | null>(null);
  const [editTeam, setEditTeam] = useState<TeamDef | null>(null);
  const [editName, setEditName] = useState('');
  const [editColor, setEditColor] = useState('');
  const [confirmAuto, setConfirmAuto] = useState<'balance' | 'draw' | null>(null);
  const [confirmForce, setConfirmForce] = useState(false);

  // Follow the saved state whenever it changes (after a save, or when the roster changes).
  useEffect(() => {
    setDraftTeams(canEdit ? withAutoTeams(teams, neededTeams) : teams);
    setDraftAssign(savedAssign);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedSig, neededTeams, canEdit]);

  const assignOf = (id: string) => {
    const t = draftAssign[id] ?? null;
    return t && draftTeams.some(x => x.id === t) ? t : null;
  };
  const membersOf = (teamId: string) => participants.filter(p => assignOf(p.id) === teamId);
  const unassigned = participants.filter(p => !assignOf(p.id));
  const hasAssignments = participants.some(p => assignOf(p.id));
  const dirty = canEdit && signature(draftTeams, draftAssign, activeIds) !== savedSig;
  const remainder = participants.length % teamSize;

  const applyAuto = (kind: 'balance' | 'draw') => {
    const ids = draftTeams.slice(0, Math.max(neededTeams, 1)).map(t => t.id);
    const result = kind === 'balance'
      ? snakeAssign(participants, ids, teamSize)
      : randomAssign(participants, ids, teamSize);
    setDraftAssign(Object.fromEntries(participants.map(p => [p.id, result.get(p.id) ?? null])));
    setConfirmAuto(null);
  };
  const requestAuto = (kind: 'balance' | 'draw') => {
    if (hasAssignments) setConfirmAuto(kind);
    else applyAuto(kind);
  };

  const openEditTeam = (t: TeamDef) => { setEditTeam(t); setEditName(t.name); setEditColor(t.color); };
  const saveEditTeam = () => {
    if (!editTeam) return;
    const name = editName.replace(/\s+/g, ' ').trim();
    if (!name) { toast.error(trs("Escribe el nombre del equipo")); return; }
    if (draftTeams.some(t => t.id !== editTeam.id && norm(t.name) === norm(name))) {
      toast.error(trs("Ya hay un equipo con ese nombre"));
      return;
    }
    setDraftTeams(prev => prev.map(t => t.id === editTeam.id ? { ...t, name: name.slice(0, 40), color: editColor } : t));
    setEditTeam(null);
  };
  const deleteEditTeam = () => {
    if (!editTeam) return;
    setDraftTeams(prev => prev.filter(t => t.id !== editTeam.id));
    setDraftAssign(prev => Object.fromEntries(Object.entries(prev).map(([k, v]) => [k, v === editTeam.id ? null : v])));
    setEditTeam(null);
  };

  const discard = () => {
    setDraftTeams(withAutoTeams(teams, neededTeams));
    setDraftAssign(savedAssign);
  };

  const save = async (force: boolean) => {
    setSaving(true);
    try {
      const { error } = await supabase.rpc('set_leaderboard_teams' as any, {
        p_leaderboard_id: leaderboardId,
        p_teams: draftTeams.map(t => ({ id: t.id, name: t.name, color: t.color })),
        p_assignments: participants.map(p => ({ participant_id: p.id, team_id: assignOf(p.id) })),
        p_force: force,
      } as any);
      if (error) throw error;
      toast.success(trs("Equipos guardados"));
      setConfirmForce(false);
      onChanged();
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (msg.includes('TEAMS_LOCKED_HAS_SCORES')) setConfirmForce(true);
      else if (msg.includes('TEAM_TOO_LARGE')) toast.error(trs("Un equipo tiene más jugadores que el tamaño permitido."));
      else if (msg.includes('TEAM_NAME_DUPLICATED')) toast.error(trs("Ya hay un equipo con ese nombre"));
      else if (msg.includes('TEAMS_CREATOR_ONLY')) toast.error(trs("Solo el creador del torneo puede cambiar los equipos."));
      else if (msg.includes('PARTICIPANT_NOT_IN_LEADERBOARD')) { toast.error(trs("La lista de jugadores cambió. Vuelve a intentarlo.")); onChanged(); }
      else toast.error(trs("Error: ") + msg);
    } finally {
      setSaving(false);
    }
  };
  const requestSave = () => {
    if (hasLinkedScores) setConfirmForce(true);
    else save(false);
  };

  const shownTeams = draftTeams;

  return (
    <section className="space-y-2 rounded-md border bg-muted/20 p-2" data-testid="multiday-teams-section">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-bold inline-flex items-center gap-1.5">
          <Users className="h-4 w-4" />
          {trs("Equipos")}
        </h3>
        <p className="text-[11px] text-muted-foreground text-right">
          {neededTeams} {trs("equipos de")} {teamSize}
        </p>
      </div>

      {remainder !== 0 && participants.length > 0 && (
        <p className="flex items-start gap-1.5 rounded border border-amber-200 bg-amber-50 p-1.5 text-[11px] text-amber-800" data-testid="teams-uneven-warning">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-px" />
          <span>
            {participants.length} {trs("jugadores no dividen en equipos de")} {teamSize}{trs(": al menos un equipo quedará incompleto.")}
          </span>
        </p>
      )}

      {canEdit && participants.length > 0 && (
        <div className="grid grid-cols-2 gap-2">
          <Button size="sm" variant="outline" className="gap-1 text-xs" onClick={() => requestAuto('balance')}>
            <Scale className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{trs("Balancear por HCP")}</span>
          </Button>
          <Button size="sm" variant="outline" className="gap-1 text-xs" onClick={() => requestAuto('draw')}>
            <Shuffle className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{trs("Sorteo")}</span>
          </Button>
        </div>
      )}

      {shownTeams.length === 0 ? (
        <p className="py-3 text-center text-xs text-muted-foreground">
          {canEdit ? trs("Agrega jugadores para armar los equipos.") : trs("El creador aún no arma los equipos.")}
        </p>
      ) : (
        <ul className="grid gap-1.5 md:grid-cols-2">
          {shownTeams.map(t => {
            const members = membersOf(t.id);
            const full = members.length === teamSize;
            const over = members.length > teamSize;
            return (
              <li key={t.id} className="rounded-md border bg-card p-1.5" data-testid="team-card">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: t.color }} />
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold">{t.name}</span>
                  <span className={cn(
                    'shrink-0 rounded-full px-1.5 py-px text-[9px] font-semibold uppercase',
                    over ? 'bg-destructive/10 text-destructive'
                      : full ? 'bg-primary/10 text-primary' : 'bg-amber-100 text-amber-800',
                  )}>
                    {full ? trs("Completo") : over ? trs("Excedido") : trs("Incompleto")} {members.length}/{teamSize}
                  </span>
                  {canEdit && (
                    <Button
                      variant="ghost" size="icon" className="h-6 w-6 shrink-0"
                      onClick={() => openEditTeam(t)}
                      aria-label={`${trs("Editar equipo")} ${t.name}`}
                    >
                      <Pencil className="h-3 w-3" />
                    </Button>
                  )}
                </div>
                <div className="mt-1 flex flex-wrap gap-1">
                  {members.length === 0 && (
                    <span className="text-[10px] italic text-muted-foreground">{trs("Sin jugadores")}</span>
                  )}
                  {members.map(p => (
                    <PlayerChip key={p.id} p={p} canEdit={canEdit} onPick={setPickFor} />
                  ))}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {unassigned.length > 0 && shownTeams.length > 0 && (
        <div className="rounded-md border border-dashed p-1.5" data-testid="teams-unassigned">
          <p className="text-[11px] font-semibold text-muted-foreground">
            {trs("Sin equipo")} ({unassigned.length}){' · '}
            <span className="font-normal">{trs("siguen en la tabla individual, pero no puntúan por equipo")}</span>
          </p>
          <div className="mt-1 flex flex-wrap gap-1">
            {unassigned.map(p => (
              <PlayerChip key={p.id} p={p} canEdit={canEdit} onPick={setPickFor} />
            ))}
          </div>
        </div>
      )}

      {dirty && (
        <div className="sticky bottom-2 z-10 flex items-center gap-2 rounded-md border border-primary/40 bg-background p-1.5 shadow-md" data-testid="teams-unsaved-bar">
          <p className="min-w-0 flex-1 text-[11px] font-medium">{trs("Cambios sin guardar")}</p>
          <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={discard} disabled={saving}>
            {trs("Descartar")}
          </Button>
          <Button size="sm" className="h-7 text-xs" onClick={requestSave} disabled={saving}>
            {saving && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}
            {trs("Guardar equipos")}
          </Button>
        </div>
      )}

      {/* (a) Tap a player and choose the team */}
      <Dialog open={!!pickFor} onOpenChange={(v) => { if (!v) setPickFor(null); }}>
        <DialogContent className="max-w-sm max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{trs("Elegir equipo")}</DialogTitle>
            <DialogDescription>{pickFor?.display_name} · HCP {pickFor?.handicap_for_leaderboard}</DialogDescription>
          </DialogHeader>
          <div className="space-y-1">
            {draftTeams.map(t => {
              const count = membersOf(t.id).length;
              const current = pickFor ? assignOf(pickFor.id) === t.id : false;
              return (
                <button
                  key={t.id}
                  type="button"
                  disabled={!current && count >= teamSize}
                  onClick={() => { if (pickFor) setDraftAssign(prev => ({ ...prev, [pickFor.id]: t.id })); setPickFor(null); }}
                  className={cn(
                    'flex w-full items-center gap-2 rounded-md border px-2 py-1.5 text-left text-sm disabled:opacity-50',
                    current && 'border-primary bg-primary/5',
                  )}
                >
                  <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: t.color }} />
                  <span className="min-w-0 flex-1 truncate font-medium">{t.name}</span>
                  <span className="shrink-0 text-[11px] text-muted-foreground">{count}/{teamSize}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => { if (pickFor) setDraftAssign(prev => ({ ...prev, [pickFor.id]: null })); setPickFor(null); }}
              className="w-full rounded-md border border-dashed px-2 py-1.5 text-left text-sm text-muted-foreground"
            >
              {trs("Sin equipo")}
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Team name and colour */}
      <Dialog open={!!editTeam} onOpenChange={(v) => { if (!v) setEditTeam(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{trs("Editar equipo")}</DialogTitle>
            <DialogDescription className="text-xs">{trs("Nombre y color del equipo.")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <div>
              <Label htmlFor="team-edit-name" className="text-xs">{trs("Nombre")}</Label>
              <Input id="team-edit-name" value={editName} maxLength={40} onChange={e => setEditName(e.target.value)} className="h-9" />
            </div>
            <div>
              <Label className="text-xs">{trs("Color")}</Label>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {TEAM_COLORS.map(c => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setEditColor(c)}
                    className="h-7 w-7 rounded-full border-2"
                    style={{ backgroundColor: c, borderColor: editColor === c ? 'hsl(var(--foreground))' : 'transparent' }}
                    aria-label={`Color ${c}`}
                  />
                ))}
              </div>
            </div>
          </div>
          <DialogFooter className="gap-2">
            {draftTeams.length > neededTeams && (
              <Button variant="ghost" className="text-destructive hover:text-destructive sm:mr-auto" onClick={deleteEditTeam}>
                <Trash2 className="mr-1 h-4 w-4" />{trs("Eliminar equipo")}
              </Button>
            )}
            <Button variant="outline" onClick={() => setEditTeam(null)}>{trs("Cancelar")}</Button>
            <Button onClick={saveEditTeam}>{trs("Aceptar")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* (b)(c) confirm before replacing existing assignments */}
      <Dialog open={!!confirmAuto} onOpenChange={(v) => { if (!v) setConfirmAuto(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>
              {confirmAuto === 'balance' ? trs("¿Balancear por HCP?") : trs("¿Hacer sorteo?")}
            </DialogTitle>
            <DialogDescription>
              {trs("Ya hay jugadores asignados. Esto reemplaza los equipos actuales; nada se guarda hasta que toques Guardar equipos.")}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setConfirmAuto(null)}>{trs("Cancelar")}</Button>
            <Button onClick={() => confirmAuto && applyAuto(confirmAuto)}>{trs("Reemplazar equipos")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Server lock: scores already captured */}
      <Dialog open={confirmForce} onOpenChange={(v) => { if (!saving) setConfirmForce(v); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{trs("¿Cambiar equipos con scores capturados?")}</DialogTitle>
            <DialogDescription>
              {trs("Cambiar equipos con scores ya capturados puede alterar el resultado.")}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setConfirmForce(false)} disabled={saving}>{trs("Cancelar")}</Button>
            <Button variant="destructive" onClick={() => save(true)} disabled={saving}>
              {saving && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
              {trs("Sí, cambiar equipos")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
};

const PlayerChip: React.FC<{
  p: TeamSectionParticipant;
  canEdit: boolean;
  onPick: (p: TeamSectionParticipant) => void;
}> = ({ p, canEdit, onPick }) => {
  const body = (
    <>
      <span className="truncate">{p.display_name}</span>
      <span className="shrink-0 text-muted-foreground">{p.handicap_for_leaderboard}</span>
    </>
  );
  const cls = 'inline-flex max-w-full items-center gap-1 rounded-full border bg-background px-2 py-0.5 text-[11px]';
  return canEdit ? (
    <button type="button" className={cn(cls, 'hover:bg-muted')} onClick={() => onPick(p)}
      aria-label={`${trs("Elegir equipo para")} ${p.display_name}`}>
      {body}
    </button>
  ) : (
    <span className={cls}>{body}</span>
  );
};
