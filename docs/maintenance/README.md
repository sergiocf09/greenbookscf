# Authorized historical settlement repair — 2026-12-05

Scope: 65 unordered pairs in 23 closed rounds dated January 14–August 30, 2026, explicitly authorized by the owner in chat. Recover 59 missing guest settlements from their original snapshot ledger; classify six pairs against the separate original accounting rows without changing their bilateral totals. Never recalculate bets or change scores, configuration, dates, round counts, standings or unrelated snapshots.

`historicalSettlementRepair.ts` is a maintenance-only pure planner. It checks exact before values, registered profile identity, symmetry, classification totals and zero-sum, preserving all nonfinancial snapshot fields. It refreshes affected directed pair breakdowns using the same team exclusions as the snapshot generator. It is not imported by the app.

Corrections are applied atomically with exact snapshot fingerprints and private before/after backups in `historical_settlement_repairs`. Missing accounting rows retain the historical close timestamp and their exact source wager label in the description; legacy unsupported enum labels use the existing close-time compatibility mapping, never determine the displayed historical wager category.

The original August 30 rows refine the initial category simulation: retain Oyes; Humberto/Hugo also have Medal and Match 18; Raul Ortega/Humberto has Medal +400 and pressure +200, not Medal +800. Approved player and bilateral totals remain unchanged.

Keep the discrepancy diagnostic for genuine unresolved records. The authorized cases disappear because their records agree, not because the app hides an imbalance. The unrelated November guest self-payment is outside this authorization.

## Applied and verified

Campaign: `owner-authorized-2026-12-05-65-pairs`. All 23 audit rows have `evidence.status = applied`; 386 recovered accounting rows retain their historical close timestamps. The 65 pairs have matching snapshot ledger, recorded balances and relational accounting totals. All 34 player before/after values match the approved simulation; combined change is zero. Sergio's wager history is 55,490; Raul Araiza's is -30,640.

Every pre-existing accounting row was preserved exactly. All scores, round rows and out-of-scope snapshots passed fingerprint preservation checks. Every repaired round is zero-sum. Authenticated phone/desktop checks read the corrected total with no discrepancy category; the rival filter also passes. Full suite: 264 passing, 11 skipped.