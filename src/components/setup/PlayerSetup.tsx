import { trs } from '@/i18n/tr';
import React, { useState, useMemo } from 'react';
import { Plus, X, User, Users2, Calculator, UserPlus, Loader2, Shield, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Player, PlayerGroup } from '@/types/golf';
import { cn } from '@/lib/utils';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { initialsFromPlayerName, validatePlayerName, formatPlayerName, disambiguateInitials } from '@/lib/playerInput';
import { toast } from 'sonner';
import { USGAHandicapDialog } from './USGAHandicapDialog';
import { useIsRoundTournamentManager } from '@/hooks/useIsRoundTournamentManager';
import { useAuth } from '@/contexts/AuthContext';
import { PlayerAvatar } from '@/components/PlayerAvatar';
import { supabase } from '@/integrations/supabase/client';
import { useTranslation } from 'react-i18next';

const playerColors = [
  'bg-golf-green text-white',
  'bg-golf-gold text-golf-dark',
  'bg-golf-green-light text-golf-dark',
  'bg-golf-dark text-white',
  'bg-blue-600 text-white',
  'bg-purple-600 text-white',
  'bg-orange-600 text-white',
  'bg-pink-600 text-white',
  'bg-cyan-600 text-white',
  'bg-red-600 text-white',
  'bg-indigo-600 text-white',
  'bg-teal-600 text-white',
];

const TEE_OPTIONS = [
  { value: 'blue', label: 'Azul', bgClass: 'bg-blue-600' },
  { value: 'white', label: 'Blanco', bgClass: 'bg-white border border-gray-300' },
  { value: 'yellow', label: 'Dorado', bgClass: 'bg-yellow-400' },
  { value: 'red', label: 'Rojo', bgClass: 'bg-red-600' },
];

interface PlayerSetupProps {
  players: Player[];
  onChange: (players: Player[]) => void;
  maxPlayers?: number;
  groups?: PlayerGroup[];
  onGroupsChange?: (groups: PlayerGroup[]) => void;
  multiGroupEnabled?: boolean;
  onAddGroupClick?: () => void;
  showAddGroupButton?: boolean;
  defaultTeeColor?: string; // Round's default tee color
  courseId?: string | null; // Current course for Course Handicap calculation
  onAddFromFriendsClick?: () => void; // Callback to open friends dialog
  organizerProfileId?: string | null; // Profile ID of the round organizer - cannot be deleted
  roundId?: string | null; // Active round id (used to persist co-admin flag)
}

