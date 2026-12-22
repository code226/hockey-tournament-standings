# Tasks

## 1. Tournament Registry, Types, Shared Helpers, and Environment Configuration

- [ ] 1.1 Update `src/lib/types.ts` to add `SupportedTournamentConfig`, `"spordle-api"` to `TournamentSnapshot.syncMeta.source`, optional `spordleGameId`/`startTimeIso`/`updatedAt` on `ScrapedGame`, and optional `regularTimePim`/`penaltyOccurrences`/`sportsmanshipAwarded` on `TeamGamePenaltySummary`; verify `npx tsc --noEmit` passes.
- [ ] 1.2 Create `src/lib/config/tournaments.ts` with `parsePcahaScheduleId` (supporting both `"202755"` and `"https://games.pcaha.ca/schedules/202755"`), `SUPPORTED_TOURNAMENTS` configured with `202755` (**CMHA Gold Classic**, `https://games.pcaha.ca/schedules/202755`, `U18C_GOLD_CLASSIC_RULES`, `["Gold Group", "Blue Group", "Black Group", "White Group"]`, `enabled: true`, `isDefault: true`), and lookup helpers (`getSupportedTournaments`, `getTournamentConfig`, `getDefaultTournamentConfig`); add unit tests in `src/lib/config/tournaments.test.ts` and verify `npm test` passes.
- [ ] 1.3 Extract pure schedule helpers (`isPlayoffLabel`, `inferGroupsFromGames`, date/time formatting) into `src/lib/scraper/schedule-helpers.ts` and add `.env.example` documenting `SPORDLE_API_KEY` and `SPORDLE_PUB_API_KEY`; verify `npx tsc --noEmit` passes.

## 2. Spordle REST API Scraper

- [ ] 2.1 Implement `src/lib/scraper/spordle-api-scraper.ts` with Zod schemas for `/api/games` and `/api/sp/games/{id}`, schedule ID/URL normalization & automatic config lookup via `src/lib/config/tournaments.ts`, paginated schedule fetching (`limit`/`skip` + date fallback), minimal-call team metadata & live-game detail hydration with bounded concurrency, per-game `teamStats` mapping (`final`/`final_ot`/`final_so`/`live`, scores, venues/rinks, ISO dates, local start times, and authoritative SP/PIM penalties), `ScrapedTeamStanding` aggregation, and server-side env credential validation; verify `npx tsc --noEmit` passes.
- [ ] 2.2 Add unit tests in `src/lib/scraper/spordle-api-scraper.test.ts` using mocked `fetch` fixtures (including the `U18T5041` OT game with `regularTimePim: 8`, `totalPim: 30`, `sportsmanship: 0`) covering URL/ID resolution (`https://games.pcaha.ca/schedules/202755`), multi-page pagination, empty schedules, minimal team hydration & cache reuse, live game `score` mapping, OT/SO status mapping, malformed payload/HTTP error handling, and missing env var errors; verify `npm test` passes.

## 3. Standings Engine & Date Replay Tier 2 SP Integration

- [ ] 3.1 Update `src/lib/engine/standings.ts` and `src/lib/engine/date-replay.ts` so `evaluateSportsmanshipPoint` and `buildTeamCalculationAudit` honor `TeamGamePenaltySummary.sportsmanshipAwarded` when present (preserving Spordle's authoritative 0 SP disqualifications under the PIM cap) while maintaining backward compatibility for fixtures without `sportsmanshipAwarded`; add unit tests in `src/lib/engine/standings.test.ts` and `src/lib/engine/date-replay.test.ts` and verify `npm test` passes.

## 4. App Routes, Store, CLI Migration, and Playwright Removal

- [ ] 4.1 Wire `src/lib/config/tournaments.ts` and `scrapeSpordleSchedule` into `src/app/page.tsx` (default tournament from registry), `src/lib/store/tournament-store.ts` (registry-backed `listAvailableTournaments`, cached snapshot reuse during sync, no hardcoded `202755` group branches), `src/app/api/tournaments/[scheduleId]/route.ts` and `sync/route.ts` (enforce supported schedule registry and return `404` for unconfigured IDs), and `scripts/scrape-pcaha.ts` (accept schedule ID, full PCAHA URL, or `--all`, loading `.env.local` if present); then delete `src/lib/scraper/pcaha-public-scraper.ts` and remove `playwright-core` from `package.json`. Verify no references to `playwright-core` or `pcaha-public-scraper` remain and `npx tsc --noEmit` passes.

## 5. Live Data Refresh & End-to-End Verification

- [ ] 5.1 Re-scrape Gold Classic (`scheduleId: 202755`) via `npm run scrape:gold-classic` with configured Spordle API keys to refresh `data/schedule-202755.json` as a `tier2-full` snapshot, and verify `npm test && npm run build` pass cleanly with exact Gold Classic group standings, 4-day date-replay audit, and zero Playwright dependencies.
