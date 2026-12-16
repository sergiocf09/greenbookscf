import { trs } from '@/i18n/tr';
import React, { useState, useEffect, useCallback } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { PlayerAvatar } from '@/components/PlayerAvatar';
import { Player, PlayerGroup } from '@/types/golf';
import { buildGuestNameSet, normalizeGuestName } from '@/lib/rosterNames';
import { supabase } from '@/integrations/supabase/client';
import { useLeaderboards, useLeaderboardDetail } from '@/hooks/useLeaderboards';
import { getAllPlayersFromAllGroups } from '@/components/GroupSelector';
import { Loader2, Search, Trophy, ChevronRight, ArrowLeft, Check } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { calculateCourseHandicap } from '@/lib/usgaHandicap';

interface LinkRoundToLeaderboardDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  roundId: string | null;
  players: Player[];
  playerGroups: PlayerGroup[];
  profileId?: string;
  preselectedLeaderboardId?: string | null;
}

type Step = 'select-leaderboard' | 'select-participants' | 'select-cup-match';

export const LinkRoundToLeaderboardDialog: React.FC<LinkRoundToLeaderboardDialogProps> = ({
  open,
  onOpenChange,
  roundId,
  players,
  playerGroups,
  profileId,
  preselectedLeaderboardId,
}) => {
  const { events, loading: loadingEvents, joinByCode } = useLeaderboards();
  const [step, setStep] = useState<Step>('select-leaderboard');
  const [selectedLeaderboardId, setSelectedLeaderboardId] = useState<string | null>(null);
  const [joinCode, setJoinCode] = useState('');
  const [searching, setSearching] = useState(false);

  // Participant selection — deduplicate the player list so the same person
  // appearing in multiple groups (e.g. when the round is also linked to
  // another leaderboard whose participants overlap) is only shown once.
  // Key by profileId when available, otherwise by lower-cased trimmed name.
  const allPlayers = React.useMemo(() => {
    const raw = getAllPlayersFromAllGroups(players, playerGroups);
    const seen = new Set<string>();
    const out: typeof raw = [];
    for (const p of raw) {
      const key = p.profileId
        ? `pid:${p.profileId}`
        : `name:${(p.name || '').trim().toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(p);
    }
    return out;
  }, [players, playerGroups]);

  const [selectedPlayerIds, setSelectedPlayerIds] = useState<Set<string>>(new Set());
  const [handicaps, setHandicaps] = useState<Map<string, number>>(new Map());
  const [submitting, setSubmitting] = useState(false);
  const [openMatches, setOpenMatches] = useState<any[]>([]);
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [linkingRoundId, setLinkingRoundId] = useState<string | null>(null);
  const [roundDate, setRoundDate] = useState<string | null>(null);
  const [selectedDayNumber, setSelectedDayNumber] = useState<number | null>(null);
  const [confirmMismatch, setConfirmMismatch] = useState(false);


  // Fetch round date once for multi-day targeting feedback
  useEffect(() => {
    if (!roundId) { setRoundDate(null); return; }
    (async () => {
      const { data } = await supabase.from('rounds').select('date').eq('id', roundId).single();
      setRoundDate((data as any)?.date ?? null);
    })();
  }, [roundId]);

  const {
    event: selectedEvent,
    participants: existingParticipants,
    addParticipant,
    linkRound,
  } = useLeaderboardDetail(selectedLeaderboardId);

  // Build a quick-lookup of who is already a participant in the selected
  // leaderboard so we can pre-deselect them (avoids accidentally adding
  // duplicates and gives the user a clear "already here" signal).
  const existingKeys = React.useMemo(() => {
    const s = new Set<string>();
    for (const ep of existingParticipants) {
      if (ep.profile_id) s.add(`pid:${ep.profile_id}`);
      else if (ep.display_name) s.add(`name:${ep.display_name.trim().toLowerCase()}`);
    }
    return s;
  }, [existingParticipants]);

  const playerKey = (p: { profileId?: string | null; name: string }) =>
    p.profileId
      ? `pid:${p.profileId}`
      : `name:${(p.name || '').trim().toLowerCase()}`;

  // Reset on open — pre-select only those NOT already in the leaderboard.
  useEffect(() => {
    if (open) {
      if (preselectedLeaderboardId) {
        setSelectedLeaderboardId(preselectedLeaderboardId);
        setStep('select-participants');
      } else {
        setStep('select-leaderboard');
        setSelectedLeaderboardId(null);
      }
      setJoinCode('');
      setSelectedDayNumber(null);
      setConfirmMismatch(false);
      setSelectedPlayerIds(
        new Set(
          allPlayers
            .filter(p => !existingKeys.has(playerKey(p)))
            .map(p => p.id),
        ),
      );
      setHandicaps(new Map(allPlayers.map(p => [p.id, Math.round(Number(p.handicap) || 0)])));
      // Default to the WHS Course Handicap (integer) per player's tee, as in setup.
      if (roundId) {
        (async () => {
          const { data: round } = await supabase.from('rounds').select('course_id, tee_color').eq('id', roundId).single();
          if (!round) return;
          const [{ data: tees }, { data: holes }] = await Promise.all([
            supabase.from('course_tees').select('tee_color, course_rating, slope_rating').eq('course_id', (round as any).course_id),
            supabase.from('course_holes').select('par').eq('course_id', (round as any).course_id),
          ]);
          const par = (holes || []).reduce((s: number, h: any) => s + (h.par || 0), 0) || 72;
          const norm = (c?: string | null) => (c || '').trim().toLowerCase();
          setHandicaps(new Map(allPlayers.map(p => {
            const idx = Number(p.handicap) || 0;
            const tee = (tees || []).find((t: any) => norm(t.tee_color) === norm(p.teeColor || (round as any).tee_color));
            const ch = Number.isInteger(idx) || !tee
              ? Math.round(idx)
              : calculateCourseHandicap(idx, Number(tee.slope_rating), Number(tee.course_rating), par);
            return [p.id, ch];
          })));
        })();
      }
    }
  }, [open, allPlayers, existingKeys, preselectedLeaderboardId, roundId]);

  const handleSelectLeaderboard = useCallback((leaderboardId: string) => {
    setSelectedLeaderboardId(leaderboardId);
    setStep('select-participants');
  }, []);

  const handleJoinByCode = useCallback(async () => {
    if (!joinCode.trim()) return;
    setSearching(true);
    const result = await joinByCode(joinCode.trim());
    setSearching(false);
    if (result) {
      handleSelectLeaderboard(result.id);
    }
  }, [joinCode, joinByCode, handleSelectLeaderboard]);

  const togglePlayer = (playerId: string) => {
    setSelectedPlayerIds(prev => {
      const next = new Set(prev);
      if (next.has(playerId)) next.delete(playerId);
      else next.add(playerId);
      return next;
    });
  };

  const updateHandicap = (playerId: string, value: number) => {
    setHandicaps(prev => new Map(prev).set(playerId, value));
  };

  const handleSubmit = async () => {
    if (!selectedLeaderboardId || !roundId) return;
    setSubmitting(true);

    try {
      // Multi-day: if user picked a day with a different date than the round,
      // align the round's date to the selected day so the engine maps it correctly.
      const isMd = (selectedEvent as any)?.competition_type === 'multi_day';
      const mdDays = isMd
        ? ((selectedEvent?.rules_json as any)?.days as Array<{day_number:number;date:string;label?:string}> | undefined) || []
        : [];
      if (isMd && selectedDayNumber) {
        const chosen = mdDays.find(d => d.day_number === selectedDayNumber);
        if (chosen && chosen.date && chosen.date !== roundDate) {
          const { error: dErr } = await supabase
            .from('rounds')
            .update({ date: chosen.date })
            .eq('id', roundId);
          if (dErr) throw dErr;
          setRoundDate(chosen.date);
        }
      }

      // Link the round first (idempotent)
      await linkRound(roundId);


      // Fetch fresh participants from backend (avoid stale state when re-linking)
      const { data: currentParts, error: partsErr } = await supabase
        .from('leaderboard_participants')
        .select('profile_id, guest_name')
        .eq('leaderboard_id', selectedLeaderboardId)
        .eq('is_active', true);
      if (partsErr) throw partsErr;

      const current = currentParts ?? [];
      const existingProfileIds = new Set(current.map((p: any) => p.profile_id).filter(Boolean));
      // Normalized: the database keeps guest names unique per tournament ignoring case/accents/spaces.
      const existingGuestNames = buildGuestNameSet(
        current.filter((p: any) => !p.profile_id && p.guest_name).map((p: any) => p.guest_name),
      );

      // Build batch of new participants — split profile-based vs guest-based
      const profileRows: any[] = [];
      const guestRows: any[] = [];

      for (const player of allPlayers) {
        if (!selectedPlayerIds.has(player.id)) continue;

        if (player.profileId) {
          if (existingProfileIds.has(player.profileId)) continue;
          profileRows.push({
            leaderboard_id: selectedLeaderboardId,
            profile_id: player.profileId,
            guest_name: null,
            guest_initials: null,
            guest_color: null,
            handicap_for_leaderboard: Math.round(handicaps.get(player.id) ?? player.handicap),
            match_handicap: Math.round(handicaps.get(player.id) ?? player.handicap),
            source_round_id: roundId,
          });
        } else {
          if (existingGuestNames.has(normalizeGuestName(player.name))) continue;
          guestRows.push({
            leaderboard_id: selectedLeaderboardId,
            profile_id: null,
            guest_name: player.name,
            guest_initials: player.initials,
            guest_color: player.color,
            handicap_for_leaderboard: Math.round(handicaps.get(player.id) ?? player.handicap),
            match_handicap: Math.round(handicaps.get(player.id) ?? player.handicap),
            source_round_id: roundId,
          });
        }
      }

      // Use upsert with ignoreDuplicates to handle race conditions safely
      if (profileRows.length > 0) {
        const { error: insertErr } = await supabase
          .from('leaderboard_participants')
          .upsert(profileRows, {
            onConflict: 'leaderboard_id,profile_id',
            ignoreDuplicates: true,
          });
        if (insertErr) throw insertErr;
      }

      if (guestRows.length > 0) {
        const { error: insertErr } = await supabase
          .from('leaderboard_participants')
          .insert(guestRows);
        if (insertErr) throw insertErr;
      }

      // Check if Teams Cup → auto-link round to ALL unlinked matches so live results compute
      const { data: eventData } = await supabase
        .from('leaderboard_events')
        .select('competition_type')
        .eq('id', selectedLeaderboardId)
        .single();

      if ((eventData as any)?.competition_type === 'teams_cup') {
        const { error: cupErr } = await supabase
          .from('cup_matches')
          .update({ round_id: roundId, status: 'active' } as any)
          .eq('leaderboard_id', selectedLeaderboardId)
          .is('round_id', null);
        if (cupErr) {
          // Non-fatal: still consider the leaderboard linked
          console.warn('No se pudieron vincular automáticamente todos los matches:', cupErr);
        }
      }

      toast.success(trs("Ronda vinculada al leaderboard"));
      onOpenChange(false);
    } catch (err: any) {
      toast.error(trs("Error: ") + err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleLinkMatch = async () => {
    if (selectedMatchId && linkingRoundId) {
      await supabase.from('cup_matches')
        .update({ round_id: linkingRoundId, status: 'active' } as any)
        .eq('id', selectedMatchId);
      toast.success(trs("Ronda vinculada al match"));
    } else {
      toast.success(trs("Ronda vinculada al leaderboard"));
    }
    onOpenChange(false);
  };

  const getMatchPlayerName = (participantId: string | null) => {
    if (!participantId) return '—';
    const part = existingParticipants.find(p => p.id === participantId);
    return part?.display_name || '—';
  };

  const activeEvents = events.filter(e => e.status === 'active');

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm max-h-[85vh] overflow-hidden flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {step === 'select-participants' && (
              <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => setStep('select-leaderboard')}>
                <ArrowLeft className="h-4 w-4" />
              </Button>
            )}
            <Trophy className="h-5 w-5 text-amber-500" />
            {step === 'select-leaderboard' ? trs("Unir Ronda a Leaderboard") : trs("Seleccionar Participantes")}
          </DialogTitle>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto space-y-3">
          {step === 'select-leaderboard' && (
            <>
              {/* Join by code */}
              <div className="space-y-2">
                <Label className="text-xs text-muted-foreground">{trs("Buscar por código")}</Label>
                <div className="flex gap-2">
                  <Input
                    placeholder="Ej: a1b2c3"
                    value={joinCode}
                    onChange={e => setJoinCode(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && handleJoinByCode()}
                    className="flex-1"
                  />
                  <Button size="sm" onClick={handleJoinByCode} disabled={!joinCode.trim() || searching}>
                    {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                  </Button>
                </div>
              </div>

              {/* Active leaderboards list */}
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">{trs("O selecciona uno existente")}</Label>
                {loadingEvents ? (
                  <div className="flex justify-center py-6">
                    <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                  </div>
                ) : activeEvents.length === 0 ? (
                  <p className="text-sm text-muted-foreground text-center py-6">
                    {trs("No hay leaderboards activos")}
                  </p>
                ) : (
                  activeEvents.map(ev => {
                    const isMd = (ev as any).competition_type === 'multi_day';
                    const mdDays = isMd ? ((ev.rules_json as any)?.days as Array<{date:string}> | undefined) : undefined;
                    return (
                      <button
                        key={ev.id}
                        onClick={() => handleSelectLeaderboard(ev.id)}
                        className="w-full flex items-center justify-between p-3 rounded-lg border border-border hover:bg-muted/50 transition-colors text-left"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-sm flex items-center gap-1.5">
                            <span className="truncate">{ev.name}</span>
                            {isMd && (
                              <span className="text-[9px] bg-primary/10 text-primary px-1.5 py-0.5 rounded-full font-semibold uppercase shrink-0">
                                Multi-día · {mdDays?.length ?? 0}d
                              </span>
                            )}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            #{ev.code} · {ev.scoring_modes.map(m =>
                              m === 'gross' ? 'Gross' : m === 'net' ? 'Neto' : 'Stb'
                            ).join(' · ')}
                          </p>
                        </div>
                        <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
                      </button>
                    );
                  })
                )}
              </div>
            </>
          )}

          {step === 'select-participants' && (
            selectedEvent ? (
              (() => {
                const isMd = (selectedEvent as any).competition_type === 'multi_day';
                const mdDays = isMd
                  ? ((selectedEvent.rules_json as any)?.days as Array<{day_number:number;date:string;label?:string}> | undefined) || []
                  : [];
                const effectiveDay = mdDays.find(d => d.day_number === selectedDayNumber) || null;
                const mismatch = isMd && effectiveDay && roundDate && effectiveDay.date !== roundDate;
                // Always require explicit manual day selection for multi-day
                const mdBlock = isMd && !effectiveDay;
                return (
                  <>
                    <div className="bg-muted/50 rounded-lg p-3">
                      <p className="font-medium text-sm">{selectedEvent.name}</p>
                      <p className="text-xs text-muted-foreground">
                        #{selectedEvent.code} · {selectedEvent.scoring_modes.map(m =>
                          m === 'gross' ? 'Gross' : m === 'net' ? 'Neto' : 'Stb'
                        ).join(' · ')}
                      </p>
                    </div>

                    {isMd && (
                      <div className="rounded-lg border border-border p-3 space-y-2">
                        <p className="text-xs font-semibold">{trs("¿A qué día del torneo se vinculará la ronda?")}</p>
                        <p className="text-[11px] text-muted-foreground">
                          Selecciona manualmente. Fecha de tu ronda: <strong>{roundDate || '—'}</strong>
                        </p>
                        <div className="grid grid-cols-1 gap-1.5">
                          {mdDays.map(d => {
                            const isSel = selectedDayNumber === d.day_number;
                            const isMatch = d.date === roundDate;
                            return (
                              <button
                                key={d.day_number}
                                type="button"
                                onClick={() => setSelectedDayNumber(d.day_number)}
                                className={cn(
                                  "text-left text-xs px-2.5 py-2 rounded-md border transition-colors",
                                  isSel ? "border-primary bg-primary/10" : "border-border hover:bg-muted/50"
                                )}
                              >
                                <span className="font-semibold">{trs("Día")}{' '}{d.day_number}</span>
                                {d.label ? <span className="text-muted-foreground"> · {d.label}</span> : null}
                                <span className="text-muted-foreground"> · {d.date}</span>
                                {isMatch && (
                                  <span className="ml-2 text-[10px] text-primary font-semibold">{trs("coincide con tu fecha")}</span>
                                )}
                              </button>
                            );
                          })}
                        </div>

                        {mismatch && effectiveDay && (
                          <div className="rounded-md border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-900 p-2.5 text-[11px]">
                            <p className="text-amber-800 dark:text-amber-200">
                              {trs("⚠ Tu ronda es del")}{' '}<strong>{roundDate}</strong> {trs("pero la estás vinculando al Día")}{' '}{effectiveDay.day_number} (<strong>{effectiveDay.date}</strong>). Al vincular, ajustaremos la fecha de la ronda al día seleccionado.
                            </p>
                          </div>
                        )}
                      </div>
                    )}



                    <div className="space-y-2">
                      <Label className="text-xs text-muted-foreground">
                        {trs("Selecciona jugadores y asigna handicap para el leaderboard")}
                      </Label>
                      {allPlayers.map(player => {
                        const isSelected = selectedPlayerIds.has(player.id);
                        const hcp = handicaps.get(player.id) ?? player.handicap;
                        const alreadyIn = existingKeys.has(playerKey(player));

                        return (
                          <div
                            key={player.id}
                            className="flex items-center gap-2 p-2 rounded-lg border border-border"
                          >
                            <Checkbox
                              checked={isSelected}
                              onCheckedChange={() => togglePlayer(player.id)}
                            />
                            <PlayerAvatar
                              initials={player.initials}
                              background={player.color}
                              size="sm"
                              isLoggedInUser={player.profileId === profileId}
                            />
                            <div className="flex-1 min-w-0">
                              <span className="text-sm font-medium truncate block">{player.name}</span>
                              {alreadyIn && (
                                <span className="text-[10px] text-muted-foreground italic">
                                  {trs("Ya está en este leaderboard")}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1">
                              <span className="text-xs text-muted-foreground">Hcp:</span>
                              <Input
                                type="number"
                                value={hcp}
                                onChange={e => updateHandicap(player.id, Math.round(parseFloat(e.target.value) || 0))}
                                className="w-16 h-7 text-center text-sm"
                                disabled={!isSelected}
                                step="1"
                                inputMode="numeric"
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <Button
                      onClick={handleSubmit}
                      disabled={selectedPlayerIds.size === 0 || submitting || mdBlock}
                      className="w-full"
                    >
                      {submitting ? (
                        <Loader2 className="h-4 w-4 animate-spin mr-2" />
                      ) : (
                        <Check className="h-4 w-4 mr-2" />
                      )}
                      Vincular {selectedPlayerIds.size} jugador{selectedPlayerIds.size !== 1 ? 'es' : ''}
                    </Button>
                  </>
                );
              })()
            ) : (
              <div className="flex justify-center py-10">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              </div>
            )
          )}

          {step === 'select-cup-match' && (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">
                {trs("¿Vincular esta ronda a algún match de la Teams Cup?")}
              </p>
              {openMatches.map((m: any) => (
                <button
                  key={m.id}
                  onClick={() => setSelectedMatchId(m.id === selectedMatchId ? null : m.id)}
                  className={`w-full flex items-center justify-between p-3 rounded-lg border transition-colors text-left ${
                    selectedMatchId === m.id ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50'
                  }`}
                >
                  <div className="text-sm">
                    <span className="font-medium">{getMatchPlayerName(m.player_a1_id)}</span>
                    <span className="text-muted-foreground mx-1.5">{trs("vs")}</span>
                    <span className="font-medium">{getMatchPlayerName(m.player_b1_id)}</span>
                  </div>
                  {selectedMatchId === m.id && <Check className="h-4 w-4 text-primary" />}
                </button>
              ))}
              <div className="flex gap-2">
                <Button variant="outline" className="flex-1" onClick={handleLinkMatch}>
                  {selectedMatchId ? trs("Vincular al match") : trs("No vincular ahora")}
                </Button>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};
