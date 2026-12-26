# Proposal

## Why

Tournament followers, coaches, and operators want visibility into individual player scoring (`G`, `A`, `PTS`) and penalties (`PIM` and infractions) both across an entire tournament and inside each individual game's detail view. Because Spordle Play per-player game-sheet availability varies by tournament and this feature requires iterative validation before general rollout, we need an isolated, opt-in `?debug=99` feature flag that unlocks a dedicated Tournament Player Stats page and per-game Home/Away player stats sections without affecting standard visitors or the existing `?debug=1` date-replay backtest workflow.

## What Changes

- **Opt-in `?debug=99` feature flag (isolated from `?debug=1`)**:
  - Detect `?debug=99` on the client (persisted per session via `sessionStorage` key `hts_debug_player_stats` with an in-app exit action) to gate both the new Tournament Player Stats page and the per-game player stats section.
  - Keep both features completely hidden for regular visitors and for `?debug=1` date-replay users unless `?debug=99` is explicitly activated.
- **Tournament Player Stats & Points Awarded page (under `?debug=99`)**:
  - Add a dedicated Tournament Player Stats view accessible across Desktop Web (top-bar view switch between Standings and Player Stats), iOS HIG, and Material 3 (4th `"Players"` bottom tab when `?debug=99` is active).
  - Display aggregated tournament player statistics (`GP`, `G`, `A`, `PTS`, `PIM`) with player display formatted as `#<jersey> <playerName>` when a name is available and falling back cleanly to `#<jersey>` when anonymized.
  - Support filtering by team, group, tournament phase (all games vs. round-robin), and player search, plus sorting by `PTS`, `G`, `A`, `PIM`, or `GP`, with a clear empty-state fallback when a snapshot does not yet include player-level data.
- **Per-game team player stats for points and penalties (under `?debug=99`)**:
  - Extend the existing Game Detail view/modal (`renderGameDetailContent` across Desktop Web, iOS HIG, and Material 3) with a **Player stats (Points & Penalties)** section split by Home and Away team whenever `?debug=99` is active.
  - Show per-player game totals (`G`, `A`, `PTS`, `PIM`) alongside itemized player penalties awarded during the game (period, time, infraction, and penalty minutes), plus a concise fallback note when player-level boxscore data is absent for a game.
- **Typed data model, pure aggregation engine, Spordle `/boxscore` ingestion & fixture fallback**:
  - Extend `src/lib/types.ts` with optional, backward-compatible per-game player stat and penalty types on `ScrapedGame` and aggregated tournament player stat types.
  - Add `src/lib/engine/player-stats.ts` to deterministically aggregate per-game player stats into tournament leaderboards and ensure `src/lib/engine/date-replay.ts` masks player stats on future unplayed games.
  - Extend `src/lib/scraper/spordle-api-scraper.ts` to hydrate per-game player goals, assists, points, and penalties from the verified Spordle public boxscore endpoint `GET https://pub-api.play.spordle.com/api/sp/games/{spordleGameId}/boxscore` (reversing the earlier non-goal in `2026-12-22-spordle-api-scraper/design.md`), with strict Zod validation, verified penalty duration-to-minutes mapping, `updatedAt` delta caching for unchanged completed games, and non-fatal graceful fallback when unavailable—plus seed realistic player stats into `candy-cane-preview` for offline/preview verification.

## Capabilities

### New Capabilities
- `debug-player-stats`: Provides an opt-in `?debug=99` feature flag gating a Tournament Player Stats & Points Awarded page and per-game Home/Away player points and penalties sections across Desktop Web, iOS HIG, and Material 3.

### Modified Capabilities
- `spordle-api-game-scraper`: Adds optional, cached server-side ingestion of per-game player points (`G`, `A`, `PTS`) and penalties (`PIM` and infraction details) from Spordle Play API with graceful fallback when unavailable.

## Impact

- **Types & Engine**: `src/lib/types.ts`, new `src/lib/engine/player-stats.ts` (+ `src/lib/engine/player-stats.test.ts`), and `src/lib/engine/date-replay.ts` (masking future-game player stats).
- **Scraper & Fixtures**: `src/lib/scraper/spordle-api-scraper.ts` (+ `src/lib/scraper/spordle-api-scraper.test.ts`) and `src/lib/store/tournament-store.ts` (`candy-cane-preview` fixture enrichment).
- **UI**: `src/components/TournamentApp.tsx` (`?debug=99` state, Desktop view switch, Mobile 4th tab, Game Detail section hook), plus new modular components `src/components/PlayerStatsView.tsx` and `src/components/GamePlayerStatsSection.tsx`.
- **Storage / API Compatibility**: Only optional fields are added to `ScrapedGame`; existing `data/schedule-*.json` files, Upstash Redis entries, and `/api/tournaments` routes remain 100% backward compatible.