export const PlayerSetup: React.FC<PlayerSetupProps> = ({
  players,
  onChange,
  maxPlayers = 6,
  groups = [],
  onGroupsChange,
  multiGroupEnabled = false,
  onAddGroupClick,
  showAddGroupButton = false,
  defaultTeeColor = 'white',
  courseId = null,
  onAddFromFriendsClick,
  organizerProfileId = null,
  roundId = null,
}) => {
  const { t } = useTranslation();
  const { profile } = useAuth();
  const isTournamentManager = useIsRoundTournamentManager(roundId);
  const [newPlayerName, setNewPlayerName] = useState('');
  const [activeGroupId, setActiveGroupId] = useState<string | null>(groups[0]?.id || null);
  const [bulkCalculating, setBulkCalculating] = useState(false);
  
  // USGA Handicap dialog state
  const [usgaDialogOpen, setUsgaDialogOpen] = useState(false);
  const [selectedPlayerForUSGA, setSelectedPlayerForUSGA] = useState<{
    id: string;
    name: string;
    profileId: string | null;
    teeColor: string;
  } | null>(null);

  // Disambiguate initials when there are collisions
  const disambiguatedInitials = useMemo(() => disambiguateInitials(players), [players]);

  // Resolve profile_id for a player (could be the current user or need lookup)
  const getProfileIdForPlayer = async (player: Player): Promise<string | null> => {
    // Check if this player matches the logged-in user's profile
    if (profile && (
      player.name.toLowerCase() === profile.display_name.toLowerCase() ||
      player.id.startsWith('organizer') ||
      player.profileId === profile.id
    )) {
      return profile.id;
    }
    
    // If player has a stored profileId, use it
    if (player.profileId) {
      return player.profileId;
    }

    // Try to find a matching profile by display name
    const { data } = await supabase
      .from('profiles')
      .select('id')
      .ilike('display_name', player.name)
      .maybeSingle();

    return data?.id || null;
  };

  const handleOpenUSGADialog = async (player: Player) => {
    const profileId = await getProfileIdForPlayer(player);
    
    if (!profileId) {
       toast.error(t('setup.playerNeedsProfile'));
      return;
    }

    setSelectedPlayerForUSGA({
      id: player.id,
      name: player.name,
      profileId,
      teeColor: player.teeColor || defaultTeeColor,
    });
    setUsgaDialogOpen(true);
  };

  const handleApplyUSGAHandicap = (handicap: number) => {
    if (!selectedPlayerForUSGA) return;
    
    updatePlayer(selectedPlayerForUSGA.id, { handicap });
     toast.success(t('setup.handicapApplied', { handicap, name: selectedPlayerForUSGA.name }));
  };

  // Bulk calculate Course Handicaps for all players by recalculating from round history
  const handleBulkUSGACalculation = async () => {
    if (players.length === 0) return;
    setBulkCalculating(true);
    let updated = 0;
    let skipped = 0;

    try {
      // Step 1: Resolve all profile IDs in parallel
      const profileIdResults = await Promise.all(
        players.map(async (player) => ({
          player,
          profileId: await getProfileIdForPlayer(player),
        }))
      );

      const validPlayers = profileIdResults.filter(r => r.profileId !== null) as {
        player: Player;
        profileId: string;
      }[];

      if (validPlayers.length === 0) {
         toast.info(t('setup.noRegisteredProfiles'));
        setBulkCalculating(false);
        return;
      }

      // Step 2: If course selected, batch-fetch tee data + par
      let courseTeesMap = new Map<string, { courseRating: number; slopeRating: number }>();
      let coursePar = 72;

      if (courseId) {
        const [teesResult, holesResult] = await Promise.all([
          supabase.from('course_tees').select('tee_color, course_rating, slope_rating').eq('course_id', courseId),
          supabase.from('course_holes').select('par').eq('course_id', courseId),
        ]);

        (teesResult.data || []).forEach(t => {
          courseTeesMap.set(t.tee_color, { courseRating: t.course_rating, slopeRating: t.slope_rating });
        });
        coursePar = (holesResult.data || []).reduce((sum, h) => sum + h.par, 0) || 72;
      }

      // Step 3: Hybrid approach - use persisted Handicap Index when fresh, fallback to recalculation
      const { calculateHandicapIndexForProfile, calculateCourseHandicap } = await import('@/lib/usgaHandicap');

      const handicapUpdates = new Map<string, number>();
      const profileIds = validPlayers.map(v => v.profileId);

      // 3a: Batch-fetch current_handicap from profiles
      const { data: profilesData } = await supabase
        .from('profiles')
        .select('id, current_handicap')
        .in('id', profileIds);

      const currentHandicapByProfile = new Map<string, number>();
      (profilesData || []).forEach(p => {
        currentHandicapByProfile.set(p.id, Number(p.current_handicap) || 0);
      });

      // 3b: Split into fast-path and slow-path
      // After backfill, profiles.current_handicap is reliable when it differs from the default (20).
      // The close flow keeps it updated for future rounds.
      const freshPlayers: typeof validPlayers = [];
      const stalePlayers: typeof validPlayers = [];

      for (const vp of validPlayers) {
        const stored = currentHandicapByProfile.get(vp.profileId);
        // Trust persisted value when it's > 0 and not the default 20.0
        if (stored !== undefined && stored > 0 && stored !== 20) {
          freshPlayers.push(vp);
        } else {
          stalePlayers.push(vp);
        }
      }

      console.log(`[BulkUSGA] Fast path: ${freshPlayers.length}, Slow path: ${stalePlayers.length}`);

      // 3d: Fast path - use persisted current_handicap directly
      for (const { player, profileId } of freshPlayers) {
        const handicapIndex = currentHandicapByProfile.get(profileId)!;
        let finalHandicap = Math.round(handicapIndex);

        if (courseId) {
          const playerTee = player.teeColor || defaultTeeColor;
          const teeData = courseTeesMap.get(playerTee);
          if (teeData) {
            finalHandicap = calculateCourseHandicap(
              handicapIndex, teeData.slopeRating, teeData.courseRating, coursePar
            );
          }
        }

        handicapUpdates.set(player.id, finalHandicap);
        updated++;
      }

      // 3e: Slow path - full recalculation for profiles without history
      if (stalePlayers.length > 0) {
        const staleResults = await Promise.all(
          stalePlayers.map(async ({ player, profileId }) => {
            try {
              const handicapIndex = await calculateHandicapIndexForProfile(profileId);
              return { player, profileId, handicapIndex };
            } catch (err) {
              console.warn(`[BulkUSGA] Error calculating for ${player.name}:`, err);
              return { player, profileId, handicapIndex: null };
            }
          })
        );

        for (const { player, handicapIndex } of staleResults) {
          if (handicapIndex === null) {
            skipped++;
            continue;
          }

          let finalHandicap = Math.round(handicapIndex);

          if (courseId) {
            const playerTee = player.teeColor || defaultTeeColor;
            const teeData = courseTeesMap.get(playerTee);
            if (teeData) {
              finalHandicap = calculateCourseHandicap(
                handicapIndex, teeData.slopeRating, teeData.courseRating, coursePar
              );
            }
          }

          handicapUpdates.set(player.id, finalHandicap);
          updated++;
        }
      }

      // Apply all updates in a single onChange call
      if (handicapUpdates.size > 0) {
        onChange(players.map(p => {
          const newHcp = handicapUpdates.get(p.id);
          return newHcp !== undefined ? { ...p, handicap: newHcp } : p;
        }));
      }

      // Count players with no profile
      skipped += profileIdResults.filter(r => !r.profileId).length;

      if (updated > 0) {
         toast.success(t('setup.handicapCalculated', { count: updated }));
      }
      if (skipped > 0 && updated === 0) {
         toast.info(t('setup.noSavedHandicaps'));
      } else if (skipped > 0) {
         toast.info(t('setup.playersWithoutIndex', { count: skipped }));
      }
    } catch (err) {
      console.error('[BulkUSGA] Critical error:', err);
       toast.error(t('setup.handicapError'));
    } finally {
      setBulkCalculating(false);
    }
  };

  const addPlayer = () => {
    if (!newPlayerName.trim() || players.length >= maxPlayers) return;

    let safeName = '';
    let initials = '';
    try {
      safeName = validatePlayerName(newPlayerName);
      initials = initialsFromPlayerName(safeName);
    } catch (e: any) {
       toast.error(t('setup.invalidName'));
      return;
    }

    const newPlayer: Player = {
      id: `player-${Date.now()}`,
      name: safeName,
      initials,
      color: playerColors[players.length % playerColors.length],
      handicap: 0, // Default to 0, user can optionally load USGA handicap
      teeColor: defaultTeeColor, // Inherit round's default tee color
    };

    onChange([...players, newPlayer]);
    setNewPlayerName('');
  };

  const removePlayer = (id: string) => {
    // Check if this player is the organizer - organizers cannot be removed
    const playerToRemove = players.find(p => p.id === id);
    if (playerToRemove && organizerProfileId && playerToRemove.profileId === organizerProfileId) {
       toast.error(t('setup.organizerCannotRemove'));
      return;
    }
    onChange(players.filter(p => p.id !== id));
  };

  // Check if a player is the organizer (cannot be deleted)
  const isPlayerOrganizer = (player: Player): boolean => {
    if (!organizerProfileId) return false;
    return player.profileId === organizerProfileId;
  };

  const updatePlayer = (id: string, updates: Partial<Player>) => {
    onChange(players.map(p => p.id === id ? { ...p, ...updates } : p));
  };

  const addGroup = () => {
    if (!onGroupsChange) return;
    const newGroup: PlayerGroup = {
      id: `group-${Date.now()}`,
      name: `Grupo ${groups.length + 1}`,
      players: [],
    };
    onGroupsChange([...groups, newGroup]);
    setActiveGroupId(newGroup.id);
  };

  const removeGroup = (groupId: string) => {
    if (!onGroupsChange || groups.length <= 1) return;
    const groupToRemove = groups.find(g => g.id === groupId);
    if (groupToRemove) {
      // Move players back to first group
      const updatedGroups = groups.filter(g => g.id !== groupId);
      if (updatedGroups.length > 0) {
        updatedGroups[0].players = [...updatedGroups[0].players, ...groupToRemove.players];
      }
      onGroupsChange(updatedGroups);
      setActiveGroupId(updatedGroups[0]?.id || null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
         <Label className="text-sm font-medium">{t('setup.players')} ({players.length}/{maxPlayers})</Label>
        <div className="flex items-center gap-1">
          {/* Bulk USGA Calculator */}
          {players.length >= 1 && (
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-muted-foreground hover:text-primary"
              onClick={handleBulkUSGACalculation}
              disabled={bulkCalculating}
               title={t('setup.calculateAllHandicaps')}
            >
              {bulkCalculating ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Calculator className="h-4 w-4" />
              )}
            </Button>
          )}
          {multiGroupEnabled && onGroupsChange && (
            <Button 
              variant="outline" 
              size="sm" 
              onClick={addGroup}
              className="h-8 text-xs gap-1"
            >
              <Users2 className="h-3.5 w-3.5" />
               {t('setup.addGroup')}
            </Button>
          )}
        </div>
      </div>

      {/* Multi-group tabs */}
      {multiGroupEnabled && groups.length > 0 && (
        <div className="flex gap-1 overflow-x-auto pb-1">
          {groups.map((group, idx) => (
            <button
              key={group.id}
              onClick={() => setActiveGroupId(group.id)}
              className={cn(
                'flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap',
                activeGroupId === group.id 
                  ? 'bg-primary text-primary-foreground' 
                  : 'bg-muted text-muted-foreground hover:bg-muted/80'
              )}
            >
              {group.name} ({group.players.length})
              {groups.length > 1 && (
                <X 
                  className="h-3 w-3 ml-1 hover:text-destructive" 
                  onClick={(e) => {
                    e.stopPropagation();
                    removeGroup(group.id);
                  }}
                />
              )}
            </button>
          ))}
        </div>
      )}
      
      {/* Player List - sorted with logged-in player first */}
      <div className="space-y-2">
        {[...players].sort((a, b) => {
          // Put logged-in player first
          const aIsLoggedIn = profile && (a.profileId === profile.id || a.id.startsWith('organizer'));
          const bIsLoggedIn = profile && (b.profileId === profile.id || b.id.startsWith('organizer'));
          if (aIsLoggedIn && !bIsLoggedIn) return -1;
          if (!aIsLoggedIn && bIsLoggedIn) return 1;
          return 0;
        }).map((player, index) => (
          <div 
            key={player.id}
            className="bg-card border border-border rounded-lg p-2 space-y-1"
          >
            {/* Row 1: Avatar + Name + Delete */}
            <div className="flex items-center gap-2">
              <PlayerAvatar
                initials={disambiguatedInitials.get(player.id) || player.initials}
                background={player.color || ''}
                size="md"
                isLoggedInUser={!!(profile && (player.profileId === profile.id || player.id.startsWith('organizer')))}
              />

              <div className="flex-1 min-w-0">
                <Input
                  value={player.name || ''}
                  maxLength={100}
                  onChange={(e) => {
                    const raw = e.target.value.slice(0, 100);
                    let initials = player.initials;
                    try {
                      initials = initialsFromPlayerName(raw);
                    } catch {
                      // While typing, it's ok if initials can't be derived yet.
                    }
                    updatePlayer(player.id, {
                      name: raw,
                      initials,
                    });
                  }}
                  className="h-7 text-sm"
                   placeholder={t('setup.playerName')}
                />
              </div>

              {/* Hide delete button for organizer - organizer cannot be removed */}
              {!isPlayerOrganizer(player) && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 shrink-0 text-muted-foreground hover:text-destructive"
                  onClick={() => removePlayer(player.id)}
                >
                  <X className="h-4 w-4" />
                </Button>
              )}
            </div>


            {/* Row 2: Tee + HCP + USGA calc + Co-admin (right edge) */}
            <div className="flex items-center gap-2 pl-10">
              {/* Tee Selector */}
              <div className="flex items-center gap-1">
                <Label className="text-[10px] text-muted-foreground">{trs("Tee")}</Label>
                <select
                  value={player.teeColor || defaultTeeColor}
                  onChange={(e) => updatePlayer(player.id, { teeColor: e.target.value })}
                  className="h-7 w-20 text-xs rounded border border-border bg-background px-1"
                >
                   {TEE_OPTIONS.map((tee) => (
                    <option key={tee.value} value={tee.value}>
                       {t(`setup.${tee.value}`)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-1">
                <Label className="text-[10px] text-muted-foreground">{trs("HCP")}</Label>
                <Input
                  type="number"
                  value={player.handicap}
                  onChange={(e) => updatePlayer(player.id, { handicap: parseInt(e.target.value) || 0 })}
                  className="h-7 w-14 text-sm text-center"
                  min={0}
                  max={54}
                />
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-muted-foreground hover:text-primary"
                  onClick={() => handleOpenUSGADialog(player)}
                   title={t('setup.calculateUsga')}
                >
                  <Calculator className="h-3.5 w-3.5" />
                </Button>
              </div>

              {/* Co-admin micro toggle pinned to the right edge — only visible to organizer */}
              {profile && (organizerProfileId === profile.id || isTournamentManager)
                && !isPlayerOrganizer(player)
                && player.profileId && (
                <button
                  type="button"
                  onClick={async () => {
                    const newVal = !player.isAdmin;
                    updatePlayer(player.id, { isAdmin: newVal });
                    if (roundId && player.profileId) {
                      try {
                        await supabase
                          .from('round_players')
                          .update({ is_admin: newVal })
                          .eq('round_id', roundId)
                          .eq('profile_id', player.profileId);
                      } catch { /* noop */ }
                    }
                  }}
                  className="ml-auto flex flex-col items-center leading-none shrink-0"
                   title={player.isAdmin ? t('setup.coAdminCanScore') : t('setup.markCoAdmin')}
                   aria-label={t('setup.groupCoAdmin')}
                >
                  {player.isAdmin
                    ? <ShieldCheck className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                    : <Shield className="h-3.5 w-3.5 text-muted-foreground/60 hover:text-muted-foreground" />}
                  <span className={cn(
                    'text-[8px] mt-0.5',
                    player.isAdmin ? 'text-amber-600 dark:text-amber-400 font-medium' : 'text-muted-foreground/70'
                  )}>
                    {trs("co-admin")}
                  </span>
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Add Player */}
      {players.length < maxPlayers && (
        <div className="space-y-2">
          <div className="flex gap-2">
            <Input
              value={newPlayerName}
              maxLength={100}
              onChange={(e) => setNewPlayerName(e.target.value.slice(0, 100))}
               placeholder={t('setup.newPlayerName')}
              className="flex-1"
              onKeyDown={(e) => e.key === 'Enter' && addPlayer()}
            />
            <Button onClick={addPlayer} disabled={!newPlayerName.trim()}>
              <Plus className="h-4 w-4 mr-1" />
               {t('setup.add')}
            </Button>
          </div>
          
          {/* Add from Friends Button */}
          {onAddFromFriendsClick && (
            <Button 
              variant="outline" 
              onClick={onAddFromFriendsClick}
              className="w-full"
            >
              <UserPlus className="h-4 w-4 mr-2" />
               {t('setup.addFromFriends')}
            </Button>
          )}
        </div>
      )}

      {players.length === 0 && (
        <div className="text-center py-6 text-muted-foreground">
          <User className="h-8 w-8 mx-auto mb-2 opacity-50" />
           <p className="text-sm">{t('setup.addPlayersToStart')}</p>
        </div>
      )}

      {/* Add Group Button - always visible when enabled, regardless of player count */}
      {showAddGroupButton && onAddGroupClick && players.length >= 1 && (
        <Button 
          variant="outline" 
          onClick={onAddGroupClick}
          className="w-full mt-2"
        >
          <Users2 className="h-4 w-4 mr-2" />
           {t('setup.addAnotherGroup')}
        </Button>
      )}

      {/* USGA Handicap Dialog */}
      <USGAHandicapDialog
        open={usgaDialogOpen}
        onOpenChange={setUsgaDialogOpen}
        profileId={selectedPlayerForUSGA?.profileId || null}
        playerName={selectedPlayerForUSGA?.name || ''}
        onApplyHandicap={handleApplyUSGAHandicap}
        courseId={courseId}
        teeColor={selectedPlayerForUSGA?.teeColor || defaultTeeColor}
      />
    </div>
  );
};