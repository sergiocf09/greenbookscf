import { trs } from '@/i18n/tr';
import React, { useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { PlayerAvatar } from '@/components/PlayerAvatar';
import { ClipboardList, Loader2, Pencil, UserMinus, UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import { AddCupParticipantsDialog } from './AddCupParticipantsDialog';
import { PasteRosterDialog } from './PasteRosterDialog';
import { MultiDayTeamsSection } from './MultiDayTeamsSection';
import type { TeamDef } from '@/lib/teamStandings';
import {
  MAX_GUEST_HCP, MIN_GUEST_HCP, cleanGuestName, normalizeGuestName, rosterErrorReason,
} from '@/lib/rosterNames';

export interface RosterParticipant {
  is_guest?: boolean;
  id: string;
  profile_id: string | null;
  guest_name: string | null;
  cup_team_id?: string | null;
  handicap_for_leaderboard: number;
  display_name: string;
  initials: string;
  avatar_color: string;
}

interface Props {
  leaderboardId: string;
  participants: RosterParticipant[];
  /** Initials already disambiguated by the parent, keyed by participant id. */
  initialsMap: Map<string, string>;
  /** The tournament creator and co-administrators can edit; others are read-only. */
  canEdit: boolean;
  onChanged: () => void;
  /** Team competition (optional): present only when the tournament has teams enabled. */
  teamSize?: number | null;
  teams?: TeamDef[];
  hasLinkedScores?: boolean;
}

export const MultiDayRosterTab: React.FC<Props> = ({
  leaderboardId, participants, initialsMap, canEdit, onChanged, teamSize = null, teams = [], hasLinkedScores = false,
}) => {
  const { profile } = useAuth();
  const [showAdd, setShowAdd] = useState(false);
  const [showPaste, setShowPaste] = useState(false);
  const [editing, setEditing] = useState<RosterParticipant | null>(null);
  const [editName, setEditName] = useState('');
  const [editHcp, setEditHcp] = useState('');
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState<RosterParticipant | null>(null);

  const sorted = useMemo(
    () => [...participants].sort((a, b) => a.display_name.localeCompare(b.display_name, 'es')),
    [participants],
  );
  const guests = participants.filter(p => !p.profile_id || p.is_guest);
  const guestNames = useMemo(
    () => guests.map(p => p.guest_name || p.display_name),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [participants],
  );
  const registeredCount = participants.length - guests.length;
  const selfIsParticipant = !!profile && participants.some(p => p.profile_id === profile.id);

  const openEdit = (p: RosterParticipant) => {
    setEditing(p);
    setEditName(p.guest_name || p.display_name);
    setEditHcp(String(p.handicap_for_leaderboard));
  };

  const handleAddSelf = async () => {
    if (!profile) return;
    const hcp = Math.round(Number(profile.current_handicap) || 0);
    const { error } = await supabase
      .from('leaderboard_participants')
      .upsert([{
        leaderboard_id: leaderboardId,
        profile_id: profile.id,
        handicap_for_leaderboard: hcp,
        match_handicap: hcp,
        tee_color: 'white',
        is_active: true,
      }], { onConflict: 'leaderboard_id,profile_id' });
    if (error) { toast.error(trs("Error al agregarte: ") + error.message); return; }
    toast.success(trs("Te agregaste como jugador"));
    onChanged();
  };

  const handleSaveEdit = async () => {
    if (!editing || !canEdit) return;
    const name = cleanGuestName(editName);
    const hcp = Number(editHcp);
    if (!name) { toast.error(trs("Escribe el nombre")); return; }
    if (editHcp.trim() === '' || !Number.isFinite(hcp) || hcp < MIN_GUEST_HCP || hcp > MAX_GUEST_HCP) {
      toast.error(trs("El HCP debe estar entre 0 y 54"));
      return;
    }
    const nameChanged = !editing.profile_id && name !== (editing.guest_name ?? '');
    if (nameChanged && participants.some(p =>
      !p.profile_id && p.id !== editing.id
      && normalizeGuestName(p.guest_name || p.display_name) === normalizeGuestName(name))) {
      toast.error(trs("Ya existe un invitado con ese nombre en este torneo"));
      return;
    }
    const roundedHcp = Math.round(hcp);
    const patch: Record<string, unknown> = {};
    if (nameChanged) patch.guest_name = name;
    if (roundedHcp !== editing.handicap_for_leaderboard) {
      patch.handicap_for_leaderboard = roundedHcp;
      patch.match_handicap = roundedHcp;
    }
    if (Object.keys(patch).length === 0) { setEditing(null); return; }

    setSaving(true);
    try {
      const { data, error } = await supabase
        .from('leaderboard_participants')
        .update(patch as any)
        .eq('id', editing.id)
        .eq('leaderboard_id', leaderboardId)
        .select('id')
        .single();
      if (error) throw error;
      if (!data) throw new Error(trs("No se pudo guardar el cambio"));
      toast.success(trs("Jugador actualizado"));
      setEditing(null);
      onChanged();
    } catch (err: any) {
      const reason = rosterErrorReason(err);
      if (reason === 'rename_locked') {
        toast.error(trs("No se puede cambiar el nombre: este invitado ya juega en una ronda vinculada al torneo."));
      } else if (reason === 'duplicate') {
        toast.error(trs("Ya existe un invitado con ese nombre en este torneo"));
      } else if (reason === 'hcp_creator_only') {
        toast.error(trs("Solo el creador o un administrador del torneo puede cambiar el HCP."));
      } else {
        toast.error(trs("Error: ") + err.message);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = async () => {
    if (!removing) return;
    setSaving(true);
    try {
      const { error } = await supabase
        .from('leaderboard_participants')
        .update({ is_active: false, cup_team_id: null })
        .eq('id', removing.id);
      if (error) throw error;
      toast.success(trs("Jugador quitado del torneo"));
      setRemoving(null);
      onChanged();
    } catch (err: any) {
      toast.error(trs("Error: ") + err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-2" data-testid="multiday-roster">
      <div className="flex items-center justify-between gap-2 px-1">
        <p className="text-[11px] text-muted-foreground">
          {participants.length} {trs("jugadores")}{' · '}{registeredCount} {trs("registrados")}{' · '}{guests.length} {trs("invitados")}
        </p>
      </div>

      {canEdit && (
        <div className="grid grid-cols-2 gap-2">
          <Button size="sm" className="gap-1 text-xs" onClick={() => setShowAdd(true)}>
            <UserPlus className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{trs("Agregar jugadores")}</span>
          </Button>
          <Button size="sm" variant="outline" className="gap-1 text-xs" onClick={() => setShowPaste(true)}>
            <ClipboardList className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{trs("Pegar lista")}</span>
          </Button>
        </div>
      )}

      {canEdit && profile && !selfIsParticipant && (
        <div className="rounded-lg border border-primary/30 bg-primary/5 p-2.5 flex items-center gap-2" data-testid="roster-add-self">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold">{trs("No estás en la lista de jugadores")}</p>
            <p className="text-[11px] text-muted-foreground leading-snug">
              {trs("Administras el torneo sin jugar. Si vas a jugar, agrégate.")}
            </p>
          </div>
          <Button size="sm" variant="outline" className="h-8 px-2 text-xs gap-1 shrink-0" onClick={handleAddSelf}>
            <UserPlus className="h-3.5 w-3.5" />{trs("Agregarme")}
          </Button>
        </div>
      )}

      {teamSize ? (
        <MultiDayTeamsSection
          leaderboardId={leaderboardId}
          teamSize={teamSize}
          teams={teams}
          participants={sorted.map(p => ({
            id: p.id,
            cup_team_id: p.cup_team_id ?? null,
            handicap_for_leaderboard: p.handicap_for_leaderboard,
            display_name: p.display_name,
          }))}
          canEdit={canEdit}
          hasLinkedScores={hasLinkedScores}
          onChanged={onChanged}
        />
      ) : null}

      {sorted.length === 0 ? (
        <p className="text-center text-sm text-muted-foreground py-8">
          {canEdit
            ? trs("Aún no hay jugadores. Agrégalos antes de armar las rondas.")
            : trs("Aún no hay jugadores en este torneo.")}
        </p>
      ) : (
        <ul className="rounded-md border divide-y">
          {sorted.map(p => {
            const isGuest = !p.profile_id || p.is_guest;
            return (
              <li key={p.id} className="flex items-center gap-2 px-2 py-1.5 min-w-0" data-testid="roster-row">
                <PlayerAvatar
                  initials={initialsMap.get(p.id) ?? p.initials}
                  background={p.avatar_color}
                  size="sm"
                  isLoggedInUser={!!profile && p.profile_id === profile.id}
                />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold truncate">{p.display_name}</p>
                  <div className="flex flex-wrap items-center gap-1">
                    <span className={`text-[9px] px-1.5 py-px rounded-full font-semibold uppercase ${
                      isGuest ? 'bg-muted text-muted-foreground' : 'bg-primary/10 text-primary'}`}>
                      {isGuest ? trs("Invitado") : trs("Registrado")}
                    </span>
                    {isGuest && (
                      <span className="text-[9px] px-1.5 py-px rounded-full border border-border text-muted-foreground">
                        {trs("HCP declarado")}
                      </span>
                    )}
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-[9px] text-muted-foreground leading-none">HCP</p>
                  <p className="text-sm font-bold leading-tight">{p.handicap_for_leaderboard}</p>
                </div>
                {canEdit && (
                  <div className="flex shrink-0">
                      <Button
                        variant="ghost" size="icon" className="h-7 w-7"
                        onClick={() => openEdit(p)}
                        aria-label={`${trs("Editar jugador")} ${p.display_name}`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                    <Button
                      variant="ghost" size="icon" className="h-7 w-7 text-destructive hover:text-destructive"
                      onClick={() => setRemoving(p)}
                      aria-label={`${trs("Quitar del torneo")} ${p.display_name}`}
                    >
                      <UserMinus className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {canEdit && showAdd && (
        <AddCupParticipantsDialog
          open={showAdd}
          onClose={() => setShowAdd(false)}
          leaderboardId={leaderboardId}
          teams={[]}
          hideTeamPicker
          existingProfileIds={new Set(participants.map(p => p.profile_id).filter(Boolean) as string[])}
          existingGuestNames={new Set(guestNames)}
          onAdded={onChanged}
          selfOption={!selfIsParticipant && profile ? {
            displayName: profile.display_name,
            initials: profile.initials,
            avatarColor: profile.avatar_color,
            handicap: Number(profile.current_handicap) || 0,
            onAddSelf: handleAddSelf,
          } : null}
        />
      )}

      {canEdit && (
        <PasteRosterDialog
          open={showPaste}
          onClose={() => setShowPaste(false)}
          leaderboardId={leaderboardId}
          existingGuestNames={guestNames}
          existingCount={participants.length}
          onAdded={onChanged}
        />
      )}

      <Dialog open={!!editing} onOpenChange={(v) => { if (!v) setEditing(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{trs("Editar jugador")}</DialogTitle>
            <DialogDescription className="text-xs">
              {trs("Este HCP se usa solo en el torneo. No cambia el hándicap personal ni las apuestas de la ronda.")}
              {editing && !editing.profile_id && <span className="block mt-1">{trs("El nombre ya no se puede cambiar cuando el invitado juega en una ronda vinculada.")}</span>}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            {editing && !editing.profile_id && <div>
              <Label htmlFor="roster-edit-name" className="text-xs">{trs("Nombre")}</Label>
              <Input id="roster-edit-name" value={editName} onChange={e => setEditName(e.target.value)} className="h-9" />
            </div>}
            <div>
              <Label htmlFor="roster-edit-hcp" className="text-xs">{trs("HCP del torneo")}</Label>
              <Input
                id="roster-edit-hcp" type="number" inputMode="decimal" min={MIN_GUEST_HCP} max={MAX_GUEST_HCP}
                value={editHcp} onChange={e => setEditHcp(e.target.value)} className="h-9 w-24"
              />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setEditing(null)} disabled={saving}>{trs("Cancelar")}</Button>
            <Button onClick={handleSaveEdit} disabled={saving}>
              {saving && <Loader2 className="h-4 w-4 animate-spin mr-1" />}
              {trs("Guardar")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!removing} onOpenChange={(v) => { if (!v) setRemoving(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{trs("¿Quitar del torneo?")}</DialogTitle>
            <DialogDescription>
              {removing?.display_name}{' '}{trs("dejará de aparecer en el torneo y en sus resultados. Sus rondas no se borran.")}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setRemoving(null)} disabled={saving}>{trs("Cancelar")}</Button>
            <Button variant="destructive" onClick={handleRemove} disabled={saving}>
              {saving && <Loader2 className="h-4 w-4 animate-spin mr-1" />}
              {trs("Quitar")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
