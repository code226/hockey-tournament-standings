# Tasks

## 1. Pure-Function Date Replay & Audit Engine

- [x] 1.1 Add date-replay types (`SpBacktestMode`, `TournamentReplayDay`, `TeamDayDelta`, `TeamCalculationAudit`) to `src/lib/types.ts` and verify `npx tsc --noEmit` passes.
- [x] 1.2 Implement `src/lib/engine/date-replay.ts` with `extractTournamentDays`, `projectSnapshotAsOfDate` (supporting `"prorated" | "zero" | "full"` Tier 1 SP backtest modes and exact Tier 2 per-game SP), `computeReplayDayDiff`, and `buildTeamCalculationAudit`.
- [x] 1.3 Write unit and Gold Classic (`data/schedule-202755.json`) day-by-day backtest tests in `src/lib/engine/date-replay.test.ts` verifying chronological extraction (`Wed 11` through `Sun 15`), future-game masking, day-over-day rank/point deltas, `+6` cap audit rows, SP backtest modes, and Saturday `"What the last game means"` projection; verify `npm test` passes.

## 2. Debug Date-Replay UI & Calculation Audit Panel

- [x] 2.1 Create `src/components/DebugDateReplayBar.tsx` with `← Prev` / `Next →` day stepping, clickable date pills (`Wed 11` … `Live`), Tier 1 `SP mode` selector (`Prorated | 0 SP | Full SP`), keyboard arrow/reset support, and an expandable per-team **Calculation Audit** modal/sheet (`W×2 + T×1 + SP×1 = PTS`, raw vs. `+6`-capped `GF`/`GA` game table, `Goal Avg`, and tie-breaker reason); verify `npx tsc --noEmit` passes.
- [x] 2.2 Integrate opt-in debug mode (`?debug=1` query param, `Shift+D` shortcut, and a toggle in the Team/Style modal) and `DebugDateReplayBar` into `src/components/TournamentApp.tsx`, rendering day-over-day rank (`▲`/`▼`) & point (`+PTS`) deltas, `Est. SP` indicators, and clickable team audit triggers across Desktop Web, iOS HIG, and Material 3 views without altering default non-debug UX.

## 3. End-to-End Backtest Verification

- [x] 3.1 Run `npm test && npm run build` and verify in headless Playwright against `http://localhost:3000/?debug=1` on Gold Classic (`202755`) that stepping `Wed 11 → Thu 12 → Fri 13 → Sat 14 → Sun 15 → Live` updates standings, deltas, scenarios, and the per-team calculation audit accurately with zero console or hydration errors, and that `http://localhost:3000` (without `?debug=1`) hides all debug controls.
