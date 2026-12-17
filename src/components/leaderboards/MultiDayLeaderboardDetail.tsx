import { trs } from '@/i18n/tr';
import { fetchLeaderboardParticipantProfiles } from '@/lib/leaderboardParticipantProfiles';
import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';

import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { PlayerAvatar } from '@/components/PlayerAvatar';
import { ArrowLeft, Loader2, Trophy, Share2, Users, Copy, Hash, RefreshCw, Calendar, Settings, Pencil, Trash2, CheckCircle, Link2Off, Link, Award, ShieldCheck, X, Plus } from 'lucide-react';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { EditMultiDayConfigDialog } from './EditMultiDayConfigDialog';
import { TournamentAdminsDialog } from './TournamentAdminsDialog';
import { useLeaderboardAdmins, canManageLeaderboard } from '@/hooks/useLeaderboardAdmins';
import { MultiDayRosterTab } from './MultiDayRosterTab';
import { MultiDayTeamsTab } from './MultiDayTeamsTab';
import { DayRoundStatus, DayRoundGroupsDialog, parseDayRounds, type DayRoundInfo } from './MultiDayDayRounds';
import { CreateMultiDayRoundDialog } from './CreateMultiDayRoundDialog';
import { roundGroupsToParticipantGroups } from '@/lib/playGroups';
import { buildTeamStandings, resolveTeamConfig, type TeamDef } from '@/lib/teamStandings';
import { PrizeSetupDialog } from './prizes/PrizeSetupDialog';
import { PrizesPanel, isPrizesPanelVisible } from './prizes/PrizesPanel';
import { PrizesChip, TeamPrizesChip } from './prizes/PrizesConfigEntry';
import { multiDayCandidates, teamCandidates } from '@/lib/prizeCandidates';
import { teamInitials, teamResultStats } from '@/lib/teamPrizes';
import { useLeaderboardTeamPrizes } from '@/hooks/useLeaderboardTeamPrizes';
import { multiDayResultStats } from '@/lib/prizeResultStats';
import { useLeaderboardExpectedHoles } from '@/hooks/useLeaderboardExpectedHoles';
import { useLeaderboardPrizes } from '@/hooks/useLeaderboardPrizes';
import { cn } from '@/lib/utils';
import { individualParticipants, individualStandings } from '@/lib/individualParticipation';
import { toast } from 'sonner';

import { formatPlayerName, disambiguateInitials } from '@/lib/playerInput';
import type { MultiDayRulesJson } from '@/types/leaderboard';
import {
  computeAccumulatedStandings,
  getDayForRoundDate,
  resolveLeaderboardStablefordPoints,
  type DayStanding,
} from '@/lib/leaderboardAggregation';
import {
  buildMultiDayStandings,
  parseLinkedRoundHoles,
  type LeaderboardLiveScoreRow,
  type LinkedRoundMeta,
} from '@/lib/multiDayStandings';
import { format } from 'date-fns';
import { enUS, es } from 'date-fns/locale';
import i18n from '@/i18n';
import { parseLocalDate } from '@/lib/dateUtils';

type SortMode = 'gross' | 'net' | 'stableford';

interface Participant {
  individual_enabled?: boolean;
  is_guest?: boolean;
  id: string;
  profile_id: string | null;
  guest_name: string | null;
  guest_initials: string | null;
  guest_color: string | null;
  cup_team_id: string | null;
  tee_color: string | null;
  ghost_profile_id: string | null;
  handicap_for_leaderboard: number;
  display_name: string;
  initials: string;
  avatar_color: string;
}

interface Props {
  leaderboardId: string;
  onBack?: () => void;
  hasActiveRound?: boolean;
  isRoundLinked?: boolean;
  onLinkRound?: () => void;
  onUnlinkRound?: () => void;
}

