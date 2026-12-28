import { trs } from '@/i18n/tr';
import { useTranslation } from 'react-i18next';
/**
 * Reusable visualization for Bloques bet results between two players.
 * - Two-line summary header (Ganados / Perdidos) with totals
 * - Horizontal strip of blocks; click opens a Popover with a mini-scorecard
 *   matching the visual style used by Carritos / Foursomes detail popovers.
 */
import React, { useMemo } from 'react';
import { Player, GolfCourse } from '@/types/golf';
import { BloqueResult } from '@/lib/bets/bloques';
import { calculateStrokesPerHole } from '@/lib/handicapUtils';
import { fmtMoney } from '@/lib/formatMoney';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { PlayerAvatar } from '@/components/PlayerAvatar';
import { disambiguateInitials } from '@/lib/playerInput';
import { cn } from '@/lib/utils';

interface Props {
  playerA: Player;
  playerB: Player;
  blocks: BloqueResult[];
  course: GolfCourse;
  /** Bilateral handicap to apply when computing per-hole gross/net (already used by the engine). */
  handicapA?: number;
  handicapB?: number;
  /** Score lookup by player id → array of {holeNumber, strokes} */
  getStrokes: (playerId: string, hole: number) => number | null;
  /** Used to apply Augusta colors only to the logged-in user's avatar. */
  basePlayerId?: string;
  /** All players in scope so initials are disambiguated app-wide. */
  allPlayers?: Player[];
  /** Effective carry-on-tie for this pair (override > group > base). When false, tied blocks are neutralized (gray + dashes). */
  carryOverOnTie?: boolean;
  className?: string;
  startingHole?: 1 | 10;
}

