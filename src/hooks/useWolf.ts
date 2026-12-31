import { useState, useEffect, useCallback, useMemo } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Player, WolfConfig, WolfHoleState } from '@/types/golf';
import { getWolfPlayerId, countWolfCarry, computeWolfStateHoleValue, resolveWolfHole } from '@/lib/bets/wolf';
import {
  buildWolfGroups,
  getWolfGroupPlayers,
  type WolfGroupData,
} from '@/lib/bets/wolfGroups';

export const useWolf = (roundId: string | null, players: Player[], startingHole: 1 | 10 = 1) => {
  const [configRows, setConfigRows] = useState<any[]>([]);
  const [stateRows, setStateRows] = useState<any[]>([]);
  const [mainGroupId, setMainGroupId] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(false);

  const fetchData = useCallback(async () => {
    if (!roundId) {
      setConfigRows([]);
      setStateRows([]);
      setMainGroupId(undefined);
      return;
    }
    setLoading(true);
    try {
      const [cfgResult, statesResult, groupsResult] = await Promise.all([
        supabase.from('wolf_config').select('*').eq('round_id', roundId),
        supabase.from('wolf_hole_state').select('*').eq('round_id', roundId).order('hole_number'),
        supabase.from('round_groups').select('id, group_number').eq('round_id', roundId),
      ]);
      if (cfgResult.error) throw cfgResult.error;
      if (statesResult.error) throw statesResult.error;
      const nextMainGroupId = (groupsResult.data ?? []).find((g: any) => g.group_number === 1)?.id
        ?? (cfgResult.data ?? []).find((c: any) => c.group_id)?.group_id;
      setMainGroupId(nextMainGroupId ?? undefined);
      setConfigRows(cfgResult.data ?? []);
      setStateRows(statesResult.data ?? []);
    } catch (error) {
      console.error('[useWolf] Error fetching wolf data:', error);
    } finally {
      setLoading(false);
    }
  }, [roundId]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const wolfGroups = useMemo<WolfGroupData[]>(
    () => buildWolfGroups(configRows, stateRows, players, mainGroupId, startingHole),
    [configRows, stateRows, players, mainGroupId, startingHole],
  );

  const resolveGroupId = useCallback((groupId?: string) => {
    if (groupId === 'main') return mainGroupId;
    return groupId ?? mainGroupId;
  }, [mainGroupId]);

  const getWolfGroup = useCallback((groupId?: string): WolfGroupData | undefined => {
    const targetGroupId = resolveGroupId(groupId);
    return wolfGroups.find(group => group.groupId === targetGroupId)
      ?? (groupId === undefined && !mainGroupId ? wolfGroups[0] : undefined);
  }, [resolveGroupId, wolfGroups, mainGroupId]);

  const getWolfConfig = useCallback((groupId?: string): WolfConfig | null =>
    getWolfGroup(groupId)?.config ?? null, [getWolfGroup]);

  const getHoleStates = useCallback((groupId?: string): WolfHoleState[] =>
    getWolfGroup(groupId)?.holeStates ?? [], [getWolfGroup]);

  const wolfConfig = getWolfConfig();
  const holeStates = getHoleStates();

  const saveConfig = useCallback(async (cfg: Omit<WolfConfig, 'roundId' | 'groupId'>, groupId?: string) => {
    if (!roundId) return;
    const targetGroupId = resolveGroupId(groupId);
    const dbGroupId = targetGroupId && targetGroupId !== 'main' ? targetGroupId : null;
    const payload = {
      round_id: roundId,
      group_id: dbGroupId,
      hole_value: cfg.holeValue,
      scoring_mode: cfg.scoringMode,
      use_handicap: cfg.useHandicap,
      timing: cfg.timing,
      carryover: cfg.carryover,
      player_order: cfg.playerOrder ?? [],
      participant_ids: cfg.participantIds ?? [],
      player_handicaps: cfg.playerHandicaps ?? [],
    };

    if (dbGroupId) {
      const { error } = await supabase.from('wolf_config').upsert(payload as any, {
        onConflict: 'round_id,group_id',
      });
      if (error) throw error;
    } else {
      // Compatibility fallback for a legacy round without round_groups.
      const { data: existing } = await supabase.from('wolf_config')
        .select('id').eq('round_id', roundId).is('group_id', null).maybeSingle();
      const { error } = existing?.id
        ? await supabase.from('wolf_config').update(payload as any).eq('id', existing.id)
        : await supabase.from('wolf_config').insert(payload as any);
      if (error) throw error;
    }
    await fetchData();
  }, [roundId, resolveGroupId, fetchData]);

  const updateHoleResult = useCallback(async (
    holeNumber: number,
    result: 'won' | 'lost' | 'tied',
    groupId?: string,
  ) => {
    if (!roundId) return;
    const targetGroupId = resolveGroupId(groupId);
    let query = supabase.from('wolf_hole_state').update({
      result,
      updated_at: new Date().toISOString(),
    }).eq('round_id', roundId).eq('hole_number', holeNumber);
    query = targetGroupId ? query.eq('group_id', targetGroupId) : query.is('group_id', null);
    const { error } = await query;
    if (error) throw error;
  }, [roundId, resolveGroupId]);

  const resolveFromDatabase = useCallback(async (
    holeNumber: number,
    groupId: string | undefined,
    config: WolfConfig,
    wolfPlayerId: string,
    partnerIds: string[],
  ) => {
    if (!roundId) return;
    const targetGroupId = resolveGroupId(groupId);
    const groupPlayers = getWolfGroupPlayers(players, targetGroupId, mainGroupId);
    if (groupPlayers.length < 4) return;

    const { data: roundPlayers } = await supabase
      .from('round_players')
      .select('id, profile_id, group_id')
      .eq('round_id', roundId);
    if (!roundPlayers) return;

    const relevantRoundPlayers = roundPlayers.filter((rp: any) => {
      if (targetGroupId && rp.group_id) return rp.group_id === targetGroupId;
      return groupPlayers.some(p => p.id === rp.id || (!!p.profileId && p.profileId === rp.profile_id));
    });
    const rpIds = relevantRoundPlayers.map((rp: any) => rp.id);
    if (rpIds.length === 0) return;

    const { data: holeScores } = await supabase
      .from('hole_scores')
      .select('round_player_id, confirmed, strokes')
      .eq('hole_number', holeNumber)
      .in('round_player_id', rpIds);
    const allConfirmed = holeScores && rpIds.every((rpId: string) => {
      const hs = holeScores.find((s: any) => s.round_player_id === rpId);
      return hs?.confirmed && typeof hs?.strokes === 'number';
    });
    if (!allConfirmed) return;

    const { data: round } = await supabase.from('rounds').select('course_id').eq('id', roundId).single();
    if (!round) return;
    const { data: courseHoles } = await supabase.from('course_holes').select('*')
      .eq('course_id', round.course_id).order('hole_number');
    if (!courseHoles?.length) return;
    const course = {
      id: round.course_id,
      name: '',
      location: '',
      holes: courseHoles.map((h: any) => ({
        number: h.hole_number,
        par: h.par,
        handicapIndex: h.stroke_index,
        yards: h.yards_white ?? 0,
      })),
    };

    const playerScoresMap = new Map<string, any[]>();
    for (const rp of relevantRoundPlayers) {
      const player = groupPlayers.find(p => p.profileId === rp.profile_id || p.id === rp.id);
      const pid = player?.id ?? rp.id;
      const rpScores = (holeScores ?? []).filter((s: any) => s.round_player_id === rp.id);
      playerScoresMap.set(pid, rpScores.map((s: any) => ({
        holeNumber,
        strokes: s.strokes ?? 0,
        confirmed: s.confirmed,
        putts: 0,
        markers: {},
        strokesReceived: 0,
      })));
    }

    const wolfTeam = [wolfPlayerId, ...partnerIds];
    const participantIds = config.participantIds?.length
      ? config.participantIds
      : groupPlayers.map(p => p.id);
    const rivalTeam = participantIds.filter(id => !wolfTeam.includes(id));
    const resolved = resolveWolfHole(
      wolfTeam,
      rivalTeam,
      holeNumber,
      groupPlayers,
      playerScoresMap,
      course as any,
      config,
      startingHole,
    );
    const result = resolved.winner === 'wolf' ? 'won' : resolved.winner === 'rival' ? 'lost' : 'tied';
    await updateHoleResult(holeNumber, result, targetGroupId);
  }, [roundId, players, mainGroupId, resolveGroupId, startingHole, updateHoleResult]);

  const saveDecision = useCallback(async (
    holeNumber: number,
    wolfPlayerId: string,
    partnerIds: string[],
    wentSolo: boolean,
    redemptionMode?: 'normal' | 'all_in',
    allInAmount?: number,
    groupId?: string,
  ) => {
    if (!roundId) return;
    const group = getWolfGroup(groupId);
    const config = group?.config;
    if (!config) return;
    const targetGroupId = group?.groupId ?? resolveGroupId(groupId);
    const groupStates = group?.holeStates ?? [];
    const validIds = new Set(config.participantIds ?? []);
    if (validIds.size > 0) {
      if (!validIds.has(wolfPlayerId) || partnerIds.some(pid => !validIds.has(pid)) || partnerIds.includes(wolfPlayerId)) {
        console.warn('[useWolf] Invalid Loba participants; skipping save');
        return;
      }
    }
    const carryoverHoles = config.carryover && redemptionMode !== 'all_in'
      ? countWolfCarry(holeNumber, h => groupStates.find(s => s.holeNumber === h)?.result === 'tied', startingHole)
      : 0;
    const effectiveHoleValue = computeWolfStateHoleValue(config, {
      roundId,
      groupId: targetGroupId,
      holeNumber,
      wolfPlayerId,
      partnerIds,
      wentSolo,
      redemptionMode,
      allInAmount,
      carryoverHoles,
      result: null,
      effectiveAmount: null,
    }, startingHole);

    const { error } = await supabase.from('wolf_hole_state').upsert({
      round_id: roundId,
      group_id: targetGroupId ?? null,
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
    } as any, { onConflict: 'round_id,group_id,hole_number' });
    if (error) throw error;

    await resolveFromDatabase(holeNumber, targetGroupId, config, wolfPlayerId, partnerIds);
    await fetchData();
  }, [roundId, getWolfGroup, resolveGroupId, startingHole, resolveFromDatabase, fetchData]);

  const resolveHole = useCallback(async (
    holeNumber: number,
    result: 'won' | 'lost' | 'tied',
    groupId?: string,
  ) => {
    await updateHoleResult(holeNumber, result, groupId);
    await fetchData();
  }, [updateHoleResult, fetchData]);

  const revertDecision = useCallback(async (holeNumber: number, groupId?: string) => {
    if (!roundId) return;
    const targetGroupId = resolveGroupId(groupId);
    let query = supabase.from('wolf_hole_state').delete()
      .eq('round_id', roundId).eq('hole_number', holeNumber);
    query = targetGroupId ? query.eq('group_id', targetGroupId) : query.is('group_id', null);
    const { error } = await query;
    if (error) throw error;
    await fetchData();
  }, [roundId, resolveGroupId, fetchData]);

  const recalculateHole = useCallback(async (holeNumber: number, groupId?: string) => {
    const group = getWolfGroup(groupId);
    if (!group) return;
    const state = group.holeStates.find(s => s.holeNumber === holeNumber);
    if (!state) return;
    await resolveFromDatabase(holeNumber, group.groupId, group.config, state.wolfPlayerId, state.partnerIds);
    await fetchData();
  }, [getWolfGroup, resolveFromDatabase, fetchData]);

  const getCurrentWolfId = useCallback((holeNumber: number, groupId?: string) => {
    const group = getWolfGroup(groupId);
    if (!group || group.players.length < 4) return null;
    const order = group.config.playerOrder.length > 0 ? group.config.playerOrder : undefined;
    return getWolfPlayerId(holeNumber, group.players, order, startingHole);
  }, [getWolfGroup, startingHole]);

  const getHoleState = useCallback((holeNumber: number, groupId?: string) =>
    getHoleStates(groupId).find(s => s.holeNumber === holeNumber) ?? null, [getHoleStates]);

  return {
    wolfConfig,
    holeStates,
    wolfGroups,
    mainGroupId,
    loading,
    isActive: wolfGroups.length > 0,
    saveConfig,
    saveDecision,
    resolveHole,
    revertDecision,
    recalculateHole,
    getCurrentWolfId,
    getHoleState,
    getWolfConfig,
    getHoleStates,
  };
};
