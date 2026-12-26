# Tasks

## 1. Data Model & Player Stats Aggregation Engine

- [x] 1.1 Update `src/lib/types.ts` to add `PlayerPenaltyEvent`, `PlayerGameStat`, and `ComputedPlayerTournamentStat`, plus optional `homePlayerStats?: PlayerGameStat[]` and `awayPlayerStats?: PlayerGameStat[]` on `ScrapedGame`; verify `npx tsc --noEmit` passes.
- [x] 1.2 Create `src/lib/engine/player-stats.ts` implementing `formatPlayerDisplayLabel`, `getPlayerAggregationKey`, `computeTournamentPlayerStats` (supporting `all` vs. `round-robin` scope, live games, group mapping, and deterministic tie-breaking `PTS DESC → G DESC → A DESC → PIM ASC → label ASC`), and `sortTournamentPlayerStats`.
- [x] 1.3 Update `src/lib/engine/date-replay.ts` so `projectSnapshotAsOfDate` strips `homePlayerStats` and `awayPlayerStats` from future unplayed games past the replay cutoff date.
- [x] 1.4 Add unit tests in `src/lib/engine/player-stats.test.ts` (and a replay masking case in `src/lib/engine/date-replay.test.ts`) covering multi-game aggregation, jersey+name vs. jersey-only formatting, round-robin vs. all-games filtering, sorting/tie-breaking, empty snapshots, and future-game replay masking; verify `npm test` passes.

## 2. Spordle Play `/boxscore` Player Stats Ingestion & Preview Fixture

- [x] 2.1 Extend `src/lib/scraper/spordle-api-scraper.ts` to fetch `GET https://pub-api.play.spordle.com/api/sp/games/{spordleGameId}/boxscore` for completed/live games with strict Zod schemas (`SpordleGameBoxscoreSchema`), `mapSpordleGameBoxscore` (aggregating `goals[]` and `penalties[]` into `homePlayerStats`/`awayPlayerStats`, mapping `Minor=2`, `Double Minor=4`, `Major=5`, `Match=5`, `Misconduct/Game Misconduct/Gross Misconduct=10`, handling `isBenchPenalty`, and optionally populating `scoring`/`periodScores`), `updatedAt`-based cache reuse for unchanged completed games, bounded concurrency, and non-fatal graceful fallback when unavailable.
- [x] 2.2 Add unit tests in `src/lib/scraper/spordle-api-scraper.test.ts` covering real-shaped `/boxscore` payloads (including OT goals, multi-assist goals, `Minor`/`Major`/`Match`/`Misconduct`/`Game Misconduct`/`Gross Misconduct` PIM parity, bench penalties, graceful fallback on HTTP `403`/`404` or empty boxscore, and cache reuse on unchanged `updatedAt`).
- [x] 2.3 Enrich the built-in `candy-cane-preview` fixture in `src/lib/store/tournament-store.ts` with realistic per-game Home/Away player points and itemized penalties (covering both named and jersey-only players) for immediate offline `?debug=99` testing, and provide a helper/script path (`scripts/hydrate-boxscores.ts`) to refresh bundled `data/schedule-*.json` snapshots with `/boxscore` player stats (`202755`: 44/44 games hydrated, `201544`: 43/43 games hydrated).

## 3. `?debug=99` Feature Flag, Tournament Player Stats Page & Game Detail Integration

- [x] 3.1 Create `src/components/PlayerStatsView.tsx` rendering the Tournament Player Stats & Points Awarded page across Desktop Web, iOS HIG, and Material 3 (Debug 99 ribbon with Exit action, summary KPIs, search/team/group/phase filters, sortable `GP / G / A / PTS / PIM` table, pinned-team highlight, and graceful empty states).
- [x] 3.2 Create `src/components/GamePlayerStatsSection.tsx` rendering Home and Away team player stats (`G`, `A`, `PTS`, `PIM`) and itemized game penalties (period, time, player, infraction, minutes) with a clean fallback when a game has no player-level stats yet.
- [x] 3.3 Update `src/components/TournamentApp.tsx` to hydrate and persist the isolated `?debug=99` feature flag (`hts_debug_player_stats` in `sessionStorage`, separate from `?debug=1` date replay, with zero SSR hydration mismatch), add Desktop Web `Standings | Player stats` navigation and Mobile 4th `"Players"` tab when `?debug=99` is active, and render `<GamePlayerStatsSection />` inside `renderGameDetailContent` only when `?debug=99` is active.

## 4. End-to-End Verification

- [x] 4.1 Run `npm test && npx tsc --noEmit && npm run build` and verify in a live browser across Desktop Web, iOS HIG, and Material 3 that:
  - Normal view and `?debug=1` hide both the Tournament Player Stats page/tab and per-game player stats section with zero console or hydration errors.
  - `?debug=99` activates both the Tournament Player Stats page (filters, sorting, summary totals, empty-state fallback on snapshots without player data) and per-game Home/Away player points & penalties sections on Game Detail views/modals.
  - Clicking `Exit Debug 99` clears session state and cleanly returns to the standard app view.
