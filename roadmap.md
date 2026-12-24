# Roadmap — English translation
## Historical wager classification
- [x] Removed the artificial Otros wager; preserved frozen balances and exposed discrepancies separately with date, course, rival, recorded/itemized amounts. Sergio’s five differences across four rounds sum to -880; fifteen focused tests and authenticated phone/desktop checks pass, including rival/time filters, without overflow or runtime errors.
- [x] Applied the owner-authorized repair of 65 pairs in 23 rounds (Jan 14–Aug 30): recovered 386 original movements for 59 missing guest settlements and classified six evidenced pairs without changing their totals. Private service-only before/after backups retained (0045); every counterpart, all 34 approved player totals and global zero-sum verified. Sergio 54260→55490; Raul Araiza -21915→-30640. Scores, configurations, round counts/dates and all unrelated snapshots unchanged. Signed-in 367px/1280px histories read +55490 with no Otros/discrepancies, including rival filtering; 264 tests pass, 11 skipped, build OK. The unrelated Nov 28 guest self-payment remains outside the authorized scope.
## League member linking regression
- [x] Restore handicap preview for active members organizing the selected round (0042), retaining creator-only candidate discovery. Six authenticated permission tests and nineteen league regressions pass; 360px UI links fixed/variable rounds with HCP 14/8, reads them back after reload and shows the audit entry. No runtime errors; build OK. Temporary fixtures removed; real rounds untouched.
## League handicap mode
- [x] Add fixed/per-round configuration, linking previews and matching net/Stableford calculation; mode changes recompute atomically.
- [x] Verify recalculation, anonymous denial and signed-in mobile linking with two different daily handicaps, plus foreign-organizer candidate preview; existing leagues stay fixed unless their creator changes them. Five database integration tests and nineteen league tests pass; temporary league removed after verification.
## Second-group player removal
- [x] Persist individual removals in secondary groups; both group paths now verify a returned deleted row before hiding players, retaining them on failed saves. Seven removal/group-pool tests pass; build OK. Existing Jorge/Luis/Felipe cards (18 scores each) were not deleted; live destructive save/reload remains unverified to preserve their captures.
## November 3 close discrepancy
- [x] Isolated Oyes pools/carry by group, honored Medal General group/global/both scope, and disabled duplicate Medal General in close-time synthetic pairs. Nine focused tests pass; authenticated read-only check of the seven-player/two-group round reproduces 24 old cross-group Oyes rows and 18 old Medal rows, now zero, with matching combined/per-group pool results. Signed-in results show Sergio winning each Medal segment within his group. Build OK. Actual closure intentionally not executed; unrelated existing Rayas suite has ten failures and was not modified.
## Cross-card historical accounting review
- [x] Implemented separate historical cross reads across totals/rivals/categories/daily evolution and round summary; authorized only crossing players or linked round organizers, locked/replaced by crossing ID, excluded crossing rows from ordinary finalization guard. Repaired existing Sergio/Rodrigo (+50) and Saucedo/Rodrigo (+1050) settlements; repeated settlement preserved counts/totals. Signed-in UI shows +475 round +50 crossing = +525; mobile summary verified; 16 tests pass. Actual future second-round close not executed to avoid closing Rodrigo's live round.
- [x] Verified Sergio's completed round: Sergio–Rodrigo crossing recorded +$50 at first close; Rodrigo has 18 confirmed holes but remains open. Historical screens read snapshots only and omit separate cross ledger rows. Recommend a separate cross-ledger read/summary in history, not altering round snapshots or duplicating cards. Also identified organizer-not-cross-player settlement failure for Saucedo's crossing; implementation is outside this diagnostic request.
## Bloques last-block press
- [x] Replaced existing ×1–×5 cycle with optional final-block ×2 switch in both bilateral views; kept pair-keyed atomic persistence and corrected nine-hole detail range. Twelve calculation, switch and merge checks pass. Signed-in current round has no Bloques enabled; save/reload in a real Bloques round remains unverified. No live round settings modified.
## San Gil course correction
- [x] Corrected ten San Gil stroke indices and all tee yardages against supplied card; pars and supplied tee ratings already match. Repaired only two derived scores in Rodrigo's active October 23 round; 40 captures retained, zero allocation mismatches, no snapshot created. Two regression tests pass. All players must reload the same round to discard old local course data; refreshed phone display not exercised. Closed rounds untouched. Yellow card 5810 vs screenshot 5830 discrepancy disclosed.
## Results and bets reel
- [ ] Complete missing real-screen scenes: bilateral edit/save, assigned Foursome details, pressure hole breakdown and share view. Specialized recording attempts did not capture these; v5 is only a 101s draft from recovered screenshots, with zoom/chimes. Captions briefly overlap during crossfades and close-up crops right-side amounts; motion playback remains unverified. No new round or emails/messages in latest run. Do not label this complete or substitute recreated UI.
- [x] Export the revised vertical results/bets reel with bilateral edits, pressure/foursome details, H18 footage, final balances, share and email previews (v3, 61s, 1080×1920; music/chimes and chimes-only). No emails or messages sent; prior recording reports test-round deletion. Final balances use masked original header; previews are reconstructed with fictional names and matching totals. Frames/transitions checked, but continuous playback, listening and phone legibility remain unverified; deliver as a review draft.
- [x] Re-export the same reel at 0.75× for slower reading (81.3s, 1080×1920; music/chimes and chimes-only). Frames at 6/24/48/72s and the stretched audio track checked; continuous phone playback and listening still unverified.
## Historical balances video revision
- [x] Produce vertical green-branded revision using Rodrigo's real results, fictional names throughout, upbeat instrumental music and retained chimes (v3 complete, 74s: all scenes incl. vs-one-rival and per-day/sliding).
- [x] Provide a companion export with chimes only for adding music in Instagram without losing click sounds (v3_solo-efectos; audio verified different from main, visuals identical).
## Bilateral amount persistence
- [x] Prevent concurrent round updates from discarding personalized bilateral amounts; merge tests pass and Sergio's live save/reload verified with original amounts restored.
## League mobile detail
- [x] Show total points and Fecha/Lugar/Puntos/Gross/Neto within phone width; remove standings avatars (verified at 367px).
- [x] Jornadas tab: net score and points on a single row per player (verified at 367px, list still scrolls to the last row).
- [x] Detalle tab: jornada history numbers centered under their column titles (verified at 367px).
## Wolf-only update
- [x] Total hole value, divided payouts and Wolf-only persistence compatibility
- [x] Optional H18 acceptance, normal/all-in mode and partner/solo choice
- [x] Wolf engine and three-step decision tests (11 passing)
- [x] Confirmed H18 all-in: twice the loss with partner or solo, symmetric losing payments and cent-balanced transfers.
- [x] Friend groups: creation, membership, custom drag order, mobile tabs, and English UI
- [x] Phase 1: language system + ES/EN toggle in profile menu
- [x] Phase 2: main screens (home, round setup, scoring, bet dashboard)
- [x] Phase 3: bet setup and bilateral detail
- [x] Phase 4: help, history, stats, rankings, leaderboards, and Teams Cup translated
- [~] Phase 5: share images and terms/privacy complete; notification emails remain in Spanish

