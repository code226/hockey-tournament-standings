# Tasks

## 1. Standings & Date-Replay Engine Support for Excluded SP

- [x] 1.1 Update `src/lib/engine/standings.ts` so that when `ruleSet.sportsmanship.enabled` is `false`: `buildTeamStatsForGroup()` sets `st.sp = 0` consistently for both Tier 1 and Tier 2 data (while retaining `st.pim`), `computeLastGameScenarios()` omits the `"Sportsmanship points"` row from completed round-robin summaries and emits a single `"Loss"` scenario for remaining round-robin games, and `computeLiveRankProjection()` / `computeGroupStandings()` compute points and clinching strictly without SP.
- [x] 1.2 Update `src/lib/types.ts` (`sportsmanshipEnabled: boolean` on `TeamCalculationAudit`) and `src/lib/engine/date-replay.ts` so `projectSnapshotAsOfDate()` skips Tier 1 SP proration / `Est. SP` tagging and `spBacktestMode` SP overrides when `ruleSet.sportsmanship.enabled` is `false`, and `buildTeamCalculationAudit()` reports excluded SP cleanly.
- [x] 1.3 Add unit tests in `src/lib/engine/standings.test.ts` and `src/lib/engine/date-replay.test.ts` covering SP-excluded points calculation, rank reordering, `maxPtsPerGame = 2` clinching, single `"Loss"` last-game scenario, omitted `"Sportsmanship points"` summary row, and SP-excluded date replay / audit output; verify `npm test` and `npx tsc --noEmit` pass.

## 2. Client-Side Per-Tournament SP Toggle & Adaptive UI

- [x] 2.1 Update `src/components/TournamentApp.tsx` to manage per-tournament `includeSportsmanship` state hydrated from `localStorage` (`hts_sp_rule_${scheduleId}`, defaulting to `snapshot.ruleSet.sportsmanship.enabled` with zero SSR hydration mismatch) and derive the effective `TournamentSnapshot` into the shared standings, playoff bracket, live projection, scenario, and debug replay memo pipeline.
- [x] 2.2 Add accessible Sportsmanship Point toggle controls in `src/components/TournamentApp.tsx` across Desktop Web (Standings card header switch), iOS HIG (Standings header pill switch), Material 3 (Standings header M3 filter chip), and the Team/Settings modal.
- [x] 2.3 Conditionally hide the `SP` standings column and SP-specific copy across Desktop Web, iOS HIG, Material 3, Hero rank card subtitles, rules footnotes, and the Game Detail view/modal whenever `snapshot.ruleSet.sportsmanship.enabled` is `false`.
- [x] 2.4 Update `src/components/DebugDateReplayBar.tsx` to hide the `SP` backtest mode selector (displaying `"SP excluded"`) and update `TeamCalculationAuditModal` copy and per-game table columns when `sportsmanshipEnabled` is `false`.

## 3. End-to-End Verification

- [x] 3.1 Run `npm test && npx tsc --noEmit && npm run build` and verify in a live browser across Desktop Web, iOS HIG, and Material 3 views that toggling Sportsmanship Points off/on immediately recalculates points, rankings, clinching, scenarios, and game details, hides/restores the `SP` column and copy cleanly, persists per tournament across tournament switches and page reloads, and integrates cleanly with `?debug=1` date replay with zero console or hydration errors.