export const MultiDayLeaderboardDetail: React.FC<Props> = ({ leaderboardId, onBack, hasActiveRound, isRoundLinked, onLinkRound, onUnlinkRound }) => {
  const { profile } = useAuth();
  const [loading, setLoading] = useState(true);
  const [event, setEvent] = useState<any>(null);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [standingsByDay, setStandingsByDay] = useState<Record<number, DayStanding[]>>({});
  const [teams, setTeams] = useState<TeamDef[]>([]);
  const [hasLinkedScores, setHasLinkedScores] = useState(false);
  const [dayRounds, setDayRounds] = useState<DayRoundInfo[]>([]);
  const [createDay, setCreateDay] = useState<number | null>(null);
  const [viewDay, setViewDay] = useState<number | null>(null);
  const [rebuildRound, setRebuildRound] = useState<{ day: number; round: DayRoundInfo } | null>(null);
  const sortStorageKeyInit = `mdlb:sortMode:${leaderboardId}`;
  const [sortMode, setSortModeState] = useState<SortMode>(() => {
    try { return (localStorage.getItem(sortStorageKeyInit) as SortMode) || 'net'; } catch { return 'net'; }
  });
  const setSortMode = (v: SortMode) => {
    setSortModeState(v);
    try { localStorage.setItem(sortStorageKeyInit, v); } catch {}
  };
  useEffect(() => {
    const modes = (event?.scoring_modes || []) as SortMode[];
    if (modes.length > 0 && !modes.includes(sortMode)) {
      setSortMode(modes[0]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event?.id]);
  const tabStorageKey = `mdlb:selectedTab:${leaderboardId}`;
  const [selectedTab, setSelectedTabState] = useState<string>(() => {
    try { return localStorage.getItem(tabStorageKey) || 'all'; } catch { return 'all'; }
  });
  const setSelectedTab = (v: string) => {
    setSelectedTabState(v);
    try { localStorage.setItem(tabStorageKey, v); } catch {}
  };
  const [showEditConfig, setShowEditConfig] = useState(false);
  const [showPrizeSetup, setShowPrizeSetup] = useState(false);
  const [showTeamPrizeSetup, setShowTeamPrizeSetup] = useState(false);
  const [prizeView, setPrizeView] = useState<'individual' | 'teams'>('individual');
  const [showRename, setShowRename] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [showDelete, setShowDelete] = useState(false);
  const [deleteText, setDeleteText] = useState('');
  const [showClose, setShowClose] = useState(false);
  const [closeText, setCloseText] = useState('');
  const [showLinkedRounds, setShowLinkedRounds] = useState(false);
  const [linkedRounds, setLinkedRounds] = useState<Array<{ round_id: string; date: string; course_name: string; day_number: number | null }>>([]);
  const [unlinkingId, setUnlinkingId] = useState<string | null>(null);
  const [participationTarget, setParticipationTarget] = useState<Participant | null>(null);
  const [savingParticipation, setSavingParticipation] = useState(false);

  const todayStr = format(new Date(), 'yyyy-MM-dd');
  const teamConfig = useMemo(() => resolveTeamConfig(event?.rules_json), [event]);
  // The creator and the administrators they name manage the tournament; neither has to play in it.
  const isOwner = !!profile?.id && event?.created_by === profile.id;
  const { admins } = useLeaderboardAdmins(leaderboardId);
  const isCreator = canManageLeaderboard(profile?.id, event?.created_by, admins.map(x => x.profileId));
  const [showAdmins, setShowAdmins] = useState(false);

  const rules = useMemo<MultiDayRulesJson>(() => {
    const r = (event?.rules_json ?? {}) as MultiDayRulesJson;
    return {
      days: Array.isArray(r.days) ? r.days : [],
      aggregation: r.aggregation === 'best_n' ? 'best_n' : 'sum',
      best_n: r.best_n,
    };
  }, [event]);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const [eventRes, partRes, liveRes, metaRes, teamsRes, dayRoundsRes] = await Promise.all([
        supabase.from('leaderboard_events').select('*').eq('id', leaderboardId).single(),
        supabase
          .from('leaderboard_participants')
          .select('*')
          .eq('leaderboard_id', leaderboardId)
          .eq('is_active', true),
        supabase.rpc('get_leaderboard_live_scores', { p_leaderboard_id: leaderboardId }),
        supabase.rpc('get_leaderboard_linked_rounds_meta', { p_leaderboard_id: leaderboardId }),
        // Scoped to this tournament: Teams Cup teams live under their own leaderboard id.
        supabase.from('cup_teams').select('id, name, color').eq('leaderboard_id', leaderboardId).order('created_at').order('name'),
        // Day rounds and playing groups (group members only reach the tournament creator).
        supabase.rpc('get_multi_day_day_rounds', { p_leaderboard_id: leaderboardId }),
      ]);
      if (eventRes.error) throw eventRes.error;
      if (partRes.error) throw partRes.error;
      if (liveRes.error) throw liveRes.error;
      if (metaRes.error) throw metaRes.error;
      setEvent(eventRes.data);
      const mdStbTable = resolveLeaderboardStablefordPoints(eventRes.data?.rules_json);
      const fetchedRules = (eventRes.data?.rules_json ?? {}) as unknown as MultiDayRulesJson;
      const daysList = Array.isArray(fetchedRules.days) ? fetchedRules.days : [];

      const partData = partRes.data || [];
      const profileMap = await fetchLeaderboardParticipantProfiles(leaderboardId);

      const enriched: Participant[] = partData.map(p => {
        const prof = p.profile_id ? profileMap[p.profile_id] : null;
        return {
          id: p.id,
          individual_enabled: p.individual_enabled,
          profile_id: p.profile_id,
          is_guest: !p.profile_id || prof?.is_ghost === true,
          guest_name: p.guest_name,
          guest_initials: p.guest_initials,
          guest_color: p.guest_color,
          cup_team_id: p.cup_team_id ?? null,
          tee_color: p.tee_color ?? null,
          ghost_profile_id: p.ghost_profile_id ?? null,
          handicap_for_leaderboard: Number(p.handicap_for_leaderboard) || 0,
          display_name: prof ? formatPlayerName(prof.display_name) : formatPlayerName(p.guest_name || 'Invitado'),
          initials: prof ? prof.initials : (p.guest_initials || '??'),
          avatar_color: prof ? prof.avatar_color : (p.guest_color || '#3B82F6'),
        };
      });
      setParticipants(enriched);
      setTeams((teamsRes.data || []) as TeamDef[]);
      setDayRounds(dayRoundsRes.error ? [] : parseDayRounds(dayRoundsRes.data));
      // Same rows the standings read: a confirmed score in any linked round locks team settings.
      setHasLinkedScores(((liveRes.data || []) as LeaderboardLiveScoreRow[])
        .some(r => r.hole_number != null && Number(r.strokes) > 0));

      const roundMetas: LinkedRoundMeta[] = (metaRes.data || []).map((r) => ({
        round_id: r.round_id,
        round_date: r.round_date,
        course_id: r.course_id,
        course_name: r.course_name || 'Campo',
        expected_holes: Number(r.expected_holes) === 9 ? 9 : 18,
        holes: parseLinkedRoundHoles(r.holes),
      }));
      if (roundMetas.length === 0) {
        setStandingsByDay({});
        return;
      }

      const liveRows = (liveRes.data || []) as LeaderboardLiveScoreRow[];
      const byDay = buildMultiDayStandings(daysList, enriched, liveRows, roundMetas, mdStbTable);
      setStandingsByDay(byDay);
    } catch (err: any) {
      console.error(err);
      toast.error(trs("Error cargando leaderboard: ") + err.message);
    } finally {
      setLoading(false);
    }
  }, [leaderboardId]);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  // Pick a sensible default tab once event loads:
  // - today's day if today matches one of the configured dates
  // - else first day that still has zero holes played
  // - else "all" (accumulated)
  const [tabInit, setTabInit] = useState(false);
  useEffect(() => {
    if (tabInit || !event || rules.days.length === 0) return;
    const today = rules.days.find(d => d.date === todayStr);
    if (today) {
      setSelectedTab(String(today.day_number));
      setTabInit(true);
      return;
    }
    const firstUnfinished = rules.days.find(d => {
      const entries = standingsByDay[d.day_number] || [];
      return entries.every(e => e.holesPlayed === 0);
    });
    if (firstUnfinished) {
      setSelectedTab(String(firstUnfinished.day_number));
    } else {
      setSelectedTab('all');
    }
    setTabInit(true);
  }, [event, rules.days, standingsByDay, todayStr, tabInit]);

  const currentDay = useMemo(() => {
    if (!rules.days.length) return null;
    const today = rules.days.find(d => d.date === todayStr);
    if (today) return { ...today, isToday: true as const };
    const upcoming = [...rules.days].sort((a, b) => a.date.localeCompare(b.date))
      .find(d => d.date >= todayStr);
    if (upcoming) return { ...upcoming, isToday: false as const };
    return null;
  }, [rules.days, todayStr]);

  const handleRename = async () => {
    if (!renameValue.trim() || !event) return;
    const { error } = await supabase.from('leaderboard_events').update({ name: renameValue.trim() }).eq('id', event.id);
    if (error) return toast.error(error.message);
    toast.success(trs("Nombre actualizado"));
    setShowRename(false);
    fetchAll();
  };

  const handleDelete = async () => {
    if (!event) return;
    try {
      await supabase.from('leaderboard_scores').delete().eq('leaderboard_id', event.id);
      await supabase.from('leaderboard_rounds').delete().eq('leaderboard_id', event.id);
      await supabase.from('leaderboard_participants').delete().eq('leaderboard_id', event.id);
      const { error } = await supabase.from('leaderboard_events').delete().eq('id', event.id);
      if (error) throw error;
      toast.success(trs("Leaderboard eliminado"));
      onBack?.();
    } catch (err: any) { toast.error(trs("Error: ") + err.message); }
  };

  const handleCloseLeaderboard = async () => {
    if (!event) return;
    const { error } = await supabase.rpc('close_leaderboard', { p_leaderboard_id: event.id });
    if (error) return toast.error(error.message);
    toast.success(trs("Competencia cerrada"));
    setShowClose(false);
    fetchAll();
  };

  const handleReopen = async () => {
    if (!event) return;
    const { error } = await supabase.rpc('reopen_leaderboard', { p_leaderboard_id: event.id });
    if (error) return toast.error(error.message);
    toast.success(trs("Competencia reactivada"));
    fetchAll();
  };

  // Rounds of each configured day, by the same date ↔ day rule the standings use.
  const roundsByDay = useMemo(() => {
    const out: Record<number, DayRoundInfo[]> = {};
    for (const r of dayRounds) {
      const dn = getDayForRoundDate(rules, r.round_date);
      if (dn == null) continue;
      (out[dn] = out[dn] || []).push(r);
    }
    return out;
  }, [dayRounds, rules]);
  const teamColorById = useMemo(() => new Map(teams.map(t => [t.id, t.color])), [teams]);
  const groupsOfDay = useCallback(
    (dayNumber: number): string[][] => roundGroupsToParticipantGroups(
      (roundsByDay[dayNumber] || []).flatMap(r => r.groups ?? []),
      participants,
    ),
    [roundsByDay, participants],
  );
  /** Closest earlier day that already has groups: the default for the next day. */
  const previousGroupsFor = useCallback((dayNumber: number): { day: number; groups: string[][] } | null => {
    const earlier = rules.days.map(d => d.day_number).filter(n => n < dayNumber).sort((a, b) => b - a);
    for (const n of earlier) {
      const groups = groupsOfDay(n);
      if (groups.length > 0) return { day: n, groups };
    }
    return null;
  }, [rules.days, groupsOfDay]);

  const initialsMap = useMemo(
    () => disambiguateInitials(
      participants.map(p => ({ id: p.id, name: p.display_name, initials: p.initials, color: p.avatar_color, handicap: p.handicap_for_leaderboard })),
    ),
    [participants],
  );

  const fetchLinkedRounds = useCallback(async () => {
    const { data: metas } = await supabase.rpc('get_leaderboard_linked_rounds_meta', {
      p_leaderboard_id: leaderboardId,
    });
    if (!metas || metas.length === 0) {
      setLinkedRounds([]);
      return;
    }
    const dayByDate: Record<string, number> = {};
    for (const d of rules.days) dayByDate[d.date] = d.day_number;
    setLinkedRounds(
      metas.map(r => ({
        round_id: r.round_id,
        date: r.round_date,
        course_name: r.course_name || 'Campo',
        day_number: dayByDate[r.round_date] ?? null,
      })).sort((a, b) => a.date.localeCompare(b.date)),
    );
  }, [leaderboardId, rules.days]);

  const handleUnlinkRound = async (roundId: string) => {
    setUnlinkingId(roundId);
    try {
      // Cascade clear leaderboard_scores for that round in this leaderboard, then delete link
      await supabase.from('leaderboard_scores').delete().eq('leaderboard_id', leaderboardId).eq('round_id', roundId);
      const { error } = await supabase
        .from('leaderboard_rounds')
        .delete()
        .eq('leaderboard_id', leaderboardId)
        .eq('round_id', roundId);
      if (error) throw error;
      toast.success(trs("Ronda desvinculada"));
      await fetchLinkedRounds();
      fetchAll();
    } catch (err: any) {
      toast.error(trs("Error: ") + err.message);
    } finally {
      setUnlinkingId(null);
    }
  };

  const sortDay = (entries: DayStanding[]): DayStanding[] => {
    const played = entries.filter(e => e.holesPlayed > 0);
    const unplayed = entries.filter(e => e.holesPlayed === 0);
    played.sort((a, b) => {
      if (sortMode === 'gross') return a.grossVsPar - b.grossVsPar;
      if (sortMode === 'stableford') return b.stablefordTotal - a.stablefordTotal;
      return a.netVsPar - b.netVsPar;
    });
    return [...played.map((e, i) => ({ ...e, position: i + 1 })), ...unplayed];
  };

  const accumulated = useMemo(
    () => computeAccumulatedStandings(standingsByDay, rules.aggregation, rules.best_n, sortMode),
    [standingsByDay, rules.aggregation, rules.best_n, sortMode],
  );
  const individualRoster = useMemo(() => individualParticipants(participants), [participants]);
  const individualAccumulated = useMemo(() => individualStandings(accumulated, participants), [accumulated, participants]);

  // ── Prizes (multi-day only; never Teams Cup / League) ──
  const isPrizeEligible = event?.competition_type === 'multi_day';
  const { prizes } = useLeaderboardPrizes(isPrizeEligible ? leaderboardId : null);
  const showIndividualPrizes = isPrizeEligible && isPrizesPanelVisible(isCreator, prizes);
  const expectedHolesInfo = useLeaderboardExpectedHoles(isPrizeEligible ? leaderboardId : null, true, rules.days);
  const prizeCandidates = useMemo(
    () => multiDayCandidates({
      participants: individualRoster, standingsByDay, rules, expectedHolesByDay: expectedHolesInfo.expectedHolesByDay, accumulated,
    }),
    [individualRoster, standingsByDay, rules, expectedHolesInfo.expectedHolesByDay, accumulated],
  );
  const prizeCandidatesProjection = useMemo(
    () => multiDayCandidates({
      participants: individualRoster, standingsByDay, rules, expectedHolesByDay: expectedHolesInfo.expectedHolesByDay, accumulated, projection: true,
    }),
    [individualRoster, standingsByDay, rules, expectedHolesInfo.expectedHolesByDay, accumulated],
  );
  const prizeResultStats = useMemo(
    () => multiDayResultStats({ participants, accumulated, aggregation: rules.aggregation }),
    [participants, accumulated, rules.aggregation],
  );
  // ── Team prizes (only with the team competition on); independent from individual prizes ──
  const teamPrizesOn = isPrizeEligible && teamConfig.enabled;
  const { prizes: teamPrizes } = useLeaderboardTeamPrizes(teamPrizesOn ? leaderboardId : null);
  const showTeamPrizes = teamPrizesOn && isPrizesPanelVisible(isCreator, teamPrizes);
  const showPrizesTab = showIndividualPrizes || showTeamPrizes;
  const activePrizeView: 'individual' | 'teams' =
    !showTeamPrizes ? 'individual' : !showIndividualPrizes ? 'teams' : prizeView;
  // Same rows the Equipos tab shows; the accumulated row carries the three modes.
  const teamRows = useMemo(
    () => (teamPrizesOn ? buildTeamStandings({
      teams, participants, standingsByDay,
      rules: { aggregation: rules.aggregation, best_n: rules.best_n },
      expectedHolesByDay: expectedHolesInfo.expectedHolesByDay,
      configuredDays: rules.days.map(d => d.day_number),
      teamSize: teamConfig.team_size, sortMode: 'net',
    }) : []),
    [teamPrizesOn, teams, participants, standingsByDay, rules, expectedHolesInfo.expectedHolesByDay, teamConfig.team_size],
  );
  const teamPrizeCandidates = useMemo(
    () => teamCandidates({ rows: teamRows, aggregation: rules.aggregation }),
    [teamRows, rules.aggregation],
  );
  const teamPrizeCandidatesProjection = useMemo(
    () => teamCandidates({ rows: teamRows, aggregation: rules.aggregation, projection: true, teamSize: teamConfig.team_size }),
    [teamRows, rules.aggregation, teamConfig.team_size],
  );
  const teamPrizeStats = useMemo(() => teamResultStats(teamRows, rules.aggregation), [teamRows, rules.aggregation]);
  const teamPrizeEntries = useMemo(
    () => teams.map(t => ({ id: t.id, display_name: t.name, initials: teamInitials(t.name), avatar_color: t.color, profile_id: null })),
    [teams],
  );
  const teamPrizeView = useMemo(() => ({
    teamSize: teamConfig.team_size,
    membersByTeam: Object.fromEntries(teams.map(t => [
      t.id, participants.filter(p => p.cup_team_id === t.id).map(p => p.display_name),
    ])),
  }), [teams, participants, teamConfig.team_size]);

  const formatVsPar = (v: number): string => v === 0 ? 'E' : v > 0 ? `+${v}` : `${v}`;
  const vsParColor = (v: number): string => {
    if (v < 0) return 'text-green-600 font-semibold';
    if (v === 0) return 'text-foreground font-semibold';
    if (v <= 3) return 'text-orange-500 font-semibold';
    return 'text-destructive font-semibold';
  };

  const copyCode = () => {
    if (event?.code) { navigator.clipboard.writeText(event.code); toast.success(trs("Código copiado")); }
  };
  const copyShareLink = () => {
    if (event?.code) {
      navigator.clipboard.writeText(`${window.location.origin}/leaderboards/join/${event.code}`);
      toast.success(trs("Link copiado"));
    }
  };

  const changeParticipation = async () => {
    if (!participationTarget || savingParticipation || !isCreator) return;
    setSavingParticipation(true);
    try {
      const { data, error } = await supabase.from('leaderboard_participants')
        .update({ individual_enabled: participationTarget.individual_enabled === false })
        .eq('id', participationTarget.id).eq('leaderboard_id', leaderboardId)
        .select('id, individual_enabled').single();
      if (error) throw error;
      setParticipants(prev => prev.map(p => p.id === data.id ? { ...p, individual_enabled: data.individual_enabled } : p));
      setParticipationTarget(null);
      toast.success(trs('Participación individual actualizada'));
    } catch (err: any) {
      toast.error(err.message?.includes('INDIVIDUAL_PRIZES_FROZEN')
        ? trs('Reabre los premios individuales para cambiar la participación.')
        : trs('No se pudo cambiar la participación individual'));
    } finally { setSavingParticipation(false); }
  };

  const participationControl = (part: Participant, edgeClassName?: string) => isCreator && (
    <Button type="button" variant="ghost" size="icon" className={cn('h-6 w-6 shrink-0', edgeClassName)}
      disabled={savingParticipation || prizes?.status === 'final'}
      aria-label={`${trs(part.individual_enabled === false ? 'Incluir en individual' : 'Excluir de individual')}: ${part.display_name}`}
      title={trs(prizes?.status === 'final' ? 'Reabre los premios individuales para cambiar la participación.' : part.individual_enabled === false ? 'Incluir en individual' : 'Excluir de individual')}
      onClick={() => setParticipationTarget(part)}>
      {part.individual_enabled === false ? <Plus className="!h-2.5 !w-2.5" /> : <X className="!h-2.5 !w-2.5 text-muted-foreground" />}
    </Button>
  );
  const excludedPlayers = () => {
    const excluded = participants.filter(p => p.individual_enabled === false);
    return excluded.length > 0 && <div className="mt-3 border-t pt-2 space-y-1">
      {excluded.map(part => <div key={part.id} className="flex items-center gap-2 text-xs text-muted-foreground">
        <span className="flex-1 min-w-0 truncate">{part.display_name}</span>
        <span>{trs('Fuera de individual')}</span>{participationControl(part)}
      </div>)}
    </div>;
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }
  if (!event) {
    return (
      <div className="flex flex-col items-center justify-center gap-4 py-16">
        <p className="text-muted-foreground">{trs("Leaderboard no encontrado")}</p>
        {onBack && <Button onClick={onBack}>{trs("Volver")}</Button>}
      </div>
    );
  }

  const availableModes: SortMode[] = (event.scoring_modes || ['gross', 'net']) as SortMode[];
  const partMap = new Map(participants.map(p => [p.id, p]));

  const renderStandingsTable = (entries: DayStanding[]) => (
    <table className="table-fixed w-full text-sm">
      <thead>
        <tr className="text-xs border-b">
          <th className="h-8 w-8 text-center font-medium text-muted-foreground">#</th>
          <th className="h-8 text-left font-medium text-muted-foreground">{trs("Jugador")}</th>
          <th className="h-8 w-10 text-center font-medium text-muted-foreground">{trs("Hcp")}</th>
          <th className="h-8 w-10 text-center font-medium text-muted-foreground">{trs("Hoyos")}</th>
          <th className="h-8 w-14 text-center font-medium text-muted-foreground">
            {sortMode === 'stableford' ? trs("Pts") : trs("Score")}
          </th>
        </tr>
      </thead>
      <tbody>
        {entries.map((e, idx) => {
          const part = partMap.get(e.participantId);
          if (!part) return null;
          const has = e.holesPlayed > 0;
          const score = sortMode === 'gross' ? e.grossVsPar
            : sortMode === 'stableford' ? e.stablefordTotal
            : e.netVsPar;
          return (
            <tr key={e.participantId} className="border-b hover:bg-muted/50">
              <td className="relative text-center font-bold text-muted-foreground py-1.5">
                {participationControl(part, 'absolute -left-3 top-1/2 -translate-y-1/2 w-4')}
                {has ? idx + 1 : '-'}
              </td>
              <td className="py-1.5 px-1">
                <div className="flex items-center gap-1.5">
                  <PlayerAvatar
                    initials={initialsMap.get(part.id) ?? part.initials}
                    background={part.avatar_color}
                    size="sm"
                    isLoggedInUser={part.profile_id === profile?.id}
                  />
                  <span className="font-semibold text-sm truncate">{part.display_name}</span>
                </div>
              </td>
              <td className="text-center text-xs text-muted-foreground py-1.5">
                {part.handicap_for_leaderboard}
              </td>
              <td className="text-center text-xs text-muted-foreground py-1.5">
                {has ? e.holesPlayed : '-'}
              </td>
              <td className={cn('text-center text-base py-1.5',
                has ? (sortMode === 'stableford' ? 'font-extrabold text-amber-600' : vsParColor(score))
                    : 'text-muted-foreground')}>
                {has ? (sortMode === 'stableford' ? score : formatVsPar(score)) : '-'}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );

  const renderAccumulated = () => {
    if (accumulated.length === 0) {
      return <p className="text-center text-sm text-muted-foreground py-8">{trs("Aún no hay resultados")}</p>;
    }
    const daysSorted = [...rules.days].sort((a, b) => a.day_number - b.day_number);
    const dayStandingsLookup: Record<number, Record<string, DayStanding>> = {};
    for (const dn of Object.keys(standingsByDay)) {
      dayStandingsLookup[Number(dn)] = Object.fromEntries(
        (standingsByDay[Number(dn)] || []).map(s => [s.participantId, s]),
      );
    }

    const totalLabel = rules.aggregation === 'best_n' ? `Mejores ${rules.best_n}` : 'Total';
    const rowH = 'h-10';

    const getTotal = (a: typeof accumulated[number]) =>
      sortMode === 'stableford'
        ? (rules.aggregation === 'best_n' ? (a.bestNStableford ?? 0) : a.totalStableford)
        : sortMode === 'gross'
          ? (rules.aggregation === 'best_n' ? (a.bestNGross ?? 0) : a.totalGrossVsPar)
          : (rules.aggregation === 'best_n' ? (a.bestNNetVsPar ?? 0) : a.totalNetVsPar);

    const getDayScore = (partId: string, dayNum: number): { played: boolean; val: number } => {
      const e = dayStandingsLookup[dayNum]?.[partId];
      if (!e || e.holesPlayed === 0) return { played: false, val: 0 };
      const v = sortMode === 'stableford' ? e.stablefordTotal
        : sortMode === 'gross' ? e.grossVsPar : e.netVsPar;
      return { played: true, val: v };
    };

    return (
      <div className="flex w-full border rounded-md overflow-hidden">
        {/* Fixed left section: #, Jugador, Total */}
        <div className="shrink-0 bg-background border-r">
          <table className="text-sm">
            <thead>
              <tr className="text-xs border-b bg-muted/30">
                <th className={cn(rowH, 'w-8 text-center font-medium text-muted-foreground px-1')}>#</th>
                <th className={cn(rowH, 'w-[152px] text-left font-medium text-muted-foreground px-1')}>{trs("Jugador")}</th>
                <th className={cn(rowH, 'w-16 text-center font-semibold text-foreground px-1 bg-primary/5')}>
                  {totalLabel}
                </th>
              </tr>
            </thead>
            <tbody>
              {individualAccumulated.map((a, idx) => {
                const part = partMap.get(a.participantId);
                if (!part) return null;
                const total = getTotal(a);
                return (
                  <tr key={a.participantId} className="border-b">
                    <td className={cn(rowH, 'relative text-center font-bold text-muted-foreground px-1')}>
                      {participationControl(part, 'absolute left-0 top-1/2 -translate-y-1/2 w-3')}
                      {idx + 1}
                    </td>
                    <td className={cn(rowH, 'px-1')}>
                      <div className="flex items-center gap-1.5">
                        <PlayerAvatar
                          initials={initialsMap.get(part.id) ?? part.initials}
                          background={part.avatar_color}
                          size="sm"
                          isLoggedInUser={part.profile_id === profile?.id}
                        />
                        <span className="font-semibold text-xs truncate min-w-0 flex-1">{part.display_name}</span>
                      </div>
                    </td>
                    <td className={cn(rowH, 'text-center text-base px-1 bg-primary/5',
                      sortMode === 'stableford' ? 'font-extrabold text-amber-600' : vsParColor(total))}>
                      {sortMode === 'stableford' ? total : formatVsPar(total)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Scrollable right section: per-day columns */}
        <div className="flex-1 overflow-x-auto">
          <table className="text-sm w-full">
            <thead>
              <tr className="text-xs border-b bg-muted/30">
                {daysSorted.map(d => (
                  <th key={d.day_number} className={cn(rowH, 'min-w-[56px] text-center font-medium text-muted-foreground px-2')}>
                    D{d.day_number}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {individualAccumulated.map(a => (
                <tr key={a.participantId} className="border-b">
                  {daysSorted.map(d => {
                    const { played, val } = getDayScore(a.participantId, d.day_number);
                    return (
                      <td key={d.day_number} className={cn(rowH, 'text-center text-xs px-2',
                        played
                          ? (sortMode === 'stableford' ? 'font-semibold text-amber-600' : vsParColor(val))
                          : 'text-muted-foreground')}>
                        {played ? (sortMode === 'stableford' ? val : formatVsPar(val)) : '–'}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  };


  const modesLabel = (event.scoring_modes || []).map((m: string) =>
    m === 'gross' ? 'Gross' : m === 'net' ? 'Neto' : m === 'stableford' ? 'Stableford' : m
  ).join(' · ');

  return (
    <div className="min-h-full bg-background">
      <Dialog open={!!participationTarget} onOpenChange={open => { if (!open && !savingParticipation) setParticipationTarget(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{trs(participationTarget?.individual_enabled === false ? 'Incluir en individual' : 'Excluir de individual')}</DialogTitle>
            <DialogDescription>
              {participationTarget?.display_name}. {trs('Solo cambia su participación y premios individuales. Sus equipos, scores y apuestas no cambian. Puedes volver a incluirlo con el mismo botón.')}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" disabled={savingParticipation} onClick={() => setParticipationTarget(null)}>{trs('Cancelar')}</Button>
            <Button disabled={savingParticipation} onClick={changeParticipation}>{savingParticipation ? <Loader2 className="h-4 w-4 animate-spin" /> : trs('Confirmar')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {/* Compact top bar: centered actions */}
      <div className="bg-card border-b px-2 py-0.5">
        <div className="flex items-center justify-center gap-2">
          {hasActiveRound && !isRoundLinked && onLinkRound && (
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              onClick={onLinkRound}
              aria-label={trs("Vincular ronda")}
              title={trs("Vincular ronda activa")}
            >
              <Link className="h-4 w-4" />
            </Button>
          )}
          {hasActiveRound && isRoundLinked && onUnlinkRound && (
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-destructive hover:text-destructive"
              onClick={onUnlinkRound}
              aria-label={trs("Desvincular ronda")}
              title={trs("Desvincular ronda")}
            >
              <Link2Off className="h-4 w-4" />
            </Button>
          )}
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={copyShareLink} aria-label={trs("Compartir")}>
            <Share2 className="h-4 w-4" />
          </Button>
          {event?.code && (
            <button
              type="button"
              onClick={copyCode}
              className="inline-flex items-center gap-1 h-7 px-2 rounded-md border border-border bg-muted/40 hover:bg-muted text-xs font-mono"
              aria-label={trs("Copiar código")}
              title={trs("Copiar código del leaderboard")}
            >
              <Hash className="h-3 w-3 text-muted-foreground" />
              <span className="font-semibold tracking-wide">{event.code}</span>
            </button>
          )}
          {isCreator && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={trs("Configuración")}>
                  <Settings className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => { setRenameValue(event.name); setShowRename(true); }}>
                  <Pencil className="h-4 w-4 mr-2" />{' '}{trs("Editar nombre")}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setShowEditConfig(true)}>
                  <Settings className="h-4 w-4 mr-2" />{' '}{trs("Editar configuración")}
                </DropdownMenuItem>
                {event.competition_type === 'multi_day' && (
                  <DropdownMenuItem onClick={() => setShowPrizeSetup(true)}>
                    <Award className="h-4 w-4 mr-2" />{' '}{trs("Configurar premios")}
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onClick={() => { fetchLinkedRounds(); setShowLinkedRounds(true); }}>
                  <Link2Off className="h-4 w-4 mr-2" />{' '}{trs("Gestionar rondas vinculadas")}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setShowAdmins(true)}>
                  <ShieldCheck className="h-4 w-4 mr-2" />{' '}{trs("Administradores")}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                {event.status === 'active' ? (
                  <DropdownMenuItem onClick={() => { setCloseText(''); setShowClose(true); }}>
                    <CheckCircle className="h-4 w-4 mr-2" />{' '}{trs("Cerrar competencia")}
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem onClick={handleReopen}>
                    <RefreshCw className="h-4 w-4 mr-2" />{' '}{trs("Reactivar competencia")}
                  </DropdownMenuItem>
                )}
                {isOwner && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      className="text-destructive focus:text-destructive"
                      onClick={() => { setDeleteText(''); setShowDelete(true); }}
                    >
                      <Trash2 className="h-4 w-4 mr-2" />{' '}{trs("Eliminar leaderboard")}
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>


      <div className="px-3 py-2 max-w-lg md:max-w-3xl lg:max-w-5xl mx-auto space-y-2">
        {/* Compact tournament title (Teams Cup style: 2 rows max) */}
        <div className="text-center space-y-1">
          <h1 className="text-lg font-bold leading-tight inline-flex items-center justify-center gap-1.5">
            <Trophy className="h-4 w-4 text-amber-500 shrink-0" />
            <span className="truncate">{event.name}</span>
          </h1>
          <div className="flex items-center justify-center gap-1.5 flex-wrap">
            <span className="text-[10px] bg-primary/10 text-primary px-2 py-0.5 rounded-full font-semibold uppercase">
              {trs("Multi-día")}
            </span>
            {modesLabel && (
              <span className="text-[10px] border border-border px-2 py-0.5 rounded-full font-medium text-foreground">
                {modesLabel}
              </span>
            )}
            <span className="text-[10px] border border-border px-2 py-0.5 rounded-full text-muted-foreground inline-flex items-center gap-1">
              <Users className="h-3 w-3" />
              {participants.length} {trs('jugadores')}
            </span>
            {isCreator && isPrizeEligible && !prizes?.exists && (
              <PrizesChip prizes={prizes} onClick={() => setShowPrizeSetup(true)} />
            )}
            {showTeamPrizes && teamPrizes?.exists && (
              <TeamPrizesChip prizes={teamPrizes} onClick={() => { setPrizeView('teams'); setSelectedTab('prizes'); }} />
            )}
          </div>
        </div>

        {/* Tabs + standings */}
        <div className="rounded-md border bg-card pt-2 pb-2">
          {availableModes.length > 1 && (
            <div className="px-3 mb-1.5">
              <Tabs value={sortMode} onValueChange={(v) => setSortMode(v as SortMode)}>
                <TabsList className="w-full h-7">
                  {availableModes.includes('gross') &&
                    <TabsTrigger value="gross" className="flex-1 text-[11px] h-6">{trs("Gross")}</TabsTrigger>}
                  {availableModes.includes('net') &&
                    <TabsTrigger value="net" className="flex-1 text-[11px] h-6">{trs("Neto")}</TabsTrigger>}
                  {availableModes.includes('stableford') &&
                    <TabsTrigger value="stableford" className="flex-1 text-[11px] h-6">{trs("Stableford")}</TabsTrigger>}
                </TabsList>
              </Tabs>
            </div>
          )}

          <div className="px-3">
            <Tabs value={selectedTab === 'teams' && !teamConfig.enabled ? 'all' : selectedTab} onValueChange={setSelectedTab}>
              <TabsList className="w-full h-auto p-1 flex justify-start overflow-x-auto whitespace-nowrap">
                <TabsTrigger
                  value="all"
                  className="sticky left-0 z-10 bg-muted text-xs h-7 min-w-[88px] font-semibold shrink-0 data-[state=active]:bg-background"
                >
                  {trs("Acumulado")}
                </TabsTrigger>
                {rules.days.map(d => {
                  const isToday = d.date === todayStr;
                  return (
                    <TabsTrigger key={d.day_number} value={String(d.day_number)}
                      className={cn(
                        "text-xs h-7 min-w-[72px] shrink-0 gap-1",
                        isToday && "data-[state=inactive]:text-primary"
                      )}>
                      {isToday && <span className="h-1.5 w-1.5 rounded-full bg-primary inline-block" />}
                      {trs('Día')} {d.day_number}{isToday ? ` ${trs('· Hoy')}` : ''}
                    </TabsTrigger>
                  );
                })}
                {teamConfig.enabled && (
                  <TabsTrigger value="teams" className="text-xs h-7 min-w-[78px] shrink-0 gap-1">
                    <Trophy className="h-3.5 w-3.5" />
                    {trs("Equipos")}
                  </TabsTrigger>
                )}
                <TabsTrigger value="players" className="text-xs h-7 min-w-[84px] shrink-0 gap-1">
                  <Users className="h-3.5 w-3.5" />
                  {trs("Jugadores")}
                </TabsTrigger>
                {showPrizesTab && (
                  <TabsTrigger value="prizes"
                    className="text-xs h-7 min-w-[72px] shrink-0 gap-1 font-semibold">
                    <Award className="h-3.5 w-3.5 text-amber-500" />
                    {trs("Premios")}
                  </TabsTrigger>
                )}
              </TabsList>

              {rules.days.map(d => (
                <TabsContent key={d.day_number} value={String(d.day_number)} className="mt-2">
                  <div className="text-[11px] text-muted-foreground mb-1.5 px-1">
                    {d.label ? <span className="font-medium text-foreground">{trs(String(d.label))} · </span> : null}
                    {d.date ? format(parseLocalDate(d.date), i18n.language === 'en' ? 'MMM d, yyyy' : "d 'de' MMM yyyy", { locale: i18n.language === 'en' ? enUS : es }) : ''}
                    {d.date === todayStr && <span className="ml-1 text-primary font-semibold">{trs("· Hoy")}</span>}
                  </div>
                  <DayRoundStatus
                    rounds={roundsByDay[d.day_number] || []}
                    isCreator={isCreator}
                    canCreate={event.status === 'active' && participants.length > 0}
                    onCreate={() => setCreateDay(d.day_number)}
                    onView={() => setViewDay(d.day_number)}
                  />
                  {renderStandingsTable(sortDay(individualStandings(standingsByDay[d.day_number] || [], participants)))}
                  {excludedPlayers()}
                </TabsContent>
              ))}

              <TabsContent value="all" className="mt-2">
                {renderAccumulated()}
                {excludedPlayers()}
              </TabsContent>

              <TabsContent value="players" className="mt-2">
                <MultiDayRosterTab
                  leaderboardId={event.id}
                  participants={participants}
                  initialsMap={initialsMap}
                  canEdit={isCreator && event.status === 'active'}
                  onChanged={fetchAll}
                  teamSize={teamConfig.enabled ? teamConfig.team_size : null}
                  teams={teams}
                  hasLinkedScores={hasLinkedScores}
                />
              </TabsContent>

              {teamConfig.enabled && (
                <TabsContent value="teams" className="mt-2">
                  <MultiDayTeamsTab
                    teams={teams}
                    participants={participants}
                    standingsByDay={standingsByDay}
                    days={rules.days}
                    aggregation={rules.aggregation}
                    bestN={rules.best_n}
                    expectedHolesByDay={expectedHolesInfo.expectedHolesByDay}
                    teamSize={teamConfig.team_size}
                    sortMode={sortMode}
                    formatVsPar={formatVsPar}
                    vsParColor={vsParColor}
                  />
                </TabsContent>
              )}

              {showPrizesTab && (
                <TabsContent value="prizes" className="mt-2">
                  {showTeamPrizes && showIndividualPrizes && (
                    <div className="mb-2 space-y-1">
                      <div className="flex gap-1 rounded-md bg-muted p-1" role="group" aria-label={trs("Tipo de premios")}>
                        {(['individual', 'teams'] as const).map(v => (
                          <button
                            key={v}
                            type="button"
                            aria-pressed={activePrizeView === v}
                            onClick={() => setPrizeView(v)}
                            className={cn(
                              'flex-1 h-7 rounded text-xs font-semibold',
                              activePrizeView === v ? 'bg-background shadow-sm text-foreground' : 'text-muted-foreground',
                            )}
                          >
                            {v === 'individual' ? trs("Individual") : trs("Por equipos")}
                          </button>
                        ))}
                      </div>
                      <p className="text-[11px] text-muted-foreground px-1 leading-snug">
                        {trs("Son premios independientes: un jugador puede ganar en ambos.")}
                      </p>
                    </div>
                  )}
                  {activePrizeView === 'teams' ? (
                    <PrizesPanel
                      leaderboardId={event.id}
                      isMultiDay
                      team={teamPrizeView}
                      participants={teamPrizeEntries}
                      candidates={teamPrizeCandidates}
                      candidatesProjection={teamPrizeCandidatesProjection}
                      resultStats={teamPrizeStats}
                      scoringModes={availableModes}
                      expectedHolesInfo={{
                        daysWithoutRound: expectedHolesInfo.daysWithoutRound,
                        unreliable: expectedHolesInfo.unreliable,
                      }}
                      onOpenSetup={isCreator ? () => setShowTeamPrizeSetup(true) : undefined}
                      leaderboardName={`${event.name} · ${trs("Equipos")}`}
                    />
                  ) : (
                  <PrizesPanel
                    leaderboardId={event.id}
                    isMultiDay
                    participants={individualRoster.map(p => ({
                      id: p.id,
                      display_name: p.display_name,
                      initials: initialsMap.get(p.id) ?? p.initials,
                      avatar_color: p.avatar_color,
                      profile_id: p.profile_id,
                    }))}
                    candidates={prizeCandidates}
                    candidatesProjection={prizeCandidatesProjection}
                    resultStats={prizeResultStats}
                    scoringModes={availableModes}
                    expectedHolesInfo={{
                      daysWithoutRound: expectedHolesInfo.daysWithoutRound,
                      unreliable: expectedHolesInfo.unreliable,
                    }}
                    onOpenSetup={isCreator ? () => setShowPrizeSetup(true) : undefined}
                    leaderboardName={event.name}
                    dateLabel={(() => {
                      const dates = rules.days.map(d => d.date).filter(Boolean).sort();
                      if (dates.length === 0) return undefined;
                      const en = i18n.language === 'en';
                      const fmt = (d: string) => format(parseLocalDate(d), en ? 'MMM d, yyyy' : "d 'de' MMM yyyy", { locale: en ? enUS : es });
                      return dates.length === 1 || dates[0] === dates[dates.length - 1]
                        ? fmt(dates[0])
                        : `${fmt(dates[0])} – ${fmt(dates[dates.length - 1])}`;
                    })()}
                  />
                  )}
                </TabsContent>
              )}

            </Tabs>
          </div>
        </div>
      </div>

      {isCreator && (
        <>
          <TournamentAdminsDialog
            open={showAdmins}
            onOpenChange={setShowAdmins}
            leaderboardId={event.id}
            creatorId={event.created_by}
            canEdit={isOwner}
          />
          <EditMultiDayConfigDialog
            open={showEditConfig}
            onOpenChange={setShowEditConfig}
            event={{
              id: event.id,
              name: event.name,
              description: event.description,
              scoring_modes: event.scoring_modes || ['gross', 'net'],
              rules_json: event.rules_json || {},
            }}
            onSaved={fetchAll}
            onOpenPrizes={isPrizeEligible ? () => setShowPrizeSetup(true) : undefined}
            prizes={prizes}
          />

          {(() => {
            const dayNumber = rebuildRound?.day ?? createDay;
            const day = dayNumber != null ? rules.days.find(d => d.day_number === dayNumber) : undefined;
            if (!day || !profile) return null;
            const previous = rebuildRound ? null : previousGroupsFor(day.day_number);
            return (
              <CreateMultiDayRoundDialog
                open
                onClose={() => { setCreateDay(null); setRebuildRound(null); }}
                leaderboardId={event.id}
                organizerProfileId={profile.id}
                day={day}
                days={rules.days}
                participants={participants}
                initialsMap={initialsMap}
                teams={teams}
                teamSize={teamConfig.enabled ? teamConfig.team_size : null}
                previousGroups={previous?.groups ?? null}
                previousDayNumber={previous?.day ?? null}
                rebuild={rebuildRound ? {
                  roundId: rebuildRound.round.round_id,
                  courseId: rebuildRound.round.course_id,
                  courseName: rebuildRound.round.course_name,
                  currentGroups: roundGroupsToParticipantGroups(rebuildRound.round.groups ?? [], participants),
                } : null}
                onCreated={fetchAll}
              />
            );
          })()}

          {viewDay != null && (
            <DayRoundGroupsDialog
              open
              onClose={() => setViewDay(null)}
              dayNumber={viewDay}
              rounds={roundsByDay[viewDay] || []}
              participants={participants}
              teamColorById={teamColorById}
              canRebuild={event.status === 'active'}
              onRebuild={(round) => { setRebuildRound({ day: viewDay, round }); setViewDay(null); }}
            />
          )}

          {event.competition_type === 'multi_day' && (
            <PrizeSetupDialog
              open={showPrizeSetup}
              onOpenChange={setShowPrizeSetup}
              leaderboardId={event.id}
              isMultiDay
              scoringModes={event.scoring_modes || ['gross', 'net']}
              days={rules.days}
              participants={individualRoster.map(p => ({
                id: p.id,
                display_name: p.display_name,
                initials: p.initials,
                avatar_color: p.avatar_color,
                handicap_for_leaderboard: p.handicap_for_leaderboard,
              }))}
            />
          )}

          {teamPrizesOn && (
            <PrizeSetupDialog
              open={showTeamPrizeSetup}
              onOpenChange={setShowTeamPrizeSetup}
              leaderboardId={event.id}
              isMultiDay
              teamMode
              scoringModes={event.scoring_modes || ['gross', 'net']}
              days={rules.days}
              participants={[]}
            />
          )}

          <Dialog open={showRename} onOpenChange={setShowRename}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{trs("Editar nombre")}</DialogTitle>
                <DialogDescription>{trs("Actualiza el nombre visible del leaderboard.")}</DialogDescription>
              </DialogHeader>
              <div className="space-y-2">
                <Label>{trs("Nombre")}</Label>
                <Input value={renameValue} onChange={e => setRenameValue(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && handleRename()} />
              </div>
              <DialogFooter className="gap-2">
                <Button variant="outline" onClick={() => setShowRename(false)}>{trs("Cancelar")}</Button>
                <Button disabled={!renameValue.trim()} onClick={handleRename}>{trs("Guardar")}</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <Dialog open={showClose} onOpenChange={setShowClose}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{trs("¿Cerrar esta competencia?")}</DialogTitle>
                <DialogDescription>
                  {trs("Pasará a Historial. Escribe")}{' '}<strong>{trs("CERRAR")}</strong>{' '}{trs("para confirmar.")}
                </DialogDescription>
              </DialogHeader>
              <Input value={closeText} onChange={e => setCloseText(e.target.value)}
                placeholder={trs("Escribe CERRAR")} className="uppercase" />
              <DialogFooter className="gap-2">
                <Button variant="outline" onClick={() => setShowClose(false)}>{trs("Cancelar")}</Button>
                <Button disabled={closeText.trim().toLowerCase() !== 'cerrar'} onClick={handleCloseLeaderboard}>
                  {trs("Cerrar competencia")}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <Dialog open={showDelete} onOpenChange={setShowDelete}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{trs("¿Eliminar leaderboard?")}</DialogTitle>
                <DialogDescription>
                  {trs("Acción irreversible. Escribe")}{' '}<strong>{trs("ELIMINAR")}</strong>{' '}{trs("para confirmar.")}
                </DialogDescription>
              </DialogHeader>
              <Input value={deleteText} onChange={e => setDeleteText(e.target.value)}
                placeholder={trs("Escribe ELIMINAR")} className="uppercase" />
              <DialogFooter className="gap-2">
                <Button variant="outline" onClick={() => setShowDelete(false)}>{trs("Cancelar")}</Button>
                <Button variant="destructive"
                  disabled={deleteText.trim().toLowerCase() !== 'eliminar'}
                  onClick={handleDelete}>
                  {trs("Eliminar")}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <Dialog open={showLinkedRounds} onOpenChange={setShowLinkedRounds}>
            <DialogContent className="max-w-sm">
              <DialogHeader>
                <DialogTitle>{trs("Rondas vinculadas")}</DialogTitle>
                <DialogDescription>
                  {trs("Desvincular una ronda elimina sus aportes al leaderboard. La ronda en sí no se borra.")}
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-2 max-h-[50vh] overflow-y-auto">
                {linkedRounds.length === 0 ? (
                  <p className="text-sm text-muted-foreground text-center py-6">{trs("No hay rondas vinculadas.")}</p>
                ) : linkedRounds.map(r => (
                  <div key={r.round_id} className="flex items-center gap-2 p-2 rounded-md border">
                    <Link className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-medium truncate">{r.course_name}</p>
                      <p className="text-[10px] text-muted-foreground">
                        {r.date}{r.day_number ? ` ${trs("· Día")} ${r.day_number}` : trs(" · Sin día")}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 text-destructive hover:text-destructive"
                      disabled={unlinkingId === r.round_id}
                      onClick={() => handleUnlinkRound(r.round_id)}
                    >
                      {unlinkingId === r.round_id
                        ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        : <><Link2Off className="h-3.5 w-3.5 mr-1" />{' '}{trs("Desvincular")}</>}
                    </Button>
                  </div>
                ))}
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setShowLinkedRounds(false)}>{trs("Cerrar")}</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </>
      )}
    </div>
  );
};

export default MultiDayLeaderboardDetail;
