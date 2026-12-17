import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, Search, ShieldCheck, UserPlus, X } from 'lucide-react';
import { toast } from 'sonner';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { trs } from '@/i18n/tr';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useFriends } from '@/hooks/useFriends';
import { useLeaderboardAdmins } from '@/hooks/useLeaderboardAdmins';
import { formatPlayerName } from '@/lib/playerInput';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  leaderboardId: string;
  creatorId: string;
  /** Only the creator names or removes administrators; everyone else sees the list. */
  canEdit: boolean;
}

export const TournamentAdminsDialog: React.FC<Props> = ({
  open, onOpenChange, leaderboardId, creatorId, canEdit,
}) => {
  const { admins, loading, addAdmin, removeAdmin, saving } = useLeaderboardAdmins(leaderboardId);
  const { friends, searchResults, searching, fetchFriends, searchProfiles, clearSearch } = useFriends();
  const [query, setQuery] = useState('');
  const { data: creatorName } = useQuery({
    queryKey: ['profile_display_name', creatorId],
    enabled: open && !!creatorId,
    staleTime: 300_000,
    queryFn: async () => {
      const { data } = await supabase.from('profiles').select('display_name').eq('id', creatorId).maybeSingle();
      return data?.display_name ?? '';
    },
  });

  useEffect(() => {
    if (open && canEdit) fetchFriends();
    if (!open) { setQuery(''); clearSearch(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, canEdit]);

  useEffect(() => {
    if (!open || !canEdit) return;
    const q = query.trim();
    if (q.length < 2) { clearSearch(); return; }
    const t = setTimeout(() => searchProfiles(q), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, open, canEdit]);

  const taken = useMemo(() => new Set([creatorId, ...admins.map(a => a.profileId)]), [creatorId, admins]);

  const candidates = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q.length >= 2
      ? searchResults.map(r => ({ id: r.id, name: r.displayName }))
      : friends.map(f => ({ id: f.profileId, name: f.displayName }));
    return list.filter(c => !taken.has(c.id));
  }, [query, searchResults, friends, taken]);

  const handleAdd = async (id: string, name: string) => {
    try {
      await addAdmin(id);
      toast.success(`${formatPlayerName(name)} ${trs("ya es administrador del torneo")}`);
    } catch {
      toast.error(trs("No se pudo agregar al administrador"));
    }
  };

  const handleRemove = async (id: string) => {
    try {
      await removeAdmin(id);
      toast.success(trs("Administrador retirado"));
    } catch {
      toast.error(trs("No se pudo retirar al administrador"));
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-primary" />
            {trs("Administradores del torneo")}
          </DialogTitle>
          <DialogDescription>
            {trs("Pueden coordinar el torneo igual que el creador, aunque no jueguen. Solo el creador puede eliminarlo o cambiar esta lista.")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 rounded-md border border-border bg-muted/40 px-3 py-2">
            <span className="min-w-0 truncate text-sm font-medium">{creatorName ? formatPlayerName(creatorName) : '…'}</span>
            <span className="shrink-0 text-[10px] font-semibold uppercase text-primary">{trs("Creador")}</span>
          </div>
          {loading ? (
            <div className="flex justify-center py-3"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div>
          ) : admins.length === 0 ? (
            <p className="text-xs text-muted-foreground">{trs("Aún no hay administradores adicionales.")}</p>
          ) : admins.map(a => (
            <div key={a.profileId} className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2">
              <span className="min-w-0 truncate text-sm">{formatPlayerName(a.displayName)}</span>
              {canEdit ? (
                <Button
                  variant="ghost" size="icon" className="h-7 w-7 shrink-0" disabled={saving}
                  aria-label={`${trs("Quitar administrador")} ${formatPlayerName(a.displayName)}`}
                  onClick={() => handleRemove(a.profileId)}
                >
                  <X className="h-4 w-4" />
                </Button>
              ) : (
                <span className="shrink-0 text-[10px] font-semibold uppercase text-muted-foreground">{trs("Administrador")}</span>
              )}
            </div>
          ))}
        </div>

        {canEdit && (
          <div className="space-y-2 border-t border-border pt-3">
            <div className="text-sm font-medium">{trs("Agregar administrador")}</div>
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder={trs("Buscar jugador registrado…")}
                aria-label={trs("Buscar jugador registrado…")}
                className="pl-8"
              />
            </div>
            {query.trim().length < 2 && (
              <p className="text-xs text-muted-foreground">{trs("Tus amigos aparecen aquí; busca por nombre para encontrar a alguien más.")}</p>
            )}
            <div className="max-h-56 space-y-1 overflow-y-auto">
              {searching ? (
                <div className="flex justify-center py-3"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div>
              ) : candidates.length === 0 ? (
                <p className="py-2 text-center text-xs text-muted-foreground">{trs("Sin resultados")}</p>
              ) : candidates.map(c => (
                <button
                  key={c.id} type="button" disabled={saving}
                  onClick={() => handleAdd(c.id, c.name)}
                  className="flex w-full items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-left text-sm transition-colors hover:border-primary hover:bg-accent disabled:opacity-50"
                >
                  <span className="min-w-0 truncate">{formatPlayerName(c.name)}</span>
                  <UserPlus className="h-4 w-4 shrink-0 text-primary" />
                </button>
              ))}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};