## English translation (approved plan 2026-09-25)
- [x] Stage A: playing a round — score entry, scorecard, bet results, head-to-head detail, and close dialogs
- [x] App-wide pass: ~1,400 screen texts in 100+ screens now switch to English (help, history, stats, setup, dashboard, terms)
- [ ] Remaining: notification emails and any live-generated text found during final English QA
- [x] Stage B: bet setup
- [x] Stage C: help and onboarding complete; history, stats, rankings, leaderboards, and auth translated
- [x] Stage D: share images, terms, privacy

## Activity panel indicators
- [x] Large total-rounds and overall-average badges above the monthly charts, matched size (verified desktop and 367px phone width).

## Birdie streak achievement detail
- [x] Added migration 0044 and the translated achievement detail: one achieving round shows its course; tied rounds show the achieving-round count. Streak math, Sand Saves and putts metrics are unchanged.
- [x] Sergio's best streak is 2 across 10 rounds globally, 8 at Juriquilla and 1 at Cabo Real; independent SQL matched the global count. Seven focused tests passed; the full suite has 240 passes and the same 11 known failures. Signed-in 360px UI verified global and Cabo Real cards with no overflow or browser errors.

## Sand Saves milestone
- [x] Added the independent Sandy Par par-or-better count to milestones (0043), the translated achievement beside Hole in One and an odd-count full-width mobile card; putts/scrambling logic and existing data remain unchanged.
- [x] Rolled-back fixtures passed par, birdie, excluded bogey, marker_count=3, course filter, played back nine and excluded in-progress round (A=5, B=2, C=3, D=0, global=10), independently of putts validity. Sergio/direct-before=44 and RPC-after=44; global direct-before=329 and summed-RPC-after=329. Sandy Par capture is unconditional on Units. Full suite: 237 pass and the same 11 known failures. Signed-in 360px UI verified global/course zero states and no horizontal overflow; desktop and English browser rendering not exercised.

## Scrambling and putts quality
- [x] Update stats/recent RPCs without changing score-based metrics or stored scores (0041); UUID course-filter signatures and authenticated execution verified.
- [x] Add translated Scrambling KPI states, putts coverage and seven-card mobile layout; keep the last card full width on mobile.
- [x] Compare Sergio/global before and after; rolled-back fixtures verify 66.7% with a zero-putt chip-in, played back nine and NULL-only profile. Temporary profile removed. Four new tests pass; full suite retains exactly the same 11 failures (237 pass, 5 skip). Signed-in 360px UI verifies real global/course data, no-putts and eight-opportunity states, recent NULL putts, English text and no horizontal scroll; no runtime errors. Desktop and free-account lock not exercised in browser.

