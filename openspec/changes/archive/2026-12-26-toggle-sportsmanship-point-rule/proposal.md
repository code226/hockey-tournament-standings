# Proposal

## Why

Not all minor hockey tournaments include the PCAHA `+1` Sportsmanship Point (SP) in their standings points calculation—some tournaments rank teams strictly on game results (`Win = 2, Tie = 1, Loss = 0`), while others include `+1 SP` per qualifying game (`Win + SP = 3, Tie + SP = 2, Loss + SP = 1`). Even when Spordle records sportsmanship data for a schedule, coaches, parents, and tournament followers need a quick way to switch between including and excluding the sportsmanship point rule for the active tournament and immediately see recalculated standings, tie-breakers, clinching status, and remaining-game scenarios.

## What Changes

- Add an **interactive per-tournament Sportsmanship Point toggle** in the app UI (persisted client-side in `localStorage` per `scheduleId`, defaulting to included for all existing tournaments: `202755`, `201544`, `204458`, and `candy-cane-preview`) across Desktop Web, iOS HIG, and Material 3 views.
- Derive an effective client-side `TournamentSnapshot` with `ruleSet.sportsmanship.enabled` set from the active tournament's toggle state and recompute group standings, tie-breakers, clinching thresholds (`maxPtsPerGame`), playoff bracket projections, live rank projections, and `"What the last game means"` scenarios deterministically in memory.
- Fix non-SP engine edge cases in `src/lib/engine/standings.ts` and `src/lib/engine/date-replay.ts`:
  - Zero out computed `sp` consistently for both Tier 1 and Tier 2 data when `sportsmanship.enabled` is `false`.
  - Omit the `"Sportsmanship points"` row from completed round-robin summaries and show a single `"Loss"` scenario (instead of hiding loss outcomes) in `"What the last game means"` when `sportsmanship.enabled` is `false`.
  - Bypass Tier 1 SP proration (`Est. SP` badges) and SP backtest mode overrides in Debug Date Replay & Calculation Audit when the SP rule is excluded.
- Cleanly hide the `SP` standings column and SP-specific copy across Desktop Web, iOS HIG, Material 3, Hero rank cards, rules footnotes, and the Game Detail view whenever sportsmanship points are excluded.

## Capabilities

### New Capabilities
- `sportsmanship-point-rule-toggle`: Provides a per-tournament client-side UI toggle to include or exclude the sportsmanship point rule in standings calculations, recalculating points, rankings, tie-breakers, clinching, and scenarios while cleanly hiding SP columns and copy when excluded.

### Modified Capabilities
- `tournament-date-replay-debug`: Adapts Tier 1 SP backtest controls, `Est. SP` badges, and the per-team calculation audit breakdown when the active tournament's sportsmanship point rule is excluded.

## Impact

- **Engine**: `src/lib/engine/standings.ts` (consistent `sp = 0` when disabled, non-SP `"Loss"` scenario and round-robin summary filtering), `src/lib/engine/date-replay.ts` (skip SP proration and reflect excluded SP in audit breakdown), plus unit tests in `src/lib/engine/standings.test.ts` and `src/lib/engine/date-replay.test.ts`.
- **UI**: `src/components/TournamentApp.tsx` (per-tournament toggle state + `localStorage` persistence, adaptive toggle controls across Desktop Web / iOS HIG / Material 3 and the Team/Settings modal, conditional hiding of `SP` columns and SP copy in standings, hero cards, footnotes, and game details) and `src/components/DebugDateReplayBar.tsx` (hide SP backtest mode selector and update audit modal copy when SP is excluded).
- **Storage / API**: No backend schema, API route, Redis storage, or tournament registry changes required; all existing tournaments continue to default to SP included (`sportsmanship.enabled: true`).
