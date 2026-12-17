import { StablefordPointsEditor } from '@/components/leaderboards/StablefordPointsEditor';
import { resolveLeaderboardStablefordPoints, type LeaderboardStablefordPoints } from '@/lib/leaderboardAggregation';
import { trs } from '@/i18n/tr';
import { PrizesConfigSection, type PrizeEntryStatus } from '@/components/leaderboards/prizes/PrizesConfigEntry';
import React, { useEffect, useMemo, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Loader2, Plus, X, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import type { MultiDayRulesJson } from '@/types/leaderboard';
import { TeamConfigFields } from '@/components/leaderboards/TeamConfigFields';
import { resolveTeamConfig, type TeamConfig } from '@/lib/teamStandings';

interface Props {
  /** Opens the prize setup; section hidden when absent. */
  onOpenPrizes?: () => void;
  prizes?: PrizeEntryStatus;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  event: {
    id: string;
    name: string;
    description?: string | null;
    scoring_modes: string[];
    rules_json: Record<string, any>;
  };
  onSaved?: () => void;
}

const MODES = [
  { key: 'gross', label: 'Medal Gross' },
  { key: 'net', label: 'Medal Neto' },
  { key: 'stableford', label: 'Stableford' },
];

export const EditMultiDayConfigDialog: React.FC<Props> = ({ open, onOpenChange, event, onSaved, onOpenPrizes, prizes }) => {
  const initialRules = (event.rules_json || {}) as MultiDayRulesJson;
  const [name, setName] = useState(event.name);
  const [description, setDescription] = useState(event.description || '');
  const [modes, setModes] = useState<string[]>(event.scoring_modes || ['gross', 'net']);
  const [days, setDays] = useState<Array<{ date: string; label: string }>>(
    (initialRules.days || []).map(d => ({ date: d.date, label: d.label || '' })),
  );
  const [aggregation, setAggregation] = useState<'sum' | 'best_n'>(initialRules.aggregation || 'sum');
  const [bestN, setBestN] = useState<number>(initialRules.best_n || 2);
  const [linkedDates, setLinkedDates] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [stbPoints, setStbPoints] = useState<LeaderboardStablefordPoints>(resolveLeaderboardStablefordPoints(event.rules_json));
  const [teamConfig, setTeamConfig] = useState<TeamConfig>(resolveTeamConfig(event.rules_json));
  const [teamLocked, setTeamLocked] = useState(false);
  const [hasTeams, setHasTeams] = useState(false);

  useEffect(() => {
    if (!open) return;
    const r = (event.rules_json || {}) as MultiDayRulesJson;
    setName(event.name);
    setDescription(event.description || '');
    setModes(event.scoring_modes || ['gross', 'net']);
    setDays((r.days || []).map(d => ({ date: d.date, label: d.label || '' })));
    setAggregation(r.aggregation || 'sum');
    setBestN(r.best_n || 2);
    setStbPoints(resolveLeaderboardStablefordPoints(event.rules_json));
    setTeamConfig(resolveTeamConfig(event.rules_json));
    setTeamLocked(false);
    setHasTeams(false);

    // Team settings lock once linked rounds hold scores; assume locked if it cannot be checked.
    (async () => {
      const [lockRes, teamsRes] = await Promise.all([
        supabase.rpc('leaderboard_has_linked_scores', { p_leaderboard_id: event.id }),
        supabase.from('cup_teams').select('id', { count: 'exact', head: true }).eq('leaderboard_id', event.id),
      ]);
      setTeamLocked(lockRes.error ? true : !!lockRes.data);
      setHasTeams((teamsRes.count ?? 0) > 0);
    })();

    // Fetch linked rounds' dates so we warn about deleting their day
    (async () => {
      const { data: linked } = await supabase
        .from('leaderboard_rounds')
        .select('round_id')
        .eq('leaderboard_id', event.id);
      const ids = (linked || []).map(l => l.round_id);
      if (ids.length === 0) { setLinkedDates(new Set()); return; }
      const { data: rounds } = await supabase.from('rounds').select('date').in('id', ids);
      setLinkedDates(new Set((rounds || []).map(r => r.date as string)));
    })();
  }, [open, event]);

  const toggleMode = (m: string) =>
    setModes(prev => prev.includes(m) ? prev.filter(x => x !== m) : [...prev, m]);

  const addDay = () => setDays(prev => [...prev, { date: prev[prev.length - 1]?.date || '', label: '' }]);
  const removeDay = (idx: number) => {
    const d = days[idx];
    if (d?.date && linkedDates.has(d.date)) {
      toast.error(trs("No puedes eliminar este día: hay rondas vinculadas con esa fecha."));
      return;
    }
    setDays(prev => prev.filter((_, i) => i !== idx));
  };
  const updateDay = (idx: number, field: 'date' | 'label', value: string) =>
    setDays(prev => prev.map((d, i) => i === idx ? { ...d, [field]: value } : d));

  const sortedDays = useMemo(
    () => [...days].filter(d => d.date).sort((a, b) => a.date.localeCompare(b.date)),
    [days],
  );

  const orphanLinked = useMemo(() => {
    const dayDates = new Set(sortedDays.map(d => d.date));
    return [...linkedDates].filter(d => !dayDates.has(d));
  }, [sortedDays, linkedDates]);

  const handleSave = async () => {
    if (!name.trim() || modes.length === 0 || sortedDays.length < 1) {
      toast.error(trs("Verifica nombre, modalidades y al menos 1 día con fecha"));
      return;
    }
    setSaving(true);
    try {
      const rules: MultiDayRulesJson = {
        days: sortedDays.map((d, i) => ({
          day_number: i + 1,
          date: d.date,
          label: d.label.trim() || undefined,
        })),
        aggregation,
        best_n: aggregation === 'best_n' ? Math.min(bestN, sortedDays.length) : undefined,
        stableford_points: stbPoints,
        // Additive key: written only when teams are on or were configured before.
        ...(teamConfig.enabled || (event.rules_json || {}).team_config != null
          ? { team_config: teamLocked ? (event.rules_json || {}).team_config : teamConfig }
          : {}),
      };
      const { error } = await supabase
        .from('leaderboard_events')
        .update({
          name: name.trim(),
          description: description.trim() || null,
          scoring_modes: modes,
          start_date: sortedDays[0].date,
          end_date: sortedDays[sortedDays.length - 1].date,
          rules_json: rules as unknown as Record<string, any>,
        })
        .eq('id', event.id);
      if (error) throw error;
      toast.success(trs("Configuración actualizada"));
      onSaved?.();
      onOpenChange(false);
    } catch (err: any) {
      if (String(err?.message || '').includes('TEAM_CONFIG_LOCKED_HAS_SCORES')) {
        toast.error(trs("Ya hay scores capturados en rondas vinculadas: esta configuración ya no se puede cambiar."));
      } else {
        toast.error(trs("Error: ") + err.message);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm max-h-[85dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{trs("Editar configuración (Torneo)")}</DialogTitle>
          <DialogDescription>{trs("Ajusta días, modalidades y agregación.")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label>{trs("Nombre *")}</Label>
            <Input value={name} onChange={e => setName(e.target.value)} />
          </div>
          <div>
            <Label>{trs("Descripción")}</Label>
            <Input value={description} onChange={e => setDescription(e.target.value)} />
          </div>

          <div className="space-y-2 border-l-2 border-primary/30 pl-3">
            <Label className="text-xs">{trs("Días del torneo *")}</Label>
            {days.map((day, idx) => {
              const isLinked = day.date && linkedDates.has(day.date);
              return (
                <div key={idx} className="flex items-center gap-1.5">
                  <span className="text-xs w-12 shrink-0">{trs("Día")}{' '}{idx + 1}</span>
                  <Input
                    type="date"
                    value={day.date}
                    onChange={e => updateDay(idx, 'date', e.target.value)}
                    className="h-8 text-xs flex-1"
                  />
                  <Input
                    placeholder={trs("Etiqueta")}
                    value={day.label}
                    onChange={e => updateDay(idx, 'label', e.target.value)}
                    className="h-8 text-xs flex-1"
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6 shrink-0"
                    aria-label={`${trs("Eliminar día")} ${idx + 1}`}
                    onClick={() => removeDay(idx)}
                    disabled={days.length <= 1 || isLinked}
                    title={isLinked ? trs("Hay rondas vinculadas con esta fecha") : undefined}
                  >
                    <X className="h-3 w-3" />
                  </Button>
                </div>
              );
            })}
            <Button variant="outline" size="sm" className="text-xs h-7 w-full" onClick={addDay}>
              <Plus className="h-3 w-3 mr-1" />{' '}{trs("Agregar día")}
            </Button>

            {orphanLinked.length > 0 && (
              <div className="flex items-start gap-1.5 text-[11px] text-amber-700 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 rounded p-2 mt-1">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                <span>
                  Hay rondas vinculadas cuya fecha ya no coincide con ningún día configurado:{' '}
                  <strong>{orphanLinked.join(', ')}</strong>{trs(". No se contabilizarán hasta que sus fechas estén en los días del torneo.")}
                </span>
              </div>
            )}

            <div className="space-y-1 mt-2">
              <Label className="text-xs">{trs("Agregación")}</Label>
              <select
                value={aggregation}
                onChange={e => setAggregation(e.target.value as 'sum' | 'best_n')}
                className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
              >
                <option value="sum">{trs("Suma total de todos los días")}</option>
                <option value="best_n">{trs("Mejores N días")}</option>
              </select>
              {aggregation === 'best_n' && (
                <div className="flex items-center gap-1.5 mt-1">
                  <Label className="text-xs">N =</Label>
                  <Input
                    type="number"
                    min={1}
                    max={sortedDays.length || 1}
                    value={bestN}
                    onChange={e => setBestN(parseInt(e.target.value) || 1)}
                    className="h-7 w-16 text-xs"
                  />
                  <span className="text-[10px] text-muted-foreground">{trs("de")}{' '}{sortedDays.length} {trs("días")}</span>
                </div>
              )}
            </div>
          </div>

          <div>
            <Label>{trs("Modalidades *")}</Label>
            <div className="mt-1 flex flex-col gap-2">
              {MODES.map(m => (
                <label key={m.key} className="flex cursor-pointer items-center gap-2">
                  <Checkbox checked={modes.includes(m.key)} onCheckedChange={() => toggleMode(m.key)} />
                  <span className="text-sm">{trs(String(m.label))}</span>
                </label>
              ))}
            </div>
            {modes.includes('stableford') && (
              <div className="mt-2"><StablefordPointsEditor value={stbPoints} onChange={setStbPoints} /></div>
            )}
          </div>
        </div>
        <TeamConfigFields value={teamConfig} onChange={setTeamConfig} locked={teamLocked} hasTeams={hasTeams} />
        {onOpenPrizes && (
          <PrizesConfigSection prizes={prizes} onOpen={() => { onOpenChange(false); onOpenPrizes(); }} />
        )}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>{trs("Cancelar")}</Button>
          <Button
            disabled={!name.trim() || modes.length === 0 || sortedDays.length < 1 || saving}
            onClick={handleSave}
          >
            {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            {trs("Guardar")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default EditMultiDayConfigDialog;
