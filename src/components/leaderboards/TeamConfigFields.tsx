import { trs } from '@/i18n/tr';
import React from 'react';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Lock } from 'lucide-react';
import { cn } from '@/lib/utils';
import { TEAM_SIZES, type TeamConfig, type TeamSize } from '@/lib/teamStandings';

interface Props {
  value: TeamConfig;
  onChange: (v: TeamConfig) => void;
  /** Scores already exist in linked rounds: the setting can no longer change. */
  locked?: boolean;
  /** Teams are already saved: changing the size restarts them. */
  hasTeams?: boolean;
}

/** "Competencia por equipos" switch + fixed team size (2 / 3 / 4) for multi-day tournaments. */
export const TeamConfigFields: React.FC<Props> = ({ value, onChange, locked = false, hasTeams = false }) => (
  <div className="space-y-2 rounded-md border p-2.5" data-testid="team-config">
    <div className="flex items-center justify-between gap-2">
      <Label htmlFor="team-config-switch" className="text-sm">{trs("Competencia por equipos")}</Label>
      <Switch
        id="team-config-switch"
        checked={value.enabled}
        disabled={locked}
        onCheckedChange={(enabled) => onChange({ ...value, enabled })}
      />
    </div>
    {value.enabled && (
      <div className="space-y-1">
        <p className="text-[11px] text-muted-foreground">{trs("Jugadores por equipo (mismo tamaño para todos)")}</p>
        <div className="flex gap-1.5" role="radiogroup" aria-label={trs("Jugadores por equipo")}>
          {TEAM_SIZES.map((s: TeamSize) => (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={value.team_size === s}
              disabled={locked}
              onClick={() => onChange({ ...value, team_size: s })}
              className={cn(
                'h-8 w-12 rounded-md border text-sm font-semibold transition-colors disabled:opacity-60',
                value.team_size === s
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-input bg-background text-foreground',
              )}
            >
              {s}
            </button>
          ))}
        </div>
        <p className="text-[10px] text-muted-foreground">
          {trs("El resultado del equipo es la suma de sus integrantes. Los equipos se arman en la pestaña Jugadores.")}
        </p>
        {hasTeams && !locked && (
          <p className="text-[10px] text-amber-700">{trs("Cambiar el tamaño reinicia los equipos ya armados.")}</p>
        )}
      </div>
    )}
    {locked && (
      <p className="flex items-start gap-1 text-[10px] text-muted-foreground">
        <Lock className="h-3 w-3 shrink-0 mt-px" />
        {trs("Ya hay scores capturados en rondas vinculadas: esta configuración ya no se puede cambiar.")}
      </p>
    )}
  </div>
);
