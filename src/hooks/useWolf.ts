import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { WolfConfig, WolfHoleState, Player } from '@/types/golf';
import { getWolfPlayerId, computeAmountPerPair, computeEffectiveHoleValue, computeWolfStateHoleValue, resolveWolfHole } from '@/lib/bets/wolf';

export const useWolf = (roundId: string | null, players: Player[]) => {
  const [wolfConfig, setWolfConfig] = useState<WolfConfig | null>(null);
  const [holeStates, setHoleStates] = useState<WolfHoleState[]>([]);
  const [loading, setLoading] = useState(false);

  const fetchData = useCallback(async () => {
    if (!roundId) return;
    setLoading(true);
    try {
      const [{ data: cfg }, { data: states }] = await Promise.all([
        supabase.from('wolf_config').select('*').eq('round_id', roundId).maybeSingle(),
        supabase.from('wolf_hole_state').select('*').eq('round_id', roundId).order('hole_number'),
      ]);
      if (cfg) {
        setWolfConfig({
          roundId:        cfg.round_id,
          holeValue:      cfg.hole_value ?? cfg.amount_per_hole,
          scoringMode:    cfg.scoring_mode as WolfConfig['scoringMode'],
          useHandicap:    cfg.use_handicap,
          timing:         cfg.timing as WolfConfig['timing'],
          carryover:      cfg.carryover,
          playerOrder:    (cfg as any).player_order ?? [],
          participantIds: (cfg as any).participant_ids ?? [],
          playerHandicaps: (cfg as any).player_handicaps ?? [],
        });
      } else {
        setWolfConfig(null);
      }
      const mapped: WolfHoleState[] = (states ?? []).map(s => ({
        roundId: s.round_id,
        holeNumber: s.hole_number,
        wolfPlayerId: s.wolf_player_id,
        partnerIds: s.partner_ids ?? [],
        wentSolo: s.went_solo,
        result: (s.result as WolfHoleState['result']) ?? null,
        effectiveAmount: s.effective_amount ?? null,
        carryoverHoles: Math.max(s.carryover_holes ?? 0, 0),
        redemptionMode: s.redemption_mode === 'normal' || s.redemption_mode === 'all_in' ? s.redemption_mode : undefined,
        allInAmount: s.all_in_amount ?? undefined,
      }));
      // Carry is derived from the CURRENT results of previous holes, not the
      // value frozen when the decision was saved (a previous hole may have
      // been resolved/changed afterwards). Normalize and persist drift.
      if (cfg) {
        const cfgObj = { holeValue: cfg.hole_value ?? cfg.amount_per_hole, carryover: cfg.carryover } as WolfConfig;
        const byHole = new Map(mapped.map(s => [s.holeNumber, s]));
        for (const s of mapped) {
          let carry = 0;
          if (cfg.carryover && s.redemptionMode !== 'all_in') {
            for (let h = s.holeNumber - 1; h >= 1; h--) {
              if (byHole.get(h)?.result === 'tied') carry++;
              else break;
            }
          }
          s.carryoverHoles = carry;
          const hv = computeWolfStateHoleValue(cfgObj, s);
          const participantCount = cfg.participant_ids?.length || players.length;
          const teamSize = 1 + s.partnerIds.length;
          const rivalCount = participantCount - teamSize;
          // Neto por jugador del lado Loba, igual que buildWolfHoleDetails.
          s.effectiveAmount = s.redemptionMode === 'all_in'
            ? hv / Math.max(teamSize, 1)
            : computeAmountPerPair(cfgObj, s.carryoverHoles ?? 0, s.wentSolo, teamSize, rivalCount) * Math.max(rivalCount, 1);
          // Derived values stay local; merely viewing a round must not write it.

        }
      }
      setHoleStates(mapped);
    } finally {
      setLoading(false);
    }
  }, [roundId, players.length]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const saveConfig = useCallback(async (cfg: Omit<WolfConfig, 'roundId'>) => {
    if (!roundId) return;
    const { error } = await supabase.from('wolf_config').upsert({
      round_id:        roundId,
      hole_value:      cfg.holeValue,
      scoring_mode:    cfg.scoringMode,
      use_handicap:    cfg.useHandicap,
      timing:          cfg.timing,
      carryover:       cfg.carryover,
      player_order:    cfg.playerOrder ?? [],
      participant_ids: cfg.participantIds ?? [],
      player_handicaps: cfg.playerHandicaps ?? [],
    } as any, { onConflict: 'round_id' });
    if (error) throw error;
    await fetchData();
  }, [roundId, fetchData]);

  const saveDecision = useCallback(async (holeNumber: number, wolfPlayerId: string, partnerIds: string[], wentSolo: boolean, redemptionMode?: 'normal' | 'all_in', allInAmount?: number) => {
    if (!roundId || !wolfConfig) return;
    // Validate: wolfPlayerId and partnerIds must belong to participantIds
    const validIds = new Set(wolfConfig.participantIds ?? []);
    if (validIds.size > 0) {
      if (!validIds.has(wolfPlayerId)) {
        console.warn(`[useWolf] wolfPlayerId ${wolfPlayerId} not in participantIds, skipping save`);
        return;
      }
      for (const pid of partnerIds) {
        if (!validIds.has(pid)) {
          console.warn(`[useWolf] partnerId ${pid} not in participantIds, skipping save`);
          return;
        }
      }
      if (partnerIds.includes(wolfPlayerId)) {
        console.warn(`[useWolf] wolfPlayerId cannot be its own partner, skipping save`);
        return;
      }
    }
    let carryoverHoles = 0;
    if (wolfConfig.carryover && redemptionMode !== 'all_in') {
      for (let h = holeNumber - 1; h >= 1; h--) {
        const prev = holeStates.find(s => s.holeNumber === h);
        if (prev?.result === 'tied') carryoverHoles++;
        else break;
      }
    }
    const effectiveHoleValue = computeWolfStateHoleValue(wolfConfig, {
      roundId, holeNumber, wolfPlayerId, partnerIds, wentSolo,
      redemptionMode, allInAmount, carryoverHoles, result: null, effectiveAmount: null,
    });
    const { error } = await supabase.from('wolf_hole_state').upsert({
      round_id: roundId,
      hole_number: holeNumber,
      wolf_player_id: wolfPlayerId,
      partner_ids: partnerIds,
      went_solo: wentSolo,
      result: null,
      effective_hole_value: effectiveHoleValue,
      redemption_mode: redemptionMode ?? null,
      all_in_amount: redemptionMode === 'all_in' ? Math.abs(allInAmount ?? 0) : null,
      carryover_holes: carryoverHoles,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'round_id,hole_number' });

    if (error) throw error;

    // Auto-resolve: if all players have confirmed scores for this hole, compute result
    if (players.length >= 4) {
      const { data: roundPlayers } = await supabase
        .from('round_players')
        .select('id, profile_id')
        .eq('round_id', roundId);
      if (roundPlayers) {
        const rpIds = roundPlayers.map(rp => rp.id);
        const { data: holeScores } = await supabase
          .from('hole_scores')
          .select('round_player_id, confirmed, strokes')
          .eq('hole_number', holeNumber)
          .in('round_player_id', rpIds);
        const allConfirmed = holeScores && rpIds.every(rpId => {
          const hs = holeScores.find(s => s.round_player_id === rpId);
          return hs?.confirmed && hs?.strokes;
        });
        if (allConfirmed) {
          // Build scores map and call resolveWolfHole
          const wolfTeam = [wolfPlayerId, ...partnerIds];
          const rivalTeam = (wolfConfig.participantIds ?? []).filter(id => !wolfTeam.includes(id));
          // We need course data - fetch it
          const { data: round } = await supabase
            .from('rounds')
            .select('course_id, starting_hole')
            .eq('id', roundId)
            .single();
          if (round) {
            const { data: courseHoles } = await supabase
              .from('course_holes')
              .select('*')
              .eq('course_id', round.course_id)
              .order('hole_number');
            if (courseHoles && courseHoles.length > 0) {
              const course = {
                id: round.course_id,
                name: '',
                location: '',
                holes: courseHoles.map(h => ({
                  number: h.hole_number,
                  par: h.par,
                  handicapIndex: h.stroke_index,
                  yards: h.yards_white ?? 0,
                })),
              };
              // Build player scores map from DB
              const scoresMap = new Map<string, { holeNumber: number; strokes: number; confirmed: boolean }[]>();
              for (const rp of roundPlayers) {
                const profileId = rp.profile_id;
                if (!profileId) continue;
                const playerPlayer = players.find(p => p.profileId === profileId || p.id === rp.id);
                const pid = playerPlayer?.id ?? rp.id;
                const rpScores = (holeScores ?? []).filter(s => s.round_player_id === rp.id);
                scoresMap.set(pid, rpScores.map(s => ({
                  holeNumber,
                  strokes: s.strokes ?? 0,
                  confirmed: s.confirmed,
                })));
              }
              // Convert to the format resolveWolfHole expects
              const playerScoresMap = new Map<string, any[]>();
              scoresMap.forEach((scores, pid) => {
                playerScoresMap.set(pid, scores.map(s => ({
                  holeNumber: s.holeNumber,
                  strokes: s.strokes,
                  confirmed: s.confirmed,
                  putts: 0,
                  markers: {},
                  strokesReceived: 0,
                })));
              });
              const resolved = resolveWolfHole(wolfTeam, rivalTeam, holeNumber, players, playerScoresMap, course as any, wolfConfig, round.starting_hole === 10 ? 10 : 1);
              const result = resolved.winner === 'wolf' ? 'won' : resolved.winner === 'rival' ? 'lost' : 'tied';
              await supabase.from('wolf_hole_state').update({
                result,
                updated_at: new Date().toISOString(),
              }).eq('round_id', roundId).eq('hole_number', holeNumber);
            }
          }
        }
      }
    }

    await fetchData();
  }, [roundId, wolfConfig, holeStates, fetchData, players]);

  const resolveHole = useCallback(async (holeNumber: number, result: 'won' | 'lost' | 'tied') => {
    if (!roundId) return;
    await supabase.from('wolf_hole_state').update({
      result,
      updated_at: new Date().toISOString(),
    }).eq('round_id', roundId).eq('hole_number', holeNumber);
    await fetchData();
  }, [roundId, fetchData]);

  const revertDecision = useCallback(async (holeNumber: number) => {
    if (!roundId) return;
    await supabase.from('wolf_hole_state').delete().eq('round_id', roundId).eq('hole_number', holeNumber);
    await fetchData();
  }, [roundId, fetchData]);

  const recalculateHole = useCallback(async (holeNumber: number) => {
    if (!roundId || !wolfConfig) return;
    const state = holeStates.find(s => s.holeNumber === holeNumber);
    if (!state) return;
    const wolfTeam = [state.wolfPlayerId, ...state.partnerIds];
    const participantPlayers = wolfConfig.participantIds?.length
      ? players.filter(p => wolfConfig.participantIds?.includes(p.id))
      : players;
    const rivalTeam = participantPlayers.filter(p => !wolfTeam.includes(p.id)).map(p => p.id);
    const { data: round } = await supabase.from('rounds').select('course_id, starting_hole').eq('id', roundId).single();
    if (!round) return;
    const { data: courseHoles } = await supabase.from('course_holes').select('*').eq('course_id', round.course_id).order('hole_number');
    if (!courseHoles?.length) return;
    const course = {
      id: round.course_id, name: '', location: '',
      holes: courseHoles.map(h => ({ number: h.hole_number, par: h.par, handicapIndex: h.stroke_index, yards: h.yards_white ?? 0 })),
    };
    const { data: roundPlayers } = await supabase.from('round_players').select('id, profile_id').eq('round_id', roundId);
    if (!roundPlayers) return;
    const rpIds = roundPlayers.map(rp => rp.id);
    const { data: holeScores } = await supabase.from('hole_scores').select('round_player_id, confirmed, strokes').eq('hole_number', holeNumber).in('round_player_id', rpIds);
    if (!holeScores) return;
    const playerScoresMap = new Map<string, any[]>();
    for (const rp of roundPlayers) {
      const playerPlayer = players.find(p => p.profileId === rp.profile_id || p.id === rp.id);
      const pid = playerPlayer?.id ?? rp.id;
      const rpScores = holeScores.filter(s => s.round_player_id === rp.id);
      playerScoresMap.set(pid, rpScores.map(s => ({ holeNumber, strokes: s.strokes ?? 0, confirmed: s.confirmed, putts: 0, markers: {}, strokesReceived: 0 })));
    }
    const resolved = resolveWolfHole(wolfTeam, rivalTeam, holeNumber, players, playerScoresMap, course as any, wolfConfig, round.starting_hole === 10 ? 10 : 1);
    const result = resolved.winner === 'wolf' ? 'won' : resolved.winner === 'rival' ? 'lost' : 'tied';
    await supabase.from('wolf_hole_state').update({ result, updated_at: new Date().toISOString() }).eq('round_id', roundId).eq('hole_number', holeNumber);
    await fetchData();
  }, [roundId, wolfConfig, holeStates, fetchData, players]);

  const getCurrentWolfId = useCallback((holeNumber: number) => {
    if (!wolfConfig || players.length < 4) return null;
    const order = wolfConfig.playerOrder.length > 0 ? wolfConfig.playerOrder : undefined;
    return getWolfPlayerId(holeNumber, players, order);
  }, [wolfConfig, players]);

  const getHoleState = useCallback((holeNumber: number) =>
    holeStates.find(s => s.holeNumber === holeNumber) ?? null, [holeStates]);

  return { wolfConfig, holeStates, loading, isActive: !!wolfConfig, saveConfig, saveDecision, resolveHole, revertDecision, recalculateHole, getCurrentWolfId, getHoleState };
};
