# Proposal

## Why

Tournament organizers and developers need a way to step backward and forward across individual days of a completed tournament—starting with the live-scraped **2026 U18C Gold Classic** (`scheduleId: 202755`, Nov 11–15, 44 games)—to observe how team points, Goal Averages, tie-breakers, clinching scenarios, and rankings evolved day by day and backtest our rules engine calculations before launching for the Candy Cane Tournament.

## What Changes

- Introduce a **Date Replay / Time-Travel Debug Mode** (gated behind `?debug=1` or an in-app debug toggle so normal spectators see an uncluttered UI) that lets users step backward (`←`), step forward (`→`), or jump directly to any tournament date (`Wed 11` → `Thu 12` → `Fri 13` → `Sat 14` → `Sun 15` → `All / Live`).
- Add a pure-function **Historical Snapshot Projection** layer that filters a tournament snapshot as of a selected cutoff date—treating games after that date as `scheduled` (future/unplayed)—and recalculates group standings, tie-breakers, group clinching, `"What the last game means"` scenarios, and playoff brackets deterministically for that date.
- Display **Day-over-Day Standings Deltas** (`+PTS`, `+GP`, rank movement `▲`/`▼` compared to the previous tournament day) alongside a **Calculation Audit Breakdown** (showing `W×2 + T×1 + SP×1 = PTS`, raw vs. `+6`-capped `GF`/`GA`, and exact `Goal Avg` formula) for verifying calculations against the official tournament rules.
- Handle Tier 1 public-scrape cumulative `SP`/`PIM` transparency cleanly during historical backtesting via a selectable **SP Backtest Mode** (`Capped/Prorated`, `Game Points Only (0 SP)`, or `Full SP (+1/game)`) whenever per-game Tier 2 penalty logs are unavailable, while using exact per-game `SP`/`PIM` whenever Tier 2 data exists.

## Capabilities

### New Capabilities
- `tournament-date-replay-debug`: Provides an opt-in debug time-travel bar, deterministic as-of-date tournament projection, day-over-day rank and point deltas, Tier 1 SP backtest modes, and a per-team rules calculation audit breakdown.

### Modified Capabilities
<!-- No archived specs in openspec/specs/ yet -->

## Impact

- **Engine**: `src/lib/engine/date-replay.ts` (new pure-function date ordering, as-of-date snapshot slicing, day-over-day delta computation, and audit breakdown) + unit/backtest tests against real scraped `data/schedule-202755.json`.
- **Types**: `src/lib/types.ts` (replay options, `SpBacktestMode`, day-over-day delta & audit types).
- **UI**: `src/components/DebugDateReplayBar.tsx` (new adaptive debug control bar + audit popover) integrated into `src/components/TournamentApp.tsx` across Desktop Web, iOS HIG, and Material 3 views.
