import { trs } from '@/i18n/tr';
import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { AlertCircle, CheckCircle2, ClipboardList, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { initialsFromPlayerName } from '@/lib/playerInput';
import { parseRosterPaste, rosterErrorReason, type RosterLineError } from '@/lib/rosterNames';

const GUEST_COLORS = [
  '#3B82F6', '#ef4444', '#22c55e', '#f97316', '#8b5cf6', '#ec4899', '#14b8a6', '#eab308',
];

const errorLabel = (e: RosterLineError): string => {
  switch (e) {
    case 'empty_name': return trs("Falta el nombre");
    case 'duplicate_in_list': return trs("Repetido en la lista");
    case 'duplicate_existing': return trs("Ya está en el torneo");
    case 'hcp_invalid': return trs("HCP no válido");
    case 'hcp_range': return trs("HCP fuera de 0-54");
  }
};

const safeInitials = (name: string): string => {
  try { return initialsFromPlayerName(name).slice(0, 3).toUpperCase() || '??'; } catch { return '??'; }
};

interface Props {
  open: boolean;
  onClose: () => void;
  leaderboardId: string;
  existingGuestNames: string[];
  existingCount: number;
  onAdded: () => void;
}

export const PasteRosterDialog: React.FC<Props> = ({
  open, onClose, leaderboardId, existingGuestNames, existingCount, onAdded,
}) => {
  const [text, setText] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => { if (open) setText(''); }, [open]);

  const lines = useMemo(() => parseRosterPaste(text, existingGuestNames), [text, existingGuestNames]);
  const valid = lines.filter(l => !l.error);
  const invalid = lines.filter(l => l.error);

  const handleConfirm = async () => {
    if (valid.length === 0) return;
    setSubmitting(true);
    try {
      const rows = valid.map((l, i) => ({
        leaderboard_id: leaderboardId,
        profile_id: null,
        guest_name: l.name,
        guest_initials: safeInitials(l.name),
        guest_color: GUEST_COLORS[(existingCount + i) % GUEST_COLORS.length],
        handicap_for_leaderboard: l.hcp,
        match_handicap: l.hcp,
        tee_color: 'white',
        is_active: true,
      }));
      const { error } = await supabase.from('leaderboard_participants').insert(rows);
      if (error) throw error;
      toast.success(`${rows.length} ${trs("invitado(s) agregado(s)")}`);
      onAdded();
      onClose();
    } catch (err: any) {
      if (rosterErrorReason(err) === 'duplicate') {
        toast.error(trs("Ya existe un invitado con ese nombre en este torneo"));
      } else {
        toast.error(trs("Error al agregar: ") + err.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-sm max-h-[88vh] overflow-y-auto overflow-x-hidden">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ClipboardList className="h-4 w-4" />
            {trs("Pegar lista de invitados")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {trs("Un jugador por línea: Nombre, HCP. Si no pones HCP se usa 20.")}
          </DialogDescription>
        </DialogHeader>

        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={"Juan Pérez, 12\nLuis Gómez, 18\nPedro Ruiz"}
          rows={7}
          className="text-xs font-mono"
          aria-label={trs("Lista de jugadores")}
        />

        {lines.length > 0 && (
          <div className="space-y-1.5" data-testid="roster-paste-preview">
            <p className="text-[11px] font-semibold">
              <span className="text-primary">{valid.length} {trs("válidos")}</span>
              {invalid.length > 0 && (
                <span className="text-destructive">{' · '}{invalid.length} {trs("con error")}</span>
              )}
            </p>
            <div className="max-h-[38vh] overflow-y-auto rounded-md border divide-y">
              {lines.map(l => (
                <div
                  key={l.lineNumber}
                  className={`flex items-center gap-2 px-2 py-1 text-xs min-w-0 ${l.error ? 'bg-destructive/5' : ''}`}
                >
                  <span className="w-5 shrink-0 text-[10px] text-muted-foreground text-right">{l.lineNumber}</span>
                  {l.error
                    ? <AlertCircle className="h-3.5 w-3.5 shrink-0 text-destructive" />
                    : <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-primary" />}
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{l.name || l.raw.trim()}</p>
                    {l.error && <p className="text-[10px] text-destructive">{errorLabel(l.error)}</p>}
                  </div>
                  {!l.error && <span className="shrink-0 text-[10px] text-muted-foreground">HCP {l.hcp}</span>}
                </div>
              ))}
            </div>
            {invalid.length > 0 && (
              <p className="text-[10px] text-muted-foreground">
                {trs("Las líneas con error no se agregan. Corrígelas arriba o continúa solo con las válidas.")}
              </p>
            )}
          </div>
        )}

        <div className="flex gap-2 pt-2 border-t">
          <Button variant="outline" className="flex-1" onClick={onClose} disabled={submitting}>
            {trs("Cancelar")}
          </Button>
          <Button className="flex-1" onClick={handleConfirm} disabled={submitting || valid.length === 0}>
            {submitting && <Loader2 className="h-4 w-4 animate-spin mr-1" />}
            {trs("Agregar")} ({valid.length})
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
