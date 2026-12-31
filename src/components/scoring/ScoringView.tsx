import { resolveConfigForGroup } from '@/lib/groupBetOverrides';
import { getSixesMatches } from '@/lib/bets/listTeamBets';
import { trs } from '@/i18n/tr';
import { useTranslation } from 'react-i18next';
import React, { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import { disambiguateInitials } from '@/lib/playerInput';
import { Player, PlayerScore, BetConfig, GolfCourse, PlayerGroup, MarkerState, SideBet, ZooEvent, WolfConfig, WolfHoleState, SixesConfig } from '@/types/golf';
import { defaultMarkerState } from '@/types/golf';
import { PlayerScoreInput } from '@/components/scoring/PlayerScoreInput';
import { GroupSelector, getPlayersForGroup, getAllPlayersFromAllGroups } from '@/components/GroupSelector';
import { SideBetsDialog } from '@/components/scoring/SideBetsDialog';
import { OyesesDialog } from '@/components/scoring/OyesesDialog';
import { ZoologicoDialog } from '@/components/scoring/ZoologicoDialog';
import { WolfDecisionPanel } from '@/components/bets/WolfDecisionPanel';
import { SixesActiveBadge } from '@/components/bets/SixesActiveBadge';

import { calculateWolfBets, getWolfRedemptionHole, resolveWolfHole } from '@/lib/bets/wolf';
import { playOrderIndex } from '@/lib/bets/shared';
import { getNineHoles } from '@/lib/handicapUtils';
import type { useWolf } from '@/hooks/useWolf';
import { Button } from '@/components/ui/button';
import { Check, CheckCircle2, DollarSign, Target, AlertTriangle } from 'lucide-react';

interface ScoringViewProps {
  players: Player[];
  playerGroups: PlayerGroup[];
  course: GolfCourse;
  currentHole: number;
  setCurrentHole: (hole: number) => void;
  scores: Map<string, PlayerScore[]>;
  confirmedHoles: Set<number>;
  isHoleConfirmed: (holeNumber: number) => boolean;
  confirmHole: (holeNumber: number, playerIds?: string[]) => void;
  updateScore: (playerId: string, holeNumber: number, updates: Partial<PlayerScore>) => void;
  betConfig: BetConfig;
  holePar: number;
  profile: { id: string } | null;
  onAddSideBet?: (bet: SideBet) => void;
  onUpdateSideBet?: (bet: SideBet) => void;
  onDeleteSideBet?: (betId: string) => void;
  onAddZooEvent?: (event: ZooEvent) => void;
  onUpdateZooEvent?: (event: ZooEvent) => void;
  onDeleteZooEvent?: (eventId: string) => void;
  wolfHook?: ReturnType<typeof useWolf>;
  wolfConfig?: WolfConfig;
  wolfHoleStates?: WolfHoleState[];
  canManageWolf?: (groupId?: string) => boolean;
  currentUserId?: string;
  isOrganizer?: boolean;
  onWolfDecision?: (holeNumber: number, partnerIds: string[], wentSolo: boolean, redemptionMode?: 'normal' | 'all_in', redemptionWolfId?: string, allInAmount?: number, groupId?: string) => Promise<void>;
  onWolfResolve?: (holeNumber: number, result: 'won' | 'lost' | 'tied', groupId?: string) => Promise<void>;
  onWolfRevert?: (holeNumber: number, groupId?: string) => Promise<void>;
  onWolfRecalculate?: (holeNumber: number, groupId?: string) => Promise<void>;
  startingHole?: 1 | 10;
}

/** Hole nav bar that auto-scrolls to center the active hole */
const HoleNavigationBar: React.FC<{
  currentHole: number;
  setCurrentHole: (hole: number) => void;
  isHoleConfirmedForDisplayGroup: (hole: number) => boolean;
  activeHoles: number[];
}> = ({ currentHole, setCurrentHole, isHoleConfirmedForDisplayGroup, activeHoles }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRefs = useRef<Map<number, HTMLButtonElement>>(new Map());

  useEffect(() => {
    const btn = buttonRefs.current.get(currentHole);
    if (btn && containerRef.current) {
      const container = containerRef.current;
      const scrollLeft = btn.offsetLeft - container.clientWidth / 2 + btn.offsetWidth / 2;
      container.scrollTo({ left: scrollLeft, behavior: 'smooth' });
    }
  }, [currentHole]);

  return (
    <div ref={containerRef} className="flex gap-1 overflow-x-auto pb-2 pt-1">
      {activeHoles.map((hole, idx) => {
        const confirmed = isHoleConfirmedForDisplayGroup(hole);
        return (
          <button
            key={hole}
            ref={(el) => { if (el) buttonRefs.current.set(hole, el); }}
            onClick={() => setCurrentHole(hole)}
            className={`min-w-[2rem] h-8 rounded-full text-sm font-medium transition-all relative
              ${currentHole === hole ? 'bg-primary text-primary-foreground scale-110' : 
                confirmed ? 'bg-green-500/20 text-green-700 dark:text-green-400 ring-2 ring-green-500' : 'bg-muted text-muted-foreground hover:bg-muted/80'}
              ${idx === 8 ? 'mr-2' : ''}`}
          >
            {hole}
          </button>
        );
      })}
    </div>
  );
};

export const ScoringView: React.FC<ScoringViewProps> = ({
  players,
  playerGroups,
  course,
  currentHole,
  setCurrentHole,
  scores,
  confirmedHoles,
  isHoleConfirmed,
  confirmHole,
  updateScore,
  betConfig,
  holePar,
  profile,
  onAddSideBet,
  onUpdateSideBet,
  onDeleteSideBet,
  onAddZooEvent,
  onUpdateZooEvent,
  onDeleteZooEvent,
  wolfHook,
  wolfConfig: legacyWolfConfig,
  wolfHoleStates: legacyWolfHoleStates,
  canManageWolf,
  currentUserId,
  isOrganizer,
  onWolfDecision,
  onWolfResolve,
  onWolfRevert,
  onWolfRecalculate,
  startingHole = 1,
}) => {
  const { t } = useTranslation();
  const isNineHole = (betConfig?.roundHoles ?? 18) === 9;
  const activeHoles = useMemo(() => {
    // Play order: 10-18 first when the round starts on hole 10
    const { front, back } = getNineHoles(startingHole);
    return isNineHole ? front : [...front, ...back];
  }, [isNineHole, startingHole]);
  const minHole = activeHoles[0];
  const maxHole = activeHoles[activeHoles.length - 1];

  useEffect(() => {
    if (!activeHoles.includes(currentHole)) {
      setCurrentHole(minHole);
    }
  }, [activeHoles, currentHole, minHole, setCurrentHole]);

  // Auto-detect user's group for default selection
  const userGroupIndex = useMemo(() => {
    if (!profile?.id || playerGroups.length === 0) return 0;
    if (players.some(p => p.profileId === profile.id)) return 0;
    for (let i = 0; i < playerGroups.length; i++) {
      if (playerGroups[i].players.some(p => p.profileId === profile.id)) return i + 1;
    }
    return 0;
  }, [profile?.id, players, playerGroups]);

  const [displayGroupIndex, setDisplayGroupIndex] = useState(0);

  const hasSetInitialGroup = useRef(false);
  useEffect(() => {
    if (!hasSetInitialGroup.current && playerGroups.length > 0) {
      setDisplayGroupIndex(userGroupIndex);
      hasSetInitialGroup.current = true;
    }
  }, [userGroupIndex, playerGroups.length]);
  
  const hasMultipleGroups = playerGroups.length > 0;
  
  const displayPlayers = useMemo(() => {
    const groupPlayers = getPlayersForGroup(displayGroupIndex, players, playerGroups);
    if (!profile?.id) return groupPlayers;
    return [...groupPlayers].sort((a, b) => {
      const aIsBase = a.profileId === profile.id;
      const bIsBase = b.profileId === profile.id;
      if (aIsBase && !bIsBase) return -1;
      if (!aIsBase && bIsBase) return 1;
      return 0;
    });
  }, [displayGroupIndex, players, playerGroups, profile?.id]);
  
  const allPlayers = useMemo(() => {
    return getAllPlayersFromAllGroups(players, playerGroups);
  }, [players, playerGroups]);

  const disambiguatedInitials = useMemo(() => disambiguateInitials(displayPlayers), [displayPlayers]);

  const isHoleConfirmedForDisplayGroup = useCallback(
    (holeNumber: number): boolean => {
      if (!displayPlayers.length) return false;
      return displayPlayers.every((p) => {
        const hs = scores.get(p.id)?.find((s) => s.holeNumber === holeNumber);
        return Boolean(hs?.confirmed);
      });
    },
    [displayPlayers, scores]
  );

  const groupBetConfig = useMemo(() => resolveConfigForGroup(betConfig, displayPlayers[0]?.groupId), [betConfig, displayPlayers]);
  const wolfGroupId = displayPlayers[0]?.groupId;
  const wolfConfig = wolfHook ? wolfHook.getWolfConfig(wolfGroupId) : legacyWolfConfig;
  const wolfHoleStates = wolfHook ? wolfHook.getHoleStates(wolfGroupId) : legacyWolfHoleStates;
  const wolfCanEdit = (isOrganizer ?? false) || (canManageWolf?.(wolfGroupId) ?? false);

  const handleConfirmHole = useCallback((holeNumber: number) => {
    const playerIds = displayPlayers.map(p => p.id);
    confirmHole(holeNumber, playerIds);

    // Auto-resolve or recalculate wolf hole on confirm
    if (wolfConfig && wolfHoleStates) {
      const holeState = wolfHoleStates.find(s => s.holeNumber === holeNumber) ?? null;
      if (holeState && holeState.result !== null && onWolfRecalculate) {
        // Score changed after resolution — recalculate
        onWolfRecalculate(holeNumber, wolfGroupId);
      } else if (holeState && holeState.result === null && onWolfResolve) {
        const wolfTeam = [holeState.wolfPlayerId, ...holeState.partnerIds];
        const rivalTeam = displayPlayers.filter(p => !wolfTeam.includes(p.id)).map(p => p.id);
        const resolved = resolveWolfHole(
          wolfTeam, rivalTeam, holeNumber, displayPlayers, scores, course, wolfConfig, startingHole
        );
        const result = resolved.winner === 'wolf' ? 'won'
          : resolved.winner === 'rival' ? 'lost' : 'tied';
        onWolfResolve(holeNumber, result, wolfGroupId);
      }
    }

    // Auto-advance to next unconfirmed hole (within active range)
    const findNextUnconfirmed = (): number | null => {
      const idx = activeHoles.indexOf(holeNumber);
      const after = idx >= 0 ? activeHoles.slice(idx + 1) : activeHoles;
      const before = idx >= 0 ? activeHoles.slice(0, idx) : [];
      for (const h of after) if (!isHoleConfirmedForDisplayGroup(h)) return h;
      for (const h of before) if (!isHoleConfirmedForDisplayGroup(h)) return h;
      return null;
    };

    const next = findNextUnconfirmed();
    if (next !== null) {
      setTimeout(() => setCurrentHole(next), 350);
    }
  }, [displayPlayers, confirmHole, isHoleConfirmedForDisplayGroup, setCurrentHole, onWolfResolve, onWolfRecalculate, wolfConfig, wolfHoleStates, wolfGroupId, scores, course, activeHoles, startingHole]);

  // Wolf: check if decision is needed before confirming
  // Bets captured here follow the displayed group's own matrix
  const sixesMatches = useMemo(() => getSixesMatches(betConfig, displayPlayers)
    .filter(m => !m.disabled && m.playerIds.every(id => displayPlayers.some(p => p.id === id))), [betConfig, displayPlayers]);
  const wolfEnabled = !!(groupBetConfig?.wolfSetup?.enabled);
  const wolfNeedsDecision = !!(
    wolfEnabled &&
    wolfConfig &&
    displayPlayers.length >= 4 &&
    !wolfHoleStates?.find(s => s.holeNumber === currentHole) &&
    !isHoleConfirmedForDisplayGroup(currentHole)
  );

  return (
    <>
      {/* Group Selector (only if multiple groups) */}
      {hasMultipleGroups && (
        <div className="bg-card border border-border rounded-lg p-2 mb-2">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-medium text-muted-foreground">{t('play.scoringFor')}</span>
          </div>
          <GroupSelector
            currentGroupIndex={displayGroupIndex}
            players={players}
            playerGroups={playerGroups}
            onGroupChange={setDisplayGroupIndex}
          />
        </div>
      )}

      {/* Hole Navigation */}
      <HoleNavigationBar currentHole={currentHole} setCurrentHole={setCurrentHole} isHoleConfirmedForDisplayGroup={isHoleConfirmedForDisplayGroup} activeHoles={activeHoles} />

      {/* Sixes Badge */}
      {sixesMatches.map(m => (
        <SixesActiveBadge
          key={m.key}
          currentHole={currentHole}
          sixesConfig={m.config}
          startingHole={startingHole}
          players={displayPlayers}
        />
      ))}

      {/* Wolf Decision Panel — prominent at top */}
      {wolfEnabled && wolfConfig && displayPlayers.length >= 4 && (() => {
        // Use wolfConfig (persisted source of truth) for wolf resolution
        const wolfParticipants = wolfConfig?.participantIds ?? [];
        const wolfPlayerOrder = wolfConfig?.playerOrder ?? [];
        const regularWolfPlayerId = wolfPlayerOrder.length > 0
          ? wolfPlayerOrder[playOrderIndex(currentHole, startingHole) % wolfPlayerOrder.length]
          : wolfParticipants.length > 0
            ? wolfParticipants[playOrderIndex(currentHole, startingHole) % wolfParticipants.length]
            : displayPlayers[playOrderIndex(currentHole, startingHole) % displayPlayers.length]?.id ?? '';
        
        // Last-hole redemption (18, or 9 when starting on hole 10): identify biggest loser as candidate (optional)
        const isRedemptionHole = currentHole === getWolfRedemptionHole(startingHole, isNineHole ? 9 : 18) && groupBetConfig?.wolfSetup?.hole18Redemption;
        let redemptionCandidateId: string | null = null;
        let redemptionCandidateLoss = 0;
        if (isRedemptionHole && wolfHoleStates) {
          const pnl = new Map<string, number>();
          displayPlayers.filter(p => !wolfParticipants.length || wolfParticipants.includes(p.id)).forEach(p => pnl.set(p.id, 0));
          calculateWolfBets(displayPlayers, wolfConfig, wolfHoleStates.filter(s => playOrderIndex(s.holeNumber, startingHole) < playOrderIndex(currentHole, startingHole)), scores, course, startingHole).forEach(bet => {
            pnl.set(bet.playerId, (pnl.get(bet.playerId) ?? 0) + bet.amount);
          });
          const sorted = [...pnl.entries()].sort((a, b) => a[1] - b[1]);
          if (sorted.length >= 2 && sorted[0][1] < 0 && sorted[0][1] < sorted[1][1]) {
            redemptionCandidateId = sorted[0][0];
            redemptionCandidateLoss = Math.abs(sorted[0][1]);
          }
        }

        // Don't auto-override; pass candidate info so the panel can offer the choice
        const storedState = wolfHoleStates?.find(s => s.holeNumber === currentHole);
        // Show the result derived from the current scores, not a possibly stale saved result.
        let existingState = storedState;
        if (storedState && storedState.result !== null && course) {
          const wolfTeam = [storedState.wolfPlayerId, ...storedState.partnerIds];
          const rivalTeam = displayPlayers.filter(p => !wolfTeam.includes(p.id)).map(p => p.id);
          const resolved = resolveWolfHole(wolfTeam, rivalTeam, currentHole, displayPlayers, scores, course, wolfConfig, startingHole);
          const liveResult = resolved.winner === 'wolf' ? 'won' : resolved.winner === 'rival' ? 'lost' : 'tied';
          if (liveResult !== storedState.result) existingState = { ...storedState, result: liveResult };
        }
        // Always use rotation-derived wolfId; ignore stale saved wolfPlayerId
        const effectiveWolfId = existingState?.redemptionMode !== undefined ? existingState.wolfPlayerId : regularWolfPlayerId;

        return (
          <WolfDecisionPanel
            key={`wolf-${wolfGroupId ?? 'main'}-${currentHole}`}
            holeNumber={currentHole}
            startingHole={startingHole}
            players={displayPlayers}
            wolfPlayerId={effectiveWolfId}
            holeState={existingState ?? null}
            wolfConfig={wolfConfig}
            isOrganizer={wolfCanEdit}
            currentUserId={currentUserId ?? null}
            onDecision={async (partnerIds, wentSolo, redemptionMode) => {
              await onWolfDecision?.(currentHole, partnerIds, wentSolo, redemptionMode,
                redemptionMode ? redemptionCandidateId ?? undefined : undefined,
                redemptionMode === 'all_in' ? Math.abs(redemptionCandidateLoss) : undefined, wolfGroupId);
            }}
            onRevert={(hole) => onWolfRevert?.(hole, wolfGroupId) ?? Promise.resolve()}
            isRedemption={false}
            redemptionCandidateId={redemptionCandidateId ?? undefined}
            redemptionCandidateLoss={Math.abs(redemptionCandidateLoss)}
            regularWolfPlayerId={regularWolfPlayerId}
          />
        );
      })()}

      {/* Player Score Inputs — wrapped in relative container for floating Oyes */}
      <div className="relative">
        {displayPlayers.map(player => {
          const playerScores = scores.get(player.id) || [];
          const holeScore = playerScores.find(s => s.holeNumber === currentHole);
          const isBasePlayer = player.profileId === profile?.id;

          // Zoológico inline state per player+hole
          const zooEnabled = groupBetConfig.zoologico?.enabled && !!onAddZooEvent;
          const zooEnabledAnimals = zooEnabled
            ? (groupBetConfig.zoologico?.enabledAnimals || ['camello', 'pez', 'gorila'])
            : undefined;
          const playerHoleZooEvents = zooEnabled
            ? (groupBetConfig.zoologico?.events || []).filter(e => e.playerId === player.id && e.holeNumber === currentHole)
            : [];
          const zooCounts: Partial<Record<import('@/types/golf').ZooAnimalType, number>> = {};
          for (const e of playerHoleZooEvents) {
            zooCounts[e.animalType] = (zooCounts[e.animalType] ?? 0) + (e.count || 1);
          }
          const handleZooCountChange = (animal: import('@/types/golf').ZooAnimalType, newCount: number) => {
            if (!zooEnabled) return;
            const existing = playerHoleZooEvents.find(e => e.animalType === animal);
            if (newCount <= 0) {
              if (existing && onDeleteZooEvent) onDeleteZooEvent(existing.id);
              return;
            }
            if (existing && onUpdateZooEvent) {
              onUpdateZooEvent({ ...existing, count: newCount });
            } else if (onAddZooEvent) {
              onAddZooEvent({
                id: `zoo-${Date.now()}-${player.id}-${animal}`,
                animalType: animal,
                playerId: player.id,
                holeNumber: currentHole,
                count: newCount,
                createdAt: new Date().toISOString(),
              });
            }
          };

          return (
            <PlayerScoreInput
              key={player.id}
              playerName={player.name}
              playerInitials={disambiguatedInitials.get(player.id) || player.initials}
              avatarColor={player.color}
              holeNumber={currentHole}
              par={holePar}
              strokes={holeScore?.strokes ?? holePar}
              putts={holeScore?.putts ?? 2}
              markers={holeScore?.markers || defaultMarkerState}
              onStrokesChange={(strokes) => updateScore(player.id, currentHole, { strokes })}
              onPuttsChange={(putts) => updateScore(player.id, currentHole, { putts })}
              onMarkersChange={(markers) => updateScore(player.id, currentHole, { markers })}
              handicapStrokes={holeScore?.strokesReceived || 0}
              isBasePlayer={isBasePlayer}
              playerId={player.profileId || player.id}
              basePlayerId={profile?.id}
              zooEnabledAnimals={zooEnabledAnimals}
              zooCounts={zooCounts}
              onZooCountChange={zooEnabled ? handleZooCountChange : undefined}
            />
          );
        })}

        {/* Floating Oyes Button — only on Par 3 */}
        {holePar === 3 && (
          <div className="sticky bottom-24 flex justify-end pointer-events-none z-20 -mt-2 mb-2 pr-[4.5rem]">
            <div className="pointer-events-auto">
              <OyesesDialog
                players={displayPlayers}
                betConfig={groupBetConfig}
                basePlayerId={profile?.id}
                currentHole={currentHole}
                isPar3={holePar === 3}
                proximitiesAcumulado={new Map(
                  displayPlayers.map(p => {
                    const hs = scores.get(p.id)?.find(s => s.holeNumber === currentHole);
                    return [p.id, hs?.oyesProximity ?? null];
                  })
                )}
                onProximityAcumuladoChange={(playerId, proximity) => {
                  updateScore(playerId, currentHole, { oyesProximity: proximity });
                }}
                proximitiesSangron={new Map(
                  displayPlayers.map(p => {
                    const hs = scores.get(p.id)?.find(s => s.holeNumber === currentHole);
                    return [p.id, hs?.oyesProximitySangron ?? null];
                  })
                )}
                onProximitySangronChange={(playerId, proximity) => {
                  updateScore(playerId, currentHole, { oyesProximitySangron: proximity });
                }}
                trigger={
                  <button className="h-12 w-12 rounded-full bg-[hsl(155,100%,20%)] text-[hsl(50,95%,55%)] shadow-lg shadow-primary/30 border-2 border-[hsl(50,95%,55%)]/40 flex items-center justify-center animate-pulse hover:animate-none hover:brightness-110 transition-all">
                    <Target className="h-6 w-6" />
                  </button>
                }
              />
            </div>
          </div>
        )}
      </div>

      {/* Confirm Button */}
      <Button 
        onClick={() => handleConfirmHole(currentHole)}
        disabled={isHoleConfirmedForDisplayGroup(currentHole) || wolfNeedsDecision}
        className={`w-full ${isHoleConfirmedForDisplayGroup(currentHole) ? 'bg-green-600 hover:bg-green-600' : wolfNeedsDecision ? 'bg-amber-600 hover:bg-amber-600' : 'bg-accent hover:bg-accent/90'}`}
      >
        {wolfNeedsDecision ? (
          <><AlertTriangle className="h-4 w-4 mr-2" /> {t('play.wolfMustDeclare')}</>
        ) : isHoleConfirmedForDisplayGroup(currentHole) ? (
          <><CheckCircle2 className="h-4 w-4 mr-2" /> {t('play.holeConfirmed')}</>
        ) : (
          <><Check className="h-4 w-4 mr-2" /> {t('play.confirmHole', { hole: currentHole })}</>
        )}
      </Button>

      {/* Navigation Buttons and Side Bets */}
      <div className="flex gap-2 pt-2">
        <Button variant="outline" onClick={() => {
          const idx = activeHoles.indexOf(currentHole);
          if (idx > 0) setCurrentHole(activeHoles[idx - 1]);
        }} disabled={currentHole === minHole} className="flex-1 px-2 text-sm">
          {trs("← Ant")}
        </Button>
        
        {/* Side Bets Button */}
        {onAddSideBet && (
          <SideBetsDialog
            players={getAllPlayersFromAllGroups(players, playerGroups)}
            sideBets={betConfig.sideBets?.bets || []}
            onAddSideBet={onAddSideBet}
            onUpdateSideBet={onUpdateSideBet}
            onDeleteSideBet={onDeleteSideBet}
            basePlayerId={profile?.id}
            currentHole={currentHole}
            trigger={
              <Button variant="outline" size="icon" className="shrink-0">
                <DollarSign className="h-4 w-4" />
              </Button>
            }
          />
        )}
        
        {/* Zoológico Button */}
        {groupBetConfig.zoologico?.enabled && onAddZooEvent && (
          <ZoologicoDialog
            players={getAllPlayersFromAllGroups(players, playerGroups)}
            events={groupBetConfig.zoologico?.events || []}
            enabledAnimals={groupBetConfig.zoologico?.enabledAnimals || ['camello', 'pez', 'gorila']}
            valuePerOccurrence={groupBetConfig.zoologico?.valuePerOccurrence ?? 10}
            onAddEvent={onAddZooEvent}
            onUpdateEvent={onUpdateZooEvent}
            onDeleteEvent={onDeleteZooEvent}
            basePlayerId={profile?.id}
            currentHole={currentHole}
            trigger={
              <Button variant="outline" size="sm" className="shrink-0 px-2 text-lg">
                🐾
              </Button>
            }
          />
        )}

        
        <Button onClick={() => {
          const idx = activeHoles.indexOf(currentHole);
          if (idx >= 0 && idx < activeHoles.length - 1) setCurrentHole(activeHoles[idx + 1]);
        }} disabled={currentHole === maxHole} className="flex-1 px-2 text-sm">
          {trs("Sig →")}
        </Button>
      </div>
    </>
  );
};