export const BloquesStrip: React.FC<Props> = ({
  playerA, playerB, blocks, course, handicapA = 0, handicapB = 0, getStrokes,
  basePlayerId, allPlayers, carryOverOnTie = true, className, startingHole = 1,
}) => {
  const { t } = useTranslation();
  const strokesA = calculateStrokesPerHole(handicapA, course, startingHole);
  const strokesB = calculateStrokesPerHole(handicapB, course, startingHole);

  const disambiguated = useMemo(
    () => disambiguateInitials(allPlayers && allPlayers.length > 0 ? allPlayers : [playerA, playerB]),
    [allPlayers, playerA, playerB]
  );
  const getAbbr = (p: Player) => disambiguated.get(p.id) || p.initials;
  const isBase = (p: Player) =>
    !!basePlayerId && (p.id === basePlayerId || p.profileId === basePlayerId);

  const wonA: BloqueResult[] = [];
  const wonB: BloqueResult[] = [];
  const tiedResolved: BloqueResult[] = [];
  let totalA = 0;
  let totalB = 0;

  for (const b of blocks) {
    if (!b.resolved) continue;
    if (b.winnerId === playerA.id) { wonA.push(b); totalA += b.amountAtStake; }
    else if (b.winnerId === playerB.id) { wonB.push(b); totalB += b.amountAtStake; }
    else tiedResolved.push(b);
  }

  // In-progress blocks: provisional (not yet settled) standing
  const inProgressBlocks = blocks.filter(b => !b.resolved && (b.holesPlayed ?? 0) > 0);
  const provisionalNet = inProgressBlocks.reduce((sum, b) => {
    if (b.provisionalWinnerId === playerA.id) return sum + b.amountAtStake;
    if (b.provisionalWinnerId === playerB.id) return sum - b.amountAtStake;
    return sum;
  }, 0);

  const renderList = (arr: BloqueResult[]) => arr.map(b => `B${b.blockNumber}`).join(', ');

  return (
    <div className={cn('space-y-2', className)}>
      {/* Two-line summary */}
      <div className="space-y-0.5 text-xs">
        <div className="flex items-center justify-between">
          <span className="text-muted-foreground">
            <span className="text-green-600 font-semibold">Ganados:</span>{' '}
            {wonA.length > 0 ? renderList(wonA) : '—'}
          </span>
          <span className="font-bold tabular-nums text-green-600">
            {totalA > 0 ? `+$${fmtMoney(totalA)}` : '$0'}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-muted-foreground">
            <span className="text-destructive font-semibold">Perdidos:</span>{' '}
            {wonB.length > 0 ? renderList(wonB) : '—'}
          </span>
          <span className="font-bold tabular-nums text-destructive">
            {totalB > 0 ? `-$${fmtMoney(totalB)}` : '$0'}
          </span>
        </div>
        {tiedResolved.length > 0 && (
          <div className={cn('text-[11px]', carryOverOnTie ? 'text-amber-600' : 'text-muted-foreground')}>
            {t('dashboard.tie')}{!carryOverOnTie && t('dashboard.tieNoCount')}: {renderList(tiedResolved)}
          </div>
        )}
        {inProgressBlocks.length > 0 && (
          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
            <span>{t('dashboard.inProgress')}: {renderList(inProgressBlocks)} ({t('dashboard.provisional')})</span>
            <span className={cn('tabular-nums font-semibold italic',
              provisionalNet > 0 ? 'text-green-600/80' : provisionalNet < 0 ? 'text-destructive/80' : 'text-muted-foreground'
            )}>
              {provisionalNet === 0 ? '$0' : `${provisionalNet > 0 ? '+' : '-'}$${fmtMoney(Math.abs(provisionalNet))}`}
            </span>
          </div>
        )}
      </div>

      {/* Block strip */}
      <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${blocks.length}, minmax(0, 1fr))` }}>
        {blocks.map(blk => {
          const inProgress = !blk.resolved && (blk.holesPlayed ?? 0) > 0;
          const provisionalA = inProgress && blk.provisionalWinnerId === playerA.id;
          const provisionalB = inProgress && blk.provisionalWinnerId === playerB.id;
          const provisionalTie = inProgress && blk.provisionalWinnerId === null;
          const isTie = blk.resolved && blk.winnerId === null;
          const isNeutralizedTie = isTie && !carryOverOnTie;
          const aWon = blk.resolved && blk.winnerId === playerA.id;
          const bgCls = !blk.resolved
            ? inProgress
              ? provisionalA
                ? 'bg-green-50 dark:bg-green-900/15 text-green-700/80 dark:text-green-400/80 border-dashed border-green-400/60'
                : provisionalB
                  ? 'bg-red-50 dark:bg-red-900/15 text-red-700/80 dark:text-red-400/80 border-dashed border-red-400/60'
                  : 'bg-amber-50 dark:bg-amber-950/15 text-amber-700/80 dark:text-amber-400/80 border-dashed border-amber-400/60'
              : 'bg-muted/30 text-muted-foreground/60'
            : isNeutralizedTie
              ? 'bg-muted/60 text-muted-foreground'
              : isTie
                ? 'bg-amber-100 dark:bg-amber-950/30 text-amber-700 dark:text-amber-400'
                : aWon
                  ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400'
                  : 'bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400';

          const pill = (
            <button
              type="button"
              className={cn(
                'w-full flex flex-col items-center justify-center py-1.5 rounded text-[10px] font-medium border border-transparent',
                bgCls,
                blk.isCarry && 'ring-1 ring-amber-400/60',
                (blk.resolved || inProgress) && 'hover:opacity-90 cursor-pointer',
              )}
            >
              <span className="font-bold">B{blk.blockNumber}</span>
              <span className={cn('tabular-nums text-[9px]', inProgress && 'italic')}>
                {inProgress
                  ? provisionalTie
                    ? `=$${fmtMoney(blk.amountAtStake)}`
                    : `${provisionalA ? '+' : '-'}$${fmtMoney(blk.amountAtStake)}`
                  : !blk.resolved ? '—'
                  : isNeutralizedTie ? '—'
                  : isTie ? `=$${fmtMoney(blk.amountAtStake)}`
                  : aWon ? `+$${fmtMoney(blk.amountAtStake)}`
                  : `-$${fmtMoney(blk.amountAtStake)}`}
              </span>
              {inProgress && (
                <span className="text-[8px] opacity-80">
                  {blk.holesPlayed}/{blk.holesInBlock}
                </span>
              )}
            </button>
          );

          if (!blk.resolved && !inProgress) {
            return <div key={blk.blockNumber}>{pill}</div>;
          }

          // Build hole list
          const holes: number[] = [];
          for (let h = blk.startHole; h <= blk.endHole; h++) holes.push(h);

          return (
            <Popover key={blk.blockNumber}>
              <PopoverTrigger asChild>{pill}</PopoverTrigger>
              <PopoverContent side="top" align="center" className="w-[66vw] max-w-[280px] p-2">
                <div className="text-xs space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="font-medium flex items-center gap-1">
                      {t('dashboard.block')} {blk.blockNumber} · h{blk.startHole}-{blk.endHole}
                      {blk.multiplier > 1 && (
                        <span className="ml-1 px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 text-[10px] font-bold">
                          {blk.multiplier}x
                        </span>
                      )}
                    </p>
                    <span className={cn('font-bold tabular-nums',
                      inProgress
                        ? provisionalA ? 'text-green-600/80 italic' : provisionalB ? 'text-destructive/80 italic' : 'text-amber-600/80 italic'
                        : isNeutralizedTie ? 'text-muted-foreground' : isTie ? 'text-amber-600' : aWon ? 'text-green-600' : 'text-destructive'
                    )}>
                      {inProgress
                        ? provisionalTie
                          ? `=$${fmtMoney(blk.amountAtStake)}`
                          : `${provisionalA ? '+' : '-'}$${fmtMoney(blk.amountAtStake)}`
                        : isNeutralizedTie
                          ? trs("— (no cuenta)")
                          : isTie
                            ? `=$${fmtMoney(blk.amountAtStake)}`
                            : aWon
                              ? `+$${fmtMoney(blk.amountAtStake)}`
                              : `-$${fmtMoney(blk.amountAtStake)}`}
                    </span>
                  </div>

                  {inProgress && (
                    <p className="text-[10px] text-muted-foreground">
                      {t('dashboard.blockProgress', { p: blk.holesPlayed, n: blk.holesInBlock })}
                    </p>
                  )}

                  {blk.isCarry && (
                    <p className="text-[10px] text-amber-600">
                      {trs("Incluye carry del bloque anterior (importe acumulado)")}
                    </p>
                  )}

                  {/* Mini-scorecard */}
                  <div className="rounded border border-border/60 overflow-hidden">
                    <div
                      className="grid bg-muted/40 text-[11px] font-medium"
                      style={{ gridTemplateColumns: `minmax(40px,auto) repeat(${holes.length}, minmax(22px,1fr)) 36px` }}
                    >
                      <div className="px-2 py-1.5">{t('dashboard.hole')}</div>
                      {holes.map(h => (
                        <div key={h} className="text-center py-1.5">{h}</div>
                      ))}
                      <div className="text-center py-1.5">Σ</div>
                    </div>
                    <div
                      className="grid text-[13px]"
                      style={{ gridTemplateColumns: `minmax(40px,auto) repeat(${holes.length}, minmax(22px,1fr)) 36px` }}
                    >
                      <div className="px-2 py-1.5 text-muted-foreground text-[11px]">{trs("Par")}</div>
                      {holes.map(h => {
                        const par = course.holes[h - 1]?.par ?? 4;
                        return <div key={h} className="text-center py-1.5 text-muted-foreground tabular-nums">{par}</div>;
                      })}
                      <div className="text-center py-1.5 text-muted-foreground tabular-nums">
                        {holes.reduce((s, h) => s + (course.holes[h - 1]?.par ?? 4), 0)}
                      </div>
                    </div>
                    {[
                      { p: playerA, strokes: strokesA },
                      { p: playerB, strokes: strokesB },
                    ].map(row => {
                      let sumNet = 0;
                      const cells = holes.map(h => {
                        const g = getStrokes(row.p.id, h);
                        if (g === null) return { h, gross: null as number | null, net: null as number | null, hasStroke: false };
                        const recv = row.strokes[h - 1] ?? 0;
                        const net = g - recv;
                        sumNet += net;
                        return { h, gross: g, net, hasStroke: recv > 0 };
                      });
                      return (
                        <div
                          key={row.p.id}
                          className="grid text-[14px] border-t border-border/40 items-center"
                          style={{ gridTemplateColumns: `minmax(40px,auto) repeat(${holes.length}, minmax(22px,1fr)) 36px` }}
                        >
                          <div className="px-2 py-1.5 flex items-center gap-1.5 truncate">
                            <PlayerAvatar
                              initials={getAbbr(row.p)}
                              background={row.p.color}
                              size="md"
                              isLoggedInUser={isBase(row.p)}
                            />
                          </div>
                          {cells.map(c => (
                            <div key={c.h} className="text-center py-1.5 tabular-nums relative font-semibold">
                              {c.net === null ? (
                                <span className="text-muted-foreground/60">–</span>
                              ) : (
                                <span className="inline-flex items-center gap-0.5">
                                  {c.hasStroke && <span className="text-foreground">•</span>}
                                  <span>{c.net}</span>
                                </span>
                              )}
                            </div>
                          ))}
                          <div className="text-center py-1.5 font-bold tabular-nums">
                            {cells.every(c => c.net === null) ? '–' : sumNet}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex items-center justify-between pt-1 border-t border-border/50 text-[11px]">
                    <span className="text-muted-foreground">{inProgress ? trs("Suma neta (parcial)") : trs("Suma neta")}</span>
                    <span className="tabular-nums font-medium">
                      {blk.playerNetSum} <span className="text-muted-foreground">{trs("vs")}</span> {blk.rivalNetSum}
                    </span>
                  </div>
                </div>
              </PopoverContent>
            </Popover>
          );
        })}
      </div>
    </div>
  );
};

export default BloquesStrip;