## Multi-day teams (phase 2 of 4)
- [x] Migration 0047, fixed-size teams (2/3/4), set_leaderboard_teams RPC, team section in Jugadores and Equipos tab; team = sum of members via buildTeamStandings.
- [x] Phase 2 close: a team is complete only with every configured day played (configuredDays), with test. Full suite: 301 pass, 0 fail, 11 skipped. Temp data removed.

## Multi-day day rounds (phase 3 of 4)
- [x] Migration 0048, per-day round status, create/rebuild dialog (by team / mixed / copy previous day / manual), 12 groups x 6 players, score-safe rebuild. Full suite: 320 pass, 0 fail, 11 skipped. Temp data removed.
- [ ] Owner decision pending: keep the auto-restore limit for future-dated rounds as is, or narrow it to multi-day tournament rounds.

## Multi-day team prizes (phase 4 of 4)
- [x] Migrations 0049/0050 (leaderboard_team_prizes with mirrored access rules), team prizes hook, teamCandidates adapter, Individual | Por equipos selector, team rows with members and per-player reference, freeze snapshot with members, complementary header chip. Temp data removed.
- [ ] Not built by owner's decision: team prizes in Historical Balances / personal stats.

## Tournaments of one or more days
- [x] Creation starts with one dated day and allows adding/removing extra days; creation and editing accept one day using the existing multi_day roster/teams/rounds/prizes flow. Creation and editing dialogs have a dynamic-height scroll limit. Standard leaderboard flow, standings, prizes engine, Index.tsx and real rows untouched.
- [x] Four form tests cover one-day creation with teams of three, rejection without a date, removal down to one day, and single-day editing. Signed-in 360x611 browser confirms the expanded teams/Stableford form scrolls to the enabled Create tournament action and day add/remove works. Browser did not save any tournament or change real data; desktop and English visual checks not exercised.

## Tournament individual participation
- [x] Reversible manager-only individual exclusion (0055/0056), preserving roster/teams/scores and frozen prizes; no simulations.
- [x] SQL rollback checks: creator/admin exclusion/restoration, outsider/anon denial, frozen lock/reopen, stale-freeze guard and roster unchanged; zero temporary rows remain. Signed-in 360px browser with intercepted fixture data verifies exclusion, re-entry, team members and provisional prize reassignment, including reopening the page and no horizontal overflow. Real tournaments untouched; desktop/English/another administrator session not exercised. Five new unit tests; full suite 359 pass / 0 fail / same 11 skipped.

## Instagram onboarding video 1
- [x] Capture real registration/sign-in, iPhone installation guide and friends screens with isolated fictional network responses; no external account creation, emails or friendship writes.
- [x] Deliver first review cut: 52s, 1080x1920 H264, Spanish text, real screenshots with slow zooms/tap highlights, chimes-only and music versions, cover and editable layers. Full decode and all scene frames checked; deliberate still holds and chimes-only silence explained. Native home-screen recording and listening not verified; music awaits owner preference. No app logic or live data changed.

## Instagram video 1 revision
- [x] Exported and verified the three revised Click labels, preserving screens, timings and chimes (52s, all 11 scene frames reviewed, full decode passed). Original in-app installation guide wording remains unchanged.
- [x] Sergio approved the sports-themed instrumental v3.
- [x] Added four real-screen named friend-group creation and round-selection scenes with fictional intercepted data; mixed approved sports music and exported music/chimes-only 72s versions. Both full decodes passed; all 15 scene frames reviewed. Saved editable timelines/sources. No live groups/friends/accounts changed; phone listening and Instagram legibility await owner review.

## Instagram video 2 script and series branding
- [x] Wrote an 80-second review script for round setup and live results, highlighting friend groups and bet templates, with fictional players and a checkable score example. No app code or live data changed.
- [x] Owner approved the revised 95-second script and sports v4 soundtrack for Video 2.
- [x] Captured isolated fictional setup/matrix/sliding/live-results flow and delivered two 95s 1080x1920 v2 cuts (approved sports v4 music / clicks only). Full decodes passed; all 16 scenes and 15 title cuts reviewed. Corrected overlapping transition titles and template subtitle to match saving only. App-calculated balances +325/+25/-75/-275 sum to zero; pair adjustment/save and two saved sliding pairs verified. Screenshots use animated zooms, all players/course are fictional, no live writes. Phone listening and Instagram legibility remain owner review items; Video 1 unchanged.
- [x] Owner chose distinct tracks: preserve sports v3 for Video 1; sports v4 approved for Video 2 only.
- [x] Revised Video 2 script to ~95s with starting handicaps, player-row/rival-column matrix, pair adjustment/save and historical sliding apply/save. Checked against current matrix code; no recording or live writes in this revision.
- [x] Applied logo-style serif italic GreenBook to Video 1 footer and intro/end branding; all 15 scene frames inspected and full 72s H264/yuv420p decode passed. Chimes preserved; phone listening remains unverified. Video 2 inherits the same rule.
- [x] Video 2 v3 (105s, 18 scenes): recaptured all screens after app animations settle (no half-transparent menus/dialogs), shorter crossfades, and new ending showing balances before and after marking Doble Agua on a confirmed hole. Phone/Instagram review by owner still pending.
